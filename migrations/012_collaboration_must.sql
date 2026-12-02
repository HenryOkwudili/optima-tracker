CREATE TABLE task_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coll text NOT NULL DEFAULT 'tasks' CHECK (coll='tasks'),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  task_id text NOT NULL,
  comment_id uuid NOT NULL REFERENCES task_comments(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  notification_type text NOT NULL CHECK (notification_type='mention'),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  FOREIGN KEY (coll,task_id,workspace_id,project_id)
    REFERENCES docs(coll,id,workspace_id,project_id) ON DELETE CASCADE,
  UNIQUE (comment_id,recipient_id)
);

CREATE INDEX task_notifications_recipient_created_idx
  ON task_notifications(recipient_id,created_at DESC);
