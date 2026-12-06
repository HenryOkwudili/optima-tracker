ALTER TABLE projects
  ADD CONSTRAINT projects_id_workspace_unique UNIQUE (id,workspace_id);

CREATE TABLE project_custom_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  field_type text NOT NULL CHECK (field_type IN ('text','number','date','choice','checkbox')),
  choices jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(choices)='array'),
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id,project_id,workspace_id),
  FOREIGN KEY (project_id,workspace_id)
    REFERENCES projects(id,workspace_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX project_custom_field_name_unique
  ON project_custom_fields(project_id,lower(name));

CREATE TABLE task_custom_field_values (
  field_id uuid NOT NULL,
  task_coll text NOT NULL DEFAULT 'tasks' CHECK (task_coll='tasks'),
  task_id text NOT NULL,
  workspace_id uuid NOT NULL,
  project_id uuid NOT NULL,
  task_project_id text NOT NULL,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (field_id,task_id),
  CHECK (task_project_id=project_id::text),
  FOREIGN KEY (field_id,project_id,workspace_id)
    REFERENCES project_custom_fields(id,project_id,workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (task_coll,task_id,workspace_id,task_project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE
);

CREATE INDEX task_custom_field_values_task_idx
  ON task_custom_field_values(workspace_id,project_id,task_id);

CREATE TABLE project_field_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  project_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  field_filters jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(field_filters)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,workspace_id)
    REFERENCES projects(id,workspace_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX project_field_view_name_unique
  ON project_field_views(project_id,owner_id,lower(name));
