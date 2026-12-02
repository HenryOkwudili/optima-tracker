INSERT INTO workspaces (name,timezone)
SELECT 'Legacy Tracker','Africa/Lagos'
WHERE NOT EXISTS (SELECT 1 FROM workspaces);

ALTER TABLE docs
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE;
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS is_legacy_default boolean NOT NULL DEFAULT false;
ALTER TABLE app_settings
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE;

UPDATE app_settings
SET workspace_id = (SELECT id FROM workspaces ORDER BY created_at,id LIMIT 1)
WHERE workspace_id IS NULL;

ALTER TABLE app_settings DROP CONSTRAINT IF EXISTS app_settings_pkey;
ALTER TABLE app_settings ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE app_settings
  ADD CONSTRAINT app_settings_pkey PRIMARY KEY (workspace_id,name);

CREATE UNIQUE INDEX IF NOT EXISTS projects_legacy_default_workspace_idx
  ON projects(workspace_id) WHERE is_legacy_default;

DO $$
DECLARE
  workspace_row record;
  legacy_project_id uuid;
  project_key text;
BEGIN
  FOR workspace_row IN SELECT id FROM workspaces LOOP
    SELECT id INTO legacy_project_id
    FROM projects
    WHERE workspace_id=workspace_row.id AND is_legacy_default;

    IF legacy_project_id IS NULL THEN
      SELECT key_candidate INTO project_key
      FROM unnest(ARRAY[
        'LEGACY','LEGACY1','LEGACY2','LEGACY3','LEGACY4','LEGACY5','LEGACY6','LEGACY7','LEGACY8','LEGACY9',
        'LEG1','LEG2','LEG3','LEG4','LEG5','LEG6','LEG7','LEG8','LEG9'
      ]) AS key_candidate
      WHERE NOT EXISTS (
        SELECT 1 FROM projects p
        WHERE p.workspace_id=workspace_row.id AND p.project_key=key_candidate
      )
      LIMIT 1;

      IF project_key IS NULL THEN
        RAISE EXCEPTION 'No project key is available for default tracker project in workspace %', workspace_row.id;
      END IF;

      INSERT INTO projects (workspace_id,name,project_key,colour,description,is_legacy_default)
      VALUES (workspace_row.id,'Legacy Tracker',project_key,'#86BC25','Imported and workstream tracker tasks.',true)
      RETURNING id INTO legacy_project_id;
    END IF;

    INSERT INTO project_statuses (project_id,name,category,colour,position)
    VALUES
      (legacy_project_id,'To do','todo','#64748B',0),
      (legacy_project_id,'In progress','active','#D97706',1),
      (legacy_project_id,'Done','done','#16A34A',2)
    ON CONFLICT (project_id,position) DO NOTHING;
  END LOOP;
END $$;

UPDATE docs d
SET workspace_id=p.workspace_id
FROM projects p
WHERE d.project_id=p.id::text
  AND d.workspace_id IS DISTINCT FROM p.workspace_id;

UPDATE docs d
SET workspace_id=w.id,
    project_id=p.id::text
FROM workspaces w
JOIN projects p ON p.workspace_id=w.id AND p.is_legacy_default
WHERE d.workspace_id IS NULL
  AND w.id=(SELECT id FROM workspaces ORDER BY created_at,id LIMIT 1);

UPDATE docs child
SET workspace_id=parent.workspace_id,
    project_id=parent.project_id
FROM docs parent
WHERE child.coll='subtasks'
  AND parent.coll='tasks'
  AND parent.id=child.data->>'parent'
  AND (child.workspace_id IS DISTINCT FROM parent.workspace_id
       OR child.project_id IS DISTINCT FROM parent.project_id);

UPDATE docs d
SET project_id=p.id::text
FROM projects p
WHERE d.workspace_id=p.workspace_id
  AND p.is_legacy_default
  AND (
    d.project_id IS NULL
    OR NOT EXISTS (SELECT 1 FROM projects existing WHERE existing.id::text=d.project_id)
  );

ALTER TABLE docs ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE docs ALTER COLUMN project_id SET NOT NULL;

WITH numbered AS (
  SELECT d.id,d.project_id,
    COALESCE(existing.max_number,0)
      + row_number() OVER (PARTITION BY d.project_id ORDER BY d.created_at,d.id)::integer AS project_number
  FROM docs d
  LEFT JOIN (
    SELECT project_id,MAX(project_number) AS max_number
    FROM docs
    WHERE coll='tasks' AND project_number IS NOT NULL
    GROUP BY project_id
  ) existing ON existing.project_id=d.project_id
  WHERE d.coll='tasks' AND d.project_number IS NULL
)
UPDATE docs d
SET project_number=numbered.project_number
FROM numbered
WHERE d.coll='tasks' AND d.id=numbered.id;

UPDATE docs d
SET project_status_id=status.id
FROM project_statuses status
JOIN projects p ON p.id=status.project_id AND p.is_legacy_default
WHERE d.coll='tasks'
  AND d.project_id=p.id::text
  AND d.project_status_id IS NULL
  AND status.category=CASE
    WHEN d.data->>'status'='todo' THEN 'todo'
    WHEN d.data->>'status'='doing' THEN 'active'
    ELSE 'done'
  END;

UPDATE projects p
SET next_task_number=GREATEST(
  p.next_task_number,
  COALESCE((SELECT MAX(d.project_number)+1 FROM docs d WHERE d.coll='tasks' AND d.project_id=p.id::text),1)
);

UPDATE task_assignees a
SET workspace_id=d.workspace_id
FROM docs d
WHERE d.coll='tasks'
  AND d.id=a.task_id
  AND a.workspace_id IS DISTINCT FROM d.workspace_id;

DELETE FROM task_assignees a
WHERE NOT EXISTS (
  SELECT 1 FROM docs d
  JOIN projects p ON p.id::text=d.project_id AND p.workspace_id=d.workspace_id
  WHERE d.coll='tasks' AND d.id=a.task_id AND d.workspace_id=a.workspace_id
);

INSERT INTO app_settings (workspace_id,name,value)
SELECT w.id,setting.name,'[]'::jsonb
FROM workspaces w
CROSS JOIN (VALUES ('workstreams'),('owners')) AS setting(name)
ON CONFLICT (workspace_id,name) DO NOTHING;

CREATE INDEX IF NOT EXISTS docs_workspace_project_coll_idx
  ON docs(workspace_id,project_id,coll,created_at,id);

CREATE OR REPLACE FUNCTION enforce_docs_project_workspace() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM projects p
    WHERE p.id::text=NEW.project_id AND p.workspace_id=NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'Document project must belong to its workspace'
      USING ERRCODE='23503';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS docs_project_workspace_guard ON docs;
CREATE TRIGGER docs_project_workspace_guard
  BEFORE INSERT OR UPDATE OF workspace_id,project_id ON docs
  FOR EACH ROW EXECUTE FUNCTION enforce_docs_project_workspace();
