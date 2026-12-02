'use strict';
const {createApp}=require('./server/app');
const {DATABASE_URL,makePool,migrate}=require('./server/db/core');
const {removePlaceholderTasks,purgeExpiredTrash,purgeExpiredWorkspaces}=require('./server/db/cleanup');
const {emitDomainEvent,claimNextJob,recordAuditEvent}=require('./server/services/foundation');
const {processNextWebhook}=require('./server/services/webhooks');
const {processNextAutomation,purgeOldAutomationRuns}=require('./server/services/automations');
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
  const purgedWorkspaces = await purgeExpiredWorkspaces(pool);
  if (purgedWorkspaces) console.log(`Purged ${purgedWorkspaces} expired workspaces.`);
  const purgeTimer = setInterval(() => {
    Promise.all([purgeExpiredTrash(pool), purgeExpiredWorkspaces(pool)])
      .then(([trashCount, workspaceCount]) => {
        if (trashCount) console.log(`Purged ${trashCount} expired trash items.`);
        if (workspaceCount) console.log(`Purged ${workspaceCount} expired workspaces.`);
      })
      .catch((error) => console.error('Expired data purge failed:', error));
  }, 60 * 60 * 1000);
  purgeTimer.unref();
  const webhookTimer = setInterval(() => {
    processNextWebhook(pool).catch((error) => console.error('Webhook delivery failed:', error));
  }, 1000);
  webhookTimer.unref();
  const automationTimer = setInterval(() => {
    processNextAutomation(pool).catch((error) => console.error('Automation execution failed:', error));
  }, 1000);
  automationTimer.unref();
  const automationCleanupTimer = setInterval(() => {
    purgeOldAutomationRuns(pool).catch((error) => console.error('Automation log cleanup failed:', error));
  }, 60 * 60 * 1000);
  automationCleanupTimer.unref();
  purgeOldAutomationRuns(pool).catch((error) => console.error('Automation log cleanup failed:', error));

  createApp(pool).listen(port, '0.0.0.0', () => {
    console.log(`Cortex Tracker listening on ${port}.`);
  });
}

module.exports = {
  createApp,
  migrate,
  removePlaceholderTasks,
  purgeExpiredTrash,
  purgeExpiredWorkspaces,
  emitDomainEvent,
  claimNextJob,
  recordAuditEvent,
  processNextWebhook,
  processNextAutomation,
  purgeOldAutomationRuns,
};
if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exit(1);
});
