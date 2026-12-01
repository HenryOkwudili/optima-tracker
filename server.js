'use strict';
/*
 * Optima close-out tracker server.
 * Serves the static page and a small JSON API backed by Postgres.
 * The API is public; anyone who can reach it can edit tracker data.
 */
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { Pool } = require('pg');

const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = process.env.DATABASE_URL;

/* ---------- validation ---------- */
const STATUS = ['todo', 'doing', 'done', 'merged', 'closed'];
const PRIORITY = ['high', 'med', 'low'];
const str = (max) => (v) => typeof v === 'string' && v.length <= max;
const ms = (v) => Number.isFinite(v) && v >= 0;
const msOrNull = (v) => v === null || ms(v);
const SCHEMA = {
  tasks: {
    n: (v) => Number.isInteger(v) && v >= 0 && v < 1e6,
    title: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 300,
    ws: str(60), owner: str(80), watcher: str(80),
    priority: (v) => PRIORITY.includes(v),
    status: (v) => STATUS.includes(v),
    day: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v),
    due: (v) => typeof v === 'string' && /^(\d{2}:\d{2})?$/.test(v),
    note: str(5000),
    createdAt: ms, doneAt: msOrNull, escalatedAt: msOrNull, updatedAt: msOrNull,
    escalatedTo: (v) => v === null || str(80)(v),
    taskType: (v) => ['task','bug','story','epic'].includes(v),
    parentTaskId: (v) => v === null || str(100)(v),
  },
  subtasks: {
    parent: str(100),
    title: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 300,
    done: (v) => typeof v === 'boolean',
    owner: str(80),
    createdAt: ms,
  },
};
const OPTION_TYPES = {
  workstreams: { field: 'ws', maxLength: 60, label: 'workstream' },
  owners: { field: 'owner', maxLength: 80, label: 'team owner' },
};
const PLACEHOLDER_TASK_IDS = [
  't-print-paper-feedback',
  't-dams-feedback',
  't-opex-feedback',
  't-e2e-testing',
];
const REQUIRED = {
  tasks: ['title', 'day', 'status', 'priority'],
  subtasks: ['parent', 'title'],
};
function clean(coll, data, creating) {
  const sch = SCHEMA[coll];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'Body must be an object.' };
  const out = {};
  for (const k of Object.keys(data)) {
    if (!sch[k]) return { error: 'Unknown field: ' + k };
    if (!sch[k](data[k])) return { error: 'Invalid value for ' + k };
    out[k] = data[k];
  }
  if (creating) for (const k of REQUIRED[coll]) if (!(k in out)) return { error: 'Missing field: ' + k };
  return { data: out };
}

const PASSWORD_MIN_LENGTH = 12;
const COMMON_PASSWORDS = new Set([
  'password1234', 'qwertyuiop123', 'letmein12345', 'welcome12345', 'adminpassword',
]);

function parseCookies(req) {
  const result = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) result[key] = decodeURIComponent(value);
  }
  return result;
}

function setSessionCookie(res, token, expiresAt) {
  const parts = [
    `session=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    `Expires=${expiresAt.toUTCString()}`,
    'Path=/',
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.append('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/');
}

async function emitDomainEvent(client, { workspaceId = null, eventType, aggregateType, aggregateId, payload = {}, destination = null, uniqueKey = null }) {
  const event = await client.query(
    `INSERT INTO domain_events (workspace_id,event_type,aggregate_type,aggregate_id,payload)
     VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING id`,
    [workspaceId, eventType, aggregateType, String(aggregateId), JSON.stringify(payload)],
  );
  if (destination) {
    await client.query(
      `INSERT INTO domain_outbox (event_id,destination,payload,unique_key)
       VALUES ($1,$2,$3::jsonb,$4)`,
      [event.rows[0].id, destination, JSON.stringify(payload), uniqueKey],
    );
  }
  return event.rows[0];
}

async function claimNextJob(client, workerId) {
  const claimed = await client.query(
    `WITH next_job AS (
       SELECT id FROM jobs
       WHERE state='queued' AND run_at<=now()
       ORDER BY run_at,id
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     UPDATE jobs j
     SET state='running',locked_at=now(),locked_by=$1
     FROM next_job
     WHERE j.id=next_job.id
     RETURNING j.*`,
    [workerId],
  );
  return claimed.rows[0] || null;
}

async function recordAuditEvent(client, { workspaceId = null, actorId = null, actorName, action, targetType, targetId = null, detail = {} }) {
  await client.query(
    `INSERT INTO audit_log
       (workspace_id,actor_id,actor_name,action,target_type,target_id,detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [workspaceId, actorId, actorName, action, targetType, targetId, JSON.stringify(detail)],
  );
}

function hashSecret(secret) {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  const [algorithm, salt, expected] = String(stored || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  const actualBuffer = Buffer.from(actual, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

function validatePassword(password, email) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return 'Use at least 12 characters.';
  }
  const normalized = password.toLowerCase();
  const emailName = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/gi, '');
  if (COMMON_PASSWORDS.has(normalized)) return 'Choose a less common password.';
  if (/(.)\1{3}/.test(normalized)) return 'Do not repeat the same character.';
  const sequences = ['0123456789', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  if (sequences.some((sequence) => normalized.includes(sequence))) {
    return 'Do not use a simple sequence.';
  }
  if (emailName.length >= 3 && normalized.includes(emailName)) {
    return 'Do not include your email name.';
  }
  return null;
}

/* ---------- database ---------- */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS docs (
  coll text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (coll, id)
);
CREATE TABLE IF NOT EXISTS meta (k text PRIMARY KEY, v bigint NOT NULL);
INSERT INTO meta (k, v) VALUES ('rev', 1) ON CONFLICT (k) DO NOTHING;
CREATE TABLE IF NOT EXISTS audit (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  who text NOT NULL,
  action text NOT NULL,
  coll text NOT NULL,
  doc text NOT NULL,
  detail jsonb
);
CREATE TABLE IF NOT EXISTS app_settings (
  name text PRIMARY KEY,
  value jsonb NOT NULL
);
INSERT INTO app_settings (name, value) VALUES
  ('workstreams', '[]'::jsonb),
  ('owners', '[]'::jsonb)
ON CONFLICT (name) DO NOTHING;`;

function makePool() {
  let host = '';
  try { host = new URL(DATABASE_URL).hostname; } catch (e) { /* leave empty */ }
  // Render's internal hostname has no dots and needs no TLS; the external one does.
  const plain = process.env.PGSSL === 'off' || host === 'localhost' || host === '127.0.0.1' || !host.includes('.');
  return new Pool({ connectionString: DATABASE_URL, max: 8, ssl: plain ? false : { rejectUnauthorized: false } });
}

async function migrate(pool) {
  await pool.query(SCHEMA_SQL);
  const migrationDir = path.join(__dirname, 'migrations');
  if (!fs.existsSync(migrationDir)) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const names = fs.readdirSync(migrationDir)
      .filter((name) => /^\d+.*\.sql$/.test(name))
      .sort();
    for (const name of names) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name]);
      if (applied.rowCount) continue;
      const sql = fs.readFileSync(path.join(migrationDir, name), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function removePlaceholderTasks(pool) {
  const { rows } = await pool.query(
    "SELECT id FROM docs WHERE coll='tasks' AND id = ANY($1::text[])",
    [PLACEHOLDER_TASK_IDS],
  );
  if (!rows.length) return 0;

  const { result } = await write(pool, async (c) => {
    const { rows: deleted } = await c.query(
      "DELETE FROM docs WHERE coll='tasks' AND id = ANY($1::text[]) RETURNING id",
      [PLACEHOLDER_TASK_IDS],
    );
    if (!deleted.length) return 0;
    await c.query(
      "DELETE FROM docs WHERE coll='subtasks' AND data->>'parent' = ANY($1::text[])",
      [deleted.map((row) => row.id)],
    );
    for (const row of deleted) {
      await c.query(
        'INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)',
        ['Anonymous', 'delete', 'tasks', row.id, { reason: 'Remove placeholder task' }],
      );
    }
    return deleted.length;
  });
  return result;
}

// Runs fn(client) inside a transaction holding the single revision row lock, so writes are serial.
async function write(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query("UPDATE meta SET v = v + 1 WHERE k='rev' RETURNING v");
    const result = await fn(c);
    await c.query('COMMIT');
    return { result, rev: Number(rows[0].v) };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}

/* ---------- app ---------- */
function createApp(pool) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  const signInAttempts = new Map();
  const registrationAttempts = new Map();

  function clientAddress(req) {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return forwarded || req.ip || 'unknown';
  }

  function rateLimited(map, key, limit, windowMs) {
    const now = Date.now();
    const recent = (map.get(key) || []).filter((at) => now - at < windowMs);
    recent.push(now);
    map.set(key, recent);
    return recent.length > limit;
  }

  async function loadSession(req) {
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    if (bearer) {
      req.apiToken = bearer[1];
      req.user = null;
      req.authMethod = 'token';
      return;
    }
    const cookie = parseCookies(req).session;
    if (!cookie) return;
    try {
      const { rows } = await pool.query(`
        SELECT s.id, s.expires_at, s.last_seen_at, u.id AS user_id, u.email, u.display_name
        FROM sessions s
        JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > now()
      `, [hashSecret(cookie)]);
      if (!rows.length) return;
      req.user = { id: rows[0].user_id, email: rows[0].email, displayName: rows[0].display_name };
      req.sessionId = rows[0].id;
      req.authMethod = 'cookie';
    } catch (error) {
      // Before first migration, legacy unauthenticated operation remains available.
    }
  }

  app.use(async (req, res, next) => {
    await loadSession(req);
    next();
  });

  const cookieWriteAllowed = (req, res, next) => {
    if (req.authMethod === 'token') return next();
    if (req.authMethod !== 'cookie') return next();
    const origin = req.get('origin');
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      if (!req.headers['content-type'] || !/^application\/json(?:;|$)/i.test(req.headers['content-type'])) {
        return res.status(415).json({ error: 'JSON required.' });
      }
      if (origin) {
        const host = req.get('host');
        let originHost = '';
        try { originHost = new URL(origin).host; } catch (_) { return res.status(403).json({ error: 'Request origin is not allowed.' }); }
        if (originHost !== host) return res.status(403).json({ error: 'Request origin is not allowed.' });
      }
    }
    next();
  };
  app.use(cookieWriteAllowed);

  app.get('/api/auth/status', async (req, res) => {
    try {
      const { rows } = await pool.query('SELECT count(*)::int AS count FROM users');
      res.json({ setupRequired: rows[0].count === 0 });
    } catch (error) {
      res.status(503).json({ error: 'Authentication is not ready.' });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    const address = clientAddress(req);
    if (rateLimited(registrationAttempts, address, 20, 60 * 60 * 1000)) {
      res.set('Retry-After', '3600');
      return res.status(429).json({ error: 'Too many sign-up attempts.' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const workspaceName = typeof req.body?.workspaceName === 'string' ? req.body.workspaceName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!displayName || displayName.length > 80) return res.status(400).json({ error: 'Enter a display name of 1-80 characters.' });
    if (!workspaceName || workspaceName.length > 80) return res.status(400).json({ error: 'Enter a workspace name of 1-80 characters.' });
    const passwordError = validatePassword(password, email);
    if (passwordError) return res.status(400).json({ error: passwordError });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query('SELECT 1 FROM users LIMIT 1');
      if (existing.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Initial setup is already complete.' });
      }
      const userResult = await client.query(
        'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id,email,display_name',
        [email, displayName, hashPassword(password)],
      );
      const workspaceResult = await client.query(
        'INSERT INTO workspaces (name,timezone) VALUES ($1,$2) RETURNING id,name,timezone',
        [workspaceName, 'Africa/Lagos'],
      );
      const user = userResult.rows[0];
      const workspace = workspaceResult.rows[0];
      await client.query(
        'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
        [workspace.id, user.id, 'owner'],
      );
      await client.query(
        'INSERT INTO notification_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
        [user.id],
      );
      const token = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await client.query(
        'INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
        [user.id, hashSecret(token), expiresAt],
      );
      await client.query('COMMIT');
      setSessionCookie(res, token, expiresAt);
      return res.status(201).json({
        user: { id: user.id, email: user.email, displayName: user.display_name },
        workspace: { id: workspace.id, name: workspace.name, timezone: workspace.timezone, role: 'owner' },
      });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.code === '23505') return res.status(409).json({ error: 'That account already exists.' });
      console.error(error);
      return res.status(500).json({ error: 'Could not complete setup.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const address = clientAddress(req);
    if (rateLimited(signInAttempts, address, 10, 15 * 60 * 1000)) {
      res.set('Retry-After', '900');
      return res.status(429).json({ error: 'Too many sign-in attempts.' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = await pool.query(
      'SELECT id,email,display_name,password_hash FROM users WHERE email=$1',
      [email],
    );
    const user = result.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
      [user.id, hashSecret(token), expiresAt],
    );
    setSessionCookie(res, token, expiresAt);
    return res.json({ user: { id: user.id, email: user.email, displayName: user.display_name } });
  });

  app.post('/api/auth/password-reset/request', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const generic = { ok: true, message: 'If an account exists, reset instructions have been sent.' };
    if (!email) return res.json(generic);
    try {
      const found = await pool.query('SELECT id,email FROM users WHERE email=$1', [email]);
      if (found.rowCount) {
        const token = crypto.randomBytes(32).toString('base64url');
        await pool.query(
          `INSERT INTO password_resets (user_id,token_hash,expires_at)
           VALUES ($1,$2,now()+interval '1 hour')`,
          [found.rows[0].id, hashSecret(token)],
        );
        await pool.query(
          `INSERT INTO audit_log (actor_id,actor_name,action,target_type,target_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [found.rows[0].id, found.rows[0].email, 'request_password_reset', 'user', found.rows[0].id],
        );
      }
    } catch (error) {
      console.error(error);
    }
    return res.json(generic);
  });

  app.post('/api/auth/password-reset/submit', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!token) return res.status(400).json({ error: 'The reset link is invalid.' });
    const reset = await pool.query(
      `SELECT pr.id,pr.user_id,u.email
       FROM password_resets pr
       JOIN users u ON u.id=pr.user_id
       WHERE pr.token_hash=$1 AND pr.used_at IS NULL AND pr.expires_at > now()`,
      [hashSecret(token)],
    );
    if (!reset.rowCount) return res.status(400).json({ error: 'The reset link is invalid or has expired.' });
    const passwordError = validatePassword(password, reset.rows[0].email);
    if (passwordError) return res.status(400).json({ error: passwordError });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE password_resets SET used_at=now() WHERE id=$1 AND used_at IS NULL', [reset.rows[0].id]);
      await client.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2', [
        hashPassword(password),
        reset.rows[0].user_id,
      ]);
      await client.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [reset.rows[0].user_id],
      );
      await client.query('COMMIT');
      clearSessionCookie(res);
      return res.json({ ok: true });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(error);
      return res.status(500).json({ error: 'Could not reset the password.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    if (req.sessionId) {
      await pool.query('UPDATE sessions SET revoked_at=now() WHERE id=$1', [req.sessionId]);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    res.json({ user: req.user });
  });

  app.put('/api/tasks/:taskId/assignees', requireUser, async (req, res) => {
    const taskId = req.params.taskId;
    const workspaceId = typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : '';
    const assigneeIds = Array.isArray(req.body?.assigneeIds) ? req.body.assigneeIds : null;
    if (!workspaceId || !assigneeIds) return res.status(400).json({ error: 'workspaceId and assigneeIds are required.' });
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That task was not found.' });
    const uniqueIds = [...new Set(assigneeIds)];
    if (uniqueIds.length > 50) return res.status(400).json({ error: 'A task can have at most 50 assignees.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const userId of uniqueIds) {
        if (typeof userId !== 'string') throw new Error('Assignee ids must be strings.');
        const member = await client.query(
          'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
          [workspaceId, userId],
        );
        if (!member.rowCount) throw Object.assign(new Error('Assignee must be a workspace member.'), { status: 400 });
      }
      await client.query(
        'DELETE FROM task_assignees WHERE task_id=$1',
        [taskId],
      );
      for (const userId of uniqueIds) {
        await client.query(
          'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
          [taskId, userId, workspaceId],
        );
      }
      await client.query('COMMIT');
      res.json({ assigneeIds: uniqueIds });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not update assignees.' });
    } finally {
      client.release();
    }
  });

  app.get('/api/notifications/preferences', requireUser, async (req, res) => {
    const { rows } = await pool.query(
      'SELECT email_enabled,digest_minutes FROM notification_preferences WHERE user_id=$1',
      [req.user.id],
    );
    if (!rows.length) {
      await pool.query(
        'INSERT INTO notification_preferences (user_id) VALUES ($1)',
        [req.user.id],
      );
      return res.json({ emailEnabled: true, digestMinutes: 2 });
    }
    res.json({
      emailEnabled: rows[0].email_enabled,
      digestMinutes: rows[0].digest_minutes,
    });
  });

  app.patch('/api/notifications/preferences', requireUser, async (req, res) => {
    const emailEnabled = req.body?.emailEnabled;
    const digestMinutes = req.body?.digestMinutes;
    if (typeof emailEnabled !== 'boolean') return res.status(400).json({ error: 'emailEnabled must be a boolean.' });
    if (!Number.isInteger(digestMinutes) || digestMinutes < 2) {
      return res.status(400).json({ error: 'digestMinutes must be at least 2.' });
    }
    const updated = await pool.query(
      `INSERT INTO notification_preferences (user_id,email_enabled,digest_minutes,updated_at)
       VALUES ($1,$2,$3,now())
       ON CONFLICT (user_id) DO UPDATE SET
         email_enabled=EXCLUDED.email_enabled,
         digest_minutes=EXCLUDED.digest_minutes,
         updated_at=now()
       RETURNING email_enabled,digest_minutes`,
      [req.user.id, emailEnabled, digestMinutes],
    );
    res.json({
      emailEnabled: updated.rows[0].email_enabled,
      digestMinutes: updated.rows[0].digest_minutes,
    });
  });

  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    next();
  }

  async function requireAppUser(req, res, next) {
    if (req.user) return next();
    try {
      const { rows } = await pool.query('SELECT count(*)::int AS count FROM users');
      if (rows[0].count > 0) return res.status(401).json({ error: 'Sign in to continue.' });
      return next();
    } catch (error) {
      return next();
    }
  }

  async function workspaceMembership(pool, workspaceId, userId) {
    const { rows } = await pool.query(
      'SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
      [workspaceId, userId],
    );
    return rows[0] || null;
  }

  function requireWorkspaceRole(...roles) {
    return async (req, res, next) => {
      if (!req.user) return res.status(404).json({ error: 'That workspace was not found.' });
      const workspaceId = req.params.workspaceId || req.params.id;
      if (!workspaceId) return res.status(404).json({ error: 'That workspace was not found.' });
      try {
        const membership = await workspaceMembership(pool, workspaceId, req.user.id);
        if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
        if (!roles.includes(membership.role)) {
          return res.status(403).json({ error: 'You do not have permission to do that.' });
        }
        req.workspaceRole = membership.role;
        next();
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Could not verify workspace access.' });
      }
    };
  }

  app.get('/api/workspaces', requireUser, async (req, res) => {
    const { rows } = await pool.query(`
      SELECT w.id,w.name,w.timezone,wm.role
      FROM workspaces w
      JOIN workspace_members wm ON wm.workspace_id=w.id
      WHERE wm.user_id=$1 AND w.deleted_at IS NULL
      ORDER BY w.created_at,w.id
    `, [req.user.id]);
    res.json({
      workspaces: rows.map((row) => ({
        id: row.id,
        name: row.name,
        timezone: row.timezone,
        role: row.role,
      })),
    });
  });

  app.post('/api/workspaces', requireUser, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 80) return res.status(400).json({ error: 'Enter a workspace name of 1-80 characters.' });
    const memberships = await pool.query(
      `SELECT role FROM workspace_members wm
       JOIN workspaces w ON w.id=wm.workspace_id
       WHERE wm.user_id=$1 AND w.deleted_at IS NULL`,
      [req.user.id],
    );
    if (!memberships.rows.some((row) => row.role === 'admin' || row.role === 'owner')) {
      return res.status(403).json({ error: 'Only an Admin or Owner can create a workspace.' });
    }
    const timezone = typeof req.body?.timezone === 'string' && req.body.timezone === 'Africa/Lagos'
      ? 'Africa/Lagos'
      : 'Africa/Lagos';
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const created = await client.query(
        'INSERT INTO workspaces (name,timezone) VALUES ($1,$2) RETURNING id,name,timezone',
        [name, timezone],
      );
      await client.query(
        'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
        [created.rows[0].id, req.user.id, 'owner'],
      );
      await client.query('COMMIT');
      const workspace = created.rows[0];
      res.status(201).json({
        workspace: { id: workspace.id, name: workspace.name, timezone: workspace.timezone, role: 'owner' },
      });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(error);
      res.status(500).json({ error: 'Could not create the workspace.' });
    } finally {
      client.release();
    }
  });

  app.get('/api/workspaces/:workspaceId/members', requireUser, requireWorkspaceRole('viewer','member','admin','owner'), async (req, res) => {
    const { rows } = await pool.query(`
      SELECT u.id,u.email,u.display_name,wm.role
      FROM workspace_members wm
      JOIN users u ON u.id=wm.user_id
      WHERE wm.workspace_id=$1
      ORDER BY u.display_name,u.email
    `, [req.params.workspaceId]);
    res.json({ members: rows.map((row) => ({
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
    })) });
  });

  app.patch('/api/workspaces/:workspaceId/members/:memberId', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const workspaceId = req.params.workspaceId;
    const memberId = req.params.memberId;
    const role = req.body?.role;
    if (!['member','viewer','admin','owner'].includes(role)) {
      return res.status(400).json({ error: 'Choose a valid workspace role.' });
    }
    const target = await workspaceMembership(pool, workspaceId, memberId);
    if (!target) return res.status(404).json({ error: 'That member was not found.' });
    if (req.workspaceRole !== 'owner' && (target.role === 'owner' || role === 'owner')) {
      return res.status(403).json({ error: 'Only an Owner can change Owner roles.' });
    }
    const ownerCount = await pool.query(
      "SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id=$1 AND role='owner'",
      [workspaceId],
    );
    if (target.role === 'owner' && role !== 'owner' && ownerCount.rows[0].count <= 1) {
      return res.status(409).json({ error: 'A workspace must keep at least one Owner.' });
    }
    await pool.query(
      'UPDATE workspace_members SET role=$1 WHERE workspace_id=$2 AND user_id=$3',
      [role, workspaceId, memberId],
    );
    await pool.query(
      `INSERT INTO audit_log (workspace_id,actor_id,actor_name,action,target_type,target_id,detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [workspaceId, req.user.id, req.user.displayName, 'change_role', 'member', memberId,
        JSON.stringify({ role })],
    );
    res.json({ ok: true });
  });

  app.delete('/api/workspaces/:workspaceId/members/:memberId', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const workspaceId = req.params.workspaceId;
    const memberId = req.params.memberId;
    const target = await workspaceMembership(pool, workspaceId, memberId);
    if (!target) return res.status(404).json({ error: 'That member was not found.' });
    if (target.role === 'owner' && req.workspaceRole !== 'owner') {
      return res.status(403).json({ error: 'Only an Owner can remove an Owner.' });
    }
    const ownerCount = await pool.query(
      "SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id=$1 AND role='owner'",
      [workspaceId],
    );
    if (target.role === 'owner' && ownerCount.rows[0].count <= 1) {
      return res.status(409).json({ error: 'A workspace must keep at least one Owner.' });
    }
    await pool.query(
      'DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
      [workspaceId, memberId],
    );
    await pool.query(
      `INSERT INTO audit_log (workspace_id,actor_id,actor_name,action,target_type,target_id)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [workspaceId, req.user.id, req.user.displayName, 'remove_member', 'member', memberId],
    );
    res.json({ ok: true });
  });

  app.post('/api/workspaces/:workspaceId/leave', requireUser, async (req, res) => {
    const workspaceId = req.params.workspaceId;
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
    if (membership.role === 'owner') {
      const ownerCount = await pool.query(
        "SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id=$1 AND role='owner'",
        [workspaceId],
      );
      if (ownerCount.rows[0].count <= 1) {
        return res.status(409).json({ error: 'The last Owner cannot leave.' });
      }
    }
    await pool.query(
      'DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
      [workspaceId, req.user.id],
    );
    res.json({ ok: true });
  });

  app.patch('/api/workspaces/:workspaceId/settings', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const timezone = typeof req.body?.timezone === 'string' ? req.body.timezone : '';
    if (!timezone) return res.status(400).json({ error: 'Choose a workspace time zone.' });
    const updated = await pool.query(
      'UPDATE workspaces SET timezone=$1,updated_at=now() WHERE id=$2 AND deleted_at IS NULL RETURNING id,name,timezone',
      [timezone, req.params.workspaceId],
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'That workspace was not found.' });
    res.json({ workspace: updated.rows[0] });
  });

  app.delete('/api/workspaces/:id', requireUser, async (req, res) => {
    const workspaceId = req.params.id;
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership || !['admin','owner'].includes(membership.role)) {
      return res.status(404).json({ error: 'That workspace was not found.' });
    }
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const workspaceResult = await pool.query(
      'SELECT id,name,deleted_at FROM workspaces WHERE id=$1',
      [workspaceId],
    );
    const workspace = workspaceResult.rows[0];
    if (!workspace || workspace.deleted_at) return res.status(404).json({ error: 'That workspace was not found.' });
    if (name !== workspace.name) return res.status(400).json({ error: 'Type the exact workspace name to delete it.' });
    await pool.query(
      `UPDATE workspaces
       SET deleted_at=now(), purge_at=now()+interval '14 days', updated_at=now()
       WHERE id=$1`,
      [workspaceId],
    );
    await pool.query(
      `INSERT INTO audit_log (workspace_id,actor_id,actor_name,action,target_type,target_id,detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [workspaceId, req.user.id, req.user.displayName, 'delete', 'workspace', workspaceId,
        JSON.stringify({ name: workspace.name })],
    );
    return res.json({ ok: true, restoreBefore: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString() });
  });

  app.post('/api/workspaces/:id/restore', requireUser, async (req, res) => {
    const workspaceId = req.params.id;
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership || membership.role !== 'owner') {
      return res.status(404).json({ error: 'That workspace was not found.' });
    }
    const restored = await pool.query(
      `UPDATE workspaces
       SET deleted_at=NULL,purge_at=NULL,updated_at=now()
       WHERE id=$1 AND deleted_at IS NOT NULL AND purge_at > now()
       RETURNING id,name,timezone`,
      [workspaceId],
    );
    if (!restored.rowCount) return res.status(404).json({ error: 'That workspace cannot be restored.' });
    await pool.query(
      `INSERT INTO audit_log (workspace_id,actor_id,actor_name,action,target_type,target_id)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [workspaceId, req.user.id, req.user.displayName, 'restore', 'workspace', workspaceId],
    );
    return res.json({ workspace: restored.rows[0] });
  });

  app.get('/healthz', async (req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true }); }
    catch (e) { res.status(503).json({ ok: false }); }
  });

  const requireJson = (req, res, next) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '') && req.method !== 'DELETE') {
      return res.status(415).json({ error: 'JSON required.' });
    }
    next();
  };
  const collOk = (req, res, next) => {
    if (!SCHEMA[req.params.coll]) return res.status(404).json({ error: 'Unknown collection.' });
    next();
  };

  app.get('/api/sync', requireAppUser, async (req, res) => {
    try {
      const { rows: m } = await pool.query("SELECT v FROM meta WHERE k='rev'");
      const rev = Number(m[0].v);
      if (req.query.since !== undefined && Number(req.query.since) === rev) return res.json({ rev, unchanged: true });
      const [{ rows }, { rows: settings }, { rows: assignees }] = await Promise.all([
        pool.query('SELECT coll, id, data FROM docs WHERE deleted_at IS NULL ORDER BY created_at, id'),
        pool.query('SELECT name, value FROM app_settings'),
        pool.query('SELECT task_id,user_id FROM task_assignees'),
      ]);
      const out = { rev, tasks: [], subtasks: [], workstreams: [], owners: [], assignees: [] };
      for (const r of rows) if (out[r.coll]) out[r.coll].push({ id: r.id, data: r.data });
      out.assignees = assignees;
      for (const setting of settings) if (out[setting.name]) out[setting.name] = setting.value;
      res.json(out);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not load.' }); }
  });

  app.post('/api/options/:kind', requireAppUser, requireJson, async (req, res) => {
    const { kind } = req.params;
    const option = OPTION_TYPES[kind];
    if (!option) return res.status(404).json({ error: 'Unknown option list.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > option.maxLength) {
      return res.status(400).json({ error: `Enter a name of 1-${option.maxLength} characters.` });
    }

    try {
      const { rev } = await write(pool, async (c) => {
        const { rows } = await c.query('SELECT value FROM app_settings WHERE name=$1 FOR UPDATE', [kind]);
        const values = rows[0]?.value;
        if (!Array.isArray(values)) throw new Error('Option list is not configured.');
        if (values.some((value) => value.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          const error = new Error(`That ${option.label} already exists.`);
          error.status = 409;
          throw error;
        }
        await c.query('UPDATE app_settings SET value=$2 WHERE name=$1', [kind, JSON.stringify([...values, name])]);
        await c.query(
          'INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)',
          ['Anonymous', 'create', 'settings', kind, { name }],
        );
      });
      res.status(201).json({ ok: true, rev });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      console.error(e);
      res.status(500).json({ error: `Could not add ${option.label}.` });
    }
  });

  app.delete('/api/options/:kind/:name', requireAppUser, async (req, res) => {
    const { kind } = req.params;
    const option = OPTION_TYPES[kind];
    if (!option) return res.status(404).json({ error: 'Unknown option list.' });
    const name = req.params.name.trim();
    if (!name) return res.status(400).json({ error: 'Option name is required.' });

    try {
      const { rev } = await write(pool, async (c) => {
        const { rows } = await c.query('SELECT value FROM app_settings WHERE name=$1 FOR UPDATE', [kind]);
        const values = rows[0]?.value;
        if (!Array.isArray(values)) throw new Error('Option list is not configured.');
        const existing = values.find((value) => value.toLocaleLowerCase() === name.toLocaleLowerCase());
        if (!existing) {
          const error = new Error(`That ${option.label} was not found.`);
          error.status = 404;
          throw error;
        }
        const assigned = await c.query(
          `SELECT id FROM docs WHERE coll='tasks' AND deleted_at IS NULL AND lower(data->>'${option.field}')=lower($1) LIMIT 1`,
          [existing],
        );
        if (assigned.rowCount) {
          const error = new Error(`Reassign tasks before removing this ${option.label}.`);
          error.status = 409;
          throw error;
        }
        await c.query('UPDATE app_settings SET value=$2 WHERE name=$1', [
          kind,
          JSON.stringify(values.filter((value) => value !== existing)),
        ]);
        await c.query(
          'INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)',
          ['Anonymous', 'delete', 'settings', kind, { name: existing }],
        );
      });
      res.json({ ok: true, rev });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      console.error(e);
      res.status(500).json({ error: `Could not remove ${option.label}.` });
    }
  });

  app.post('/api/:coll', requireAppUser, collOk, requireJson, async (req, res) => {
    const { coll } = req.params;
    const v = clean(coll, req.body && req.body.data, true);
    if (v.error) return res.status(400).json({ error: v.error });
    const id = crypto.randomBytes(9).toString('base64url');
    try {
      const { result, rev } = await write(pool, async (c) => {
        const data = v.data;
        if (coll === 'tasks') {
          // The server numbers tasks so two people adding at once never share an ID.
          const { rows } = await c.query("SELECT COALESCE(MAX((data->>'n')::int),0)+1 AS n FROM docs WHERE coll='tasks'");
          data.n = rows[0].n;
        }
        data.createdAt = data.createdAt || Date.now();
        await c.query('INSERT INTO docs (coll, id, data) VALUES ($1,$2,$3)', [coll, id, data]);
        await c.query('INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)', ['Anonymous', 'create', coll, id, data]);
        return data;
      });
      res.status(201).json({ id, rev, n: result.n });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not save.' }); }
  });

  app.patch('/api/:coll/:id', requireAppUser, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    const v = clean(coll, req.body && req.body.data, false);
    if (v.error) return res.status(400).json({ error: v.error });
    if ('n' in v.data) delete v.data.n; // numbers are assigned once, by the server
    if (!Object.keys(v.data).length) return res.status(400).json({ error: 'Nothing to change.' });
    if (coll === 'tasks' && Object.hasOwn(v.data, 'parentTaskId')) {
      const parentId = v.data.parentTaskId;
      if (parentId === id) return res.status(400).json({ error: 'A task cannot be its own parent.' });
      if (parentId) {
        const visited = new Set([id]);
        let cursor = parentId;
        let depth = 1;
        while (cursor) {
          if (visited.has(cursor)) return res.status(400).json({ error: 'A task hierarchy cannot contain a cycle.' });
          visited.add(cursor);
          depth += 1;
          if (depth > 5) return res.status(400).json({ error: 'A task hierarchy can have at most 5 levels.' });
          const result = await pool.query(
            `SELECT data->>'parentTaskId' AS parent_id FROM docs
             WHERE coll='tasks' AND id=$1 AND deleted_at IS NULL`,
            [cursor],
          );
          if (!result.rowCount) return res.status(404).json({ error: 'That parent task was not found.' });
          cursor = result.rows[0].parent_id || null;
        }
      }
    }
    try {
      const out = await write(pool, async (c) => {
        const r = await c.query("UPDATE docs SET data = data || $3::jsonb, updated_at = now() WHERE coll=$1 AND id=$2 RETURNING id", [coll, id, JSON.stringify(v.data)]);
        if (!r.rowCount) return null;
        await c.query('INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)', ['Anonymous', 'update', coll, id, v.data]);
        return true;
      });
      if (!out.result) return res.status(404).json({ error: 'That item no longer exists.' });
      res.json({ ok: true, rev: out.rev });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not save.' }); }
  });

  app.delete('/api/:coll/:id', requireAppUser, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const out = await write(pool, async (c) => {
        let gone = 0;
        if (coll === 'tasks') {
          const subtasks = await c.query(
            `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=NULL
             WHERE coll='subtasks' AND data->>'parent'= $1 AND deleted_at IS NULL`,
            [id],
          );
          gone += subtasks.rowCount;
        }
        const r = await c.query(
          `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=NULL
           WHERE coll=$1 AND id=$2 AND deleted_at IS NULL`,
          [coll, id],
        );
        gone += r.rowCount;
        if (r.rowCount) await c.query('INSERT INTO audit (who, action, coll, doc) VALUES ($1,$2,$3,$4)', ['Anonymous', 'delete', coll, id]);
        return r.rowCount;
      });
      res.json({ ok: true, existed: !!out.result, rev: out.rev });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not delete.' }); }
  });

  app.post('/api/:coll/:id/restore', collOk, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const out = await write(pool, async (c) => {
        const restored = await c.query(
          `UPDATE docs SET deleted_at=NULL,purge_at=NULL,deleted_by=NULL
           WHERE coll=$1 AND id=$2 AND deleted_at IS NOT NULL
             AND purge_at > now()
           RETURNING id`,
          [coll, id],
        );
        if (coll === 'tasks' && restored.rowCount) {
          await c.query(
            `UPDATE docs SET deleted_at=NULL,purge_at=NULL,deleted_by=NULL
             WHERE coll='subtasks' AND data->>'parent'= $1 AND deleted_at IS NOT NULL
               AND purge_at > now()`,
            [id],
          );
        }
        if (!restored.rowCount) return null;
        await c.query(
          'INSERT INTO audit (who, action, coll, doc) VALUES ($1,$2,$3,$4)',
          ['Anonymous', 'restore', coll, id],
        );
        return true;
      });
      if (!out.result) return res.status(404).json({ error: 'That item cannot be restored.' });
      res.json({ ok: true, rev: out.rev });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not restore.' });
    }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, 'dist'), {
    setHeaders: (res, p) => {
      if (p.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      else if (/\.(woff2|js)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=604800');
    },
  }));
  return app;
}

/* ---------- boot ---------- */
async function main() {
  if (!DATABASE_URL) { console.error('DATABASE_URL is not set.'); process.exit(1); }
  const pool = makePool();
  pool.on('error', (e) => console.error('pg pool error', e.message));
  await migrate(pool);
  const removed = await removePlaceholderTasks(pool);
  if (removed) console.log(`Removed ${removed} placeholder tasks.`);
  createApp(pool).listen(PORT, '0.0.0.0', () => console.log(`Optima tracker listening on ${PORT}.`));
}

module.exports = {
  createApp,
  migrate,
  removePlaceholderTasks,
  emitDomainEvent,
  claimNextJob,
  recordAuditEvent,
};
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
