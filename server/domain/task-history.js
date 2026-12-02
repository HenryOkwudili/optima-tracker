'use strict';

async function recordTaskHistory(client, {
  taskId,
  workspaceId,
  projectId,
  actorId,
  actorName,
  action,
  changes,
}) {
  for (const change of changes) {
    await client.query(
      `INSERT INTO task_history
         (task_id,workspace_id,project_id,actor_id,actor_name,action,field,before_value,after_value)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        taskId,
        workspaceId,
        projectId,
        actorId,
        actorName,
        action,
        change.field,
        change.before === undefined ? null : JSON.stringify(change.before),
        change.after === undefined ? null : JSON.stringify(change.after),
      ],
    );
  }
}

function changedFields(before, after) {
  return Object.entries(after).flatMap(([field, value]) => {
    if (JSON.stringify(before[field]) === JSON.stringify(value)) return [];
    return [{ field, before: before[field], after: value }];
  });
}

function taskCreationChanges(data) {
  return Object.entries(data)
    .filter(([field]) => !['n', 'createdAt', 'doneAt', 'reporterId', 'reporterName'].includes(field))
    .map(([field, value]) => ({
      field: field === 'labelIds' ? 'labels' : field,
      after: value,
    }));
}

module.exports = { changedFields, recordTaskHistory, taskCreationChanges };
