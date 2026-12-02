'use strict';
const {createApp}=require('./server/app');
const {DATABASE_URL,makePool,migrate}=require('./server/db/core');
const {removePlaceholderTasks,purgeExpiredTrash}=require('./server/db/cleanup');
const {emitDomainEvent,claimNextJob,recordAuditEvent}=require('./server/services/foundation');
async function main() {
  const port = Number(process.env.PORT) || 3000;
  if (!DATABASE_URL) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }

  const pool = makePool();
  pool.on('error', (error) => console.error('pg pool error', error.message));
  await migrate(pool);

  const removed = await removePlaceholderTasks(pool);
  if (removed) console.log(`Removed ${removed} placeholder tasks.`);

  const purged = await purgeExpiredTrash(pool);
  if (purged) console.log(`Purged ${purged} expired trash items.`);
  const purgeTimer = setInterval(() => {
    purgeExpiredTrash(pool)
      .then((count) => {
        if (count) console.log(`Purged ${count} expired trash items.`);
      })
      .catch((error) => console.error('Trash purge failed:', error));
  }, 60 * 60 * 1000);
  purgeTimer.unref();

  createApp(pool).listen(port, '0.0.0.0', () => {
    console.log(`Optima tracker listening on ${port}.`);
  });
}

module.exports = {
  createApp,
  migrate,
  removePlaceholderTasks,
  purgeExpiredTrash,
  emitDomainEvent,
  claimNextJob,
  recordAuditEvent,
};
if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exit(1);
});
