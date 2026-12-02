'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

const pool = {
  async query() {
    return { rows: [] };
  },
};

test('legacy tracker API denies anonymous access', async (t) => {
  const server = createApp(pool).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const health = await fetch(`${base}/healthz`);
  assert.equal(health.status, 200);
  const sync = await fetch(`${base}/api/sync`);
  assert.equal(sync.status, 401);
  const create = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { title: 'Anonymous task' } }),
  });
  assert.equal(create.status, 401);
});
