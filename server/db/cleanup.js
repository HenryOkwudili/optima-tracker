'use strict';
const { write } = require('./write');
const PLACEHOLDER_TASK_IDS = ['t-print-paper-feedback','t-dams-feedback','t-opex-feedback','t-e2e-testing'];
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

async function purgeExpiredTrash(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      'DELETE FROM docs WHERE deleted_at IS NOT NULL AND purge_at <= now()',
    );
    if (rowCount) await client.query("UPDATE meta SET v=v+1 WHERE k='rev'");
    await client.query('COMMIT');
    return rowCount;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { removePlaceholderTasks, purgeExpiredTrash };
