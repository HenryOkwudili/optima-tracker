CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  project_key text NOT NULL,
  colour text NOT NULL,
  description text NOT NULL DEFAULT '',
  lead_id uuid REFERENCES users(id) ON DELETE SET NULL,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_name_length CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT project_key_format CHECK (project_key ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT project_colour_format CHECK (colour ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT project_workspace_key_unique UNIQUE (workspace_id, project_key)
);

CREATE TABLE IF NOT EXISTS project_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL,
  colour text NOT NULL,
  position integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_status_category CHECK (category IN ('todo','in_progress','done')),
  CONSTRAINT project_status_name_length CHECK (char_length(name) BETWEEN 1 AND 40),
  CONSTRAINT project_status_colour_format CHECK (colour ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT project_status_position_unique UNIQUE (project_id, position)
);

CREATE UNIQUE INDEX IF NOT EXISTS project_status_name_unique
  ON project_statuses (project_id, lower(name));
