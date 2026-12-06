'use strict';
// Runs against a real Postgres. Set TEST_DATABASE_URL, e.g. postgres://postgres@localhost:5432/optima_test
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { createEmailService } = require('../server/services/email');
const { hashPassword } = require('../server/services/security');
const { decryptSecret, processNextWebhook } = require('../server/services/webhooks');
const { localDate } = require('../server/domain/dates');
const {
  createApp,
  migrate,
  removePlaceholderTasks,
  purgeExpiredTrash,
  purgeExpiredWorkspaces,
  emitDomainEvent,
  claimNextJob,
  processNextAutomation,
  purgeOldAutomationRuns,
  recordAuditEvent,
} = require('../server');

const URL_ = process.env.TEST_DATABASE_URL;
if (!URL_) { console.log('TEST_DATABASE_URL not set, skipping.'); process.exit(0); }

let server, base, pool;
let initialSetup, ownerCookie, legacyWorkspaceId, legacyProjectId;
const sentResetEmails = [];

async function api(method, path, { body, headers = {}, anonymous = false } = {}) {
  const bodylessWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  const requestBody = body === undefined && bodylessWrite ? {} : body;
  const requestHeaders = {
    ...(!anonymous && ownerCookie ? { Cookie: ownerCookie, 'X-Workspace-Id': legacyWorkspaceId } : {}),
    ...headers,
  };
  if (requestBody !== undefined) requestHeaders['Content-Type'] = 'application/json';
  const r = await fetch(base + path, {
    method,
    headers: requestHeaders,
    body: requestBody === undefined ? undefined : JSON.stringify(requestBody),
  });
  let json = null; try { json = await r.json(); } catch (e) { /* no body */ }
  return { status: r.status, json, headers: r.headers };
}
async function uploadAttachment(path, file, { cookie, workspaceId }) {
  const formData = new FormData();
  formData.append('file', new Blob([file.contents], { type: file.type || 'application/octet-stream' }), file.name);
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'X-Workspace-Id': workspaceId,
      Origin: new URL(base).origin,
    },
    body: formData,
  });
  let json = null;
  try { json = await response.json(); } catch { /* no JSON response */ }
  return { status: response.status, json };
}
async function uploadCsv(path, contents, {
  cookie, bearerToken, workspaceId, origin, mapping, filename = 'tasks.csv', idempotencyKey, contentHash,
}) {
  const formData = new FormData();
  formData.append('file', new Blob([contents], { type: 'text/csv' }), filename);
  if (mapping) formData.append('mapping', JSON.stringify(mapping));
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
      ...(workspaceId ? { 'X-Workspace-Id': workspaceId } : {}),
      ...(origin ? { Origin: origin } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      ...(contentHash ? { 'X-Content-SHA256': contentHash } : {}),
    },
    body: formData,
  });
  let json = null;
  try { json = await response.json(); } catch { /* no JSON response */ }
  return { status: response.status, json };
}
const task = (over = {}) => ({ title: 'T', ws: 'OPEX', owner: 'A', watcher: '', priority: 'med', status: 'todo', day: '2026-11-05', due: '', note: '', createdAt: 1, doneAt: null, ...over });

async function createSessionCookie(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await pool.query(
    'INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval \'1 hour\')',
    [userId, tokenHash],
  );
  return `session=${token}`;
}

async function createProjectFixture(name = 'Project module') {
  const owner = (await pool.query("SELECT id FROM users WHERE email='owner@example.com'")).rows[0];
  const ownerCookie = await createSessionCookie(owner.id);
  const origin = new URL(base).origin;
  const workspace = await api('POST', '/api/workspaces', {
    body: { name: `${name} workspace` },
    headers: { Cookie: ownerCookie, Origin: origin },
  });
  assert.equal(workspace.status, 201);
  const key = `P${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const project = await api('POST', `/api/workspaces/${workspace.json.workspace.id}/projects`, {
    body: { name, key, colour: '#4A7A0A', description: `${name} description`, leadId: owner.id },
    headers: { Cookie: ownerCookie, Origin: origin },
  });
  assert.equal(project.status, 201);
  return {
    ownerId: owner.id,
    ownerCookie,
    origin,
    workspaceId: workspace.json.workspace.id,
    project: project.json.project,
  };
}

async function createProjectInWorkspace(fixture, name) {
  const key = `R${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const response = await api('POST', `/api/workspaces/${fixture.workspaceId}/projects`, {
    body: { name, key, colour: '#4A7A0A', description: '', leadId: fixture.ownerId },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(response.status, 201);
  return response.json.project;
}

async function createProjectTask(fixture, project, title, data = task({ title })) {
  const response = await api('POST', `/api/workspaces/${fixture.workspaceId}/projects/${project.id}/tasks`, {
    body: { data: { ...data, title } },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(response.status, 201);
  return { ...response.json.task, id: response.json.id };
}

async function addWorkspaceRole(workspaceId, role, prefix) {
  const suffix = crypto.randomBytes(4).toString('hex');
  const inserted = await pool.query(
    'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
    [`${prefix}-${role}-${suffix}@example.test`, role, 'scrypt$unused$unused'],
  );
  await pool.query(
    'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
    [workspaceId, inserted.rows[0].id, role],
  );
  return { id: inserted.rows[0].id, cookie: await createSessionCookie(inserted.rows[0].id) };
}

test.before(async () => {
  pool = new Pool({ connectionString: URL_ });
  await pool.query(`
    DROP TABLE IF EXISTS
      automation_runs, automation_rules, webhook_delivery_attempts, webhook_deliveries, webhook_endpoints,
      api_idempotency_keys, api_token_rate_limits, api_tokens,
      domain_event_sequences, project_import_runs, audit_log, jobs, domain_outbox,
      domain_events, notification_preferences,
      task_notifications, workspace_dashboards, task_attachments, task_relations, sprint_task_assignments, project_sprints,
      project_field_views, task_custom_field_values, project_custom_fields,
      task_watchers, task_comments, task_history, task_assignees,
      project_task_labels, project_labels, project_statuses, projects,
      invitations, password_resets, sessions, workspace_members, workspaces,
      users, schema_migrations, docs, meta, audit, app_settings
    CASCADE
  `);
  await migrate(pool);
  const app = createApp(pool, {
    emailService: {
      async sendPasswordReset(message) {
        sentResetEmails.push(message);
        return true;
      },
    },
  });
  await new Promise((res) => { server = app.listen(0, res); });
  base = 'http://127.0.0.1:' + server.address().port;
  const setup = await fetch(base + '/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner@example.com',
      displayName: 'Owner',
      workspaceName: 'Close-out',
      password: 'N!ghtly-River-824!',
    }),
  });
  initialSetup = {
    status: setup.status,
    cookie: setup.headers.get('set-cookie'),
    body: await setup.json(),
  };
  ownerCookie = initialSetup.cookie.split(';')[0];
  legacyWorkspaceId = initialSetup.body.workspace.id;
  legacyProjectId = (await pool.query(
    'SELECT id FROM projects WHERE workspace_id=$1 AND is_legacy_default',
    [legacyWorkspaceId],
  )).rows[0].id;
});
test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (pool) await pool.end();
});

test('tracker data and writes require sign-in and a workspace', async () => {
  assert.equal((await api('GET', '/healthz')).status, 200);
  assert.equal((await api('GET', '/api/sync', { anonymous: true })).status, 401);
  assert.equal((await api('POST', '/api/tasks', { body: { data: task() }, anonymous: true })).status, 401);
  assert.equal((await api('POST', '/api/login', { body: {} })).status, 404);
});

test('a new tracker starts with empty workstreams, owners, and tasks', async () => {
  const { json } = await api('GET', '/api/sync');
  assert.deepEqual(json.workstreams, []);
  assert.deepEqual(json.owners, []);
  assert.deepEqual(json.tasks, []);
});

test('placeholder cleanup removes only shipped demo tasks and their subtasks', async () => {
  await pool.query(
    `INSERT INTO docs (coll,id,data,workspace_id,project_id)
     VALUES ('tasks',$1,$2,$7,$8),('tasks',$3,$4,$7,$8),('subtasks',$5,$6,$7,$8)`,
    [
      't-print-paper-feedback', task({ title: 'Placeholder' }),
      'real-task', task({ title: 'Keep this task' }),
      'placeholder-subtask', { parent: 't-print-paper-feedback', title: 'Placeholder subtask', done: false },
      legacyWorkspaceId, legacyProjectId,
    ],
  );
  assert.equal(await removePlaceholderTasks(pool), 1);
  const { rows } = await pool.query("SELECT coll, id FROM docs ORDER BY id");
  assert.deepEqual(rows, [{ coll: 'tasks', id: 'real-task' }]);
  await pool.query("DELETE FROM docs WHERE id='real-task'");
});

test('workspace migration assigns unscoped legacy tasks and placeholders to the default project', async () => {
  const ids = ['legacy-import-task', 't-print-paper-feedback', 'legacy-import-subtask'];
  await pool.query('ALTER TABLE docs DISABLE TRIGGER docs_project_workspace_guard');
  await pool.query(
    'ALTER TABLE docs ALTER COLUMN workspace_id DROP NOT NULL, ALTER COLUMN project_id DROP NOT NULL',
  );
  try {
    await pool.query(
      `INSERT INTO docs (coll,id,data,workspace_id,project_id)
       VALUES ('tasks',$1,$2,NULL,NULL),('tasks',$3,$4,NULL,NULL),('subtasks',$5,$6,NULL,NULL)`,
      [
        ids[0], task({ title: 'Imported legacy task' }),
        ids[1], task({ title: 'Imported placeholder' }),
        ids[2], { parent: ids[0], title: 'Imported subtask', done: false },
      ],
    );
    const migration = fs.readFileSync(
      path.join(__dirname, '../migrations/006_workspace_project_scope.sql'),
      'utf8',
    );
    await pool.query(migration);

    const { rows } = await pool.query(
      `SELECT coll,id,workspace_id,project_id,project_number,project_status_id,data->>'parent' AS parent
       FROM docs WHERE id=ANY($1::text[]) ORDER BY id`,
      [ids],
    );
    assert.equal(rows.length, 3);
    assert.ok(rows.every((row) => row.workspace_id === legacyWorkspaceId));
    assert.ok(rows.every((row) => row.project_id === legacyProjectId));
    assert.ok(rows.filter((row) => row.coll === 'tasks').every((row) => row.project_number > 0 && row.project_status_id));
    assert.equal(rows.find((row) => row.coll === 'subtasks').parent, ids[0]);
    assert.equal(await removePlaceholderTasks(pool), 1);
    assert.equal((await pool.query('SELECT 1 FROM docs WHERE id=$1', [ids[1]])).rowCount, 0);

    await assert.rejects(
      pool.query(
        `INSERT INTO docs (coll,id,data,workspace_id,project_id)
         VALUES ('tasks','invalid-project-scope','{}'::jsonb,$1,$2)`,
        [legacyWorkspaceId, crypto.randomUUID()],
      ),
      (error) => error.code === '23503',
    );
  } finally {
    await pool.query('DELETE FROM docs WHERE id=ANY($1::text[])', [ids]);
    await pool.query('ALTER TABLE docs ENABLE TRIGGER docs_project_workspace_guard');
    await pool.query('ALTER TABLE docs ALTER COLUMN workspace_id SET NOT NULL, ALTER COLUMN project_id SET NOT NULL');
    await pool.query(
      `UPDATE projects SET next_task_number=COALESCE(
         (SELECT MAX(project_number)+1 FROM docs WHERE coll='tasks' AND project_id=$1::text),1
       ) WHERE id=$1`,
      [legacyProjectId],
    );
  }
});

test('sync returns data and answers unchanged for the same revision', async () => {
  const a = await api('GET', '/api/sync');
  assert.equal(a.json.tasks.length, 0);
  const b = await api('GET', '/api/sync?since=' + a.json.rev);
  assert.equal(b.json.unchanged, true);
});

test('create, patch, delete with server-assigned numbers', async () => {
  const c = await api('POST', '/api/tasks', { body: { data: task({ n: 999, title: 'First new' }) } });
  assert.equal(c.status, 201);
  assert.equal(c.json.n, 1, 'client number is ignored');
  const p = await api('PATCH', '/api/tasks/' + c.json.id, { body: { data: { status: 'doing', n: 77, escalatedAt: 5, escalatedTo: 'Anonymous' } } });
  assert.equal(p.status, 200);
  const s = await api('GET', '/api/sync');
  const row = s.json.tasks.find((t) => t.id === c.json.id).data;
  assert.equal(row.status, 'doing');
  assert.equal(row.n, 1);
  assert.equal(row.title, 'First new');
  assert.equal(row.escalatedTo, 'Anonymous');
  assert.equal((await api('PATCH', '/api/tasks/nope', { body: { data: { status: 'done' } } })).status, 404);
  const d = await api('DELETE', '/api/tasks/' + c.json.id);
  assert.equal(d.status, 200);
  assert.equal((await api('GET', '/api/sync')).json.tasks.length, 0);
});

test('workstreams and team owners can be managed and in-use options are protected', async () => {
  assert.equal((await api('POST', '/api/options/workstreams', { body: { name: 'Pilot' } })).status, 201);
  assert.equal((await api('POST', '/api/options/owners', { body: { name: 'Alex' } })).status, 201);
  assert.equal((await api('POST', '/api/options/workstreams', { body: { name: ' pilot ' } })).status, 409);

  const created = await api('POST', '/api/tasks', { body: { data: task({ ws: 'Pilot', owner: 'Alex' }) } });
  assert.equal(created.status, 201);
  assert.equal((await api('DELETE', '/api/options/workstreams/Pilot')).status, 409);
  assert.equal((await api('DELETE', '/api/options/owners/Alex')).status, 409);

  const sync = (await api('GET', '/api/sync')).json;
  assert.deepEqual(sync.workstreams, ['Pilot']);
  assert.deepEqual(sync.owners, ['Alex']);
  await api('DELETE', '/api/tasks/' + created.json.id);
  assert.equal((await api('DELETE', '/api/options/workstreams/Pilot')).status, 200);
  assert.equal((await api('DELETE', '/api/options/owners/Alex')).status, 200);
  const empty = (await api('GET', '/api/sync')).json;
  assert.deepEqual(empty.workstreams, []);
  assert.deepEqual(empty.owners, []);
});

test('twenty anonymous writers get twenty different task numbers', async () => {
  const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => api('POST', '/api/tasks', { body: { data: task({ title: 'Burst ' + i }) } })));
  assert.ok(rs.every((r) => r.status === 201));
  const ns = rs.map((r) => r.json.n).sort((a, b) => a - b);
  assert.equal(new Set(ns).size, 20);
  assert.equal(ns[19] - ns[0], 19);
});

test('capacity: 100 tasks and 300 subtasks load in one sync', async () => {
  const before = (await api('GET', '/api/sync')).json.tasks.length;
  for (let i = 0; i < Math.max(0, 100 - before); i++) await api('POST', '/api/tasks', { body: { data: task({ title: 'Cap ' + i }) } });
  const parent = (await api('GET', '/api/sync')).json.tasks[0].id;
  for (let start = 0; start < 300; start += 25) {
    await Promise.all(Array.from({ length: 25 }, (_, offset) => {
      const i = start + offset;
      return api('POST', '/api/subtasks', { body: { data: { parent, title: 'Sub ' + i, done: false, owner: '', createdAt: i } } });
    }));
  }
  const s = (await api('GET', '/api/sync')).json;
  assert.ok(s.tasks.length >= 100);
  assert.equal(s.subtasks.length, 300);
});

test('validation rejects bad input', async () => {
  const bad = async (data) => (await api('POST', '/api/tasks', { body: { data } })).status;
  assert.equal(await bad(task({ status: 'blocked' })), 400);
  assert.equal(await bad(task({ priority: 'critical' })), 400);
  assert.equal(await bad(task({ day: '5 Nov' })), 400);
  assert.equal(await bad(task({ due: '9am' })), 400);
  assert.equal(await bad(task({ due: '12:00', day: '' })), 400);
  assert.equal(await bad(task({ startDate: '2026-11-06', day: '2026-11-05' })), 400);
  assert.equal(await bad(task({ estimateMinutes: -1 })), 400);
  assert.equal(await bad(task({ storyPoints: -0.5 })), 400);
  assert.equal(await bad(task({ title: '   ' })), 400);
  assert.equal(await bad({ ...task(), extra: 1 }), 400);
  assert.equal(await bad({ title: 'x' }), 400);
  assert.equal((await api('POST', '/api/tasks', { body: { data: task({ priority: 'urgent' }) } })).status, 201);
  assert.equal((await api('POST', '/api/tasks', { body: { data: task({ priority: 'none' }) } })).status, 201);
  assert.equal((await api('POST', '/api/other', { body: { data: {} } })).status, 404);
  assert.equal((await api('POST', '/api/subtasks', { body: { data: { parent: 'x' } } })).status, 400);
});

test('task hierarchy rejects self-parent, cycles and levels deeper than five', async () => {
  const ids = [];
  for (let i = 0; i < 6; i++) {
    const created = await api('POST', '/api/tasks', { body: { data: task({ title: 'Hierarchy ' + i }) } });
    assert.equal(created.status, 201);
    ids.push(created.json.id);
  }
  assert.equal((await api('PATCH', '/api/tasks/' + ids[0], { body: { data: { parentTaskId: ids[0] } } })).status, 400);
  for (let i = 1; i < 5; i++) {
    assert.equal(
      (await api('PATCH', '/api/tasks/' + ids[i], { body: { data: { parentTaskId: ids[i - 1] } } })).status,
      200,
    );
  }
  assert.equal(
    (await api('PATCH', '/api/tasks/' + ids[5], { body: { data: { parentTaskId: ids[4] } } })).status,
    400,
    'a sixth level is rejected',
  );
  assert.equal(
    (await api('PATCH', '/api/tasks/' + ids[0], { body: { data: { parentTaskId: ids[1] } } })).status,
    400,
    'a cycle is rejected',
  );
});

test('deleting a task removes its subtasks', async () => {
  const t = (await api('POST', '/api/tasks', { body: { data: task({ title: 'With subs' }) } })).json.id;
  for (let i = 0; i < 3; i++) await api('POST', '/api/subtasks', { body: { data: { parent: t, title: 'S' + i, done: false, owner: '', createdAt: i } } });
  await api('DELETE', '/api/tasks/' + t);
  const s = (await api('GET', '/api/sync')).json;
  assert.equal(s.subtasks.filter((x) => x.data.parent === t).length, 0);
  assert.equal((await api('POST', '/api/tasks/' + t + '/restore')).status, 200);
  const restored = (await api('GET', '/api/sync')).json;
  assert.equal(restored.tasks.filter((x) => x.id === t).length, 1);
  assert.equal(restored.subtasks.filter((x) => x.data.parent === t).length, 3);
});

test('expired task trash is purged and can no longer be restored', async () => {
  const created = await api('POST', '/api/tasks', { body: { data: task({ title: 'Expired task' }) } });
  assert.equal(created.status, 201);
  const id = created.json.id;
  const subtask = await api('POST', '/api/subtasks', {
    body: { data: { parent: id, title: 'Expired subtask', done: false, owner: '', createdAt: 1 } },
  });
  assert.equal(subtask.status, 201);
  assert.equal((await api('DELETE', '/api/tasks/' + id)).status, 200);
  await pool.query(
    `UPDATE docs SET purge_at=now()-interval '1 second'
     WHERE (coll='tasks' AND id=$1) OR (coll='subtasks' AND data->>'parent'=$1)`,
    [id],
  );

  const revBeforePurge = Number((await pool.query("SELECT v FROM meta WHERE k='rev'")).rows[0].v);
  assert.equal(await purgeExpiredTrash(pool), 2);
  const revAfterPurge = Number((await pool.query("SELECT v FROM meta WHERE k='rev'")).rows[0].v);
  assert.equal(revAfterPurge, revBeforePurge + 1);
  assert.equal(await purgeExpiredTrash(pool), 0);
  assert.equal(Number((await pool.query("SELECT v FROM meta WHERE k='rev'")).rows[0].v), revAfterPurge);
  assert.equal((await api('POST', '/api/tasks/' + id + '/restore')).status, 404);
  const result = await pool.query(
    "SELECT 1 FROM docs WHERE id=$1 OR (coll='subtasks' AND data->>'parent'=$1)",
    [id],
  );
  assert.equal(result.rowCount, 0);
});

test('legacy writes record the authenticated actor in the audit table', async () => {
  const { rows } = await pool.query("SELECT who, action FROM audit WHERE action='create' ORDER BY id DESC LIMIT 1");
  assert.equal(rows[0].who, 'Owner');
  const n = await pool.query('SELECT count(*)::int AS c FROM audit');
  assert.ok(n.rows[0].c > 20);
});

test('foundation event outbox, job queue and append-only audit operate transactionally', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const event = await emitDomainEvent(client, {
      workspaceId: null,
      eventType: 'task.created',
      aggregateType: 'task',
      aggregateId: 'task-1',
      payload: { title: 'Test' },
      destination: 'test-worker',
      uniqueKey: 'task-1-created',
    });
    assert.ok(event.id);
    await client.query(
      `INSERT INTO jobs (job_type,payload,unique_key)
       VALUES ('test-job','{"value":1}'::jsonb,'test-job-1')`,
    );
    await recordAuditEvent(client, {
      actorName: 'Test',
      action: 'test',
      targetType: 'foundation',
      targetId: '1',
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  const outbox = await pool.query(
    "SELECT state FROM domain_outbox WHERE unique_key='task-1-created'",
  );
  assert.equal(outbox.rows.length, 1);
  const job = await claimNextJob(pool, 'qa-worker');
  assert.equal(job.job_type, 'test-job');
  await pool.query('UPDATE jobs SET state=$1 WHERE id=$2', ['queued', job.id]);
  await pool.query('DELETE FROM jobs WHERE id=$1', [job.id]);

  await assert.rejects(
    pool.query('UPDATE audit_log SET action=$1', ['changed']),
    /append-only/,
  );
});

test('first-account setup creates owner and workspace with a secure session', async () => {
  assert.equal(initialSetup.status, 201);
  assert.equal(initialSetup.body.user.email, 'owner@example.com');
  const cookie = initialSetup.cookie;
  assert.ok(cookie);
  assert.match(cookie, /^session=/);
  assert.match(cookie, /HttpOnly/);

  const me = await fetch(base + '/api/auth/me', { headers: { Cookie: cookie.split(';')[0] } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, 'owner@example.com');

  const anonymousSync = await fetch(base + '/api/sync');
  assert.equal(anonymousSync.status, 401);

  const workspaces = await fetch(base + '/api/workspaces', { headers: { Cookie: cookie.split(';')[0] } });
  assert.equal(workspaces.status, 200);
  assert.equal((await workspaces.json()).workspaces[0].role, 'owner');

  const create = await fetch(base + '/api/workspaces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0], Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ name: 'Second workspace' }),
  });
  assert.equal(create.status, 201);
  const secondSetup = await fetch(base + '/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'second-owner@example.com',
      displayName: 'Second Owner',
      workspaceName: 'Second workspace',
      password: 'S!cond-River-8242!',
    }),
  });
  assert.equal(secondSetup.status, 409);

  const foreignOriginSetup = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' },
    body: JSON.stringify({ email: 'owner@example.com', password: 'N!ghtly-River-824!' }),
  });
  assert.equal(foreignOriginSetup.status, 403);
  const foreignOriginWorkspace = await fetch(base + '/api/workspaces', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie.split(';')[0],
      Origin: 'https://untrusted.example',
    },
    body: JSON.stringify({ name: 'Rejected foreign-origin workspace' }),
  });
  assert.equal(foreignOriginWorkspace.status, 403);

  const logout = await fetch(base + '/api/auth/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0], Origin: 'http://127.0.0.1:' + server.address().port },
  });
  assert.equal(logout.status, 200);

  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ email: 'owner@example.com', password: 'N!ghtly-River-824!' }),
  });
  assert.equal(login.status, 200);
  const loginCookie = login.headers.get('set-cookie');
  assert.ok(loginCookie);
  const failedLogin = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ email: 'owner@example.com', password: 'wrong-password' }),
  });
  assert.equal(failedLogin.status, 401);
  const authEvents = await pool.query(
    `SELECT action,result,ip_address::text AS ip_address
     FROM audit_log
     WHERE workspace_id=$1 AND actor_id=$2
       AND action IN ('sign_in_success','sign_in_failure','sign_out')`,
    [legacyWorkspaceId, initialSetup.body.user.id],
  );
  assert.deepEqual(new Set(authEvents.rows.map((row) => row.action)), new Set([
    'sign_in_success', 'sign_in_failure', 'sign_out',
  ]));
  assert.ok(authEvents.rows.every((row) => row.ip_address && row.result === (row.action === 'sign_in_failure' ? 'failure' : 'success')));

  const preferences = await fetch(base + '/api/notifications/preferences', {
    headers: { Cookie: loginCookie.split(';')[0] },
  });
  assert.equal(preferences.status, 200);
  assert.deepEqual(await preferences.json(), { emailEnabled: true, digestMinutes: 2 });
  const updatePreferences = await fetch(base + '/api/notifications/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: loginCookie.split(';')[0], Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ emailEnabled: false, digestMinutes: 5 }),
  });
  assert.equal(updatePreferences.status, 200);

  const memberWorkspaces = await fetch(base + '/api/workspaces', { headers: { Cookie: loginCookie.split(';')[0] } });
  const workspaceId = (await memberWorkspaces.json()).workspaces[0].id;
  await pool.query(
    `INSERT INTO users (id,email,display_name,password_hash)
     VALUES (gen_random_uuid(),$1,$2,$3)`,
    ['member@example.com', 'Member', 'scrypt$unused$unused'],
  );
  const member = (await pool.query("SELECT id FROM users WHERE email=$1", ['member@example.com'])).rows[0];
  await pool.query(
    'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
    [workspaceId, member.id, 'member'],
  );
  const taskCreate = await fetch(base + '/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: loginCookie.split(';')[0], 'X-Workspace-Id': workspaceId, Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ data: { title: 'Multi owner', ws: 'Close-out', owner: '', watcher: '', priority: 'med', status: 'todo', day: '2026-12-01', due: '', note: '', createdAt: 1 } }),
  });
  assert.equal(taskCreate.status, 201);
  const taskCreated = await taskCreate.json();
  const assignees = await fetch(base + `/api/tasks/${taskCreated.id}/assignees`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: loginCookie.split(';')[0], Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ workspaceId, assigneeIds: [member.id] }),
  });
  const assigneeJson = await assignees.json();
  assert.equal(assignees.status, 200, JSON.stringify(assigneeJson));
  assert.deepEqual(assigneeJson.assigneeIds, [member.id]);
  const removeMember = await fetch(base + `/api/workspaces/${workspaceId}/members/${member.id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Cookie: loginCookie.split(';')[0], Origin: 'http://127.0.0.1:' + server.address().port },
  });
  assert.equal(removeMember.status, 200);

  const leave = await fetch(base + `/api/workspaces/${workspaceId}/leave`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: loginCookie.split(';')[0], Origin: 'http://127.0.0.1:' + server.address().port },
  });
  assert.equal(leave.status, 409);

  const resetToken = 'reset-test-token';
  const ownerId = (await pool.query("SELECT id FROM users WHERE email=$1", ['owner@example.com'])).rows[0].id;
  await pool.query(
    `INSERT INTO password_resets (user_id,token_hash,expires_at)
     VALUES ($1,digest($2,'sha256'),now()+interval '1 hour')`,
    [ownerId, resetToken],
  ).catch(async () => {
    await pool.query(
      'INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval \'1 hour\')',
      [ownerId, require('crypto').createHash('sha256').update(resetToken).digest('hex')],
    );
  });
  const reset = await fetch(base + '/api/auth/password-reset/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: resetToken, password: 'R!ver-Moon-9042!' }),
  });
  assert.equal(reset.status, 200);
  const reusedReset = await fetch(base + '/api/auth/password-reset/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: resetToken, password: 'A!nother-Password-9042!' }),
  });
  assert.equal(reusedReset.status, 400);
  const revokedBeforeReset = await fetch(base + '/api/auth/me', {
    headers: { Cookie: loginCookie.split(';')[0] },
  });
  assert.equal(revokedBeforeReset.status, 401);
  const refreshedLogin = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:' + server.address().port },
    body: JSON.stringify({ email: 'owner@example.com', password: 'R!ver-Moon-9042!' }),
  });
  assert.equal(refreshedLogin.status, 200);
  ownerCookie = refreshedLogin.headers.get('set-cookie').split(';')[0];

  const weak = await fetch(base + '/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'other@example.com',
      displayName: 'Other',
      workspaceName: 'Other',
      password: 'password',
    }),
  });
  assert.equal(weak.status, 400);
});

  test('password change renews active sessions and signs out other devices', async () => {
    const email = `account-security-${crypto.randomBytes(4).toString('hex')}@example.test`;
    const inserted = await pool.query(
      'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
      [email, 'Account Security', hashPassword('Current!Password-9082')],
    );
    const userId = inserted.rows[0].id;
    const currentCookie = await createSessionCookie(userId);
    const otherCookie = await createSessionCookie(userId);

    const currentResponse = await api('GET', '/api/auth/me', { headers: { Cookie: currentCookie } });
    assert.equal(currentResponse.status, 200);
    assert.match(currentResponse.headers.get('set-cookie') || '', /Expires=/);
    const renewed = await pool.query(
      "SELECT expires_at > now()+interval '29 days' AS renewed FROM sessions WHERE token_hash=$1",
      [crypto.createHash('sha256').update(currentCookie.slice('session='.length)).digest('hex')],
    );
    assert.equal(renewed.rows[0].renewed, true);

    const wrongPassword = await api('POST', '/api/auth/password/change', {
      body: { currentPassword: 'wrong-current-password', newPassword: 'Next!Password-9082' },
      headers: { Cookie: currentCookie, Origin: new URL(base).origin },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal((await api('GET', '/api/auth/me', { headers: { Cookie: otherCookie } })).status, 200);

    const changed = await api('POST', '/api/auth/password/change', {
      body: { currentPassword: 'Current!Password-9082', newPassword: 'Next!Password-9082' },
      headers: { Cookie: currentCookie, Origin: new URL(base).origin },
    });
    assert.equal(changed.status, 200);
    assert.equal((await api('GET', '/api/auth/me', { headers: { Cookie: currentCookie } })).status, 200);
    assert.equal((await api('GET', '/api/auth/me', { headers: { Cookie: otherCookie } })).status, 401);
    const audit = await pool.query(
      `SELECT action FROM audit_log
       WHERE actor_id=$1 AND workspace_id IS NULL
         AND action IN ('password_change','session_revoked')`,
      [userId],
    );
    assert.deepEqual(new Set(audit.rows.map((row) => row.action)), new Set(['password_change', 'session_revoked']));
  });

  test('login failures return identical errors with comparable verification time', async () => {
    const email = `timing-${crypto.randomBytes(4).toString('hex')}@example.test`;
    await pool.query(
      'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3)',
      [email, 'Timing Test', hashPassword('Known!Password-9082')],
    );
    const origin = new URL(base).origin;
    const durations = { known: [], unknown: [] };
    for (let attempt = 0; attempt < 4; attempt++) {
      for (const [kind, loginEmail] of [['known', email], ['unknown', `missing-${attempt}@example.test`]]) {
        const start = process.hrtime.bigint();
        const response = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: origin,
            'X-Forwarded-For': '198.51.100.41',
          },
          body: JSON.stringify({ email: loginEmail, password: 'Wrong!Password-9082' }),
        });
        durations[kind].push(Number(process.hrtime.bigint() - start) / 1e6);
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { error: 'Email or password is incorrect.' });
      }
    }
    const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const knownMedian = median(durations.known);
    const unknownMedian = median(durations.unknown);
    assert.ok(Math.max(knownMedian, unknownMedian) <= Math.min(knownMedian, unknownMedian) * 2 + 30);
  });

  test('sign-in, setup, and reset endpoints rate-limit by client address', async () => {
    const origin = new URL(base).origin;
    const address = '198.51.100.73';
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await api('POST', '/api/auth/password-reset/request', {
        body: { email: '' },
        headers: { 'X-Forwarded-For': address },
        anonymous: true,
      });
      assert.equal(response.status, 200);
    }
    const resetLimited = await api('POST', '/api/auth/password-reset/request', {
      body: { email: '' },
      headers: { 'X-Forwarded-For': address },
      anonymous: true,
    });
    assert.equal(resetLimited.status, 429);
    assert.equal(resetLimited.headers.get('retry-after'), '900');

    const setupAddress = '198.51.100.74';
    for (let attempt = 0; attempt < 20; attempt++) {
      const response = await api('POST', '/api/auth/setup', {
        body: {},
        headers: { 'X-Forwarded-For': setupAddress },
        anonymous: true,
      });
      assert.equal(response.status, 400);
    }
    const setupLimited = await api('POST', '/api/auth/setup', {
      body: {},
      headers: { 'X-Forwarded-For': setupAddress },
      anonymous: true,
    });
    assert.equal(setupLimited.status, 429);
    assert.equal(setupLimited.headers.get('retry-after'), '3600');

    const loginAddress = '198.51.100.75';
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await api('POST', '/api/auth/login', {
        body: { email: `missing-${attempt}@example.test`, password: 'Wrong!Password-9082' },
        headers: { 'X-Forwarded-For': loginAddress },
        anonymous: true,
      });
      assert.equal(response.status, 401);
    }
    const loginLimited = await api('POST', '/api/auth/login', {
      body: { email: 'missing@example.test', password: 'Wrong!Password-9082' },
      headers: { 'X-Forwarded-For': loginAddress },
      anonymous: true,
    });
    assert.equal(loginLimited.status, 429);
    assert.equal(loginLimited.headers.get('retry-after'), '900');
  });
test('password reset requests send tokenized mail when configured and preserve generic responses', async () => {
  const known = await api('POST', '/api/auth/password-reset/request', {
    body: { email: 'owner@example.com' },
    anonymous: true,
  });
  assert.deepEqual(known.json, {
    ok: true,
    message: 'If an account exists, reset instructions have been sent.',
  });
  assert.equal(sentResetEmails.length, 1);
  assert.equal(sentResetEmails[0].email, 'owner@example.com');
  const stored = await pool.query(
    'SELECT token_hash FROM password_resets WHERE user_id=(SELECT id FROM users WHERE email=$1) ORDER BY created_at DESC LIMIT 1',
    ['owner@example.com'],
  );
  assert.equal(stored.rows[0].token_hash, crypto.createHash('sha256').update(sentResetEmails[0].token).digest('hex'));

  const unknown = await api('POST', '/api/auth/password-reset/request', {
    body: { email: 'missing@example.com' },
    anonymous: true,
  });
  assert.deepEqual(unknown.json, known.json);
  assert.equal(sentResetEmails.length, 1);
});

test('SMTP email service builds reset links and remains usable without SMTP configuration', async () => {
  let transportOptions;
  const sentMessages = [];
  const service = createEmailService({
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_FROM: 'Cortex Tracker <tracker@example.test>',
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-pass',
    APP_URL: 'https://tracker.example.test',
  }, (options) => {
    transportOptions = options;
    return { sendMail: async (message) => sentMessages.push(message) };
  });
  assert.equal(service.configured, true);
  assert.equal(transportOptions.host, 'smtp.example.test');
  assert.equal(transportOptions.auth.user, 'smtp-user');
  assert.equal(await service.sendPasswordReset({ email: 'owner@example.test', token: 'safe-token' }), true);
  assert.equal(sentMessages[0].to, 'owner@example.test');
  assert.match(sentMessages[0].text, /https:\/\/tracker\.example\.test\/\?reset=safe-token/);
  assert.match(sentMessages[0].html, /href="https:\/\/tracker\.example\.test\/\?reset=safe-token"/);
  assert.equal(await service.sendWorkspaceInvitation({
    email: 'invitee@example.test',
    token: 'invite-token',
    workspaceName: 'Ops <Team>',
    role: 'member',
  }), true);
  assert.equal(sentMessages[1].to, 'invitee@example.test');
  assert.match(sentMessages[1].text, /https:\/\/tracker\.example\.test\/\?invite=invite-token/);
  assert.match(sentMessages[1].html, /Ops &lt;Team&gt;/);

  const unconfigured = createEmailService({}, () => {
    assert.fail('transport must not be constructed without configuration');
  });
  assert.equal(unconfigured.configured, false);
  assert.equal(await unconfigured.sendPasswordReset({ email: 'owner@example.test', token: 'safe-token' }), false);
  assert.equal(await unconfigured.sendWorkspaceInvitation({
    email: 'invitee@example.test',
    token: 'invite-token',
    workspaceName: 'Operations',
    role: 'member',
  }), false);
});

test('workspace APIs enforce implemented role access and emit transactional audit/outbox events', async () => {
  const owner = (await pool.query("SELECT id FROM users WHERE email='owner@example.com'")).rows[0];
  const ownerCookie = await createSessionCookie(owner.id);
  const origin = new URL(base).origin;
  const authHeaders = (cookie) => ({ Cookie: cookie, Origin: origin });
  const created = await api('POST', '/api/workspaces', {
    body: { name: 'Role matrix' },
    headers: authHeaders(ownerCookie),
  });
  assert.equal(created.status, 201);
  const workspaceId = created.json.workspace.id;

  const users = {};
  const cookies = { owner: ownerCookie };
  for (const role of ['admin', 'member', 'viewer']) {
    const inserted = await pool.query(
      'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
      [`${role}@matrix.example`, role, 'scrypt$unused$unused'],
    );
    users[role] = inserted.rows[0].id;
    await pool.query(
      'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
      [workspaceId, users[role], role],
    );
    cookies[role] = await createSessionCookie(users[role]);
  }

  for (const role of ['owner', 'admin', 'member', 'viewer']) {
    const headers = authHeaders(cookies[role]);
    assert.equal((await api('GET', `/api/workspaces/${workspaceId}/members`, { headers })).status, 200);
    const settings = await api('PATCH', `/api/workspaces/${workspaceId}/settings`, {
      body: { timezone: 'UTC' },
      headers,
    });
    assert.equal(settings.status, role === 'owner' || role === 'admin' ? 200 : 403);
    const newWorkspace = await api('POST', '/api/workspaces', {
      body: { name: `Created by ${role}` },
      headers,
    });
    assert.equal(newWorkspace.status, role === 'owner' || role === 'admin' ? 201 : 403);
    const deletion = await api('DELETE', `/api/workspaces/${workspaceId}`, {
      body: { name: 'not the workspace name' },
      headers,
    });
    assert.equal(deletion.status, role === 'owner' || role === 'admin' ? 400 : 404);
  }

  const outsider = await pool.query(
    'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
    ['outsider@matrix.example', 'Outsider', 'scrypt$unused$unused'],
  );
  const outsiderCookie = await createSessionCookie(outsider.rows[0].id);
  assert.equal((await api('GET', `/api/workspaces/${workspaceId}/members`, {
    headers: authHeaders(outsiderCookie),
  })).status, 404);

  for (const role of ['owner', 'admin', 'member', 'viewer']) {
    const response = await api('PATCH', `/api/workspaces/${workspaceId}/members/${users.member}`, {
      body: { role: 'member' },
      headers: authHeaders(cookies[role]),
    });
    assert.equal(response.status, role === 'owner' || role === 'admin' ? 200 : 403);
  }

  const audit = await pool.query(
    `SELECT action,target_type,target_id,detail
     FROM audit_log WHERE workspace_id=$1 AND action='change_role'`,
    [workspaceId],
  );
  assert.equal(audit.rowCount, 2);
  assert.ok(audit.rows.every((row) => row.target_type === 'member' && row.target_id === users.member));
  const outbox = await pool.query(
    `SELECT e.event_type,o.destination,o.payload
     FROM domain_outbox o JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.event_type='workspace.member_role_changed'`,
    [workspaceId],
  );
  assert.equal(outbox.rowCount, 2);
  assert.ok(outbox.rows.every((row) => row.destination === 'domain' && row.payload.role === 'member'));
});

test('workspace invitations are single-use, email-bound, and support new and existing accounts', async () => {
  const fixture = await createProjectFixture('Workspace invitations');
  const headers = { Cookie: fixture.ownerCookie, Origin: fixture.origin };
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'invite-permission');
  const forbidden = await api('POST', `/api/workspaces/${fixture.workspaceId}/invitations`, {
    body: { email: 'blocked@example.test', role: 'member' },
    headers: { Cookie: viewer.cookie, Origin: fixture.origin },
  });
  assert.equal(forbidden.status, 403);

  const invite = async (email, role = 'member') => api('POST', `/api/workspaces/${fixture.workspaceId}/invitations`, {
    body: { email, role },
    headers,
  });
  const created = await invite('new-invitee@example.test');
  assert.equal(created.status, 201);
  assert.equal(created.json.invitation.emailSent, false);
  assert.equal(created.json.invitation.role, 'member');
  const expiry = new Date(created.json.invitation.expiresAt).getTime();
  assert.ok(expiry > Date.now() + 13 * 24 * 60 * 60 * 1000);
  assert.ok(expiry <= Date.now() + 14 * 24 * 60 * 60 * 1000 + 5000);
  const token = new URL(created.json.invitation.invitationUrl).searchParams.get('invite');
  const preview = await api('GET', `/api/invitations/${token}`, { anonymous: true });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.invitation.email, 'new-invitee@example.test');
  assert.equal(preview.json.invitation.workspaceName, 'Workspace invitations workspace');

  const acceptedNew = await api('POST', `/api/invitations/${token}/accept`, {
    body: { displayName: 'New Invitee', password: 'N!ghtly-River-824!' },
    headers: { Origin: fixture.origin },
    anonymous: true,
  });
  assert.equal(acceptedNew.status, 200);
  assert.equal(acceptedNew.json.workspace.role, 'member');
  const sessionCookie = acceptedNew.headers.get('set-cookie').split(';')[0];
  const workspaces = await api('GET', '/api/workspaces', { headers: { Cookie: sessionCookie } });
  assert.equal(workspaces.json.workspaces[0].id, fixture.workspaceId);
  assert.equal(workspaces.json.workspaces[0].role, 'member');
  assert.equal((await api('POST', `/api/invitations/${token}/accept`, {
    body: { displayName: 'Duplicate', password: 'N!ghtly-River-824!' },
    anonymous: true,
  })).status, 404);

  const existingEmail = `existing-invitee-${crypto.randomBytes(3).toString('hex')}@example.test`;
  const existingUser = await pool.query(
    'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
    [existingEmail, 'Existing Invitee', hashPassword('Existing!Password-4930')],
  );
  const existingCookie = await createSessionCookie(existingUser.rows[0].id);
  const existingInvite = await invite(existingEmail, 'viewer');
  assert.equal(existingInvite.status, 201);
  const existingToken = new URL(existingInvite.json.invitation.invitationUrl).searchParams.get('invite');
  const boundAddress = await api('POST', `/api/invitations/${existingToken}/accept`, {
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
    body: {},
  });
  assert.equal(boundAddress.status, 403);
  const acceptedExisting = await api('POST', `/api/invitations/${existingToken}/accept`, {
    headers: { Cookie: existingCookie, Origin: fixture.origin },
    body: {},
  });
  assert.equal(acceptedExisting.status, 200);
  assert.equal(acceptedExisting.json.workspace.role, 'viewer');

  const other = await createProjectFixture('Invitation isolation');
  const outsider = await addWorkspaceRole(other.workspaceId, 'member', 'invite-outsider');
  const foreignList = await api('GET', `/api/workspaces/${fixture.workspaceId}/invitations`, {
    headers: { Cookie: outsider.cookie, Origin: other.origin },
  });
  const unknownList = await api('GET', `/api/workspaces/${crypto.randomUUID()}/invitations`, {
    headers: { Cookie: outsider.cookie, Origin: other.origin },
  });
  assert.equal(foreignList.status, 404);
  assert.equal(unknownList.status, 404);
  const admin = await addWorkspaceRole(fixture.workspaceId, 'admin', 'invite-admin-role');
  const deniedAdminRole = await api('POST', `/api/workspaces/${fixture.workspaceId}/invitations`, {
    body: { email: 'admin-invite@example.test', role: 'admin' },
    headers: { Cookie: admin.cookie, Origin: fixture.origin },
  });
  assert.equal(deniedAdminRole.status, 403);
  await pool.query('DELETE FROM task_notifications WHERE workspace_id=$1', [fixture.workspaceId]);
});

test('removing a workspace member unassigns their tasks and subtasks', async () => {
  const fixture = await createProjectFixture('Member removal');
  const member = await addWorkspaceRole(fixture.workspaceId, 'member', 'remove-assignee');
  const taskRecord = await createProjectTask(
    fixture,
    fixture.project,
    'Assigned to departing member',
    task({ title: 'Assigned to departing member', assigneeId: member.id, owner: 'member' }),
  );
  await pool.query(
    `INSERT INTO docs (coll,id,data,project_id,workspace_id)
     VALUES ('subtasks',$1,$2::jsonb,$3,$4)`,
    [
      `sub-${crypto.randomUUID()}`,
      JSON.stringify({ parent: taskRecord.id, title: 'Assigned subtask', assigneeId: member.id, owner: 'member' }),
      fixture.project.id,
      fixture.workspaceId,
    ],
  );
  const removed = await api('DELETE', `/api/workspaces/${fixture.workspaceId}/members/${member.id}`, {
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(removed.status, 200);
  const subtask = await pool.query(
    `SELECT id FROM docs WHERE coll='subtasks' AND workspace_id=$1 AND data->>'parent'=$2`,
    [fixture.workspaceId, taskRecord.id],
  );
  const assignments = await pool.query(
    `SELECT coll,data->>'assigneeId' AS assignee_id,data->>'owner' AS owner
     FROM docs WHERE workspace_id=$1 AND id=ANY($2::text[])`,
    [fixture.workspaceId, [taskRecord.id, subtask.rows[0].id]],
  );
  assert.equal(assignments.rowCount, 2);
  assert.ok(assignments.rows.every((row) => row.assignee_id === null && row.owner === ''));
  assert.equal((await pool.query(
    'SELECT 1 FROM task_assignees WHERE task_id=$1 AND user_id=$2',
    [taskRecord.id, member.id],
  )).rowCount, 0);
});

test('workspace members can leave, but the final owner cannot leave', async () => {
  const fixture = await createProjectFixture('Workspace leave');
  const secondOwner = await addWorkspaceRole(fixture.workspaceId, 'owner', 'second-owner');
  const taskRecord = await createProjectTask(
    fixture,
    fixture.project,
    'Owner task',
    task({ title: 'Owner task', assigneeId: fixture.ownerId, owner: 'Owner' }),
  );
  const ownerLeave = await api('POST', `/api/workspaces/${fixture.workspaceId}/leave`, {
    body: {},
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(ownerLeave.status, 200);
  const taskAfterLeave = await pool.query(
    `SELECT data->>'assigneeId' AS assignee_id,data->>'owner' AS owner
     FROM docs WHERE id=$1 AND workspace_id=$2`,
    [taskRecord.id, fixture.workspaceId],
  );
  assert.equal(taskAfterLeave.rows[0].assignee_id, null);
  assert.equal(taskAfterLeave.rows[0].owner, '');
  const finalOwnerLeave = await api('POST', `/api/workspaces/${fixture.workspaceId}/leave`, {
    body: {},
    headers: { Cookie: secondOwner.cookie, Origin: fixture.origin },
  });
  assert.equal(finalOwnerLeave.status, 409);
});

test('workspace deletion can be restored before its purge deadline and expired workspaces are purged', async () => {
  const fixture = await createProjectFixture('Workspace lifecycle');
  const path = `/api/workspaces/${fixture.workspaceId}`;
  const deleted = await api('DELETE', path, {
    body: { name: 'Workspace lifecycle workspace' },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(deleted.status, 200);
  const deletedMembers = await api('GET', `${path}/members`, {
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  const unknownMembers = await api('GET', `/api/workspaces/${crypto.randomUUID()}/members`, {
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(deletedMembers.status, 404);
  assert.equal(unknownMembers.status, 404);
  const listed = await api('GET', '/api/workspaces', { headers: { Cookie: fixture.ownerCookie } });
  assert.ok(!listed.json.workspaces.some((item) => item.id === fixture.workspaceId));
  assert.ok(listed.json.deletedWorkspaces.some((item) => item.id === fixture.workspaceId));
  const restored = await api('POST', `${path}/restore`, {
    body: {},
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(restored.status, 200);
  const deletedAgain = await api('DELETE', path, {
    body: { name: 'Workspace lifecycle workspace' },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(deletedAgain.status, 200);
  await pool.query('UPDATE workspaces SET purge_at=now()-interval \'1 second\' WHERE id=$1', [fixture.workspaceId]);
  const deniedRestore = await api('POST', `${path}/restore`, {
    body: {},
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin },
  });
  assert.equal(deniedRestore.status, 404);
  assert.ok(await purgeExpiredWorkspaces(pool) >= 1);
  assert.equal((await pool.query('SELECT 1 FROM workspaces WHERE id=$1', [fixture.workspaceId])).rowCount, 0);
  assert.equal((await pool.query(
    `SELECT 1 FROM audit_log
     WHERE workspace_id=$1 AND target_id=$1::text AND action='delete_workspace'`,
    [fixture.workspaceId],
  )).rowCount, 2);
});

test('workspace timezone defaults to Lagos, validates updates, and records changes', async () => {
  const owner = (await pool.query("SELECT id FROM users WHERE email='owner@example.com'")).rows[0];
  const headers = {
    Cookie: await createSessionCookie(owner.id),
    Origin: new URL(base).origin,
  };
  const created = await api('POST', '/api/workspaces', {
    body: { name: 'Timezone QA' },
    headers,
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.workspace.timezone, 'Africa/Lagos');
  const workspaceId = created.json.workspace.id;

  const valid = await api('PATCH', `/api/workspaces/${workspaceId}/settings`, {
    body: { timezone: ' Europe/London ', name: 'Renamed timezone workspace' },
    headers,
  });
  assert.equal(valid.status, 200);
  assert.equal(valid.json.workspace.timezone, 'Europe/London');
  assert.equal(valid.json.workspace.name, 'Renamed timezone workspace');

  const invalid = await api('PATCH', `/api/workspaces/${workspaceId}/settings`, {
    body: { timezone: 'Mars/Olympus' },
    headers,
  });
  assert.equal(invalid.status, 400);
  const stored = await pool.query('SELECT timezone,name FROM workspaces WHERE id=$1', [workspaceId]);
  assert.equal(stored.rows[0].timezone, 'Europe/London');
  assert.equal(stored.rows[0].name, 'Renamed timezone workspace');

  const audit = await pool.query(
    `SELECT action,detail FROM audit_log
     WHERE workspace_id=$1 AND action='update_timezone'`,
    [workspaceId],
  );
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].detail.timezone, 'Europe/London');
  const event = await pool.query(
    `SELECT e.event_type,o.payload
     FROM domain_outbox o JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.event_type='workspace.timezone_changed'`,
    [workspaceId],
  );
  assert.equal(event.rowCount, 1);
  assert.equal(event.rows[0].payload.timezone, 'Europe/London');
  const renameAudit = await pool.query(
    "SELECT detail FROM audit_log WHERE workspace_id=$1 AND action='rename_workspace'",
    [workspaceId],
  );
  assert.equal(renameAudit.rowCount, 1);
  assert.equal(renameAudit.rows[0].detail.name, 'Renamed timezone workspace');
  const renameEvent = await pool.query(
    `SELECT e.event_type,o.payload
     FROM domain_outbox o JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.event_type='workspace.renamed'`,
    [workspaceId],
  );
  assert.equal(renameEvent.rowCount, 1);
  assert.equal(renameEvent.rows[0].payload.name, 'Renamed timezone workspace');
});

test('project creation applies workspace permissions, creates default statuses, and rejects duplicate keys', async () => {
  const owner = (await pool.query("SELECT id FROM users WHERE email='owner@example.com'")).rows[0];
  const ownerCookie = await createSessionCookie(owner.id);
  const origin = new URL(base).origin;
  const createdWorkspace = await api('POST', '/api/workspaces', {
    body: { name: 'Project QA' },
    headers: { Cookie: ownerCookie, Origin: origin },
  });

  const workspaceId = createdWorkspace.json.workspace.id;

  const cookies = { owner: ownerCookie };
  for (const role of ['admin', 'member', 'viewer']) {
    const user = await pool.query(
      'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
      [`${role}@project-qa.example`, role, 'scrypt$unused$unused'],
    );
    await pool.query(
      'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
      [workspaceId, user.rows[0].id, role],
    );
    cookies[role] = await createSessionCookie(user.rows[0].id);
  }

  for (const role of ['owner', 'admin', 'member']) {
    const response = await api('POST', `/api/workspaces/${workspaceId}/projects`, {
      body: {
        name: `${role} project`,
        key: { owner: 'OWNER', admin: 'ADMIN', member: 'MEMB' }[role],
        colour: '#123ABC',
        leadId: owner.id,
      },
      headers: { Cookie: cookies[role], Origin: origin },
    });
    assert.equal(response.status, 201);
    assert.equal(response.json.project.statuses.length, 3);
    assert.deepEqual(
      response.json.project.statuses.map(({ name, category, position }) => ({ name, category, position })),
      [
        { name: 'To do', category: 'todo', position: 0 },
        { name: 'In progress', category: 'active', position: 1 },
        { name: 'Done', category: 'done', position: 2 },
      ],
    );
  }

  const duplicate = await api('POST', `/api/workspaces/${workspaceId}/projects`, {
    body: { name: 'Duplicate', key: 'OWNER', colour: '#FFFFFF' },
    headers: { Cookie: ownerCookie, Origin: origin },
  });
  assert.equal(duplicate.status, 409);

  const invalid = await api('POST', `/api/workspaces/${workspaceId}/projects`, {
    body: { name: 'Invalid key', key: 'x', colour: '#FFFFFF' },
    headers: { Cookie: ownerCookie, Origin: origin },
  });
  assert.equal(invalid.status, 400);
  const invalidLead = await api('POST', `/api/workspaces/${workspaceId}/projects`, {
    body: { name: 'Invalid lead', key: 'LEAD', colour: '#FFFFFF', leadId: 'not-a-uuid' },
    headers: { Cookie: ownerCookie, Origin: origin },
  });
  assert.equal(invalidLead.status, 400);

  const viewerCreate = await api('POST', `/api/workspaces/${workspaceId}/projects`, {
    body: { name: 'Viewer project', key: 'VIEW', colour: '#FFFFFF' },
    headers: { Cookie: cookies.viewer, Origin: origin },
  });
  assert.equal(viewerCreate.status, 403);
  const viewerList = await api('GET', `/api/workspaces/${workspaceId}/projects`, {
    headers: { Cookie: cookies.viewer },
  });
  assert.equal(viewerList.status, 200);
  assert.equal(viewerList.json.projects.length, 4);

  const outsider = await pool.query(
    'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
    ['outsider@project-qa.example', 'Outsider', 'scrypt$unused$unused'],
  );
  const outsiderLead = await api('POST', `/api/workspaces/${workspaceId}/projects`, {
    body: { name: 'Outsider lead', key: 'OUTS', colour: '#FFFFFF', leadId: outsider.rows[0].id },
    headers: { Cookie: ownerCookie, Origin: origin },
  });
  assert.equal(outsiderLead.status, 400);
  const outsiderProjects = await api('GET', `/api/workspaces/${workspaceId}/projects`, {
    headers: { Cookie: await createSessionCookie(outsider.rows[0].id) },
  });
  assert.equal(outsiderProjects.status, 404);

  const audit = await pool.query(
    "SELECT count(*)::int AS count FROM audit_log WHERE workspace_id=$1 AND action='create_project'",
    [workspaceId],
  );
  assert.equal(audit.rows[0].count, 3);
  const events = await pool.query(
    `SELECT count(*)::int AS count
     FROM domain_events WHERE workspace_id=$1 AND event_type='project.created'`,
    [workspaceId],
  );
  assert.equal(events.rows[0].count, 3);
  const outbox = await pool.query(
    `SELECT count(*)::int AS count
     FROM domain_outbox o JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.event_type='project.created' AND o.destination='domain'`,
    [workspaceId],
  );
  assert.equal(outbox.rows[0].count, 3);

  await pool.query('UPDATE workspaces SET deleted_at=now() WHERE id=$1', [workspaceId]);
  assert.equal((await api('GET', `/api/workspaces/${workspaceId}/projects`, {
    headers: { Cookie: cookies.viewer },
  })).status, 404);
  assert.equal((await api('POST', `/api/workspaces/${workspaceId}/projects`, {
    body: { name: 'Deleted workspace', key: 'GONE', colour: '#FFFFFF' },
    headers: { Cookie: ownerCookie, Origin: origin },
  })).status, 404);
});

test('project tasks receive unique sequential keys and reject legacy-route access', async () => {
  const fixture = await createProjectFixture('Numbered project');
  const member = await addWorkspaceRole(fixture.workspaceId, 'member', 'numbered');
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'numbered');
  const path = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/tasks`;
  const headers = { Cookie: member.cookie, Origin: fixture.origin };
  const creates = await Promise.all(Array.from({ length: 20 }, (_, index) => api('POST', path, {
    body: { data: task({ title: `Concurrent ${index}` }) },
    headers,
  })));
  assert.ok(creates.every((response) => response.status === 201));
  const numbers = creates.map((response) => response.json.number).sort((a, b) => {
    return Number(a.split('-').at(-1)) - Number(b.split('-').at(-1));
  });
  assert.deepEqual(
    numbers,
    Array.from({ length: 20 }, (_, index) => `${fixture.project.key}-${index + 1}`),
  );
  assert.equal(new Set(numbers).size, 20);

  const listed = await api('GET', path, { headers: { Cookie: viewer.cookie } });
  assert.equal(listed.status, 200);
  assert.equal(listed.json.tasks.length, 20);
  assert.equal(listed.json.tasks[0].number, `${fixture.project.key}-1`);

  const denied = await api('POST', path, {
    body: { data: task({ title: 'Viewer cannot create' }) },
    headers: { Cookie: viewer.cookie, Origin: fixture.origin },
  });
  assert.equal(denied.status, 403);

  const legacyDelete = await api('DELETE', `/api/tasks/${creates[0].json.id}`, {
    body: {},
    headers: { Cookie: member.cookie, 'X-Workspace-Id': fixture.workspaceId, Origin: fixture.origin },
  });
  assert.equal(legacyDelete.status, 404);
  const next = await api('POST', path, {
    body: { data: task({ title: 'After deletion' }) },
    headers,
  });
  assert.equal(next.status, 201);
  assert.equal(next.json.number, `${fixture.project.key}-21`);
});

test('CSV import previews, dry-runs, batches, and safely undoes project tasks', async () => {
    const fixture = await createProjectFixture('CSV import');
    const projectPath = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
    const importPath = `${projectPath}/imports`;
    const headers = {
      Cookie: fixture.ownerCookie,
      Origin: fixture.origin,
      'X-Workspace-Id': fixture.workspaceId,
    };
    const field = await api('POST', `${projectPath}/custom-fields`, {
      body: { name: 'Release stage', fieldType: 'text' },
      headers,
    });
    assert.equal(field.status, 201);
    const label = await api('POST', `${projectPath}/labels`, {
      body: { name: 'Urgent', colour: '#FF0000' },
      headers,
    });
    assert.equal(label.status, 201);
    const sprint = await api('POST', `${projectPath}/sprints`, {
      body: { name: 'Sprint One' },
      headers,
    });
    assert.equal(sprint.status, 201);
    const csvCell = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const csvHeaders = [
      'Task Key', 'Title', 'Status', 'Priority', 'Date', 'Due', 'Notes', 'Owner',
      'Assignee Email', 'Labels', 'Sprint', 'Story Points', 'Repeat Rule', 'Subtasks', 'Custom Fields',
    ];
    const rows = [csvHeaders.map(csvCell).join(',')];
    for (let index = 0; index < 1000; index += 1) {
      rows.push([
        `OLD-${index + 1}`,
        `Imported task ${index + 1}`,
        'To do',
        'high',
        '2026-04-04',
        '15:30',
        'Keep, quoted',
        'Taylor',
        '',
        JSON.stringify(['Urgent']),
        'Sprint One',
        '2',
        'weekly',
        JSON.stringify([{ title: `Imported child ${index + 1}`, done: false }]),
        JSON.stringify({ [field.json.field.id]: 'Wave 1' }),
      ].map(csvCell).join(','));
    }
    for (let index = 0; index < 20; index += 1) {
      rows.push([
        `OLD-BAD-${index + 1}`, '', 'To do', 'med', '', '', '', '', '', '', '', '', '', '', '',
      ].map(csvCell).join(','));
    }
    const csv = `${rows.join('\r\n')}\r\n`;
    const uploadOptions = {
      cookie: fixture.ownerCookie,
      workspaceId: fixture.workspaceId,
      origin: fixture.origin,
    };
    const preview = await uploadCsv(`${importPath}/preview`, csv, uploadOptions);
    assert.equal(preview.status, 200);
    assert.equal(preview.json.rowCount, 1020);
    assert.equal(preview.json.mapping.columns.Title, 'title');
    const dryRun = await uploadCsv(`${importPath}/dry-run`, csv, {
      ...uploadOptions,
      mapping: preview.json.mapping,
    });
    assert.equal(dryRun.status, 200);
    assert.equal(dryRun.json.created, 1000);
    assert.equal(dryRun.json.failed, 20);
    assert.equal(dryRun.json.errors.length, 20);

    const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'csv-import');
    const denied = await uploadCsv(`${importPath}/preview`, csv, {
      cookie: viewer.cookie,
      workspaceId: fixture.workspaceId,
      origin: fixture.origin,
    });
    assert.equal(denied.status, 403);
    const missingOrigin = await uploadCsv(`${importPath}/preview`, csv, {
      cookie: fixture.ownerCookie,
      workspaceId: fixture.workspaceId,
    });
    assert.equal(missingOrigin.status, 403);
    const foreignOrigin = await uploadCsv(`${importPath}/preview`, csv, {
      ...uploadOptions,
      origin: 'https://attacker.example',
    });
    assert.equal(foreignOrigin.status, 403);

    const other = await createProjectFixture('Other CSV import');
    const foreignPath = `/api/workspaces/${other.workspaceId}/projects/${fixture.project.id}/imports/preview`;
    const unknownPath = `/api/workspaces/${other.workspaceId}/projects/00000000-0000-4000-8000-000000000000/imports/preview`;
    const foreign = await uploadCsv(foreignPath, csv, {
      cookie: other.ownerCookie,
      workspaceId: other.workspaceId,
      origin: other.origin,
    });
    const unknown = await uploadCsv(unknownPath, csv, {
      cookie: other.ownerCookie,
      workspaceId: other.workspaceId,
      origin: other.origin,
    });
    assert.equal(foreign.status, 404);
    assert.equal(unknown.status, foreign.status);
    assert.deepEqual(unknown.json, foreign.json);

    const started = await uploadCsv(importPath, csv, {
      ...uploadOptions,
      mapping: preview.json.mapping,
    });
    assert.equal(started.status, 202);
    const runPath = `${importPath}/${started.json.import.id}`;
    let run;
    for (let attempt = 0; attempt < 1200; attempt += 1) {
      const response = await api('GET', runPath, {
        headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
      });
      assert.equal(response.status, 200);
      run = response.json.import;
      if (['completed', 'failed'].includes(run.state)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(run.state, 'completed');
    assert.equal(run.createdCount, 1000);
    assert.equal(run.failedCount, 20);
    const taskList = await api('GET', `${projectPath}/tasks`, { headers });
    assert.equal(taskList.status, 200);
    assert.equal(taskList.json.tasks.length, 1000);
    assert.equal(taskList.json.tasks[0].note, 'Keep, quoted');
    assert.equal(Number(taskList.json.tasks[0].storyPoints), 2);
    assert.equal(taskList.json.tasks[0].subtasks[0].title, 'Imported child 1');
    assert.equal(taskList.json.tasks[0].number, `${fixture.project.key}-1`);
    assert.equal(taskList.json.tasks[0].externalKey, 'OLD-1');
    assert.equal(taskList.json.tasks[0].repeatRule, 'weekly');
    assert.equal(taskList.json.tasks[0].sprintId, sprint.json.sprint.id);
    assert.deepEqual(taskList.json.tasks[0].labels.map((item) => item.name), ['Urgent']);
    assert.equal(taskList.json.tasks[0].customFieldValues[field.json.field.id], 'Wave 1');
    const importedTaskEvent = await pool.query(
      `SELECT payload FROM domain_events
       WHERE event_type='task.created' AND aggregate_id=$1`,
      [taskList.json.tasks[0].id],
    );
    assert.equal(importedTaskEvent.rows[0].payload.source, 'import');

    await pool.query(
      "UPDATE docs SET updated_at=now()+interval '1 second' WHERE import_id=$1 AND coll='tasks' AND data->>'title'='Imported task 1'",
      [started.json.import.id],
    );
    const undoWarning = await api('POST', `${runPath}/undo`, {
      body: {},
      headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
    });
    assert.equal(undoWarning.status, 409);
    assert.equal(undoWarning.json.editedTasks[0].title, 'Imported task 1');
    const undone = await api('POST', `${runPath}/undo`, {
      body: { confirmEdited: true },
      headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
    });
    assert.equal(undone.status, 200);
    assert.equal(undone.json.deletedCount, 2000);
    const afterUndo = await api('GET', `${projectPath}/tasks`, {
      headers,
    });
    assert.deepEqual(afterUndo.json.tasks, []);
});

test('public API tokens enforce workspace/project scopes, idempotency, rate headers, and immediate revocation', async () => {
  const fixture = await createProjectFixture('Public API');
  const root = `/api/workspaces/${fixture.workspaceId}`;
  const secondProject = (await pool.query(
    'SELECT id FROM projects WHERE workspace_id=$1 AND id<>$2 LIMIT 1',
    [fixture.workspaceId, fixture.project.id],
  )).rows[0].id;
  const createdToken = await api('POST', `${root}/api-tokens`, {
    body: {
      name: 'CI client',
      kind: 'personal',
      scopes: ['read', 'write'],
      projectIds: [fixture.project.id],
    },
    headers: {
      Cookie: fixture.ownerCookie,
      'X-Workspace-Id': fixture.workspaceId,
    },
  });
  assert.equal(createdToken.status, 201);
  assert.match(createdToken.json.token, /^ctx_[A-Za-z0-9_-]{40,}$/);
  const storedToken = await pool.query(
    'SELECT token_hash FROM api_tokens WHERE id=$1',
    [createdToken.json.apiToken.id],
  );
  assert.equal(storedToken.rows[0].token_hash, crypto.createHash('sha256').update(createdToken.json.token).digest('hex'));
  assert.notEqual(storedToken.rows[0].token_hash, createdToken.json.token);

  const bearerHeaders = {
    Authorization: `Bearer ${createdToken.json.token}`,
    Cookie: 'session=not-a-valid-session',
    Origin: 'https://untrusted.example',
    'X-Workspace-Id': fixture.workspaceId,
  };
  const spec = await api('GET', '/api/v1/openapi.json', { anonymous: true });
  assert.equal(spec.status, 200);
  const cookieOnly = await api('GET', '/api/v1/workspaces', {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(cookieOnly.status, 401);
  assert.equal(cookieOnly.json.code, 'unauthorized');
  const cookieCrossOrigin = await api('POST', `/api/v1/workspaces/${fixture.workspaceId}/projects`, {
    body: { name: 'Rejected cookie write', key: 'REJ', colour: '#4A7A0A' },
    headers: {
      Cookie: fixture.ownerCookie,
      Origin: 'https://untrusted.example',
      'X-Workspace-Id': fixture.workspaceId,
    },
  });
  assert.equal(cookieCrossOrigin.status, 403);
  const tokenWithoutOrigin = await api(
    'GET',
    `/api/v1/workspaces/${fixture.workspaceId}/projects`,
    {
      anonymous: true,
      headers: { Authorization: `Bearer ${createdToken.json.token}` },
    },
  );
  assert.equal(tokenWithoutOrigin.status, 200);
  const projects = await api('GET', `${root}/projects`.replace('/api/workspaces', '/api/v1/workspaces'), {
    headers: bearerHeaders,
  });
  assert.equal(projects.status, 200);
  assert.deepEqual(projects.json.projects.map((project) => project.id), [fixture.project.id]);
  assert.equal(projects.headers.get('x-ratelimit-limit'), '600');
  const previewCsv = 'Title,Status\nPreview task,todo\n';
  const preview = await uploadCsv(
    `/api/v1/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/imports/preview`,
    previewCsv,
    { bearerToken: createdToken.json.token, workspaceId: fixture.workspaceId },
  );
  assert.equal(preview.status, 200);
  const mismatchedHash = await uploadCsv(
    `/api/v1/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/imports`,
    previewCsv,
    {
      bearerToken: createdToken.json.token,
      workspaceId: fixture.workspaceId,
      idempotencyKey: 'import-hash-check-001',
      contentHash: crypto.createHash('sha256').update('different file contents').digest('hex'),
    },
  );
  assert.equal(mismatchedHash.status, 400);
  assert.match(mismatchedHash.json.message, /does not match/);
  const fullReadToken = await api('POST', `${root}/api-tokens`, {
    body: { name: 'Workspace reader', kind: 'personal', scopes: ['read'], projectIds: [] },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(fullReadToken.status, 201);
  const pageOne = await api('GET', `/api/v1/workspaces/${fixture.workspaceId}/projects?limit=1`, {
    headers: {
      Authorization: `Bearer ${fullReadToken.json.token}`,
      'X-Workspace-Id': fixture.workspaceId,
    },
  });
  assert.equal(pageOne.status, 200);
  assert.equal(pageOne.json.projects.length, 1);
  assert.ok(pageOne.json.nextCursor);
  const pageTwo = await api(
    'GET',
    `/api/v1/workspaces/${fixture.workspaceId}/projects?limit=1&cursor=${encodeURIComponent(pageOne.json.nextCursor)}`,
    { headers: { Authorization: `Bearer ${fullReadToken.json.token}` } },
  );
  assert.equal(pageTwo.status, 200);
  assert.equal(pageTwo.json.projects.length, 1);
  assert.notEqual(pageTwo.json.projects[0].id, pageOne.json.projects[0].id);
  const badCursor = await api(
    'GET',
    `/api/v1/workspaces/${fixture.workspaceId}/projects?cursor=bad`,
    { headers: { Authorization: `Bearer ${fullReadToken.json.token}` } },
  );
  assert.equal(badCursor.status, 400);
  assert.equal(badCursor.json.code, 'invalid_pagination');

  const scopedOut = await api(
    'GET',
    `/api/v1/workspaces/${fixture.workspaceId}/projects/${secondProject}/tasks`,
    { headers: bearerHeaders },
  );
  assert.equal(scopedOut.status, 404);
  const scopedUnknown = await api(
    'GET',
    `/api/v1/workspaces/${fixture.workspaceId}/projects/00000000-0000-4000-8000-000000000000/tasks`,
    { headers: bearerHeaders },
  );
  assert.deepEqual(scopedUnknown.json, scopedOut.json);
  const foreignWorkspace = await createProjectFixture('Foreign token workspace');
  const foreign = await api(
    'GET',
    `/api/v1/workspaces/${foreignWorkspace.workspaceId}/projects/${fixture.project.id}/tasks`,
    { headers: bearerHeaders },
  );
  const unknown = await api(
    'GET',
    `/api/v1/workspaces/${foreignWorkspace.workspaceId}/projects/00000000-0000-4000-8000-000000000000/tasks`,
    { headers: bearerHeaders },
  );
  assert.equal(foreign.status, 404);
  assert.deepEqual(unknown.json, foreign.json);

  const taskBody = {
    data: {
      title: 'Created through public API',
      ws: 'Public API',
      owner: 'Alex',
      priority: 'high',
      status: 'todo',
      day: '2026-04-04',
      due: '',
      note: '',
    },
  };
  const taskPath = `/api/v1/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/tasks`;
  const first = await api('POST', taskPath, {
    body: taskBody,
    headers: { ...bearerHeaders, 'Idempotency-Key': 'public-api-task-0001' },
  });
  assert.equal(first.status, 201);
  const replay = await api('POST', taskPath, {
    body: taskBody,
    headers: { ...bearerHeaders, 'Idempotency-Key': 'public-api-task-0001' },
  });
  assert.equal(replay.status, 201);
  assert.equal(replay.json.id, first.json.id);
  const conflict = await api('POST', taskPath, {
    body: { data: { ...taskBody.data, title: 'Different body' } },
    headers: { ...bearerHeaders, 'Idempotency-Key': 'public-api-task-0001' },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.code, 'idempotency_conflict');
  assert.equal((await api('GET', taskPath, { headers: bearerHeaders })).status, 200);
  const noKey = await api('POST', taskPath, { body: taskBody, headers: bearerHeaders });
  assert.equal(noKey.status, 400);
  assert.equal(noKey.json.code, 'invalid_request_key');
  assert.match(first.json.number, new RegExp(`^${fixture.project.key}-`));
  assert.equal(first.headers.get('x-ratelimit-remaining') !== null, true);

  const readOnly = await api('POST', `${root}/api-tokens`, {
    body: { name: 'Read only', kind: 'personal', scopes: ['read'], projectIds: [fixture.project.id] },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(readOnly.status, 201);
  const readDenied = await api('POST', taskPath, {
    body: taskBody,
    headers: {
      ...bearerHeaders,
      Authorization: `Bearer ${readOnly.json.token}`,
      'Idempotency-Key': 'readonly-task-0001',
    },
  });
  assert.equal(readDenied.status, 403);
  assert.equal(readDenied.json.code, 'insufficient_scope');

  const serviceViewer = await api('POST', `${root}/api-tokens`, {
    body: {
      name: 'Read-only service',
      kind: 'service',
      role: 'viewer',
      scopes: ['read', 'write', 'admin'],
      projectIds: [fixture.project.id],
    },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(serviceViewer.status, 201);
  const serviceWrite = await api('POST', taskPath, {
    body: taskBody,
    headers: {
      Authorization: `Bearer ${serviceViewer.json.token}`,
      'X-Workspace-Id': fixture.workspaceId,
      'Idempotency-Key': 'service-viewer-write-01',
    },
  });
  assert.equal(serviceWrite.status, 403);
  assert.equal(serviceWrite.json.code, 'insufficient_role');
  const serviceAdmin = await api('GET', `/api/v1/workspaces/${fixture.workspaceId}/webhooks`, {
    headers: { Authorization: `Bearer ${serviceViewer.json.token}` },
  });
  assert.equal(serviceAdmin.status, 403);
  assert.equal(serviceAdmin.json.code, 'insufficient_role');

  const integrationManager = await api('POST', `${root}/api-tokens`, {
    body: { name: 'Integration manager', kind: 'personal', scopes: ['admin'], projectIds: [] },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(integrationManager.status, 201);
  const tokenPath = `/api/v1/workspaces/${fixture.workspaceId}/api-tokens`;
  const tokenCreateHeaders = {
    Authorization: `Bearer ${integrationManager.json.token}`,
    'Idempotency-Key': 'managed-token-create-001',
  };
  const managedToken = await api('POST', tokenPath, {
    body: { name: 'Created through v1', kind: 'personal', scopes: ['read'], projectIds: [] },
    headers: tokenCreateHeaders,
  });
  assert.equal(managedToken.status, 201);
  assert.match(managedToken.json.token, /^ctx_/);
  const managedReplay = await api('POST', tokenPath, {
    body: { name: 'Created through v1', kind: 'personal', scopes: ['read'], projectIds: [] },
    headers: tokenCreateHeaders,
  });
  assert.equal(managedReplay.status, 201);
  assert.equal(managedReplay.json.token, undefined);
  assert.equal(managedReplay.json.apiToken.id, managedToken.json.apiToken.id);
  const cachedSecret = await pool.query(
    `SELECT response_body->>'token' AS token
     FROM api_idempotency_keys
     WHERE token_id=$1 AND request_key=$2`,
    [integrationManager.json.apiToken.id, 'managed-token-create-001'],
  );
  assert.equal(cachedSecret.rows[0].token, null);

  await pool.query(
    `INSERT INTO api_token_rate_limits (token_id,window_start,request_count)
     VALUES ($1,date_trunc('minute',now()),600)
     ON CONFLICT (token_id,window_start) DO UPDATE SET request_count=600`,
    [createdToken.json.apiToken.id],
  );
  const limited = await api(
    'GET',
    `${root}/projects`.replace('/api/workspaces', '/api/v1/workspaces'),
    { headers: bearerHeaders },
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.json.code, 'rate_limited');
  assert.ok(Number(limited.headers.get('retry-after')) > 0);

  const revoked = await api('DELETE', `${root}/api-tokens/${createdToken.json.apiToken.id}`, {
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(revoked.status, 200);
  const tokenAudit = await pool.query(
    `SELECT action FROM audit_log
     WHERE workspace_id=$1 AND target_id=$2
       AND action IN ('create_api_token','revoke_api_token')`,
    [fixture.workspaceId, createdToken.json.apiToken.id],
  );
  assert.deepEqual(new Set(tokenAudit.rows.map((row) => row.action)), new Set(['create_api_token', 'revoke_api_token']));
  const afterRevoke = await api(
    'GET',
    `${root}/projects`.replace('/api/workspaces', '/api/v1/workspaces'),
    { headers: bearerHeaders },
  );
  assert.equal(afterRevoke.status, 401);
});

test('webhook endpoints sign events, record retries, pause after failure, and support resend', async () => {
  process.env.WEBHOOK_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  const fixture = await createProjectFixture('Webhook delivery');
  const root = `/api/workspaces/${fixture.workspaceId}`;
  const endpointResponse = await api('POST', `${root}/webhooks`, {
    body: {
      name: 'Task receiver',
      url: 'https://hooks.example.com/cortex',
      events: ['task.created'],
    },
    headers: {
      Cookie: fixture.ownerCookie,
      'X-Workspace-Id': fixture.workspaceId,
    },
  });
  assert.equal(endpointResponse.status, 201);
  const endpointId = endpointResponse.json.endpoint.id;
  const endpoint = await pool.query(
    'SELECT secret_hash,secret_ciphertext FROM webhook_endpoints WHERE id=$1',
    [endpointId],
  );
  assert.equal(endpoint.rows[0].secret_hash, crypto.createHash('sha256').update(endpointResponse.json.secret).digest('hex'));
  assert.notEqual(endpoint.rows[0].secret_ciphertext, endpointResponse.json.secret);
  assert.equal(decryptSecret(endpoint.rows[0].secret_ciphertext), endpointResponse.json.secret);

  const privateEndpoint = await api('POST', `${root}/webhooks`, {
    body: { name: 'Local endpoint', url: 'https://127.0.0.1/hook', events: ['task.created'] },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(privateEndpoint.status, 400);
  assert.equal(privateEndpoint.json.field, 'url');
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'webhook');
  const denied = await api('POST', `${root}/webhooks`, {
    body: { name: 'Denied', url: 'https://hooks.example.com/cortex', events: ['task.created'] },
    headers: { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(denied.status, 403);

  const task = await api(
    'POST',
    `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/tasks`,
    {
      body: { data: { title: 'Trigger webhook', ws: 'Webhook delivery', owner: 'Alex', priority: 'med', status: 'todo' } },
      headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
    },
  );
  assert.equal(task.status, 201);
  const delivery = await pool.query(
    `SELECT delivery.id,delivery.state
     FROM webhook_deliveries delivery
     JOIN domain_events event ON event.id=delivery.event_id
     WHERE delivery.endpoint_id=$1 AND event.event_type='task.created'`,
    [endpointId],
  );
  assert.equal(delivery.rowCount, 1);
  assert.equal(delivery.rows[0].state, 'queued');

  const sent = [];
  const sender = async (url, payload, headers) => {
    sent.push({ url, payload, headers });
    return { status: 503, body: 'temporarily unavailable' };
  };
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    if (attempt > 1) {
      await pool.query('UPDATE webhook_deliveries SET next_attempt_at=now() WHERE id=$1', [delivery.rows[0].id]);
    }
    assert.equal(await processNextWebhook(pool, { sender }), true);
  }
  assert.equal(sent.length, 6);
  const signature = crypto.createHmac('sha256', endpointResponse.json.secret)
    .update(`${sent[0].headers['X-Cortex-Timestamp']}.${JSON.stringify(sent[0].payload)}`)
    .digest('hex');
  assert.equal(sent[0].headers['X-Cortex-Signature'], `sha256=${signature}`);
  assert.equal(sent[0].payload.type, 'task.created');
  assert.equal(sent[0].payload.sequence > 0, true);
  const paused = await pool.query(
    'SELECT active,paused_at FROM webhook_endpoints WHERE id=$1',
    [endpointId],
  );
  assert.equal(paused.rows[0].active, false);
  assert.ok(paused.rows[0].paused_at);
  const logs = await api('GET', `${root}/webhooks/${endpointId}/deliveries`, {
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(logs.status, 200);
  assert.equal(logs.json.deliveries.length, 6);
  assert.equal(logs.json.deliveries[0].response_status, 503);

  const resent = await api('POST', `${root}/webhooks/${endpointId}/deliveries/${delivery.rows[0].id}/resend`, {
    body: {},
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(resent.status, 202);
  const resumed = await pool.query(
    `SELECT endpoint.active,delivery.state,delivery.attempts
     FROM webhook_endpoints endpoint
     JOIN webhook_deliveries delivery ON delivery.endpoint_id=endpoint.id
     WHERE endpoint.id=$1 AND delivery.id=$2`,
    [endpointId, delivery.rows[0].id],
  );
  assert.equal(resumed.rows[0].active, true);
  assert.equal(resumed.rows[0].state, 'queued');
  assert.equal(resumed.rows[0].attempts, 0);

  const foreignWorkspace = await createProjectFixture('Foreign webhook workspace');
  const foreignMember = await addWorkspaceRole(foreignWorkspace.workspaceId, 'member', 'foreign-webhook');
  const foreign = await api('GET', `${root}/webhooks/${endpointId}/deliveries`, {
    headers: { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreignWorkspace.workspaceId },
  });
  const missing = await api('GET', `${root}/webhooks/00000000-0000-4000-8000-000000000000/deliveries`, {
    headers: { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreignWorkspace.workspaceId },
  });
  assert.equal(foreign.status, 404);
  assert.deepEqual(missing.json, foreign.json);
});

test('automation rules run task actions, enforce permissions and scope, and guard loops and rate limits', async () => {
  const fixture = await createProjectFixture('Automation rules');
  const root = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/automation-rules`;
  const definition = {
    name: 'Start new tasks',
    triggerEvent: 'task.created',
    conditions: [{ field: 'status', operator: 'equals', value: 'todo' }],
    action: { type: 'set_status', value: 'doing' },
  };
  const seed = await createProjectTask(fixture, fixture.project, 'Rule preview task');
  const created = await api('POST', root, {
    body: definition,
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(created.status, 201);
  const ruleId = created.json.rule.id;

  const preview = await api('POST', `${root}/test`, {
    body: { ...definition, taskId: seed.id },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.matched, true);
  assert.deepEqual(preview.json.wouldDo, { field: 'status', value: 'doing' });
  assert.equal((await pool.query("SELECT data->>'status' AS status FROM docs WHERE id=$1", [seed.id])).rows[0].status, 'todo');

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'automation-viewer');
  const denied = await api('POST', root, {
    body: { ...definition, name: 'Denied rule' },
    headers: { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(denied.status, 403);

  const foreignWorkspace = await createProjectFixture('Foreign automation');
  const foreignMember = await addWorkspaceRole(foreignWorkspace.workspaceId, 'member', 'automation-outsider');
  const foreign = await api('GET', root, {
    headers: { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreignWorkspace.workspaceId },
  });
  const unknown = await api(
    'GET',
    `/api/workspaces/${fixture.workspaceId}/projects/00000000-0000-4000-8000-000000000000/automation-rules`,
    { headers: { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreignWorkspace.workspaceId } },
  );
  assert.equal(foreign.status, 404);
  assert.deepEqual(unknown.json, foreign.json);

  const task = await createProjectTask(fixture, fixture.project, 'Rule execution task');
  const queued = await pool.query(
    `SELECT id,payload FROM jobs
     WHERE job_type='automation.execute' AND payload->>'ruleId'=$1
       AND payload->>'eventId' IN (
         SELECT id::text FROM domain_events WHERE aggregate_id=$2 AND event_type='task.created'
       )`,
    [ruleId, task.id],
  );
  assert.equal(queued.rowCount, 1);
  const executionStarted = Date.now();
  assert.equal(await processNextAutomation(pool, 'automation-test'), true);
  assert.ok(Date.now() - executionStarted < 10000);
  const changedTask = await pool.query(
    "SELECT data->>'status' AS status FROM docs WHERE coll='tasks' AND id=$1",
    [task.id],
  );
  assert.equal(changedTask.rows[0].status, 'doing');
  const runLog = await api('GET', `${root}/${ruleId}/runs`, {
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(runLog.status, 200);
  assert.equal(runLog.json.runs[0].status, 'success');
  await api('PATCH', `${root}/${ruleId}`, {
    body: { enabled: false },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });

  const failedRule = await api('POST', root, {
    body: {
      ...definition,
      name: 'Failure logging rule',
      action: { type: 'set_priority', value: 'high' },
    },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(failedRule.status, 201);
  await pool.query(
    "UPDATE automation_rules SET action='{\"type\":\"unsupported\"}'::jsonb WHERE id=$1",
    [failedRule.json.rule.id],
  );
  const failedTask = await createProjectTask(fixture, fixture.project, 'Failed automation task');
  await assert.rejects(processNextAutomation(pool, 'automation-test'), /not supported/);
  const failedRun = await pool.query(
    `SELECT status,reason FROM automation_runs
     WHERE rule_id=$1 AND event_id=(SELECT id FROM domain_events WHERE aggregate_id=$2 AND event_type='task.created')`,
    [failedRule.json.rule.id, failedTask.id],
  );
  assert.equal(failedRun.rows[0].status, 'failed');
  assert.match(failedRun.rows[0].reason, /not supported/);
  await api('PATCH', `${root}/${failedRule.json.rule.id}`, {
    body: { enabled: false },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  await pool.query(
    `UPDATE jobs SET state='completed'
     WHERE job_type='automation.execute' AND payload->>'ruleId'=$1`,
    [failedRule.json.rule.id],
  );

  const rateRule = await api('POST', root, {
    body: { ...definition, name: 'Rate limited rule' },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(rateRule.status, 201);

  const loopEvent = await pool.query(
    `INSERT INTO domain_events (workspace_id,event_type,aggregate_type,aggregate_id,payload)
     VALUES ($1,'task.created','task',$2,'{"automationChainDepth":5}'::jsonb) RETURNING id`,
    [fixture.workspaceId, task.id],
  );
  const loopJob = await pool.query(
    `SELECT id FROM jobs
     WHERE job_type='automation.execute' AND payload->>'eventId'=$1`,
    [String(loopEvent.rows[0].id)],
  );
  assert.equal(loopJob.rowCount, 0);

  const fillerEvents = await pool.query(
    `INSERT INTO domain_events (workspace_id,event_type,aggregate_type,aggregate_id,payload)
     SELECT $1,'automation.test','test','rate-limit-'||n,'{}'::jsonb
     FROM generate_series(1,100) n RETURNING id`,
    [fixture.workspaceId],
  );
  const oldRunEvent = await pool.query(
    `INSERT INTO domain_events (workspace_id,event_type,aggregate_type,aggregate_id,payload)
     VALUES ($1,'automation.test','test','old-run','{}'::jsonb) RETURNING id`,
    [fixture.workspaceId],
  );
  await pool.query(
    `INSERT INTO automation_runs
       (rule_id,event_id,trigger_event,status,created_at,completed_at)
     VALUES ($1,$2,'task.created','success',now()-interval '31 days',now()-interval '31 days')`,
    [rateRule.json.rule.id, oldRunEvent.rows[0].id],
  );
  assert.equal(await purgeOldAutomationRuns(pool), 1);
  await pool.query(
    `INSERT INTO automation_runs (rule_id,event_id,trigger_event,status,completed_at)
     SELECT $1,id,'task.created','success',now() FROM unnest($2::bigint[]) AS id`,
    [rateRule.json.rule.id, fillerEvents.rows.map((row) => row.id)],
  );
  const limitedTask = await createProjectTask(fixture, fixture.project, 'Rate limited automation task');
  assert.equal(await processNextAutomation(pool, 'automation-test'), true);
  const limitedRun = await pool.query(
    `SELECT status,reason FROM automation_runs
     WHERE rule_id=$1 AND event_id=(SELECT id FROM domain_events WHERE aggregate_id=$2 AND event_type='task.created')`,
    [rateRule.json.rule.id, limitedTask.id],
  );
  assert.equal(limitedRun.rows[0].status, 'rate_limited');
});

test('project task search matches titles and keys within the authorized project', async () => {
  const fixture = await createProjectFixture('Searchable project');
  const path = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/tasks`;
  const first = await createProjectTask(fixture, fixture.project, 'Prepare release plan');
  await createProjectTask(fixture, fixture.project, 'Review unrelated work');
  const subtask = await api('POST', `/api/tasks/${first.id}/subtasks`, {
    body: { title: 'Review release notes', status: 'todo' },
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(subtask.status, 201);

  const byTitle = await api('GET', `${path}?q=${encodeURIComponent('release PLAN')}`, {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(byTitle.status, 200);
  assert.deepEqual(byTitle.json.tasks.map((item) => item.id), [first.id]);
  assert.deepEqual(byTitle.json.tasks[0].subtasks.map((item) => item.id), [subtask.json.subtask.id]);
  assert.ok(byTitle.json.tasks[0].createdAt);

  const byKey = await api('GET', `${path}?q=${encodeURIComponent(`${fixture.project.key}-1`)}`, {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(byKey.status, 200);
  assert.deepEqual(byKey.json.tasks.map((item) => item.id), [first.id]);

  const noMatch = await api('GET', `${path}?q=not-found`, {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(noMatch.status, 200);
  assert.deepEqual(noMatch.json.tasks, []);
  assert.equal((await api('GET', `${path}?q=release`, { anonymous: true })).status, 401);
  assert.equal((await api('GET', `${path}?q=${'x'.repeat(201)}`, {
    headers: { Cookie: fixture.ownerCookie },
  })).status, 400);
});

test('project status and label management enforce roles, reassignment, uniqueness, and event recording', async () => {
  const fixture = await createProjectFixture('Project settings');
  const member = await addWorkspaceRole(fixture.workspaceId, 'member', 'settings');
  const admin = await addWorkspaceRole(fixture.workspaceId, 'admin', 'settings');
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'settings');
  const projectPath = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
  const headers = (cookie) => ({ Cookie: cookie, Origin: fixture.origin });

  const memberStatus = await api('POST', `${projectPath}/statuses`, {
    body: { name: 'Blocked', category: 'active', colour: '#B91C1C' },
    headers: headers(member.cookie),
  });
  assert.equal(memberStatus.status, 403);
  const doneStatus = fixture.project.statuses.find((status) => status.category === 'done');
  assert.equal((await api('DELETE', `${projectPath}/statuses/${doneStatus.id}`, {
    body: {},
    headers: headers(fixture.ownerCookie),
  })).status, 409);

  const createdStatus = await api('POST', `${projectPath}/statuses`, {
    body: { name: 'Review', category: 'active', colour: '#B91C1C' },
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(createdStatus.status, 201);
  const review = createdStatus.json.status;
  const updatedStatus = await api('PATCH', `${projectPath}/statuses/${review.id}`, {
    body: { name: 'Ready for review', category: 'todo', colour: '#7C3AED' },
    headers: headers(admin.cookie),
  });
  assert.equal(updatedStatus.status, 200);
  assert.equal(updatedStatus.json.status.category, 'todo');

  const orderedIds = [...fixture.project.statuses.map((status) => status.id), review.id].reverse();
  assert.equal((await api('POST', `${projectPath}/statuses/reorder`, {
    body: { statusIds: orderedIds },
    headers: headers(admin.cookie),
  })).status, 200);
  const reordered = await api('GET', projectPath, { headers: { Cookie: fixture.ownerCookie } });
  assert.deepEqual(
    reordered.json.project.statuses.map((status) => status.id),
    orderedIds,
  );

  const viewerLabel = await api('POST', `${projectPath}/labels`, {
    body: { name: 'Viewer label', colour: '#2563EB' },
    headers: headers(viewer.cookie),
  });
  assert.equal(viewerLabel.status, 403);
  const createdLabel = await api('POST', `${projectPath}/labels`, {
    body: { name: 'Urgent', colour: '#2563EB' },
    headers: headers(member.cookie),
  });
  assert.equal(createdLabel.status, 201);
  const labelId = createdLabel.json.label.id;
  assert.equal((await api('POST', `${projectPath}/labels`, {
    body: { name: 'urgent', colour: '#111111' },
    headers: headers(fixture.ownerCookie),
  })).status, 409);
  assert.equal((await api('PATCH', `${projectPath}/labels/${labelId}`, {
    body: { name: 'Important' },
    headers: headers(member.cookie),
  })).status, 403);
  assert.equal((await api('PATCH', `${projectPath}/labels/${labelId}`, {
    body: { name: 'Important', colour: '#16A34A' },
    headers: headers(admin.cookie),
  })).status, 200);

  const createdTask = await api('POST', `${projectPath}/tasks`, {
    body: {
      data: task({ title: 'Review task' }),
      statusId: review.id,
      labelIds: [labelId],
    },
    headers: headers(member.cookie),
  });
  assert.equal(createdTask.status, 201);
  const listed = await api('GET', `${projectPath}/tasks`, {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(listed.status, 200);
  assert.equal(listed.json.tasks[0].labels[0].name, 'Important');
  assert.equal(listed.json.tasks[0].number, `${fixture.project.key}-1`);

  const missingReplacement = await api('DELETE', `${projectPath}/statuses/${review.id}`, {
    body: {},
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(missingReplacement.status, 409);
  const reassigned = await api('DELETE', `${projectPath}/statuses/${review.id}`, {
    body: { replacementStatusId: fixture.project.statuses[0].id },
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(reassigned.status, 200);
  const storedTask = await pool.query(
    'SELECT project_status_id,data->>\'status\' AS status FROM docs WHERE id=$1',
    [createdTask.json.id],
  );
  assert.equal(storedTask.rows[0].project_status_id, fixture.project.statuses[0].id);
  assert.equal(storedTask.rows[0].status, 'todo');

  assert.equal((await api('DELETE', `${projectPath}/labels/${labelId}`, {
    body: {},
    headers: headers(fixture.ownerCookie),
  })).status, 200);
  const labelLinks = await pool.query('SELECT count(*)::int AS count FROM project_task_labels WHERE task_id=$1', [createdTask.json.id]);
  assert.equal(labelLinks.rows[0].count, 0);

  const audit = await pool.query(
    `SELECT count(*)::int AS count FROM audit_log
     WHERE workspace_id=$1 AND action IN ('create_project_status','update_project_status','delete_project_status',
                                          'create_project_label','update_project_label','delete_project_label')`,
    [fixture.workspaceId],
  );
  assert.equal(audit.rows[0].count, 6);
  const events = await pool.query(
    `SELECT count(*)::int AS count FROM domain_events
     WHERE workspace_id=$1 AND event_type IN ('project.status_created','project.status_updated',
                                               'project.statuses_reordered','project.status_deleted',
                                               'project.label_created','project.label_updated','project.label_deleted')`,
    [fixture.workspaceId],
  );
  assert.equal(events.rows[0].count, 7);
});

test('projects archive read-only, restore, enforce cross-workspace 404, and require a typed delete name', async () => {
  const fixture = await createProjectFixture('Lifecycle project');
  const otherWorkspace = await createProjectFixture('Separate workspace');
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'lifecycle');
  const projectPath = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
  const headers = (cookie) => ({ Cookie: cookie, Origin: fixture.origin });

  assert.equal((await api('GET', `/api/workspaces/${otherWorkspace.workspaceId}/projects/${fixture.project.id}`, {
    headers: { Cookie: fixture.ownerCookie },
  })).status, 404);
  assert.equal((await api('POST', `${projectPath}/archive`, {
    body: {},
    headers: headers(viewer.cookie),
  })).status, 403);
  const taskCreated = await api('POST', `${projectPath}/tasks`, {
    body: { data: task({ title: 'Lifecycle task' }) },
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(taskCreated.status, 201);
  const subtaskCreated = await api('POST', '/api/subtasks', {
    body: { data: { parent: taskCreated.json.id, title: 'Lifecycle subtask', done: false, owner: '', createdAt: Date.now() } },
    headers: { ...headers(fixture.ownerCookie), 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(subtaskCreated.status, 404);
  const unknownParent = await api('POST', '/api/subtasks', {
    body: { data: { parent: 'unknown-project-task', title: 'Lifecycle subtask', done: false, owner: '', createdAt: Date.now() } },
    headers: { ...headers(fixture.ownerCookie), 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(unknownParent.status, 404);
  assert.deepEqual(subtaskCreated.json, unknownParent.json);
  const labelCreated = await api('POST', `${projectPath}/labels`, {
    body: { name: 'Lifecycle label', colour: '#2563EB' },
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(labelCreated.status, 201);

  const archived = await api('POST', `${projectPath}/archive`, {
    body: {},
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(archived.status, 200);
  assert.ok(archived.json.archivedAt);
  assert.equal((await api('POST', `${projectPath}/tasks`, {
    body: { data: task({ title: 'Archived write' }) },
    headers: headers(fixture.ownerCookie),
  })).status, 409);
  assert.equal((await api('POST', `${projectPath}/statuses`, {
    body: { name: 'Archived status', category: 'active', colour: '#B91C1C' },
    headers: headers(fixture.ownerCookie),
  })).status, 409);
  assert.equal((await api('POST', `${projectPath}/labels`, {
    body: { name: 'Archived label', colour: '#B91C1C' },
    headers: headers(fixture.ownerCookie),
  })).status, 409);
  assert.equal((await api('PATCH', projectPath, {
    body: { name: 'Changed while archived' },
    headers: headers(fixture.ownerCookie),
  })).status, 409);
  assert.equal((await api('POST', `${projectPath}/restore`, {
    body: {},
    headers: headers(viewer.cookie),
  })).status, 403);

  const restored = await api('POST', `${projectPath}/restore`, {
    body: {},
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(restored.status, 200);
  assert.equal((await api('POST', `${projectPath}/restore`, {
    body: {},
    headers: headers(fixture.ownerCookie),
  })).status, 409);

  assert.equal((await api('DELETE', projectPath, {
    body: { name: 'Wrong name' },
    headers: headers(fixture.ownerCookie),
  })).status, 400);
  assert.equal((await api('DELETE', projectPath, {
    body: { name: fixture.project.name },
    headers: headers(viewer.cookie),
  })).status, 403);

  const deleted = await api('DELETE', projectPath, {
    body: { name: fixture.project.name },
    headers: headers(fixture.ownerCookie),
  });
  assert.equal(deleted.status, 200);
  assert.equal((await api('GET', projectPath, {
    headers: { Cookie: fixture.ownerCookie },
  })).status, 404);
  const projectRows = await pool.query('SELECT count(*)::int AS count FROM projects WHERE id=$1', [fixture.project.id]);
  assert.equal(projectRows.rows[0].count, 0);
  const taskRows = await pool.query('SELECT count(*)::int AS count FROM docs WHERE id=$1', [taskCreated.json.id]);
  assert.equal(taskRows.rows[0].count, 0);
  const labelRows = await pool.query('SELECT count(*)::int AS count FROM project_labels WHERE id=$1', [labelCreated.json.label.id]);
  assert.equal(labelRows.rows[0].count, 0);
  const statusRows = await pool.query('SELECT count(*)::int AS count FROM project_statuses WHERE project_id=$1', [fixture.project.id]);
  assert.equal(statusRows.rows[0].count, 0);

  const audit = await pool.query(
    `SELECT action FROM audit_log WHERE workspace_id=$1 AND target_id=$2
     AND action IN ('archive_project','restore_project','delete_project') ORDER BY id`,
    [fixture.workspaceId, fixture.project.id],
  );
  assert.deepEqual(audit.rows.map((row) => row.action), ['archive_project', 'restore_project', 'delete_project']);
  const outbox = await pool.query(
    `SELECT e.event_type FROM domain_outbox o JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.aggregate_id=$2
       AND e.event_type IN ('project.archived','project.restored','project.deleted')
     ORDER BY e.id`,
    [fixture.workspaceId, fixture.project.id],
  );
  assert.deepEqual(outbox.rows.map((row) => row.event_type), ['project.archived', 'project.restored', 'project.deleted']);
});

test('workspace B receives the same 404 for workspace A data across every implemented route', async () => {
  const workspaceB = await createProjectFixture('Isolation project');
  const userB = await addWorkspaceRole(workspaceB.workspaceId, 'member', 'isolation');
  const headersB = {
    Cookie: userB.cookie,
    Origin: workspaceB.origin,
    'X-Workspace-Id': workspaceB.workspaceId,
  };
  const headersA = { Cookie: ownerCookie, Origin: workspaceB.origin, 'X-Workspace-Id': legacyWorkspaceId };

  const taskA = await api('POST', '/api/tasks', {
    body: { data: task({ title: 'Workspace A task' }) },
    headers: headersA,
  });
  assert.equal(taskA.status, 201);
  const subtaskA = await api('POST', '/api/subtasks', {
    body: { data: { parent: taskA.json.id, title: 'Workspace A subtask', done: false, owner: '', createdAt: 1 } },
    headers: headersA,
  });
  assert.equal(subtaskA.status, 201);
  const taskATrash = await api('POST', '/api/tasks', {
    body: { data: task({ title: 'Workspace A trashed task' }) },
    headers: headersA,
  });
  assert.equal(taskATrash.status, 201);
  const subtaskATrash = await api('POST', '/api/subtasks', {
    body: { data: { parent: taskA.json.id, title: 'Workspace A trashed subtask', done: false, owner: '', createdAt: 2 } },
    headers: headersA,
  });
  assert.equal(subtaskATrash.status, 201);
  assert.equal((await api('DELETE', `/api/tasks/${taskATrash.json.id}`, { headers: headersA })).status, 200);
  assert.equal((await api('DELETE', `/api/subtasks/${subtaskATrash.json.id}`, { headers: headersA })).status, 200);

  const compare404 = async (method, foreignPath, unknownPath, body, headers = headersB) => {
    const [foreign, unknown] = await Promise.all([
      api(method, foreignPath, { body, headers }),
      api(method, unknownPath, { body, headers }),
    ]);
    assert.equal(foreign.status, 404, `${method} ${foreignPath}`);
    assert.deepEqual(foreign.json, unknown.json, `${method} ${foreignPath} should match an unknown resource`);
  };

  const unknownWorkspace = crypto.randomUUID();
  const headersForWorkspaceA = { Cookie: userB.cookie, Origin: workspaceB.origin, 'X-Workspace-Id': legacyWorkspaceId };
  const headersForUnknownWorkspace = { ...headersForWorkspaceA, 'X-Workspace-Id': unknownWorkspace };
  const unknownSync = await api('GET', '/api/sync', { headers: headersForUnknownWorkspace });
  const foreignSync = await api('GET', '/api/sync', { headers: headersForWorkspaceA });
  assert.equal(foreignSync.status, 404);
  assert.deepEqual(foreignSync.json, unknownSync.json);
  const unknownOptionCreate = await api('POST', '/api/options/workstreams', {
    body: { name: 'Private' },
    headers: headersForUnknownWorkspace,
  });
  const foreignOptionCreate = await api('POST', '/api/options/workstreams', {
    body: { name: 'Private' },
    headers: headersForWorkspaceA,
  });
  assert.equal(foreignOptionCreate.status, 404);
  assert.deepEqual(foreignOptionCreate.json, unknownOptionCreate.json);
  const optionPath = '/api/options/workstreams/Private';
  const foreignOption = await api('DELETE', optionPath, { headers: headersForWorkspaceA });
  const unknownOption = await api('DELETE', optionPath, { headers: headersForUnknownWorkspace });
  assert.equal(foreignOption.status, 404);
  assert.deepEqual(foreignOption.json, unknownOption.json);
  const unknownTaskCreate = await api('POST', '/api/tasks', { body: { data: task() }, headers: headersForUnknownWorkspace });
  const foreignTaskCreate = await api('POST', '/api/tasks', { body: { data: task() }, headers: headersForWorkspaceA });
  assert.equal(foreignTaskCreate.status, 404);
  assert.deepEqual(foreignTaskCreate.json, unknownTaskCreate.json);

  for (const [method, suffix, body] of [
    ['PATCH', '', { data: { status: 'doing' } }],
    ['DELETE', '', {}],
    ['POST', '/restore', {}],
  ]) {
    const foreignId = suffix === '/restore' ? taskATrash.json.id : taskA.json.id;
    await compare404(method, `/api/tasks/${foreignId}${suffix}`, `/api/tasks/unknown-task${suffix}`, body);
  }
  for (const [method, suffix, body] of [
    ['PATCH', '', { data: { title: 'Changed' } }],
    ['DELETE', '', {}],
    ['POST', '/restore', {}],
  ]) {
    const foreignId = suffix === '/restore' ? subtaskATrash.json.id : subtaskA.json.id;
    await compare404(method, `/api/subtasks/${foreignId}${suffix}`, `/api/subtasks/unknown-subtask${suffix}`, body);
  }

  const assigneeBody = { workspaceId: workspaceB.workspaceId, assigneeIds: [] };
  await compare404(
    'PUT',
    `/api/tasks/${taskA.json.id}/assignees`,
    '/api/tasks/unknown-task/assignees',
    assigneeBody,
  );

  const bTask = await api('POST', '/api/tasks', {
    body: { data: task({ title: 'Workspace B task' }) },
    headers: headersB,
  });
  assert.equal(bTask.status, 201);
  const activityB = await api('GET', '/api/tasks/activity', { headers: headersB });
  assert.ok(activityB.json.activity.every((entry) => entry.task_id !== taskA.json.id));
  const foreignActivity = await api('GET', `/api/tasks/activity?projectId=${legacyProjectId}`, { headers: headersB });
  const unknownActivity = await api('GET', `/api/tasks/activity?projectId=${crypto.randomUUID()}`, { headers: headersB });
  assert.equal(foreignActivity.status, 404);
  assert.deepEqual(foreignActivity.json, unknownActivity.json);
  for (const parentId of [taskA.json.id, 'unknown-parent']) {
    const parentResponse = await api('PATCH', `/api/tasks/${bTask.json.id}`, {
      body: { data: { parentTaskId: parentId } },
      headers: headersB,
    });
    assert.equal(parentResponse.status, 404);
    if (parentId === taskA.json.id) {
      const unknownParent = await api('PATCH', `/api/tasks/${bTask.json.id}`, {
        body: { data: { parentTaskId: 'unknown-parent' } },
        headers: headersB,
      });
      assert.deepEqual(parentResponse.json, unknownParent.json);
    }
  }
  const bSubtask = await api('POST', '/api/subtasks', {
    body: { data: { parent: bTask.json.id, title: 'Workspace B subtask', done: false, owner: '', createdAt: 4 } },
    headers: headersB,
  });
  assert.equal(bSubtask.status, 201);
  const foreignSubtaskParent = await api('PATCH', `/api/subtasks/${bSubtask.json.id}`, {
    body: { data: { parent: taskA.json.id } },
    headers: headersB,
  });
  const unknownSubtaskParent = await api('PATCH', `/api/subtasks/${bSubtask.json.id}`, {
    body: { data: { parent: 'unknown-parent' } },
    headers: headersB,
  });
  assert.equal(foreignSubtaskParent.status, 404);
  assert.deepEqual(foreignSubtaskParent.json, unknownSubtaskParent.json);
  for (const parentId of [taskA.json.id, 'unknown-parent']) {
    const subtaskResponse = await api('POST', '/api/subtasks', {
      body: { data: { parent: parentId, title: 'Foreign parent', done: false, owner: '', createdAt: 3 } },
      headers: headersB,
    });
    assert.equal(subtaskResponse.status, 404);
    if (parentId === taskA.json.id) {
      const unknownParent = await api('POST', '/api/subtasks', {
        body: { data: { parent: 'unknown-parent', title: 'Foreign parent', done: false, owner: '', createdAt: 3 } },
        headers: headersB,
      });
      assert.deepEqual(subtaskResponse.json, unknownParent.json);
    }
  }
  for (const parentId of [taskA.json.id, 'unknown-parent']) {
    const createResponse = await api('POST', '/api/tasks', {
      body: { data: task({ title: 'Task with parent', parentTaskId: parentId }) },
      headers: headersB,
    });
    assert.equal(createResponse.status, 404);
    if (parentId === taskA.json.id) {
      const unknownParent = await api('POST', '/api/tasks', {
        body: { data: task({ title: 'Task with parent', parentTaskId: 'unknown-parent' }) },
        headers: headersB,
      });
      assert.deepEqual(createResponse.json, unknownParent.json);
    }
  }

  const projectPathA = `/api/workspaces/${legacyWorkspaceId}/projects/${legacyProjectId}`;
  const unknownProjectPath = `/api/workspaces/${legacyWorkspaceId}/projects/${crypto.randomUUID()}`;
  const projectStatuses = await pool.query(
    'SELECT id FROM project_statuses WHERE project_id=$1 ORDER BY position LIMIT 1',
    [legacyProjectId],
  );
  const labelA = await api('POST', `${projectPathA}/labels`, {
    body: { name: `Private ${crypto.randomBytes(3).toString('hex')}`, colour: '#2563EB' },
    headers: headersA,
  });
  assert.equal(labelA.status, 201);
  const projectCases = [
    ['GET', `/api/workspaces/${legacyWorkspaceId}/projects`, `/api/workspaces/${unknownWorkspace}/projects`, undefined],
    ['POST', `/api/workspaces/${legacyWorkspaceId}/projects`, `/api/workspaces/${unknownWorkspace}/projects`, { name: 'No access', key: 'NOACC', colour: '#FFFFFF' }],
    ['GET', projectPathA, unknownProjectPath, undefined],
    ['PATCH', projectPathA, unknownProjectPath, { name: 'Changed' }],
    ['DELETE', projectPathA, unknownProjectPath, { name: 'Legacy Tracker' }],
    ['POST', `${projectPathA}/archive`, `${unknownProjectPath}/archive`, {}],
    ['POST', `${projectPathA}/restore`, `${unknownProjectPath}/restore`, {}],
    ['POST', `${projectPathA}/statuses`, `${unknownProjectPath}/statuses`, { name: 'Private', category: 'todo', colour: '#FFFFFF' }],
    ['POST', `${projectPathA}/statuses/reorder`, `${unknownProjectPath}/statuses/reorder`, { statusIds: [] }],
    ['PATCH', `${projectPathA}/statuses/${projectStatuses.rows[0].id}`, `${unknownProjectPath}/statuses/${crypto.randomUUID()}`, { name: 'Changed' }],
    ['DELETE', `${projectPathA}/statuses/${projectStatuses.rows[0].id}`, `${unknownProjectPath}/statuses/${crypto.randomUUID()}`, {}],
    ['POST', `${projectPathA}/labels`, `${unknownProjectPath}/labels`, { name: 'Private', colour: '#FFFFFF' }],
    ['PATCH', `${projectPathA}/labels/${labelA.json.label.id}`, `${unknownProjectPath}/labels/${crypto.randomUUID()}`, { name: 'Changed' }],
    ['DELETE', `${projectPathA}/labels/${labelA.json.label.id}`, `${unknownProjectPath}/labels/${crypto.randomUUID()}`, {}],
    ['POST', `${projectPathA}/tasks`, `${unknownProjectPath}/tasks`, { data: task() }],
    ['GET', `${projectPathA}/tasks`, `${unknownProjectPath}/tasks`, undefined],
    ['GET', `${projectPathA}/tasks?q=private`, `${unknownProjectPath}/tasks?q=private`, undefined],
    ['PUT', `${projectPathA}/tasks/${taskA.json.id}/labels`, `${unknownProjectPath}/tasks/${crypto.randomUUID()}/labels`, { labelIds: [labelA.json.label.id] }],
  ];
  for (const [method, foreignPath, unknownPath, body] of projectCases) {
    await compare404(method, foreignPath, unknownPath, body);
  }

  const projectTaskParent = await api('POST', `/api/workspaces/${workspaceB.workspaceId}/projects/${workspaceB.project.id}/tasks`, {
    body: { data: task({ title: 'Project B task', parentTaskId: taskA.json.id }) },
    headers: headersB,
  });
  assert.equal(projectTaskParent.status, 404);
  const projectTaskUnknownParent = await api('POST', `/api/workspaces/${workspaceB.workspaceId}/projects/${workspaceB.project.id}/tasks`, {
    body: { data: task({ title: 'Project B task', parentTaskId: 'unknown-parent' }) },
    headers: headersB,
  });
  assert.equal(projectTaskUnknownParent.status, 404);
  assert.deepEqual(projectTaskParent.json, projectTaskUnknownParent.json);

  await api('DELETE', `${projectPathA}/labels/${labelA.json.label.id}`, { body: {}, headers: headersA });
});

test('task fields validate dates and assignees and retain history, labels, comments, and watch state', async () => {
  const member = await addWorkspaceRole(legacyWorkspaceId, 'member', 'task-fields');
  const owner = (await pool.query("SELECT id FROM users WHERE email='owner@example.com'")).rows[0];
  const label = await pool.query(
    `INSERT INTO project_labels (project_id,name,colour,created_by)
     VALUES ($1,'Task QA','#86BC25',$2) RETURNING id`,
    [legacyProjectId, owner.id],
  );
  const fields = task({
    title: 'Task fields QA',
    priority: 'urgent',
    startDate: '2026-11-01',
    day: '2026-11-05',
    due: '15:30',
    note: '# Task details\n\n- [ ] Verify the checklist\n\n<script>alert(1)</script>',
    assigneeId: member.id,
    estimateMinutes: 90,
    storyPoints: 3.5,
  });
  const created = await api('POST', '/api/tasks', { body: { data: fields } });
  assert.equal(created.status, 201);
  const updated = await api('PATCH', `/api/tasks/${created.json.id}`, {
    body: { data: { title: 'Updated task fields QA' } },
  });
  assert.equal(updated.status, 200);

  const synced = await api('GET', '/api/sync');
  const savedTask = synced.json.tasks.find((item) => item.id === created.json.id).data;
  assert.equal(savedTask.title, 'Updated task fields QA');
  assert.equal(savedTask.priority, 'urgent');
  assert.equal(savedTask.reporterName, 'Owner');
  assert.equal(savedTask.assigneeId, member.id);
  assert.deepEqual(savedTask.assigneeIds, [member.id]);
  assert.equal(savedTask.startDate, '2026-11-01');
  assert.equal(savedTask.estimateMinutes, 90);
  assert.equal(savedTask.storyPoints, 3.5);

  const labels = await api('PUT', `/api/tasks/${created.json.id}/labels`, {
    body: { labelIds: [label.rows[0].id] },
  });
  assert.equal(labels.status, 200);
  const watched = await api('PUT', `/api/tasks/${created.json.id}/watch`, {
    body: { watching: true },
  });
  assert.equal(watched.status, 200);
  const updatedSync = await api('GET', '/api/sync');
  const updatedTask = updatedSync.json.tasks.find((item) => item.id === created.json.id).data;
  assert.deepEqual(updatedTask.labelIds, [label.rows[0].id]);
  assert.equal(updatedTask.watching, true);
  const comment = await api('POST', `/api/tasks/${created.json.id}/comments`, {
    body: { body: '## Checklist\n\n- [x] Add an update' },
  });
  assert.equal(comment.status, 201);
  const comments = await api('GET', `/api/tasks/${created.json.id}/comments`);
  assert.equal(comments.status, 200);
  assert.equal(comments.json.comments[0].body, '## Checklist\n\n- [x] Add an update');
  const history = await api('GET', `/api/tasks/${created.json.id}/history`);
  assert.equal(history.status, 200);
  assert.ok(history.json.history.some((entry) => entry.action === 'created'));
  assert.ok(history.json.history.some((entry) => (
    entry.action === 'updated'
    && entry.field === 'title'
    && entry.before_value === 'Task fields QA'
    && entry.after_value === 'Updated task fields QA'
  )));
  assert.ok(history.json.history.some((entry) => entry.action === 'commented'));
  const activity = await api('GET', '/api/tasks/activity');
  assert.equal(activity.status, 200);
  assert.ok(activity.json.activity.some((entry) => entry.task_id === created.json.id));

  for (const invalidData of [
    { ...fields, startDate: '2026-11-06' },
    { ...fields, day: '', due: '15:30' },
    { ...fields, assigneeId: crypto.randomUUID() },
    { ...fields, estimateMinutes: -1 },
    { ...fields, priority: 'critical' },
  ]) {
    const invalid = await api('POST', '/api/tasks', { body: { data: invalidData } });
    assert.equal(invalid.status, 400, JSON.stringify(invalid.json));
  }
});

test('task comments and deletion enforce roles and workspace-scoped 404s', async () => {
  const member = await addWorkspaceRole(legacyWorkspaceId, 'member', 'task-permissions');
  const viewer = await addWorkspaceRole(legacyWorkspaceId, 'viewer', 'task-permissions');
  const admin = await addWorkspaceRole(legacyWorkspaceId, 'admin', 'task-permissions');
  const created = await api('POST', '/api/tasks', { body: { data: task({ title: 'Owner task' }) } });
  assert.equal(created.status, 201);
  const comment = await api('POST', `/api/tasks/${created.json.id}/comments`, {
    body: { body: 'Owner comment' },
  });
  assert.equal(comment.status, 201);

  const viewerHeaders = { Cookie: viewer.cookie };
  assert.equal((await api('PATCH', `/api/tasks/${created.json.id}`, {
    body: { data: { title: 'Viewer edit' } },
    headers: viewerHeaders,
  })).status, 403);
  assert.equal((await api('POST', `/api/tasks/${created.json.id}/comments`, {
    body: { body: 'Viewer comment' },
    headers: viewerHeaders,
  })).status, 403);
  assert.equal((await api('PATCH', `/api/comments/${comment.json.comment.id}`, {
    body: { body: 'Member edit' },
    headers: { Cookie: member.cookie },
  })).status, 403);
  assert.equal((await api('DELETE', `/api/tasks/${created.json.id}`, {
    headers: { Cookie: member.cookie },
  })).status, 403);

  const otherWorkspace = await api('POST', '/api/workspaces', {
    body: { name: 'Task isolation workspace' },
    headers: { Cookie: ownerCookie, Origin: new URL(base).origin },
  });
  assert.equal(otherWorkspace.status, 201);
  const scopedHeaders = { 'X-Workspace-Id': otherWorkspace.json.workspace.id };
  for (const [method, path, body] of [
    ['GET', `/api/tasks/${created.json.id}/comments`],
    ['GET', `/api/tasks/${created.json.id}/history`],
    ['PUT', `/api/tasks/${created.json.id}/watch`, { watching: true }],
    ['PUT', `/api/tasks/${created.json.id}/labels`, { labelIds: [] }],
    ['POST', `/api/tasks/${created.json.id}/comments`, { body: 'Out of scope' }],
  ]) {
    const foreign = await api(method, path, { body, headers: scopedHeaders });
    const missing = await api(method, path.replace(created.json.id, 'missing-task'), { body, headers: scopedHeaders });
    assert.equal(foreign.status, 404);
    assert.deepEqual(foreign.json, missing.json);
  }
  for (const method of ['PATCH', 'DELETE']) {
    const foreignComment = await api(method, `/api/comments/${comment.json.comment.id}`, {
      body: { body: 'Out of scope' },
      headers: scopedHeaders,
    });
    const missingComment = await api(method, '/api/comments/missing-comment', {
      body: { body: 'Out of scope' },
      headers: scopedHeaders,
    });
    assert.equal(foreignComment.status, 404);
    assert.deepEqual(foreignComment.json, missingComment.json);
  }

  const adminDelete = await api('DELETE', `/api/tasks/${created.json.id}`, {
    headers: { Cookie: admin.cookie },
  });
  assert.equal(adminDelete.status, 200);
  assert.equal((await api('GET', `/api/tasks/${created.json.id}/comments`)).status, 404);

  const memberTask = await api('POST', '/api/tasks', {
    body: { data: task({ title: 'Member-created task' }) },
    headers: { Cookie: member.cookie },
  });
  assert.equal(memberTask.status, 201);
  const ownDelete = await api('DELETE', `/api/tasks/${memberTask.json.id}`, {
    headers: { Cookie: member.cookie },
  });
  assert.equal(ownDelete.status, 200);
});

test('comments edit by authors, notify exact mentions, start watching, and scope activity feeds', async () => {
  const fixture = await createProjectFixture('Collaboration module');
  const projectPath = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
  const taskRecord = await createProjectTask(fixture, fixture.project, 'Mention target');
  const shortName = await addWorkspaceRole(fixture.workspaceId, 'member', 'mention-short');
  const fullName = await addWorkspaceRole(fixture.workspaceId, 'member', 'mention-full');
  const admin = await addWorkspaceRole(fixture.workspaceId, 'admin', 'mention-admin');
  await pool.query('UPDATE users SET display_name=$1 WHERE id=$2', ['Sam', shortName.id]);
  await pool.query('UPDATE users SET display_name=$1 WHERE id=$2', ['Sam Smith', fullName.id]);
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };

  const comment = await api('POST', `/api/tasks/${taskRecord.id}/comments`, {
    body: { body: 'Please review this with @Sam Smith.' },
    headers,
  });
  assert.equal(comment.status, 201);
  const watchers = await pool.query(
    'SELECT user_id FROM task_watchers WHERE task_id=$1',
    [taskRecord.id],
  );
  assert.ok(watchers.rows.some((row) => row.user_id === fullName.id));
  assert.ok(!watchers.rows.some((row) => row.user_id === shortName.id));

  const fullNameNotifications = await api('GET', '/api/me/notifications', {
    headers: { Cookie: fullName.cookie },
  });
  assert.equal(fullNameNotifications.status, 200);
  assert.equal(fullNameNotifications.json.notifications[0].task_id, taskRecord.id);
  const shortNameNotifications = await api('GET', '/api/me/notifications', {
    headers: { Cookie: shortName.cookie },
  });
  assert.deepEqual(shortNameNotifications.json.notifications, []);
  const selfMention = await api('POST', `/api/tasks/${taskRecord.id}/comments`, {
    body: { body: 'I will take this one, @Owner.' },
    headers,
  });
  assert.equal(selfMention.status, 201);
  assert.deepEqual((await api('GET', '/api/me/notifications', {
    headers: { Cookie: fixture.ownerCookie },
  })).json.notifications, []);

  const deniedEdit = await api('PATCH', `/api/comments/${comment.json.comment.id}`, {
    body: { body: 'Admin cannot edit another author comment.' },
    headers: { Cookie: admin.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(deniedEdit.status, 403);
  const edited = await api('PATCH', `/api/comments/${comment.json.comment.id}`, {
    body: { body: 'Updated **by author**.' },
    headers,
  });
  assert.equal(edited.status, 200);
  assert.ok(new Date(edited.json.comment.updated_at) > new Date(edited.json.comment.created_at));
  assert.equal((await api('DELETE', `/api/comments/${comment.json.comment.id}`, {
    headers: { Cookie: admin.cookie, 'X-Workspace-Id': fixture.workspaceId },
  })).status, 200);

  const projectActivity = await api('GET', `/api/tasks/activity?projectId=${fixture.project.id}`, {
    headers,
  });
  assert.equal(projectActivity.status, 200);
  assert.ok(projectActivity.json.activity.every((entry) => entry.project_id === fixture.project.id));
  assert.ok(projectActivity.json.activity.some((entry) => entry.task_id === taskRecord.id));
  assert.equal((await api('GET', `/api/tasks/activity?projectId=${crypto.randomUUID()}`, { headers })).status, 404);
});

test('notification inbox covers assignment, watched task changes, invitation acceptance, and read state', async () => {
  const fixture = await createProjectFixture('Notification module');
  const taskRecord = await createProjectTask(fixture, fixture.project, 'Notification target');
  const recipient = await addWorkspaceRole(fixture.workspaceId, 'member', 'notification-recipient');
  const outsider = await addWorkspaceRole(fixture.workspaceId, 'member', 'notification-outsider');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };

  const assigned = await api('PUT', `/api/tasks/${taskRecord.id}/assignees`, {
    body: { assigneeIds: [recipient.id] },
    headers,
  });
  assert.equal(assigned.status, 200);
  await pool.query(
    `INSERT INTO task_watchers (task_id,workspace_id,project_id,user_id)
     VALUES ($1,$2,$3,$4),($1,$2,$3,$5)`,
    [taskRecord.id, fixture.workspaceId, fixture.project.id, recipient.id, fixture.ownerId],
  );
  const statusChange = await api('PUT', `/api/tasks/${taskRecord.id}/position`, {
    body: { status: 'doing' },
    headers,
  });
  assert.equal(statusChange.status, 200);
  const comment = await api('POST', `/api/tasks/${taskRecord.id}/comments`, {
    body: { body: 'A watched task update.' },
    headers,
  });
  assert.equal(comment.status, 201);

  const inbox = await api('GET', '/api/me/notifications', { headers: { Cookie: recipient.cookie } });
  assert.equal(inbox.status, 200);
  assert.equal(inbox.json.unreadCount, 3);
  assert.deepEqual(
    new Set(inbox.json.notifications.map((item) => item.notification_type)),
    new Set(['assignment', 'comment', 'status']),
  );
  assert.ok(inbox.json.notifications.every((item) => item.actor_name === 'Owner'));
  const ownerInbox = await api('GET', '/api/me/notifications', { headers: { Cookie: fixture.ownerCookie } });
  assert.equal(ownerInbox.json.unreadCount, 0, 'actors must not receive notifications for their own changes');

  const firstNotificationId = inbox.json.notifications[0].id;
  const marked = await api('PATCH', `/api/me/notifications/${firstNotificationId}/read`, {
    headers: { Cookie: recipient.cookie },
  });
  assert.equal(marked.status, 200);
  assert.equal(marked.json.unreadCount, 2);
  for (const notificationId of [firstNotificationId, 'not-a-uuid']) {
    const foreign = await api('PATCH', `/api/me/notifications/${notificationId}/read`, {
      headers: { Cookie: outsider.cookie },
    });
    const unknownId = notificationId === firstNotificationId ? '00000000-0000-4000-8000-000000000000' : 'also-invalid';
    const unknown = await api('PATCH', `/api/me/notifications/${unknownId}/read`, {
      headers: { Cookie: outsider.cookie },
    });
    assert.equal(foreign.status, 404);
    assert.deepEqual(foreign.json, unknown.json);
  }
  const readAll = await api('POST', '/api/me/notifications/read-all', {
    headers: { Cookie: recipient.cookie },
  });
  assert.deepEqual(readAll.json, { readCount: 2, unreadCount: 0 });

  const invitedUser = await addWorkspaceRole(fixture.workspaceId, 'member', 'accepted-invite');
  const invitation = await pool.query(
    `INSERT INTO invitations (workspace_id,email,role,token_hash,expires_at,created_by)
     VALUES ($1,$2,'member',$3,now()+interval '14 days',$4) RETURNING id`,
    [fixture.workspaceId, (await pool.query('SELECT email FROM users WHERE id=$1', [invitedUser.id])).rows[0].email, crypto.randomBytes(32).toString('hex'), fixture.ownerId],
  );
  await pool.query('UPDATE invitations SET accepted_at=now() WHERE id=$1', [invitation.rows[0].id]);
  const accepted = await api('GET', '/api/me/notifications', { headers: { Cookie: fixture.ownerCookie } });
  assert.equal(accepted.json.unreadCount, 1);
  assert.equal(accepted.json.notifications[0].notification_type, 'invitation');
  assert.equal(accepted.json.notifications[0].workspace_name, `${'Notification module'} workspace`);
  await pool.query('UPDATE invitations SET accepted_at=now() WHERE id=$1', [invitation.rows[0].id]);
  assert.equal((await api('GET', '/api/me/notifications', { headers: { Cookie: fixture.ownerCookie } })).json.unreadCount, 1);
});

test('task attachments enforce upload limits, safe download headers, and workspace isolation', async () => {
  const fixture = await createProjectFixture('Attachment module');
  const taskRecord = await createProjectTask(fixture, fixture.project, 'Attachment target');
  const member = await addWorkspaceRole(fixture.workspaceId, 'member', 'attachment-member');
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'attachment-viewer');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };

  const missingOrigin = new FormData();
  missingOrigin.append('file', new Blob(['not uploaded']), 'missing-origin.txt');
  const noOriginResponse = await fetch(`${base}/api/tasks/${taskRecord.id}/attachments`, {
    method: 'POST',
    headers: { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId },
    body: missingOrigin,
  });
  assert.equal(noOriginResponse.status, 403);

  const deniedUpload = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'viewer.txt', contents: 'viewer upload' },
    { cookie: viewer.cookie, workspaceId: fixture.workspaceId },
  );
  assert.equal(deniedUpload.status, 403);

  const scriptUpload = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'payload.html', type: 'text/html', contents: '<script>window.pwned=true</script>' },
    { cookie: fixture.ownerCookie, workspaceId: fixture.workspaceId },
  );
  assert.equal(scriptUpload.status, 201);
  assert.equal(scriptUpload.json.attachment.content_type, 'application/octet-stream');
  const scriptId = scriptUpload.json.attachment.id;
  const memberUpload = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'member.txt', contents: 'member upload' },
    { cookie: member.cookie, workspaceId: fixture.workspaceId },
  );
  assert.equal(memberUpload.status, 201);
  const safeDownload = await fetch(`${base}/api/attachments/${scriptId}?workspaceId=${fixture.workspaceId}&inline=1`, {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(safeDownload.status, 200);
  assert.equal(safeDownload.headers.get('content-type'), 'application/octet-stream');
  assert.match(safeDownload.headers.get('content-disposition'), /^attachment;/);
  assert.equal(safeDownload.headers.get('x-content-type-options'), 'nosniff');
  assert.match(safeDownload.headers.get('content-security-policy'), /sandbox/);
  assert.equal(Buffer.from(await safeDownload.arrayBuffer()).toString(), '<script>window.pwned=true</script>');

  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const pngUpload = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'preview.png', type: 'text/html', contents: pngBytes },
    { cookie: fixture.ownerCookie, workspaceId: fixture.workspaceId },
  );
  assert.equal(pngUpload.status, 201);
  assert.equal(pngUpload.json.attachment.content_type, 'image/png');
  const inlineImage = await fetch(`${base}/api/attachments/${pngUpload.json.attachment.id}?workspaceId=${fixture.workspaceId}&inline=1`, {
    headers: { Cookie: fixture.ownerCookie },
  });
  assert.equal(inlineImage.status, 200);
  assert.match(inlineImage.headers.get('content-disposition'), /^inline;/);
  assert.equal(inlineImage.headers.get('content-type'), 'image/png');

  const viewerList = await api('GET', `/api/tasks/${taskRecord.id}/attachments`, {
    headers: { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(viewerList.status, 200);
  assert.equal(viewerList.json.attachments.length, 3);
  const viewerDownload = await fetch(`${base}/api/attachments/${scriptId}?workspaceId=${fixture.workspaceId}`, {
    headers: { Cookie: viewer.cookie },
  });
  assert.equal(viewerDownload.status, 200);
  assert.match(viewerDownload.headers.get('content-disposition'), /^attachment;/);
  assert.equal(Buffer.from(await viewerDownload.arrayBuffer()).toString(), '<script>window.pwned=true</script>');

  const tooLarge = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'large.bin', contents: Buffer.alloc(10 * 1024 * 1024 + 1) },
    { cookie: fixture.ownerCookie, workspaceId: fixture.workspaceId },
  );
  assert.equal(tooLarge.status, 413);
  assert.match(tooLarge.json.error, /10 MB/);

  for (let index = 3; index < 25; index++) {
    const uploaded = await uploadAttachment(
      `/api/tasks/${taskRecord.id}/attachments`,
      { name: `file-${index}.txt`, contents: 'x' },
      { cookie: fixture.ownerCookie, workspaceId: fixture.workspaceId },
    );
    assert.equal(uploaded.status, 201);
  }
  const overTaskLimit = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'file-26.txt', contents: 'x' },
    { cookie: fixture.ownerCookie, workspaceId: fixture.workspaceId },
  );
  assert.equal(overTaskLimit.status, 413);
  assert.match(overTaskLimit.json.error, /at most 25 files/);

  const quotaTask = await createProjectTask(fixture, fixture.project, 'Quota target');
  const originalQuota = process.env.ATTACHMENT_LIMIT_MB;
  process.env.ATTACHMENT_LIMIT_MB = '1';
  try {
    const overQuota = await uploadAttachment(
      `/api/tasks/${quotaTask.id}/attachments`,
      { name: 'quota.bin', contents: Buffer.alloc(1024 * 1024) },
      { cookie: fixture.ownerCookie, workspaceId: fixture.workspaceId },
    );
    assert.equal(overQuota.status, 413);
    assert.match(overQuota.json.error, /workspace storage quota/);
  } finally {
    if (originalQuota === undefined) delete process.env.ATTACHMENT_LIMIT_MB;
    else process.env.ATTACHMENT_LIMIT_MB = originalQuota;
  }

  const history = await api('GET', `/api/tasks/${taskRecord.id}/history`, { headers });
  assert.ok(history.json.history.some((entry) => entry.action === 'attached_file'));

  const foreign = await createProjectFixture('Attachment foreign');
  const foreignMember = await addWorkspaceRole(foreign.workspaceId, 'member', 'attachment-foreign');
  const foreignHeaders = { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreign.workspaceId };
  const foreignTask = await api('GET', `/api/tasks/${taskRecord.id}/attachments`, { headers: foreignHeaders });
  const unknownTask = await api('GET', `/api/tasks/${crypto.randomUUID()}/attachments`, { headers: foreignHeaders });
  assert.equal(foreignTask.status, 404);
  assert.deepEqual(foreignTask.json, unknownTask.json);
  const foreignDownload = await api('GET', `/api/attachments/${scriptId}`, {
    headers: { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreign.workspaceId },
  });
  const unknownDownload = await api('GET', `/api/attachments/${crypto.randomUUID()}`, {
    headers: { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreign.workspaceId },
  });
  assert.equal(foreignDownload.status, 404);
  assert.deepEqual(foreignDownload.json, unknownDownload.json);
  const foreignUpload = await uploadAttachment(
    `/api/tasks/${taskRecord.id}/attachments`,
    { name: 'foreign.txt', contents: 'x' },
    { cookie: foreignMember.cookie, workspaceId: foreign.workspaceId },
  );
  const unknownUpload = await uploadAttachment(
    `/api/tasks/${crypto.randomUUID()}/attachments`,
    { name: 'unknown.txt', contents: 'x' },
    { cookie: foreignMember.cookie, workspaceId: foreign.workspaceId },
  );
  assert.equal(foreignUpload.status, 404);
  assert.deepEqual(foreignUpload.json, unknownUpload.json);
});

test('workspace reports reconcile task data and shared dashboards stay read-only and scoped', async () => {
  const fixture = await createProjectFixture('Reports module');
  const reportUser = await addWorkspaceRole(fixture.workspaceId, 'member', 'reports-assignee');
  const today = localDate('Africa/Lagos');
  const offsetDay = (offset) => {
    const date = new Date(`${today}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const openTask = await createProjectTask(fixture, fixture.project, 'Assigned open', task({
    day: offsetDay(3), assigneeId: reportUser.id, priority: 'high',
  }));
  const dueTask = await createProjectTask(fixture, fixture.project, 'Assigned today', task({
    day: today, assigneeId: reportUser.id, priority: 'urgent',
  }));
  const overdueTask = await createProjectTask(fixture, fixture.project, 'Assigned overdue', task({
    day: offsetDay(-2), assigneeId: reportUser.id,
  }));
  const doneTask = await createProjectTask(fixture, fixture.project, 'Done this week', task({
    assigneeId: reportUser.id,
  }));
  const unassignedTask = await createProjectTask(fixture, fixture.project, 'Unassigned open', task({ day: offsetDay(5) }));
  await pool.query(
    `UPDATE docs
     SET data=data || jsonb_build_object('status','done','doneAt',$1::bigint),
         project_status_id=(SELECT id FROM project_statuses WHERE project_id=$2 AND category='done' LIMIT 1)
     WHERE coll='tasks' AND id=$3 AND workspace_id=$4`,
    [Date.now(), fixture.project.id, doneTask.id, fixture.workspaceId],
  );
  const reportResponse = await api('GET', `/api/workspaces/${fixture.workspaceId}/reports`, {
    headers: { Cookie: reportUser.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(reportResponse.status, 200);
  assert.deepEqual(reportResponse.json.summary, {
    myOpen: 3,
    dueToday: 1,
    overdue: 1,
    doneThisWeek: 1,
    unassignedOpen: 1,
  });
  assert.equal(reportResponse.json.today, today);
  assert.deepEqual(reportResponse.json.projects.map(({ total, completed, percent }) => ({ total, completed, percent })), [
    { total: 5, completed: 1, percent: 20 },
  ]);
  assert.equal(reportResponse.json.workload.find((member) => member.userId === reportUser.id).openTasks, 3);
  assert.ok(reportResponse.json.activity.some((entry) => entry.task_id === unassignedTask.id));
  assert.equal(reportResponse.json.activity.length, 5);
  assert.ok(reportResponse.json.taskMetrics.some((entry) => entry.id === openTask.id));
  assert.ok(reportResponse.json.taskMetrics.some((entry) => entry.id === overdueTask.id));
  const myTasks = await api('GET', '/api/me/tasks', {
    headers: { Cookie: reportUser.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(myTasks.status, 200);
  assert.equal(myTasks.json.tasks.filter((item) => item.group === 'today' && !['done', 'merged', 'closed'].includes(item.status)).length, reportResponse.json.summary.dueToday);
  assert.equal(myTasks.json.tasks.filter((item) => item.group === 'overdue').length, reportResponse.json.summary.overdue);
  assert.equal(myTasks.json.tasks.filter((item) => item.group === 'done-this-week').length, reportResponse.json.summary.doneThisWeek);

  const configuration = {
    widgets: ['summary', 'status', 'assignee', 'priority', 'time'],
    filters: { status: 'all', priority: 'all', assigneeId: 'all', dueFrom: '', dueTo: '' },
  };
  const privateDashboard = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'Private review', isShared: false, configuration },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(privateDashboard.status, 201);
  const sharedDashboard = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'Team overview', isShared: true, configuration },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(sharedDashboard.status, 201);
  const createAudit = await pool.query(
    "SELECT 1 FROM audit_log WHERE workspace_id=$1 AND target_id=$2 AND action='create_workspace_dashboard'",
    [fixture.workspaceId, sharedDashboard.json.dashboard.id],
  );
  assert.equal(createAudit.rowCount, 1);
  const createEvent = await pool.query(
    "SELECT 1 FROM domain_events WHERE workspace_id=$1 AND aggregate_id=$2 AND event_type='dashboard.created'",
    [fixture.workspaceId, sharedDashboard.json.dashboard.id],
  );
  assert.equal(createEvent.rowCount, 1);
  const duplicateDashboard = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'team OVERVIEW', isShared: true, configuration },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(duplicateDashboard.status, 409);

  const member = await addWorkspaceRole(fixture.workspaceId, 'member', 'reports-member');
  const memberHeaders = { Cookie: member.cookie, 'X-Workspace-Id': fixture.workspaceId };
  const memberDashboard = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'Member private', isShared: false, configuration },
    headers: memberHeaders,
  });
  assert.equal(memberDashboard.status, 201);
  const hiddenPrivate = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards/${privateDashboard.json.dashboard.id}`, { headers: memberHeaders });
  const unknownForMember = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards/${crypto.randomUUID()}`, { headers: memberHeaders });
  assert.equal(hiddenPrivate.status, 404);
  assert.deepEqual(hiddenPrivate.json, unknownForMember.json);
  const memberShared = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`, { headers: memberHeaders });
  assert.equal(memberShared.status, 200);
  assert.equal(memberShared.json.dashboard.canEdit, false);
  const memberSharedEdit = await api('PATCH', `/api/workspaces/${fixture.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`, {
    body: { name: 'Shared edit attempt', isShared: false, configuration },
    headers: memberHeaders,
  });
  assert.equal(memberSharedEdit.status, 403);
  const memberSharedDelete = await api('DELETE', `/api/workspaces/${fixture.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`, {
    headers: memberHeaders,
  });
  assert.equal(memberSharedDelete.status, 403);
  for (const method of ['PATCH', 'DELETE']) {
    const hiddenResponse = await api(method, `/api/workspaces/${fixture.workspaceId}/dashboards/${privateDashboard.json.dashboard.id}`, {
      headers: memberHeaders,
      ...(method === 'PATCH' ? { body: { name: 'Hidden edit', isShared: false, configuration } } : {}),
    });
    const unknownResponse = await api(method, `/api/workspaces/${fixture.workspaceId}/dashboards/${crypto.randomUUID()}`, {
      headers: memberHeaders,
      ...(method === 'PATCH' ? { body: { name: 'Unknown edit', isShared: false, configuration } } : {}),
    });
    assert.equal(hiddenResponse.status, 404);
    assert.deepEqual(hiddenResponse.json, unknownResponse.json);
  }

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'reports-viewer');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId };
  const viewerDashboards = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards`, { headers: viewerHeaders });
  assert.equal(viewerDashboards.status, 200);
  assert.deepEqual(viewerDashboards.json.dashboards.map((item) => item.id), [sharedDashboard.json.dashboard.id]);
  assert.equal(viewerDashboards.json.dashboards[0].canEdit, false);
  const viewerShared = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`, { headers: viewerHeaders });
  assert.equal(viewerShared.status, 200);
  const viewerPrivate = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards/${privateDashboard.json.dashboard.id}`, { headers: viewerHeaders });
  const unknownPrivate = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards/${crypto.randomUUID()}`, { headers: viewerHeaders });
  assert.equal(viewerPrivate.status, 404);
  assert.deepEqual(viewerPrivate.json, unknownPrivate.json);
  const viewerCreate = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'Denied', isShared: false, configuration },
    headers: viewerHeaders,
  });
  assert.equal(viewerCreate.status, 403);
  const viewerEdit = await api('PATCH', `/api/workspaces/${fixture.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`, {
    body: { name: 'Not allowed', isShared: true, configuration },
    headers: viewerHeaders,
  });
  assert.equal(viewerEdit.status, 403);

  const editedDashboard = await api('PATCH', `/api/workspaces/${fixture.workspaceId}/dashboards/${privateDashboard.json.dashboard.id}`, {
    body: {
      name: 'Private review updated',
      isShared: true,
      configuration: { widgets: ['status'], filters: { status: 'todo', priority: 'high', assigneeId: reportUser.id, dueFrom: today, dueTo: offsetDay(4) } },
    },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(editedDashboard.status, 200);
  const updateEvent = await pool.query(
    "SELECT 1 FROM domain_outbox o JOIN domain_events e ON e.id=o.event_id WHERE e.workspace_id=$1 AND e.aggregate_id=$2 AND e.event_type='dashboard.updated'",
    [fixture.workspaceId, privateDashboard.json.dashboard.id],
  );
  assert.equal(updateEvent.rowCount, 1);
  assert.deepEqual(editedDashboard.json.dashboard.configuration.filters, {
    status: 'todo',
    priority: 'high',
    assigneeId: reportUser.id,
    dueFrom: today,
    dueTo: offsetDay(4),
  });
  const invalidConfiguration = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'Invalid', isShared: false, configuration: { widgets: ['script'], filters: {} } },
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(invalidConfiguration.status, 400);
  assert.equal((await api('DELETE', `/api/workspaces/${fixture.workspaceId}/dashboards/${privateDashboard.json.dashboard.id}`, {
    headers: { Cookie: fixture.ownerCookie, Origin: fixture.origin, 'X-Workspace-Id': fixture.workspaceId },
  })).status, 200);
  assert.equal((await pool.query(
    "SELECT 1 FROM audit_log WHERE workspace_id=$1 AND target_id=$2 AND action='delete_workspace_dashboard'",
    [fixture.workspaceId, privateDashboard.json.dashboard.id],
  )).rowCount, 1);

  const foreign = await createProjectFixture('Reports foreign');
  const foreignMember = await addWorkspaceRole(foreign.workspaceId, 'member', 'reports-foreign');
  const foreignHeaders = { Cookie: foreignMember.cookie, 'X-Workspace-Id': foreign.workspaceId };
  const foreignReports = await api('GET', `/api/workspaces/${fixture.workspaceId}/reports`, { headers: foreignHeaders });
  const unknownReports = await api('GET', `/api/workspaces/${crypto.randomUUID()}/reports`, { headers: foreignHeaders });
  assert.equal(foreignReports.status, 404);
  assert.deepEqual(foreignReports.json, unknownReports.json);
  const foreignDashboardList = await api('GET', `/api/workspaces/${fixture.workspaceId}/dashboards`, { headers: foreignHeaders });
  const unknownDashboardList = await api('GET', `/api/workspaces/${crypto.randomUUID()}/dashboards`, { headers: foreignHeaders });
  assert.equal(foreignDashboardList.status, 404);
  assert.deepEqual(foreignDashboardList.json, unknownDashboardList.json);
  const foreignDashboardCreate = await api('POST', `/api/workspaces/${fixture.workspaceId}/dashboards`, {
    body: { name: 'Foreign', isShared: false, configuration },
    headers: foreignHeaders,
  });
  const unknownDashboardCreate = await api('POST', `/api/workspaces/${crypto.randomUUID()}/dashboards`, {
    body: { name: 'Unknown', isShared: false, configuration },
    headers: foreignHeaders,
  });
  assert.equal(foreignDashboardCreate.status, 404);
  assert.deepEqual(foreignDashboardCreate.json, unknownDashboardCreate.json);
  const foreignDashboardPaths = [
    ['GET', `/api/workspaces/${foreign.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`],
    ['PATCH', `/api/workspaces/${foreign.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`],
    ['DELETE', `/api/workspaces/${foreign.workspaceId}/dashboards/${sharedDashboard.json.dashboard.id}`],
  ];
  for (const [method, path] of foreignDashboardPaths) {
    const unknownId = crypto.randomUUID();
    const foreignResponse = await api(method, path, {
      headers: foreignHeaders,
      ...(method === 'PATCH' ? { body: { name: 'Foreign edit', isShared: false, configuration } } : {}),
    });
    const unknownResponse = await api(method, `/api/workspaces/${foreign.workspaceId}/dashboards/${unknownId}`, {
      headers: foreignHeaders,
      ...(method === 'PATCH' ? { body: { name: 'Unknown edit', isShared: false, configuration } } : {}),
    });
    assert.equal(foreignResponse.status, 404);
    assert.deepEqual(foreignResponse.json, unknownResponse.json);
  }
});

test('subtasks support status, workspace-member assignees, progress rollup, and scoped access', async () => {
  const fixture = await createProjectFixture('Subtask module');
  const taskRecord = await createProjectTask(fixture, fixture.project, 'Parent across project API');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };
  const created = await api('POST', `/api/tasks/${taskRecord.id}/subtasks`, {
    body: { title: 'Review acceptance', status: 'doing', assigneeId: fixture.ownerId },
    headers,
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.subtask.status, 'doing');
  assert.equal(created.json.subtask.done, false);

  const fetched = await api('GET', `/api/tasks/${taskRecord.id}/subtasks`, { headers });
  assert.equal(fetched.status, 200);
  assert.equal(fetched.json.subtasks[0].assigneeName, 'Owner');
  assert.equal(fetched.json.subtasks[0].status, 'doing');
  const completed = await api('PATCH', `/api/tasks/${taskRecord.id}/subtasks/${created.json.subtask.id}`, {
    body: { data: { status: 'done' } },
    headers,
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.json.subtask.done, true);

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'subtask-read');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId };
  assert.equal((await api('GET', `/api/tasks/${taskRecord.id}/subtasks`, { headers: viewerHeaders })).status, 200);
  assert.equal((await api('PATCH', `/api/tasks/${taskRecord.id}/subtasks/${created.json.subtask.id}`, {
    body: { data: { title: 'Denied update' } },
    headers: viewerHeaders,
  })).status, 403);

  const foreignWorkspace = await createProjectFixture('Subtask isolation');
  const foreignHeaders = { Cookie: foreignWorkspace.ownerCookie, 'X-Workspace-Id': foreignWorkspace.workspaceId };
  const foreign = await api('GET', `/api/tasks/${taskRecord.id}/subtasks`, { headers: foreignHeaders });
  const unknown = await api('GET', '/api/tasks/unknown-subtask-parent/subtasks', { headers: foreignHeaders });
  assert.equal(foreign.status, 404);
  assert.deepEqual(foreign.json, unknown.json);
});

test('relations work across same-workspace projects, display direction, and reject every blocking cycle', async () => {
  const fixture = await createProjectFixture('Relations module');
  const otherProject = await createProjectInWorkspace(fixture, 'Relations across projects');
  const [first, second, third] = await Promise.all([
    createProjectTask(fixture, fixture.project, 'First relation task'),
    createProjectTask(fixture, otherProject, 'Second relation task'),
    createProjectTask(fixture, fixture.project, 'Third relation task'),
  ]);
  const extendedChain = await Promise.all(Array.from({ length: 4 }, (_, index) => (
    createProjectTask(fixture, index % 2 ? otherProject : fixture.project, `Blocking chain ${index + 4}`)
  )));
  const chain = [first, second, third, ...extendedChain];
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };
  const addRelation = (taskId, body, requestHeaders = headers) => api(
    'POST',
    `/api/tasks/${taskId}/relations`,
    { body, headers: requestHeaders },
  );
  const firstEdge = await addRelation(first.id, { relatedTaskId: second.id, type: 'blocks' });
  assert.equal(firstEdge.status, 201);
  assert.ok(firstEdge.json.relationId);
  assert.equal((await addRelation(second.id, { relatedTaskId: third.id, type: 'blocks' })).status, 201);
  const rejectedShortCycle = await addRelation(third.id, { relatedTaskId: first.id, type: 'blocks' });
  assert.equal(rejectedShortCycle.status, 400);
  assert.match(rejectedShortCycle.json.error, /cycle/i);
  const rejectedShortEdge = await pool.query(
    `SELECT 1 FROM task_relations WHERE workspace_id=$1 AND source_task_id=$2 AND target_task_id=$3`,
    [fixture.workspaceId, third.id, first.id],
  );
  assert.equal(rejectedShortEdge.rowCount, 0);
  for (let index = 2; index < chain.length - 1; index++) {
    assert.equal((await addRelation(chain[index].id, { relatedTaskId: chain[index + 1].id, type: 'blocks' })).status, 201);
  }
  const rejectedCycle = await addRelation(chain.at(-1).id, { relatedTaskId: first.id, type: 'blocks' });
  assert.equal(rejectedCycle.status, 400);
  assert.match(rejectedCycle.json.error, /cycle/i);
  const rejectedEdge = await pool.query(
    `SELECT 1 FROM task_relations WHERE workspace_id=$1 AND source_task_id=$2 AND target_task_id=$3`,
    [fixture.workspaceId, chain.at(-1).id, first.id],
  );
  assert.equal(rejectedEdge.rowCount, 0);
  assert.equal((await addRelation(first.id, { relatedTaskId: first.id, type: 'related_to' })).status, 400);
  assert.equal((await addRelation(first.id, { relatedTaskId: second.id, type: 'unknown' })).status, 400);
  assert.equal((await addRelation(first.id, { relatedTaskId: second.id, type: 'blocks' })).status, 409);

  const blockedBy = await api('GET', `/api/tasks/${second.id}/relations`, { headers });
  assert.ok(blockedBy.json.relations.some((relation) => relation.type === 'blocked_by' && relation.otherTaskId === first.id));
  assert.ok(blockedBy.json.relations.some((relation) => relation.type === 'blocks' && relation.otherTaskId === third.id));
  const candidates = await api('GET', `/api/tasks/${first.id}/relations?q=Second`, { headers });
  assert.ok(candidates.json.candidates.some((candidate) => candidate.id === second.id));
  assert.equal(candidates.json.candidates.find((candidate) => candidate.id === second.id).projectKey, otherProject.key);

  const related = await addRelation(first.id, { relatedTaskId: third.id, type: 'related_to' });
  const duplicate = await addRelation(first.id, { relatedTaskId: third.id, type: 'duplicates' });
  assert.equal(related.status, 201);
  assert.equal(duplicate.status, 201);
  const thirdRelations = await api('GET', `/api/tasks/${third.id}/relations`, { headers });
  assert.ok(thirdRelations.json.relations.some((relation) => relation.type === 'related_to' && relation.otherTaskId === first.id));
  assert.ok(thirdRelations.json.relations.some((relation) => relation.type === 'duplicated_by' && relation.otherTaskId === first.id));

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'relation-read');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId };
  assert.equal((await api('GET', `/api/tasks/${first.id}/relations`, { headers: viewerHeaders })).status, 200);
  assert.equal((await addRelation(first.id, { relatedTaskId: third.id, type: 'related_to' }, viewerHeaders)).status, 403);
  assert.equal((await api('DELETE', `/api/relations/${firstEdge.json.relationId}`, { headers: viewerHeaders })).status, 403);

  const relationAudit = await pool.query(
    `SELECT count(*)::int AS count FROM audit_log
     WHERE workspace_id=$1 AND action='create_task_relation' AND target_id=$2`,
    [fixture.workspaceId, firstEdge.json.relationId],
  );
  assert.equal(relationAudit.rows[0].count, 1);
  const relationEvent = await pool.query(
    `SELECT e.event_type,o.destination FROM domain_events e
     JOIN domain_outbox o ON o.event_id=e.id
     WHERE e.workspace_id=$1 AND e.event_type='task.relation_added'
       AND e.aggregate_id=$2`,
    [fixture.workspaceId, first.id],
  );
  assert.ok(relationEvent.rows.some((event) => event.destination === 'domain'));

  const foreignWorkspace = await createProjectFixture('Relation isolation');
  const foreignTask = await createProjectTask(foreignWorkspace, foreignWorkspace.project, 'Foreign relation task');
  const foreignHeaders = { Cookie: foreignWorkspace.ownerCookie, 'X-Workspace-Id': foreignWorkspace.workspaceId };
  const foreignSource = await api('GET', `/api/tasks/${first.id}/relations`, { headers: foreignHeaders });
  const unknownSource = await api('GET', '/api/tasks/unknown-relation-task/relations', { headers: foreignHeaders });
  assert.equal(foreignSource.status, 404);
  assert.deepEqual(foreignSource.json, unknownSource.json);
  const foreignTarget = await api('POST', `/api/tasks/${foreignTask.id}/relations`, {
    body: { relatedTaskId: first.id, type: 'blocks' },
    headers: foreignHeaders,
  });
  const unknownTarget = await api('POST', `/api/tasks/${foreignTask.id}/relations`, {
    body: { relatedTaskId: 'unknown-relation-task', type: 'blocks' },
    headers: foreignHeaders,
  });
  assert.equal(foreignTarget.status, 404);
  assert.deepEqual(foreignTarget.json, unknownTarget.json);

  assert.equal((await api('DELETE', `/api/relations/${firstEdge.json.relationId}`, { headers })).status, 200);
});

test('custom fields validate task values, clean removed choices, and enforce workspace roles', async () => {
  const fixture = await createProjectFixture('Custom fields');
  const taskRecord = await createProjectTask(fixture, fixture.project, 'Custom field task');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId, Origin: fixture.origin };
  const projectPath = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
  const taskPath = `/api/tasks/${taskRecord.id}/custom-fields`;
  const createField = (body, requestHeaders = headers) => api('POST', `${projectPath}/custom-fields`, { body, headers: requestHeaders });
  const invalidChoice = await createField({ name: 'Release Stage', fieldType: 'choice', choices: [] });
  assert.equal(invalidChoice.status, 400);
  assert.match(invalidChoice.json.error, /at least one choice/i);

  const choiceField = await createField({ name: 'Release Stage', fieldType: 'choice', choices: ['Open', 'Closed'] });
  assert.equal(choiceField.status, 201);
  assert.deepEqual(choiceField.json.field.choices, ['Open', 'Closed']);
  assert.equal((await createField({ name: 'release stage', fieldType: 'text' })).status, 409);

  const member = await addWorkspaceRole(fixture.workspaceId, 'member', 'custom-field-editor');
  const memberHeaders = { Cookie: member.cookie, 'X-Workspace-Id': fixture.workspaceId, Origin: fixture.origin };
  assert.equal((await createField({ name: 'Member field', fieldType: 'text' }, memberHeaders)).status, 403);
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'custom-field-reader');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId, Origin: fixture.origin };
  const readOnly = await api('GET', taskPath, { headers: viewerHeaders });
  assert.equal(readOnly.status, 200);
  assert.equal((await api('PUT', `${taskPath}/${choiceField.json.field.id}`, {
    body: { value: 'Open' },
    headers: viewerHeaders,
  })).status, 403);

  assert.equal((await api('PUT', `${taskPath}/${choiceField.json.field.id}`, {
    body: { value: 'Open' },
    headers: memberHeaders,
  })).status, 200);
  const invalidValue = await api('PUT', `${taskPath}/${choiceField.json.field.id}`, {
    body: { value: 'In progress' },
    headers: memberHeaders,
  });
  assert.equal(invalidValue.status, 400);
  assert.match(invalidValue.json.error, /Release Stage/);

  const projectTasks = await api('GET', `${projectPath}/tasks`, { headers: memberHeaders });
  assert.equal(projectTasks.status, 200);
  assert.equal(projectTasks.json.tasks.find((item) => item.id === taskRecord.id).customFieldValues[choiceField.json.field.id], 'Open');
  const savedFieldView = await api('POST', `${projectPath}/field-views`, {
    body: { name: 'Open release tasks', fieldFilters: { [choiceField.json.field.id]: 'Open' } },
    headers: memberHeaders,
  });
  assert.equal(savedFieldView.status, 201);
  const savedViews = await api('GET', `${projectPath}/field-views`, { headers: memberHeaders });
  assert.ok(savedViews.json.views.some((view) => view.id === savedFieldView.json.view.id));
  assert.equal((await api('POST', `${projectPath}/field-views`, {
    body: { name: 'Invalid field view', fieldFilters: { '00000000-0000-4000-8000-000000000000': 'Open' } },
    headers: memberHeaders,
  })).status, 400);
  assert.equal((await api('DELETE', `${projectPath}/field-views/${savedFieldView.json.view.id}`, {
    headers: viewerHeaders,
  })).status, 403);

  const removedChoice = await api('PATCH', `${projectPath}/custom-fields/${choiceField.json.field.id}`, {
    body: { choices: ['Closed'] },
    headers,
  });
  assert.equal(removedChoice.status, 200);
  assert.deepEqual(removedChoice.json.field.choices, ['Closed']);
  const cleanedChoiceValue = await pool.query(
    'SELECT 1 FROM task_custom_field_values WHERE field_id=$1 AND task_id=$2',
    [choiceField.json.field.id, taskRecord.id],
  );
  assert.equal(cleanedChoiceValue.rowCount, 0);
  const cleanedView = await pool.query(
    `SELECT 1 FROM project_field_views
     WHERE id=$1 AND field_filters ? $2 AND field_filters->>$2='Open'`,
    [savedFieldView.json.view.id, choiceField.json.field.id],
  );
  assert.equal(cleanedView.rowCount, 0);

  const numberField = await createField({ name: 'Effort', fieldType: 'number' });
  const invalidNumber = await api('PUT', `${taskPath}/${numberField.json.field.id}`, {
    body: { value: 'large' },
    headers: memberHeaders,
  });
  assert.equal(invalidNumber.status, 400);
  assert.match(invalidNumber.json.error, /Effort/);
  assert.equal((await api('PUT', `${taskPath}/${numberField.json.field.id}`, {
    body: { value: 4.5 },
    headers: memberHeaders,
  })).status, 200);
  assert.equal((await api('PUT', `${taskPath}/${numberField.json.field.id}`, {
    body: { value: null },
    headers: memberHeaders,
  })).status, 200);

  const dateField = await createField({ name: 'Target date', fieldType: 'date' });
  assert.equal((await api('PUT', `${taskPath}/${dateField.json.field.id}`, {
    body: { value: '2026-02-31' },
    headers: memberHeaders,
  })).status, 400);
  assert.equal((await api('PUT', `${taskPath}/${dateField.json.field.id}`, {
    body: { value: '2026-02-28' },
    headers: memberHeaders,
  })).status, 200);
  const checkboxField = await createField({ name: 'Customer approved', fieldType: 'checkbox' });
  assert.equal((await api('PUT', `${taskPath}/${checkboxField.json.field.id}`, {
    body: { value: 'true' },
    headers: memberHeaders,
  })).status, 400);
  assert.equal((await api('PUT', `${taskPath}/${checkboxField.json.field.id}`, {
    body: { value: true },
    headers: memberHeaders,
  })).status, 200);

  const defaultProject = await pool.query(
    'SELECT id FROM projects WHERE workspace_id=$1 AND is_legacy_default',
    [fixture.workspaceId],
  );
  assert.equal(defaultProject.rowCount, 1);
  const legacyTask = await api('POST', '/api/tasks', {
    body: { data: task({ title: 'Legacy custom field task' }) },
    headers,
  });
  assert.equal(legacyTask.status, 201);
  const legacyProjectPath = `/api/workspaces/${fixture.workspaceId}/projects/${defaultProject.rows[0].id}`;
  const legacyField = await api('POST', `${legacyProjectPath}/custom-fields`, {
    body: { name: 'Release train', fieldType: 'choice', choices: ['Alpha', 'Beta'] },
    headers,
  });
  assert.equal(legacyField.status, 201);
  assert.equal((await api('PUT', `/api/tasks/${legacyTask.json.id}/custom-fields/${legacyField.json.field.id}`, {
    body: { value: 'Beta' },
    headers,
  })).status, 200);
  const syncedTasks = await api('GET', '/api/sync', { headers });
  assert.ok(syncedTasks.json.customFields.some((field) => field.id === legacyField.json.field.id));
  assert.equal(
    syncedTasks.json.tasks.find((item) => item.id === legacyTask.json.id).data.customFieldValues[legacyField.json.field.id],
    'Beta',
  );

  const foreignWorkspace = await createProjectFixture('Custom field isolation');
  const foreignTask = await createProjectTask(foreignWorkspace, foreignWorkspace.project, 'Foreign custom field task');
  const foreignOwner = await addWorkspaceRole(foreignWorkspace.workspaceId, 'owner', 'isolated-custom-fields');
  const foreignHeaders = { Cookie: foreignOwner.cookie, 'X-Workspace-Id': foreignWorkspace.workspaceId };
  const foreignTaskValues = await api('GET', taskPath, { headers: foreignHeaders });
  const unknownTaskValues = await api('GET', '/api/tasks/unknown-custom-field-task/custom-fields', { headers: foreignHeaders });
  assert.equal(foreignTaskValues.status, 404);
  assert.deepEqual(foreignTaskValues.json, unknownTaskValues.json);
  const foreignTaskValue = await api('PUT', `${taskPath}/${choiceField.json.field.id}`, {
    body: { value: 'Closed' },
    headers: foreignHeaders,
  });
  const unknownTaskValue = await api('PUT', '/api/tasks/unknown-custom-field-task/custom-fields/00000000-0000-4000-8000-000000000000', {
    body: { value: 'Closed' },
    headers: foreignHeaders,
  });
  assert.equal(foreignTaskValue.status, 404);
  assert.deepEqual(foreignTaskValue.json, unknownTaskValue.json);
  const foreignProjectFields = await api('GET', `/api/workspaces/${foreignWorkspace.workspaceId}/projects/${fixture.project.id}/custom-fields`, { headers: foreignHeaders });
  const unknownProjectFields = await api('GET', `/api/workspaces/${foreignWorkspace.workspaceId}/projects/00000000-0000-4000-8000-000000000000/custom-fields`, { headers: foreignHeaders });
  assert.equal(foreignProjectFields.status, 404);
  assert.deepEqual(foreignProjectFields.json, unknownProjectFields.json);
  const foreignFieldView = await api('GET', `/api/workspaces/${foreignWorkspace.workspaceId}/projects/${fixture.project.id}/field-views`, { headers: foreignHeaders });
  const unknownFieldView = await api('GET', `/api/workspaces/${foreignWorkspace.workspaceId}/projects/00000000-0000-4000-8000-000000000000/field-views`, { headers: foreignHeaders });
  assert.equal(foreignFieldView.status, 404);
  assert.deepEqual(foreignFieldView.json, unknownFieldView.json);
  assert.notEqual(foreignTask.id, taskRecord.id);

  assert.equal((await api('DELETE', `${projectPath}/custom-fields/${choiceField.json.field.id}`, { headers })).status, 200);
  const removedFieldValue = await pool.query(
    'SELECT 1 FROM task_custom_field_values WHERE field_id=$1',
    [choiceField.json.field.id],
  );
  assert.equal(removedFieldValue.rowCount, 0);
  const fieldAudit = await pool.query(
    `SELECT count(*)::int AS count FROM audit_log
     WHERE workspace_id=$1 AND target_type='custom_field' AND target_id=$2`,
    [fixture.workspaceId, choiceField.json.field.id],
  );
  assert.ok(fieldAudit.rows[0].count >= 3);
  const fieldEvents = await pool.query(
    `SELECT count(*)::int AS count FROM domain_events e
     JOIN domain_outbox o ON o.event_id=e.id
     WHERE e.workspace_id=$1 AND e.aggregate_id=$2 AND e.event_type='project.custom_field_created'`,
    [fixture.workspaceId, fixture.project.id],
  );
  assert.ok(fieldEvents.rows[0].count >= 1);
});

test('board task positioning persists exact order and enforces writer permissions and workspace 404s', async () => {
  const fixture = await createProjectFixture('Board ordering');
  const first = await createProjectTask(fixture, fixture.project, 'First board task');
  const second = await createProjectTask(fixture, fixture.project, 'Second board task');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };

  const moved = await api('PUT', `/api/tasks/${second.id}/position`, {
    body: { status: 'todo', beforeTaskId: first.id },
    headers,
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.boardOrder, 0);
  assert.equal(moved.json.status, 'todo');
  const ordered = await pool.query(
    `SELECT id,data->>'boardOrder' AS board_order FROM docs
     WHERE coll='tasks' AND id=ANY($1::text[]) AND workspace_id=$2
     ORDER BY (data->>'boardOrder')::integer`,
    [[first.id, second.id], fixture.workspaceId],
  );
  assert.deepEqual(ordered.rows.map((row) => [row.id, row.board_order]), [
    [second.id, '0'],
    [first.id, '1'],
  ]);
  const audit = await pool.query(
    `SELECT 1 FROM audit_log
     WHERE workspace_id=$1 AND action='move_task_on_board' AND target_id=$2`,
    [fixture.workspaceId, second.id],
  );
  assert.equal(audit.rowCount, 1);
  const event = await pool.query(
    `SELECT 1 FROM domain_events
     WHERE workspace_id=$1 AND event_type='task.board_position_changed' AND aggregate_id=$2`,
    [fixture.workspaceId, second.id],
  );
  assert.equal(event.rowCount, 1);

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'board-position');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId };
  const denied = await api('PUT', `/api/tasks/${second.id}/position`, {
    body: { status: 'doing' },
    headers: viewerHeaders,
  });
  assert.equal(denied.status, 403);

  const other = await createProjectFixture('Foreign board ordering');
  const foreignTask = await createProjectTask(other, other.project, 'Foreign board task');
  const foreignOwner = await addWorkspaceRole(other.workspaceId, 'owner', 'board-position-foreign');
  const foreignHeaders = { Cookie: foreignOwner.cookie, 'X-Workspace-Id': other.workspaceId };
  const foreign = await api('PUT', `/api/tasks/${second.id}/position`, {
    body: { status: 'todo' },
    headers: foreignHeaders,
  });
  const unknown = await api('PUT', '/api/tasks/unknown-board-task/position', {
    body: { status: 'todo' },
    headers: foreignHeaders,
  });
  assert.equal(foreign.status, 404);
  assert.deepEqual(foreign.json, unknown.json);
  assert.notEqual(foreignTask.id, second.id);
});

test('project backlog creates scoped sprints, assigns tasks, validates points, and enforces roles', async () => {
  const fixture = await createProjectFixture('Backlog basics');
  const taskRecord = await createProjectTask(fixture, fixture.project, 'Backlog item');
  const root = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };

  const invalidDate = await api('POST', `${root}/sprints`, {
    body: { name: 'Invalid sprint', startDate: '2026-03-20', endDate: '2026-03-10' },
    headers,
  });
  assert.equal(invalidDate.status, 400);
  const invalidName = await api('POST', `${root}/sprints`, {
    body: { name: '   ' },
    headers,
  });
  assert.equal(invalidName.status, 400);

  const created = await api('POST', `${root}/sprints`, {
    body: { name: 'Sprint one', goal: 'Ship the backlog', startDate: '2026-03-10', endDate: '2026-03-20' },
    headers,
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.sprint.state, 'planned');
  const assignment = await api('PUT', `${root}/tasks/${taskRecord.id}/sprint`, {
    body: { sprintId: created.json.sprint.id },
    headers,
  });
  assert.equal(assignment.status, 200);
  assert.equal(assignment.json.sprintId, created.json.sprint.id);

  const points = await api('PATCH', `${root}/tasks/${taskRecord.id}/story-points`, {
    body: { storyPoints: 3.5 },
    headers,
  });
  assert.equal(points.status, 200);
  assert.equal((await api('PATCH', `${root}/tasks/${taskRecord.id}/story-points`, {
    body: { storyPoints: 1.23 },
    headers,
  })).status, 400);
  const listed = await api('GET', `${root}/tasks`, { headers });
  assert.equal(listed.status, 200);
  assert.equal(listed.json.tasks.find((item) => item.id === taskRecord.id).sprintId, created.json.sprint.id);
  assert.equal(Number(listed.json.tasks.find((item) => item.id === taskRecord.id).storyPoints), 3.5);

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'backlog');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId };
  const denied = await api('PUT', `${root}/tasks/${taskRecord.id}/sprint`, {
    body: { sprintId: null },
    headers: viewerHeaders,
  });
  assert.equal(denied.status, 403);

  const other = await createProjectFixture('Foreign backlog');
  const foreignOwner = await addWorkspaceRole(other.workspaceId, 'owner', 'backlog-foreign');
  const foreignHeaders = { Cookie: foreignOwner.cookie, 'X-Workspace-Id': other.workspaceId };
  const foreignProjectPath = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/tasks/${taskRecord.id}/sprint`;
  const unknownProjectPath = `/api/workspaces/${fixture.workspaceId}/projects/00000000-0000-4000-8000-000000000000/tasks/unknown-task/sprint`;
  const foreign = await api('PUT', foreignProjectPath, {
    body: { sprintId: created.json.sprint.id },
    headers: foreignHeaders,
  });
  const unknown = await api('PUT', unknownProjectPath, {
    body: { sprintId: created.json.sprint.id },
    headers: foreignHeaders,
  });
  assert.equal(foreign.status, 404);
  assert.deepEqual(foreign.json, unknown.json);
});

test('sprint lifecycle defaults dates, inherits assignments, snapshots completion, and records scoped events', async () => {
  const fixture = await createProjectFixture('Sprint lifecycle');
  const root = `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}`;
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };
  const createSprint = async (name, dates = {}) => {
    const response = await api('POST', `${root}/sprints`, {
      body: { name, goal: `${name} goal`, ...dates },
      headers,
    });
    assert.equal(response.status, 201);
    return response.json.sprint;
  };
  const activeSprint = await createSprint('Sprint lifecycle one');
  const destinationSprint = await createSprint('Sprint lifecycle two');
  const bulkTask = await createProjectTask(fixture, fixture.project, 'Bulk lifecycle task');
  const bulkAssignment = await api('PUT', `${root}/tasks/sprint`, {
    body: { taskIds: [bulkTask.id], sprintId: destinationSprint.id },
    headers,
  });
  assert.equal(bulkAssignment.status, 200);
  assert.equal((await api('PUT', `${root}/tasks/sprint`, {
    body: { taskIds: [bulkTask.id, bulkTask.id], sprintId: destinationSprint.id },
    headers,
  })).status, 400);
  const edited = await api('PATCH', `${root}/sprints/${activeSprint.id}`, {
    body: { name: 'Sprint lifecycle updated', goal: 'Updated goal' },
    headers,
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.sprint.name, 'Sprint lifecycle updated');

  const finishedTask = await api('POST', `${root}/tasks`, {
    body: {
      data: task({ title: 'Finished lifecycle task' }),
      sprintId: activeSprint.id,
    },
    headers,
  });
  assert.equal(finishedTask.status, 201);
  const finishedTaskId = finishedTask.json.id;
  const unfinishedTask = await createProjectTask(fixture, fixture.project, 'Unfinished lifecycle task');
  const assigned = await api('PUT', `${root}/tasks/${unfinishedTask.id}/sprint`, {
    body: { sprintId: activeSprint.id },
    headers,
  });
  assert.equal(assigned.status, 200);
  await pool.query(
    `UPDATE docs SET data=jsonb_set(data,'{status}','"done"'::jsonb)
     WHERE coll='tasks' AND id=$1 AND workspace_id=$2`,
    [finishedTaskId, fixture.workspaceId],
  );
  assert.equal((await api('PATCH', `${root}/tasks/${finishedTaskId}/story-points`, {
    body: { storyPoints: 3 },
    headers,
  })).status, 200);
  assert.equal((await api('PATCH', `${root}/tasks/${unfinishedTask.id}/story-points`, {
    body: { storyPoints: 5 },
    headers,
  })).status, 200);

  const subtask = await api('POST', `/api/tasks/${unfinishedTask.id}/subtasks`, {
    body: { title: 'Inherited lifecycle subtask' },
    headers,
  });
  assert.equal(subtask.status, 201);
  const inherited = await pool.query(
    `SELECT sprint_id FROM sprint_task_assignments
     WHERE coll='subtasks' AND task_id=$1 AND workspace_id=$2 AND project_id=$3`,
    [subtask.json.subtask.id, fixture.workspaceId, fixture.project.id],
  );
  assert.equal(inherited.rows[0].sprint_id, activeSprint.id);

  const started = await api('POST', `${root}/sprints/${activeSprint.id}/start`, { headers });
  assert.equal(started.status, 200);
  assert.equal(started.json.sprint.state, 'active');
  const startDate = new Date(started.json.sprint.start_date);
  const endDate = new Date(started.json.sprint.end_date);
  assert.equal((endDate - startDate) / 86_400_000, 14);
  assert.equal((await api('POST', `${root}/sprints/${destinationSprint.id}/start`, { headers })).status, 409);

  const completed = await api('POST', `${root}/sprints/${activeSprint.id}/complete`, {
    body: { destinationSprintId: destinationSprint.id },
    headers,
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.json.sprint.state, 'completed');
  assert.deepEqual(completed.json.totals, {
    tasks: 2,
    done: 1,
    storyPoints: 8,
    doneStoryPoints: 3,
  });
  const snapshot = completed.json.sprint.completed_snapshot;
  assert.equal(snapshot.tasks.length, 2);
  assert.equal(snapshot.tasks.find((item) => item.id === finishedTaskId).status, 'done');
  assert.equal(snapshot.tasks.find((item) => item.id === unfinishedTask.id).subtasks[0].title, 'Inherited lifecycle subtask');

  assert.equal((await api('PATCH', `${root}/sprints/${activeSprint.id}`, {
    body: { name: 'Cannot edit completed' },
    headers,
  })).status, 409);
  assert.equal((await api('PATCH', `${root}/tasks/${finishedTaskId}/story-points`, {
    body: { storyPoints: 4 },
    headers,
  })).status, 409);
  assert.equal((await api('PUT', `${root}/tasks/${finishedTaskId}/sprint`, {
    body: { sprintId: activeSprint.id },
    headers,
  })).status, 404);
  assert.equal((await api('POST', `/api/tasks/${finishedTaskId}/subtasks`, {
    body: { title: 'Rejected completed sprint subtask' },
    headers,
  })).status, 409);

  const assignments = await pool.query(
    `SELECT coll,task_id,sprint_id FROM sprint_task_assignments
     WHERE workspace_id=$1 AND project_id=$2 AND task_id=ANY($3::text[])`,
    [fixture.workspaceId, fixture.project.id, [finishedTaskId, unfinishedTask.id, subtask.json.subtask.id]],
  );
  assert.equal(assignments.rows.find((row) => row.task_id === finishedTaskId).sprint_id, activeSprint.id);
  assert.ok(assignments.rows
    .filter((row) => [unfinishedTask.id, subtask.json.subtask.id].includes(row.task_id))
    .every((row) => row.sprint_id === destinationSprint.id));

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'sprint-lifecycle');
  const viewerHeaders = { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId };
  assert.equal((await api('DELETE', `${root}/sprints/${destinationSprint.id}`, {
    headers: viewerHeaders,
  })).status, 403);
  assert.equal((await api('PUT', `${root}/tasks/sprint`, {
    body: { taskIds: [bulkTask.id], sprintId: destinationSprint.id },
    headers: viewerHeaders,
  })).status, 403);

  const other = await createProjectFixture('Foreign sprint lifecycle');
  const foreignOwner = await addWorkspaceRole(other.workspaceId, 'owner', 'sprint-lifecycle-foreign');
  const foreignHeaders = { Cookie: foreignOwner.cookie, 'X-Workspace-Id': other.workspaceId };
  const foreign = await api('PATCH', `${root}/sprints/${destinationSprint.id}`, {
    body: { name: 'Foreign access' },
    headers: foreignHeaders,
  });
  const unknown = await api('PATCH', `${root}/sprints/00000000-0000-4000-8000-000000000000`, {
    body: { name: 'Unknown sprint' },
    headers: foreignHeaders,
  });
  assert.equal(foreign.status, 404);
  assert.deepEqual(foreign.json, unknown.json);

  assert.equal((await api('DELETE', `${root}/sprints/${destinationSprint.id}`, { headers })).status, 200);
  const removedAssignments = await pool.query(
    `SELECT sprint_id FROM sprint_task_assignments
     WHERE workspace_id=$1 AND project_id=$2 AND task_id=ANY($3::text[])`,
    [fixture.workspaceId, fixture.project.id, [unfinishedTask.id, subtask.json.subtask.id, bulkTask.id]],
  );
  assert.ok(removedAssignments.rows.every((row) => row.sprint_id === null));

  const audit = await pool.query(
    `SELECT action FROM audit_log
     WHERE workspace_id=$1 AND target_id=ANY($2::text[])
       AND action IN ('create_sprint','update_sprint','start_sprint','complete_sprint','delete_sprint')`,
    [fixture.workspaceId, [activeSprint.id, destinationSprint.id]],
  );
  assert.deepEqual(new Set(audit.rows.map((row) => row.action)), new Set([
    'create_sprint', 'update_sprint', 'start_sprint', 'complete_sprint', 'delete_sprint',
  ]));
  const events = await pool.query(
    `SELECT e.event_type FROM domain_outbox o
     JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.aggregate_id=ANY($2::text[])`,
    [fixture.workspaceId, [activeSprint.id, destinationSprint.id]],
  );
  assert.deepEqual(new Set(events.rows.map((row) => row.event_type)), new Set([
    'sprint.created', 'sprint.updated', 'sprint.started', 'sprint.completed', 'sprint.deleted',
  ]));
  const bulkEvent = await pool.query(
    `SELECT 1 FROM domain_outbox o
     JOIN domain_events e ON e.id=o.event_id
     WHERE e.workspace_id=$1 AND e.aggregate_id=$2 AND e.event_type='tasks.sprint_changed'`,
    [fixture.workspaceId, fixture.project.id],
  );
  assert.equal(bulkEvent.rowCount, 1);
});

test('My Tasks and Inbox aggregate assigned work only across the caller membership scope', async () => {
  assert.equal((await api('GET', '/api/me/tasks', { anonymous: true })).status, 401);
  const fixture = await createProjectFixture('My work');
  const secondProject = await createProjectInWorkspace(fixture, 'My work second project');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };
  const localDate = (timeZone, date = new Date()) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
  };
  const today = localDate('Africa/Lagos');
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayText = yesterday.toISOString().slice(0, 10);
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowText = tomorrow.toISOString().slice(0, 10);
  async function createAssigned(project, title, assigneeId, changes = {}) {
    const statusCategory = changes.status === 'doing' ? 'active' : changes.status;
    const statusId = statusCategory
      ? (await pool.query(
        'SELECT id FROM project_statuses WHERE project_id=$1 AND category=$2 ORDER BY position LIMIT 1',
        [project.id, statusCategory],
      )).rows[0]?.id
      : undefined;
    const response = await api('POST', `/api/workspaces/${fixture.workspaceId}/projects/${project.id}/tasks`, {
      body: { data: task({ title, owner: 'Owner', assigneeId, day: today, ...changes }), ...(statusId ? { statusId } : {}) },
      headers,
    });
    assert.equal(response.status, 201);
    return response.json.id;
  }
  const overdueTaskId = await createAssigned(fixture.project, 'Overdue assigned task', fixture.ownerId, { day: yesterdayText });
  const todayTaskId = await createAssigned(fixture.project, 'Due today assigned task', fixture.ownerId);
  const upcomingTaskId = await createAssigned(fixture.project, 'Upcoming assigned task', fixture.ownerId, { day: tomorrowText });
  const noDateTaskId = await createAssigned(secondProject, 'Undated assigned task', fixture.ownerId, { day: '' });
  const doneTaskId = await createAssigned(secondProject, 'Recently finished task', fixture.ownerId, { status: 'done', doneAt: Date.now() });

  const assignedTasks = await api('GET', '/api/me/tasks', { headers });
  assert.equal(assignedTasks.status, 200);
  const groupedById = new Map(assignedTasks.json.tasks.map((item) => [item.id, item.group]));
  assert.deepEqual([
    groupedById.get(overdueTaskId),
    groupedById.get(todayTaskId),
    groupedById.get(upcomingTaskId),
    groupedById.get(noDateTaskId),
    groupedById.get(doneTaskId),
  ], ['overdue', 'today', 'upcoming', 'no-date', 'done-this-week']);
  const reminders = await api('GET', '/api/me/inbox', { headers });
  assert.equal(reminders.status, 200);
  assert.deepEqual(reminders.json.reminders.map((item) => item.id).sort(), [overdueTaskId, todayTaskId].sort());

  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'my-work-viewer');
  const addViewer = await api('PUT', `/api/tasks/${todayTaskId}/assignees`, {
    body: { assigneeIds: [fixture.ownerId, viewer.id] },
    headers,
  });
  assert.equal(addViewer.status, 200);
  const viewerHeaders = { Cookie: viewer.cookie };
  const viewerTasks = await api('GET', '/api/me/tasks', { headers: viewerHeaders });
  assert.ok(viewerTasks.json.tasks.some((item) => item.id === todayTaskId && item.canWrite === false));
  const viewerInbox = await api('GET', '/api/me/inbox', { headers: viewerHeaders });
  assert.ok(viewerInbox.json.reminders.some((item) => item.id === todayTaskId));

  const other = await createProjectFixture('Other workspace My Tasks');
  const member = await addWorkspaceRole(other.workspaceId, 'member', 'my-work-other');
  const foreignTask = await api('POST', `/api/workspaces/${other.workspaceId}/projects/${other.project.id}/tasks`, {
    body: { data: task({ title: 'Only in another workspace', owner: 'Member', assigneeId: member.id, day: today }) },
    headers: { Cookie: other.ownerCookie, 'X-Workspace-Id': other.workspaceId },
  });
  assert.equal(foreignTask.status, 201);
  const memberTasks = await api('GET', '/api/me/tasks', { headers: { Cookie: member.cookie } });
  assert.deepEqual(memberTasks.json.tasks.map((item) => item.id), [foreignTask.json.id]);
  assert.ok(!memberTasks.json.tasks.some((item) => [
    overdueTaskId, todayTaskId, upcomingTaskId, noDateTaskId, doneTaskId,
  ].includes(item.id)));
});

test('workspace audit log filters and exports events and keeps project exports auditable', async () => {
  const fixture = await createProjectFixture('Audit log');
  const headers = { Cookie: fixture.ownerCookie, 'X-Workspace-Id': fixture.workspaceId };
  const projectExport = await api('POST', `/api/workspaces/${fixture.workspaceId}/projects/${fixture.project.id}/exports`, {
    body: { format: 'csv' },
    headers,
  });
  assert.equal(projectExport.status, 201);

  const query = new URLSearchParams({
    actor: 'Owner',
    action: 'export_project_tasks',
    target: fixture.project.id,
  });
  const audit = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log?${query}`, { headers });
  assert.equal(audit.status, 200);
  assert.equal(audit.json.entries.length, 1);
  assert.equal(audit.json.entries[0].action, 'export_project_tasks');
  assert.equal(audit.json.entries[0].target_id, fixture.project.id);
  assert.equal(audit.json.entries[0].result, 'success');
  assert.ok(audit.json.entries[0].ip_address);
  assert.equal(audit.json.retentionMonthsMinimum, 12);
  const today = new Date().toISOString().slice(0, 10);
  const dateFiltered = await api(
    'GET',
    `/api/workspaces/${fixture.workspaceId}/audit-log?from=${today}&to=${today}&action=export_project_tasks`,
    { headers },
  );
  assert.equal(dateFiltered.status, 200);
  assert.equal(dateFiltered.json.entries.length, 1);

  const csv = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log/export.csv?action=export_project_tasks`, { headers });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  const loggedExport = await pool.query(
    `SELECT 1 FROM audit_log
     WHERE workspace_id=$1 AND actor_id=$2 AND action='export_audit_log'`,
    [fixture.workspaceId, fixture.ownerId],
  );
  assert.equal(loggedExport.rowCount, 1);
  await pool.query(
    `INSERT INTO audit_log (workspace_id,actor_id,actor_name,action,target_type,target_id,detail)
     SELECT $1,$2,'Owner','pagination_test','test',value::text,'{}'::jsonb
     FROM generate_series(1,201) AS value`,
    [fixture.workspaceId, fixture.ownerId],
  );
  const firstPage = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log?action=pagination_test`, { headers });
  assert.equal(firstPage.json.entries.length, 200);
  assert.equal(firstPage.json.nextOffset, 200);
  const secondPage = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log?action=pagination_test&offset=200`, { headers });
  assert.equal(secondPage.json.entries.length, 1);
  assert.equal(secondPage.json.nextOffset, null);

  const invalidDate = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log?from=2026-02-30`, { headers });
  assert.equal(invalidDate.status, 400);
  const viewer = await addWorkspaceRole(fixture.workspaceId, 'viewer', 'audit-viewer');
  const denied = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log`, {
    headers: { Cookie: viewer.cookie, 'X-Workspace-Id': fixture.workspaceId },
  });
  assert.equal(denied.status, 403);

  const other = await createProjectFixture('Foreign audit log');
  const foreignMember = await addWorkspaceRole(other.workspaceId, 'member', 'audit-foreign');
  const foreignHeaders = { Cookie: foreignMember.cookie, 'X-Workspace-Id': other.workspaceId };
  const foreign = await api('GET', `/api/workspaces/${fixture.workspaceId}/audit-log`, { headers: foreignHeaders });
  const unknown = await api('GET', '/api/workspaces/00000000-0000-4000-8000-000000000000/audit-log', { headers: foreignHeaders });
  assert.equal(foreign.status, 404);
  assert.deepEqual(foreign.json, unknown.json);

  const foreignProjectExport = await api('POST', `/api/workspaces/${other.workspaceId}/projects/${fixture.project.id}/exports`, {
    body: { format: 'xlsx' },
    headers: foreignHeaders,
  });
  const unknownProjectExport = await api('POST', `/api/workspaces/${other.workspaceId}/projects/00000000-0000-4000-8000-000000000000/exports`, {
    body: { format: 'xlsx' },
    headers: foreignHeaders,
  });
  assert.equal(foreignProjectExport.status, 404);
  assert.deepEqual(foreignProjectExport.json, unknownProjectExport.json);
});
