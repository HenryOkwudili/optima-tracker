CREATE TABLE project_sprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  goal text NOT NULL DEFAULT '' CHECK (char_length(goal) <= 2000),
  start_date date,
  end_date date,
  state text NOT NULL DEFAULT 'planned' CHECK (state IN ('planned','active','completed')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id,workspace_id),
  CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX project_sprints_project_idx
  ON project_sprints(workspace_id,project_id,state,start_date,created_at);

CREATE TABLE sprint_task_assignments (
  coll text NOT NULL DEFAULT 'tasks' CHECK (coll='tasks'),
  task_id text NOT NULL,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  sprint_id uuid,
  story_points numeric(6,1) CHECK (story_points IS NULL OR story_points BETWEEN 0 AND 1000),
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,project_id,task_id),
  FOREIGN KEY (coll,task_id,workspace_id,project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE,
  FOREIGN KEY (sprint_id,workspace_id)
    REFERENCES project_sprints(id,workspace_id) ON DELETE CASCADE
);

CREATE INDEX sprint_task_assignments_sprint_idx
  ON sprint_task_assignments(workspace_id,project_id,sprint_id,position,task_id);
