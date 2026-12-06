'use strict';

function hierarchyError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function validateTaskParent(client, { parentId, taskId, workspaceId, projectId }) {
  if (!parentId) return;
  if (parentId === taskId) throw hierarchyError(400, 'A task cannot be its own parent.');

  const visited = new Set([taskId]);
  let cursor = parentId;
  let depth = 1;
  while (cursor) {
    if (visited.has(cursor)) throw hierarchyError(400, 'A task hierarchy cannot contain a cycle.');
    visited.add(cursor);
    depth += 1;
    if (depth > 5) throw hierarchyError(400, 'A task hierarchy can have at most 5 levels.');

    const parent = await client.query(
      `SELECT data->>'parentTaskId' AS parent_id FROM docs
       WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3::text
         AND deleted_at IS NULL`,
      [cursor, workspaceId, projectId],
    );
    if (!parent.rowCount) throw hierarchyError(404, 'That parent task was not found.');
    cursor = parent.rows[0].parent_id || null;
  }
}

module.exports = { validateTaskParent };
