'use strict';
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

async function closeServer(server) {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

async function main() {
  const connectionString = process.env.BENCHMARK_DATABASE_URL;
  if (!connectionString) throw new Error('Set BENCHMARK_DATABASE_URL to a dedicated disposable PostgreSQL database.');
  const taskCount = Number(process.env.BENCHMARK_TASKS || 20_000);
  if (!Number.isSafeInteger(taskCount) || taskCount < 1) {
    throw new Error('BENCHMARK_TASKS must be a positive whole number.');
  }

  process.env.DATABASE_URL = connectionString;
  const { makePool, migrate } = require('../server/db/core');
  const { createApp } = require('../server/app');
  const pool = makePool();
  const prefix = `benchmark-${randomUUID()}-`;
  let server;

  try {
    await migrate(pool);
    const { rows } = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM users) AS users,
         (SELECT count(*)::int FROM docs WHERE coll='tasks') AS tasks`,
    );
    if (rows[0].users || rows[0].tasks) {
      throw new Error('Benchmark database must contain no users or tasks; use a fresh disposable database.');
    }

    const inserted = await pool.query(
      `INSERT INTO docs (coll,id,data)
       SELECT 'tasks',$1||n::text,jsonb_build_object(
         'title','Benchmark task '||n,'ws','Benchmark','owner','','watcher',
         '','priority','med','status','todo','day','2026-11-05','due','','note',
         '','createdAt',n
       )
       FROM generate_series(1,$2::int) AS series(n)`,
      [prefix, taskCount],
    );
    if (inserted.rowCount !== taskCount) {
      throw new Error(`Seeded ${inserted.rowCount} tasks; expected ${taskCount}.`);
    }

    server = createApp(pool).listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const start = performance.now();
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/sync`);
    const body = await response.text();
    const latencyMs = performance.now() - start;
    if (!response.ok) throw new Error(`Sync returned HTTP ${response.status}: ${body.slice(0, 300)}`);

    const result = JSON.parse(body);
    const benchmarkTasks = result.tasks.filter(({ id }) => id.startsWith(prefix)).length;
    if (benchmarkTasks !== taskCount) {
      throw new Error(`Sync returned ${benchmarkTasks} benchmark tasks; expected ${taskCount}.`);
    }
    console.log(JSON.stringify({
      benchmarkTasks,
      totalTasks: result.tasks.length,
      syncLatencyMs: Number(latencyMs.toFixed(2)),
      payloadBytes: Buffer.byteLength(body),
    }, null, 2));
  } finally {
    try {
      await closeServer(server);
    } finally {
      try {
        await pool.query("DELETE FROM docs WHERE coll='tasks' AND id LIKE $1", [`${prefix}%`]);
      } finally {
        await pool.end();
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
