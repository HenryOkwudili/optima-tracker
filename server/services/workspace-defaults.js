'use strict';

const LEGACY_PROJECT_KEYS = [
  'LEGACY',
  ...Array.from({ length: 9 }, (_, index) => `LEGACY${index + 1}`),
  ...Array.from({ length: 9 }, (_, index) => `LEG${index + 1}`),
];

async function ensureWorkspaceDefaults(client, workspaceId) {
  for (const name of ['workstreams', 'owners']) {
    await client.query(
      `INSERT INTO app_settings (workspace_id,name,value)
       VALUES ($1,$2,'[]'::jsonb)
       ON CONFLICT (workspace_id,name) DO NOTHING`,
      [workspaceId, name],
    );
  }

  const existing = await client.query(
    'SELECT id FROM projects WHERE workspace_id=$1 AND is_legacy_default',
    [workspaceId],
  );
  if (existing.rowCount) return existing.rows[0].id;

  let projectKey;
  for (const key of LEGACY_PROJECT_KEYS) {
    const result = await client.query(
      'SELECT 1 FROM projects WHERE workspace_id=$1 AND project_key=$2',
      [workspaceId, key],
    );
    if (!result.rowCount) {
      projectKey = key;
      break;
    }
  }
  if (!projectKey) throw new Error('No project key is available for the default tracker project.');

  const created = await client.query(
    `INSERT INTO projects (workspace_id,name,project_key,colour,description,is_legacy_default)
     VALUES ($1,'Legacy Tracker',$2,'#86BC25','Imported and workstream tracker tasks.',true)
     RETURNING id`,
    [workspaceId, projectKey],
  );
  const projectId = created.rows[0].id;
  await client.query(
    `INSERT INTO project_statuses (project_id,name,category,colour,position)
     VALUES
       ($1,'To do','todo','#64748B',0),
       ($1,'In progress','active','#D97706',1),
       ($1,'Done','done','#16A34A',2)`,
    [projectId],
  );
  return projectId;
}

module.exports = { ensureWorkspaceDefaults };
