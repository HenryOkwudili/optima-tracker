CREATE TABLE IF NOT EXISTS task_assignees (
  task_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id,user_id)
);

CREATE INDEX IF NOT EXISTS task_assignees_task_idx ON task_assignees(task_id);
CREATE INDEX IF NOT EXISTS task_assignees_user_idx ON task_assignees(user_id);

ALTER TABLE docs ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE docs ADD COLUMN IF NOT EXISTS task_type text;
ALTER TABLE docs ADD COLUMN IF NOT EXISTS parent_task_id text;

CREATE TABLE IF NOT EXISTS task_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_template_name_length CHECK (char_length(name) BETWEEN 1 AND 80)
);

CREATE TABLE IF NOT EXISTS project_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
