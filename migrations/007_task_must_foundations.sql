ALTER TABLE docs
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE docs
  ADD CONSTRAINT docs_scoped_identity_unique UNIQUE (coll,id,workspace_id,project_id);

CREATE TABLE task_history (
  id bigserial PRIMARY KEY,
  coll text NOT NULL DEFAULT 'tasks' CHECK (coll='tasks'),
  task_id text NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  action text NOT NULL,
  field text NOT NULL,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (coll,task_id,workspace_id,project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE
);

CREATE INDEX task_history_task_created_idx ON task_history(task_id,created_at,id);

CREATE TABLE task_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coll text NOT NULL DEFAULT 'tasks' CHECK (coll='tasks'),
  task_id text NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (coll,task_id,workspace_id,project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE
);

CREATE INDEX task_comments_task_created_idx ON task_comments(task_id,created_at,id);

CREATE TABLE task_watchers (
  coll text NOT NULL DEFAULT 'tasks' CHECK (coll='tasks'),
  task_id text NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id,user_id),
  FOREIGN KEY (coll,task_id,workspace_id,project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE
);
