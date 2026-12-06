'use strict';
const { getRequestContext } = require('./request-context');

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

async function recordAuditEvent(client, {
  workspaceId = null,
  actorId = null,
  actorName,
  action,
  targetType,
  targetId = null,
  detail = {},
  ipAddress = getRequestContext().ipAddress || null,
  result = 'success',
}) {
  await client.query(
    `INSERT INTO audit_log
       (workspace_id,actor_id,actor_name,action,target_type,target_id,detail,ip_address,result)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,
    [workspaceId, actorId, actorName, action, targetType, targetId, JSON.stringify(detail), ipAddress, result],
  );
}


module.exports = { emitDomainEvent, claimNextJob, recordAuditEvent };
