'use strict';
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


module.exports = { write };
