ALTER TABLE projects
  DROP CONSTRAINT project_key_format,
  ADD CONSTRAINT project_key_format CHECK (project_key ~ '^[A-Z][A-Z0-9]{1,7}$'),
  ADD COLUMN next_task_number integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT project_next_task_number_positive CHECK (next_task_number > 0);

ALTER TABLE project_statuses DROP CONSTRAINT project_status_category;
UPDATE project_statuses SET category='active' WHERE category='in_progress';
ALTER TABLE project_statuses
  ADD CONSTRAINT project_status_category CHECK (category IN ('todo','active','done'));

ALTER TABLE docs ADD COLUMN IF NOT EXISTS project_number integer;
ALTER TABLE docs ADD COLUMN IF NOT EXISTS project_status_id uuid
  REFERENCES project_statuses(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS project_task_number_unique
  ON docs (project_id, project_number)
  WHERE coll='tasks' AND project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS project_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  colour text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_label_name_length CHECK (char_length(name) BETWEEN 1 AND 40),
  CONSTRAINT project_label_colour_format CHECK (colour ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT project_label_id_project_unique UNIQUE (id, project_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS project_label_name_unique
  ON project_labels (project_id, lower(name));

CREATE TABLE IF NOT EXISTS project_task_labels (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id text NOT NULL,
  label_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, label_id),
  CONSTRAINT project_task_label_project_fk
    FOREIGN KEY (label_id, project_id) REFERENCES project_labels(id, project_id) ON DELETE CASCADE
);
