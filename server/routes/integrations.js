'use strict';

const crypto = require('node:crypto');
const { write } = require('../db/write');
const { recordAuditEvent, emitDomainEvent } = require('../services/foundation');
const {
  encryptSecret,
  hashSecret,
  isPrivateAddress,
  validateWebhookUrl,
} = require('../services/webhooks');
const net = require('node:net');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_SCOPES = new Set(['read', 'write', 'admin']);
const WEBHOOK_EVENTS = new Set([
  'task.created', 'task.updated', 'task.deleted',
  'comment.created', 'comment.updated', 'comment.deleted',
  'sprint.started', 'sprint.completed',
  'project.created', 'project.archived',
  'workspace.member_added', 'workspace.member_removed', 'workspace.member_role_changed',
  'webhook.test',
]);

function publicToken(row) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    role: row.role,
    scopes: row.scopes,
    projectIds: row.project_ids,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    lastUsedAddress: row.last_used_address,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

function registerRoute(app, method, path, ...handlers) {
  const wrapped = handlers.map((handler) => {
    if (handler.constructor.name !== 'AsyncFunction') return handler;
    return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
  });
  app[method](path, ...wrapped);
}

module.exports = function registerIntegrationRoutes(
  app,
  { pool, requireUser, workspaceMembership },
) {
  registerRoute(app, 'get', '/api/workspaces/:workspaceId/api-tokens', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
    const { rows } = await pool.query(
      `SELECT id,name,kind,role,scopes,project_ids,created_at,last_used_at,
              last_used_address,expires_at,revoked_at
       FROM api_tokens WHERE workspace_id=$1
         AND (user_id=$2 OR $3 IN ('admin','owner'))
       ORDER BY created_at DESC,id`,
      [req.params.workspaceId, req.user.id, membership.role],
    );
    res.json({ tokens: rows.map(publicToken) });
  });

  registerRoute(app, 'post', '/api/workspaces/:workspaceId/api-tokens', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
    const {
      name,
      kind = 'personal',
      role = null,
      scopes = ['read'],
      projectIds = [],
      expiresAt = null,
    } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 100) {
      return res.status(400).json({ error: 'Token name must contain 1 to 100 characters.', field: 'name' });
    }
    if (!['personal', 'service'].includes(kind)) {
      return res.status(400).json({ error: 'Token kind must be personal or service.', field: 'kind' });
    }
    if (!Array.isArray(scopes) || scopes.length < 1
      || new Set(scopes).size !== scopes.length
      || scopes.some((scope) => !TOKEN_SCOPES.has(scope))) {
      return res.status(400).json({ error: 'Choose one or more valid token scopes.', field: 'scopes' });
    }
    if (!Array.isArray(projectIds) || projectIds.length > 100
      || projectIds.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
      return res.status(400).json({ error: 'Project scope must contain valid project IDs.', field: 'projectIds' });
    }
    if (kind === 'service'
      && (!['admin', 'owner'].includes(membership.role) || !['viewer', 'member', 'admin'].includes(role))) {
      return res.status(403).json({ error: 'Only workspace Admins and Owners can create a service token with a limited role.' });
    }
    if (kind === 'personal' && role !== null) {
      return res.status(400).json({ error: 'Personal tokens inherit the creator’s workspace role.', field: 'role' });
    }
    if (expiresAt !== null && (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))
      || Date.parse(expiresAt) <= Date.now())) {
      return res.status(400).json({ error: 'Token expiry must be a future date.', field: 'expiresAt' });
    }
    if (projectIds.length) {
      const projects = await pool.query(
        'SELECT id FROM projects WHERE workspace_id=$1 AND id=ANY($2::uuid[])',
        [req.params.workspaceId, projectIds],
      );
      if (projects.rowCount !== projectIds.length) {
        return res.status(404).json({ error: 'One or more scoped projects were not found.' });
      }
    }

    const tokenId = crypto.randomUUID();
    const token = `ctx_${crypto.randomBytes(32).toString('base64url')}`;
    try {
      const { result } = await write(pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO api_tokens
             (id,workspace_id,user_id,name,kind,role,scopes,project_ids,token_hash,expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           RETURNING id,name,kind,role,scopes,project_ids,created_at,last_used_at,
                     last_used_address,expires_at,revoked_at`,
          [
            tokenId, req.params.workspaceId, req.user.id, name.trim(), kind, role,
            scopes, projectIds, hashSecret(token), expiresAt,
          ],
        );
        await recordAuditEvent(client, {
          workspaceId: req.params.workspaceId,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'create_api_token',
          targetType: 'api_token',
          targetId: tokenId,
          detail: { name: name.trim(), kind, role, scopes, projectIds },
        });
        await emitDomainEvent(client, {
          workspaceId: req.params.workspaceId,
          eventType: 'api_token.created',
          aggregateType: 'api_token',
          aggregateId: tokenId,
          payload: { kind, name: name.trim() },
        });
        return inserted.rows[0];
      });
      res.status(201).json({ token, apiToken: publicToken(result) });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not create the API token.' });
    }
  });

  registerRoute(app, 'delete', '/api/workspaces/:workspaceId/api-tokens/:tokenId', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That API token was not found.' });
    const revoked = await write(pool, async (client) => {
      const result = await client.query(
        `UPDATE api_tokens SET revoked_at=now()
         WHERE id=$1 AND workspace_id=$2 AND revoked_at IS NULL
           AND (user_id=$3 OR $4 IN ('admin','owner'))
         RETURNING id`,
        [req.params.tokenId, req.params.workspaceId, req.user.id, membership.role],
      );
      if (!result.rowCount) return null;
      await recordAuditEvent(client, {
        workspaceId: req.params.workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'revoke_api_token',
        targetType: 'api_token',
        targetId: result.rows[0].id,
      });
      await emitDomainEvent(client, {
        workspaceId: req.params.workspaceId,
        eventType: 'api_token.revoked',
        aggregateType: 'api_token',
        aggregateId: result.rows[0].id,
        payload: {},
      });
      return result.rows[0];
    });
    if (!revoked) return res.status(404).json({ error: 'That API token was not found.' });
    res.json({ ok: true });
  });

  registerRoute(app, 'get', '/api/workspaces/:workspaceId/webhooks', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
    const { rows } = await pool.query(
      `SELECT id,name,url,events,active,paused_at,created_at,updated_at
       FROM webhook_endpoints WHERE workspace_id=$1
       ORDER BY created_at DESC,id`,
      [req.params.workspaceId],
    );
    res.json({ endpoints: rows });
  });

  registerRoute(app, 'post', '/api/workspaces/:workspaceId/webhooks', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
    if (!['admin', 'owner'].includes(membership.role)) {
      return res.status(403).json({ error: 'Only workspace Admins and Owners can manage webhooks.' });
    }
    const { name, url: inputUrl, events } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 100) {
      return res.status(400).json({ error: 'Webhook name must contain 1 to 100 characters.', field: 'name' });
    }
    let url;
    try {
      const validatedUrl = validateWebhookUrl(inputUrl);
      if (net.isIP(validatedUrl.hostname) && isPrivateAddress(validatedUrl.hostname)) {
        return res.status(400).json({ error: 'Webhook URLs must resolve only to public IP addresses.', field: 'url' });
      }
      url = validatedUrl.toString();
    } catch (error) {
      return res.status(400).json({ error: error.message, field: 'url' });
    }
    if (!Array.isArray(events) || !events.length || events.some((event) => !WEBHOOK_EVENTS.has(event))) {
      return res.status(400).json({ error: 'Choose one or more supported webhook events.', field: 'events' });
    }
    let secret;
    let secretCiphertext;
    try {
      secret = crypto.randomBytes(32).toString('base64url');
      secretCiphertext = encryptSecret(secret);
    } catch (error) {
      return res.status(503).json({ error: error.message });
    }
    const endpointId = crypto.randomUUID();
    try {
      const { result } = await write(pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO webhook_endpoints
             (id,workspace_id,created_by,name,url,secret_hash,secret_ciphertext,events)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           RETURNING id,name,url,events,active,paused_at,created_at,updated_at`,
          [
            endpointId, req.params.workspaceId, req.user.id, name.trim(), url,
            hashSecret(secret), secretCiphertext, [...new Set(events)],
          ],
        );
        await recordAuditEvent(client, {
          workspaceId: req.params.workspaceId,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'create_webhook',
          targetType: 'webhook',
          targetId: endpointId,
          detail: { name: name.trim(), url, events },
        });
        await emitDomainEvent(client, {
          workspaceId: req.params.workspaceId,
          eventType: 'webhook.created',
          aggregateType: 'webhook',
          aggregateId: endpointId,
          payload: { name: name.trim() },
        });
        return inserted.rows[0];
      });
      res.status(201).json({ endpoint: result, secret });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not create the webhook endpoint.' });
    }
  });

  registerRoute(app, 'patch', '/api/workspaces/:workspaceId/webhooks/:endpointId', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    if (!['admin', 'owner'].includes(membership.role)) {
      return res.status(403).json({ error: 'Only workspace Admins and Owners can manage webhooks.' });
    }
    const { name, url: inputUrl, events, active } = req.body || {};
    let url;
    if (inputUrl !== undefined) {
      try {
        const validatedUrl = validateWebhookUrl(inputUrl);
        if (net.isIP(validatedUrl.hostname) && isPrivateAddress(validatedUrl.hostname)) {
          return res.status(400).json({ error: 'Webhook URLs must resolve only to public IP addresses.', field: 'url' });
        }
        url = validatedUrl.toString();
      } catch (error) {
        return res.status(400).json({ error: error.message, field: 'url' });
      }
    }
    if (events !== undefined && (!Array.isArray(events) || !events.length
      || events.some((event) => !WEBHOOK_EVENTS.has(event)))) {
      return res.status(400).json({ error: 'Choose one or more supported webhook events.', field: 'events' });
    }
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 100)) {
      return res.status(400).json({ error: 'Webhook name must contain 1 to 100 characters.', field: 'name' });
    }
    if (active !== undefined && typeof active !== 'boolean') {
      return res.status(400).json({ error: 'Active must be a boolean.', field: 'active' });
    }
    const updated = await pool.query(
      `UPDATE webhook_endpoints
       SET name=COALESCE($3,name),url=COALESCE($4,url),events=COALESCE($5,events),
           active=COALESCE($6,active),
           paused_at=CASE WHEN $6 IS TRUE THEN NULL ELSE paused_at END,updated_at=now()
       WHERE id=$1 AND workspace_id=$2
       RETURNING id,name,url,events,active,paused_at,created_at,updated_at`,
      [
        req.params.endpointId, req.params.workspaceId,
        name === undefined ? null : name.trim(), url || null,
        events === undefined ? null : [...new Set(events)], active === undefined ? null : active,
      ],
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    res.json({ endpoint: updated.rows[0] });
  });

  registerRoute(app, 'delete', '/api/workspaces/:workspaceId/webhooks/:endpointId', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    if (!['admin', 'owner'].includes(membership.role)) {
      return res.status(403).json({ error: 'Only workspace Admins and Owners can manage webhooks.' });
    }
    const removed = await pool.query(
      'DELETE FROM webhook_endpoints WHERE id=$1 AND workspace_id=$2 RETURNING id',
      [req.params.endpointId, req.params.workspaceId],
    );
    if (!removed.rowCount) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    res.json({ ok: true });
  });

  registerRoute(app, 'get', '/api/workspaces/:workspaceId/webhooks/:endpointId/deliveries', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    const endpoint = await pool.query(
      'SELECT 1 FROM webhook_endpoints WHERE id=$1 AND workspace_id=$2',
      [req.params.endpointId, req.params.workspaceId],
    );
    if (!endpoint.rowCount) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    const { rows } = await pool.query(
      `SELECT attempt.id,attempt.delivery_id,attempt.attempt_number,attempt.request_body,
              attempt.response_status,attempt.response_body,attempt.response_ms,
              attempt.error,attempt.created_at,delivery.state
       FROM webhook_delivery_attempts attempt
       JOIN webhook_deliveries delivery ON delivery.id=attempt.delivery_id
       WHERE delivery.endpoint_id=$1
       ORDER BY attempt.created_at DESC,attempt.id DESC LIMIT 100`,
      [req.params.endpointId],
    );
    res.json({ deliveries: rows });
  });

  registerRoute(app, 'post', '/api/workspaces/:workspaceId/webhooks/:endpointId/deliveries/:deliveryId/resend', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That delivery was not found.' });
    if (!['admin', 'owner'].includes(membership.role)) {
      return res.status(403).json({ error: 'Only workspace Admins and Owners can resend webhooks.' });
    }
    const resent = await pool.query(
      `UPDATE webhook_deliveries delivery
       SET state='queued',attempts=0,next_attempt_at=now(),last_error=NULL
       FROM webhook_endpoints endpoint
       WHERE delivery.id=$1 AND delivery.endpoint_id=$2
         AND endpoint.id=delivery.endpoint_id AND endpoint.workspace_id=$3
         AND delivery.state IN ('failed','delivered')
       RETURNING delivery.id`,
      [req.params.deliveryId, req.params.endpointId, req.params.workspaceId],
    );
    if (!resent.rowCount) return res.status(404).json({ error: 'That delivery was not found.' });
    await pool.query(
      'UPDATE webhook_endpoints SET active=true,paused_at=NULL,updated_at=now() WHERE id=$1',
      [req.params.endpointId],
    );
    res.status(202).json({ queued: true, deliveryId: resent.rows[0].id });
  });

  registerRoute(app, 'post', '/api/workspaces/:workspaceId/webhooks/:endpointId/test', requireUser, async (req, res) => {
    const membership = await workspaceMembership(pool, req.params.workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That webhook endpoint was not found.' });
    if (!['admin', 'owner'].includes(membership.role)) {
      return res.status(403).json({ error: 'Only workspace Admins and Owners can test webhooks.' });
    }
    const endpoint = await pool.query(
      'SELECT id FROM webhook_endpoints WHERE id=$1 AND workspace_id=$2 AND active',
      [req.params.endpointId, req.params.workspaceId],
    );
    if (!endpoint.rowCount) return res.status(404).json({ error: 'That active webhook endpoint was not found.' });
    const { result } = await write(pool, async (client) => {
      const event = await emitDomainEvent(client, {
        workspaceId: req.params.workspaceId,
        eventType: 'webhook.test',
        aggregateType: 'webhook',
        aggregateId: req.params.endpointId,
        payload: { endpointId: req.params.endpointId, initiatedBy: req.user.id },
      });
      await client.query(
        `INSERT INTO webhook_deliveries (endpoint_id,event_id)
         VALUES ($1,$2) ON CONFLICT (endpoint_id,event_id) DO NOTHING`,
        [req.params.endpointId, event.id],
      );
      return event;
    });
    res.status(202).json({ queued: true, eventId: result.id });
  });
};
