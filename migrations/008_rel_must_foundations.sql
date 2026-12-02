CREATE TABLE task_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_coll text NOT NULL DEFAULT 'tasks' CHECK (source_coll='tasks'),
  source_task_id text NOT NULL,
  source_project_id text NOT NULL,
  target_coll text NOT NULL DEFAULT 'tasks' CHECK (target_coll='tasks'),
  target_task_id text NOT NULL,
  target_project_id text NOT NULL,
  relation_type text NOT NULL CHECK (relation_type IN ('blocks', 'related_to', 'duplicates')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_task_id <> target_task_id),
  FOREIGN KEY (source_coll,source_task_id,workspace_id,source_project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE,
  FOREIGN KEY (target_coll,target_task_id,workspace_id,target_project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE,
  UNIQUE (workspace_id,source_task_id,target_task_id,relation_type)
);

CREATE INDEX task_relations_workspace_source_idx
  ON task_relations(workspace_id,source_task_id,relation_type);
CREATE INDEX task_relations_workspace_target_idx
  ON task_relations(workspace_id,target_task_id,relation_type);
