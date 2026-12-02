'use strict';

const { recordAuditEvent } = require('./foundation');
const { recordTaskHistory, changedFields } = require('../domain/task-history');

const ALLOWED_FIELDS = new Set(['title', 'status', 'priority', 'due', 'assigneeId', 'event.field']);
const ALLOWED_OPERATORS = new Set(['equals', 'not_equals', 'contains', 'empty', 'not_empty']);
const ALLOWED_PRIORITIES = new Set(['low', 'med', 'high', 'urgent']);
const ALLOWED_STATUSES = new Set(['todo', 'doing', 'done']);

function matchesConditions(conditions, task, event) {
  return conditions.every((condition) => {
    if (!ALLOWED_FIELDS.has(condition.field) || !ALLOWED_OPERATORS.has(condition.operator)) return false;
    const actual = condition.field === 'event.field' ? event.payload.field : task[condition.field];
    const expected = condition.value;
    switch (condition.operator) {
      case 'equals': return String(actual ?? '') === String(expected ?? '');
      case 'not_equals': return String(actual ?? '') !== String(expected ?? '');
      case 'contains': return typeof actual === 'string' && actual.toLowerCase().includes(String(expected).toLowerCase());
      case 'empty': return actual === undefined || actual === null || actual === '';
      case 'not_empty': return actual !== undefined && actual !== null && actual !== '';
      default: return false;
    }
  });
}

function normalizedAction(action) {
  if (!action || typeof action !== 'object') throw new Error('Automation action is invalid.');
  if (action.type === 'set_status' && ALLOWED_STATUSES.has(action.value)) {
    return { field: 'status', value: action.value };
  }
  if (action.type === 'set_priority' && ALLOWED_PRIORITIES.has(action.value)) {
    return { field: 'priority', value: action.value };
  }
  const parsedDate = typeof action.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(action.value)
    ? new Date(`${action.value}T00:00:00.000Z`)
    : null;
  if (action.type === 'set_due_date'
    && (action.value === '' || (parsedDate && !Number.isNaN(parsedDate.getTime())
      && parsedDate.toISOString().slice(0, 10) === action.value))) {
    return { field: 'due', value: action.value };
  }
  throw new Error('Automation action is not supported or has an invalid value.');
}

async function setTaskStatus(client, task, value) {
  const category = value === 'doing' ? 'active' : value;
  const result = await client.query(
    `SELECT id FROM project_statuses
     WHERE project_id=$1 AND category=$2 ORDER BY position LIMIT 1`,
    [task.project_id, category],
  );
  if (!result.rowCount) throw new Error('The project has no status for the automation action.');
  return result.rows[0].id;
}

async function finishJob(pool, jobId, state, lastError = null, attempts = 0) {
  const retry = state === 'failed' && attempts < 3;
  await pool.query(
    `UPDATE jobs SET state=$2,run_at=CASE WHEN $3 THEN now()+($4::text||' seconds')::interval ELSE run_at END,
       locked_at=NULL,locked_by=NULL,completed_at=CASE WHEN $2='completed' THEN now() ELSE completed_at END,
       failed_at=CASE WHEN $2='failed' AND NOT $3 THEN now() ELSE NULL END,last_error=$5
     WHERE id=$1`,
    [jobId, retry ? 'queued' : state, retry, Math.min(60, 2 ** attempts), lastError],
  );
}

async function processNextAutomation(pool, workerId = 'automation-worker') {
  const claimed = await pool.query(
    `WITH next_job AS (
       SELECT id FROM jobs
      WHERE job_type='automation.execute'
        AND ((state='queued' AND run_at<=now()) OR (state='running' AND locked_at<now()-interval '5 minutes'))
       ORDER BY run_at,id
       FOR UPDATE SKIP LOCKED LIMIT 1
     )
     UPDATE jobs job
     SET state='running',locked_at=now(),locked_by=$1,attempts=job.attempts+1
     FROM next_job WHERE job.id=next_job.id
     RETURNING job.*`,
    [workerId],
  );
  if (!claimed.rowCount) return false;
  const job = claimed.rows[0];
  const payload = job.payload;
  const client = await pool.connect();
  let taskId = null;
  let triggerEvent = 'unknown';
  try {
    await client.query('BEGIN');
    const selected = await client.query(
      `SELECT rule.*,event.event_type,event.payload AS event_payload,event.workspace_id AS event_workspace_id,
              event.aggregate_id AS task_id,event.id AS event_id,task.data AS task_data,task.project_id AS task_project_id
       FROM automation_rules rule
       JOIN domain_events event ON event.id=$2 AND event.workspace_id=rule.workspace_id
       JOIN docs task ON task.coll='tasks' AND task.id=event.aggregate_id
         AND task.workspace_id=event.workspace_id AND task.deleted_at IS NULL
       WHERE rule.id=$1 AND rule.enabled AND rule.trigger_event=event.event_type
         AND (rule.project_id IS NULL OR rule.project_id::text=task.project_id)
       FOR UPDATE OF rule,task`,
      [payload.ruleId, payload.eventId],
    );
    if (!selected.rowCount) {
      await client.query('COMMIT');
      await finishJob(pool, job.id, 'completed');
      return true;
    }
    const row = selected.rows[0];
    taskId = row.task_id;
    triggerEvent = row.event_type;
    const task = row.task_data;
    const event = { type: row.event_type, payload: row.event_payload };
    const chainDepth = Number.isInteger(payload.chainDepth) ? payload.chainDepth : 0;
    if (chainDepth >= 5) {
      await client.query(
        `INSERT INTO automation_runs
           (rule_id,event_id,task_id,trigger_event,status,reason,chain_depth,completed_at)
         VALUES ($1,$2,$3,$4,'skipped','Loop guard stopped the automation chain.',$5,now())
         ON CONFLICT (rule_id,event_id) DO UPDATE
         SET status='skipped',reason=EXCLUDED.reason,chain_depth=EXCLUDED.chain_depth,completed_at=now()`,
        [row.id, row.event_id, row.task_id, row.event_type, chainDepth],
      );
      await client.query('COMMIT');
      await finishJob(pool, job.id, 'completed');
      return true;
    }
    const priorRuns = await client.query(
      `SELECT count(*)::int AS count FROM automation_runs
       WHERE rule_id=$1 AND created_at>=now()-interval '1 minute'`,
      [row.id],
    );
    if (priorRuns.rows[0].count >= 100) {
      await client.query(
        `INSERT INTO automation_runs
           (rule_id,event_id,task_id,trigger_event,status,reason,chain_depth,completed_at)
         VALUES ($1,$2,$3,$4,'rate_limited','Rule exceeded 100 runs in one minute.',$5,now())
         ON CONFLICT (rule_id,event_id) DO UPDATE
         SET status='rate_limited',reason=EXCLUDED.reason,chain_depth=EXCLUDED.chain_depth,completed_at=now()`,
        [row.id, row.event_id, row.task_id, row.event_type, chainDepth],
      );
      await client.query('COMMIT');
      await finishJob(pool, job.id, 'completed');
      return true;
    }
    const conditions = Array.isArray(row.conditions) ? row.conditions : [];
    const matched = matchesConditions(conditions, task, event);
    if (!matched) {
      await client.query(
        `INSERT INTO automation_runs
           (rule_id,event_id,task_id,trigger_event,status,matched_conditions,reason,chain_depth,completed_at)
         VALUES ($1,$2,$3,$4,'skipped',$5::jsonb,'Conditions did not match.',$6,now())
         ON CONFLICT (rule_id,event_id) DO UPDATE
         SET status='skipped',matched_conditions=EXCLUDED.matched_conditions,reason=EXCLUDED.reason,
             chain_depth=EXCLUDED.chain_depth,completed_at=now()`,
        [row.id, row.event_id, row.task_id, row.event_type, JSON.stringify(conditions), chainDepth],
      );
      await client.query('COMMIT');
      await finishJob(pool, job.id, 'completed');
      return true;
    }

    const action = normalizedAction(row.action);
    const updatedTask = { ...task, [action.field]: action.value };
    const changes = changedFields(task, { [action.field]: action.value });
    if (changes.length === 0) {
      await client.query(
        `INSERT INTO automation_runs
           (rule_id,event_id,task_id,trigger_event,status,matched_conditions,reason,chain_depth,completed_at)
         VALUES ($1,$2,$3,$4,'skipped',$5::jsonb,'The task already has the requested value.',$6,now())
         ON CONFLICT (rule_id,event_id) DO UPDATE
         SET status='skipped',matched_conditions=EXCLUDED.matched_conditions,reason=EXCLUDED.reason,
             chain_depth=EXCLUDED.chain_depth,completed_at=now()`,
        [row.id, row.event_id, row.task_id, row.event_type, JSON.stringify(conditions), chainDepth],
      );
      await client.query('COMMIT');
      await finishJob(pool, job.id, 'completed');
      return true;
    }
    let statusId = null;
    if (action.field === 'status') statusId = await setTaskStatus(client, { ...row, project_id: row.task_project_id }, action.value);
    await client.query(
      "SELECT set_config('app.automation_chain_depth',$1,true)",
      [String(chainDepth + 1)],
    );
    await client.query(
      `UPDATE docs SET data=$4::jsonb,project_status_id=COALESCE($5::uuid,project_status_id),updated_at=now()
       WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3`,
      [row.task_id, row.event_workspace_id, row.task_project_id, JSON.stringify(updatedTask), statusId],
    );
    await recordTaskHistory(client, {
      taskId: row.task_id,
      workspaceId: row.event_workspace_id,
      projectId: row.task_project_id,
      actorId: null,
      actorName: `Automation: ${row.name}`,
      action: 'updated',
      changes,
    });
    await recordAuditEvent(client, {
      workspaceId: row.event_workspace_id,
      actorId: null,
      actorName: `Automation: ${row.name}`,
      action: 'automation_task_updated',
      targetType: 'task',
      targetId: row.task_id,
      detail: { ruleId: row.id, eventId: row.event_id, changes },
    });
    await client.query(
      `INSERT INTO automation_runs
         (rule_id,event_id,task_id,trigger_event,status,matched_conditions,actions_taken,chain_depth,completed_at)
       VALUES ($1,$2,$3,$4,'success',$5::jsonb,$6::jsonb,$7,now())
       ON CONFLICT (rule_id,event_id) DO UPDATE
       SET status='success',matched_conditions=EXCLUDED.matched_conditions,actions_taken=EXCLUDED.actions_taken,
           reason=NULL,chain_depth=EXCLUDED.chain_depth,completed_at=now()`,
      [
        row.id, row.event_id, row.task_id, row.event_type, JSON.stringify(conditions),
        JSON.stringify([{ type: row.action.type, field: action.field, before: task[action.field], after: action.value }]),
        chainDepth,
      ],
    );
    await client.query('COMMIT');
    await finishJob(pool, job.id, 'completed');
    return true;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    await pool.query(
      `INSERT INTO automation_runs
         (rule_id,event_id,task_id,trigger_event,status,reason,chain_depth,completed_at)
       VALUES ($1,$2,$3,$4,'failed',$5,$6,now())
       ON CONFLICT (rule_id,event_id) DO UPDATE
       SET status='failed',reason=EXCLUDED.reason,chain_depth=EXCLUDED.chain_depth,completed_at=now()`,
      [
        payload.ruleId,
        payload.eventId,
        taskId,
        triggerEvent,
        String(error.message || error).slice(0, 500),
        Number.isInteger(payload.chainDepth) ? payload.chainDepth : 0,
      ],
    );
    await finishJob(pool, job.id, 'failed', String(error.message || error).slice(0, 500), job.attempts);
    throw error;
  } finally {
    client.release();
  }
}

async function purgeOldAutomationRuns(pool) {
  const result = await pool.query(
    "DELETE FROM automation_runs WHERE created_at<now()-interval '30 days'",
  );
  return result.rowCount;
}

module.exports = { matchesConditions, normalizedAction, processNextAutomation, purgeOldAutomationRuns };
