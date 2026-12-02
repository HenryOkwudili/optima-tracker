'use strict';

const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const https = require('node:https');
const net = require('node:net');

const RETRY_DELAYS = [60, 300, 1800, 7200, 43200];
const MAX_RESPONSE_BYTES = 4096;

function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19));
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    return normalized === '::' || normalized === '::1'
      || normalized.startsWith('fc') || normalized.startsWith('fd')
      || normalized.startsWith('fe8') || normalized.startsWith('fe9')
      || normalized.startsWith('fea') || normalized.startsWith('feb')
      || normalized.startsWith('ff')
      || normalized.startsWith('2001:db8:')
      || normalized.startsWith('::ffff:');
  }
  return true;
}

async function resolveWebhookUrl(value) {
  const url = validateWebhookUrl(value);
  const addresses = net.isIP(url.hostname)
    ? [{ address: url.hostname, family: net.isIP(url.hostname) }]
    : await dns.lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error('Webhook URLs must resolve only to public IP addresses.');
  }
  return { url, address: addresses[0] };
}

function validateWebhookUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Provide a valid webhook URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) {
    throw new Error('Webhook URLs must use HTTPS and cannot include credentials.');
  }
  return url;
}

function encryptionKey() {
  const key = Buffer.from(process.env.WEBHOOK_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) throw new Error('WEBHOOK_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  return key;
}

function encryptSecret(secret) {
  const key = encryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

function decryptSecret(ciphertext) {
  const [iv, tag, encrypted] = String(ciphertext).split('.').map((part) => Buffer.from(part, 'base64url'));
  if (!iv || !tag || !encrypted || iv.length !== 12 || tag.length !== 16) {
    throw new Error('Stored webhook secret is invalid.');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

async function sendWebhook(url, payload, headers) {
  const { url: parsed, address } = await resolveWebhookUrl(url);
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > 65536) throw new Error('Webhook payload exceeds 64 KB.');
  return new Promise((resolve, reject) => {
    let responseBody = '';
    const request = https.request(parsed, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 10000,
      agent: false,
      lookup(hostname, options, callback) {
        callback(null, address.address, address.family);
      },
    }, (response) => {
      response.setEncoding('utf8');
      response.on('error', reject);
      response.on('data', (chunk) => {
        responseBody += chunk;
        if (Buffer.byteLength(responseBody) > MAX_RESPONSE_BYTES) {
          response.destroy(new Error('Webhook response exceeded 4 KB.'));
        }
      });
      response.on('end', () => resolve({
        status: response.statusCode || 0,
        body: responseBody.slice(0, MAX_RESPONSE_BYTES),
      }));
    });
    request.on('timeout', () => request.destroy(new Error('Webhook request timed out after 10 seconds.')));
    request.on('error', reject);
    request.end(body);
  });
}

function signedHeaders(secret, event, deliveryId) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify(event);
  const signature = crypto.createHmac('sha256', secret)
    .update(`${timestamp}.${body}`)
    .digest('hex');
  return {
    'X-Cortex-Timestamp': timestamp,
    'X-Cortex-Signature': `sha256=${signature}`,
    'X-Cortex-Event': event.type,
    'X-Cortex-Delivery': String(deliveryId),
  };
}

async function processNextWebhook(pool, { sender = sendWebhook } = {}) {
  const client = await pool.connect();
  let delivery;
  try {
    await client.query('BEGIN');
    const claimed = await client.query(
      `SELECT delivery.id,delivery.endpoint_id,delivery.event_id,delivery.attempts,
              endpoint.url,endpoint.secret_ciphertext,endpoint.active,
              event.workspace_id,event.event_type,event.aggregate_type,
              event.aggregate_id,event.payload,event.sequence_number,event.occurred_at
       FROM webhook_deliveries delivery
       JOIN webhook_endpoints endpoint ON endpoint.id=delivery.endpoint_id
       JOIN domain_events event ON event.id=delivery.event_id
       WHERE delivery.state='queued' AND delivery.next_attempt_at<=now()
         AND endpoint.active
       ORDER BY delivery.next_attempt_at,delivery.id
       FOR UPDATE OF delivery SKIP LOCKED
       LIMIT 1`,
    );
    if (!claimed.rowCount) {
      await client.query('COMMIT');
      return false;
    }
    delivery = claimed.rows[0];
    delivery.attempts += 1;
    await client.query(
      `UPDATE webhook_deliveries
       SET state='sending',attempts=$2 WHERE id=$1`,
      [delivery.id, delivery.attempts],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  const event = {
    id: delivery.event_id,
    sequence: Number(delivery.sequence_number),
    type: delivery.event_type,
    occurredAt: delivery.occurred_at,
    workspaceId: delivery.workspace_id,
    aggregate: { type: delivery.aggregate_type, id: delivery.aggregate_id },
    payload: delivery.payload,
  };
  const started = Date.now();
  let response = null;
  let failure = null;
  try {
    const secret = decryptSecret(delivery.secret_ciphertext);
    response = await sender(
      delivery.url,
      event,
      signedHeaders(secret, event, delivery.id),
    );
    if (response.status < 200 || response.status >= 300) {
      failure = `Webhook endpoint returned HTTP ${response.status}.`;
    }
  } catch (error) {
    failure = error.message || 'Webhook delivery failed.';
  }
  const responseMs = Date.now() - started;
  const poolClient = await pool.connect();
  try {
    await poolClient.query('BEGIN');
    await poolClient.query(
      `INSERT INTO webhook_delivery_attempts
         (delivery_id,attempt_number,request_body,response_status,response_body,response_ms,error)
       VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7)`,
      [
        delivery.id,
        delivery.attempts,
        JSON.stringify(event),
        response?.status || null,
        response?.body?.slice(0, MAX_RESPONSE_BYTES) || null,
        responseMs,
        failure,
      ],
    );
    if (!failure) {
      await poolClient.query(
        `UPDATE webhook_deliveries
         SET state='delivered',response_status=$2,response_body=$3,response_ms=$4,
             last_error=NULL,delivered_at=now()
         WHERE id=$1`,
        [delivery.id, response.status, response.body?.slice(0, MAX_RESPONSE_BYTES) || '', responseMs],
      );
    } else if (delivery.attempts > RETRY_DELAYS.length) {
      await poolClient.query(
        `UPDATE webhook_deliveries
         SET state='failed',last_error=$2,response_status=$3,
             response_body=$4,response_ms=$5
         WHERE id=$1`,
        [delivery.id, failure, response?.status || null, response?.body?.slice(0, MAX_RESPONSE_BYTES) || null, responseMs],
      );
      await poolClient.query(
        'UPDATE webhook_endpoints SET active=false,paused_at=now(),updated_at=now() WHERE id=$1',
        [delivery.endpoint_id],
      );
    } else {
      await poolClient.query(
        `UPDATE webhook_deliveries
         SET state='queued',next_attempt_at=now()+($2::integer * interval '1 second'),
             last_error=$3,response_status=$4,response_body=$5,response_ms=$6
         WHERE id=$1`,
        [
          delivery.id,
          RETRY_DELAYS[delivery.attempts - 1],
          failure,
          response?.status || null,
          response?.body?.slice(0, MAX_RESPONSE_BYTES) || null,
          responseMs,
        ],
      );
    }
    await poolClient.query('COMMIT');
  } catch (error) {
    await poolClient.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    poolClient.release();
  }
  return true;
}

module.exports = {
  RETRY_DELAYS,
  encryptSecret,
  hashSecret: (secret) => crypto.createHash('sha256').update(secret).digest('hex'),
  isPrivateAddress,
  decryptSecret,
  processNextWebhook,
  resolveWebhookUrl,
  sendWebhook,
  validateWebhookUrl,
};
