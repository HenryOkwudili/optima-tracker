CREATE TABLE workspace_dashboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  is_shared boolean NOT NULL DEFAULT false,
  configuration jsonb NOT NULL DEFAULT '{"widgets":["status"],"filters":{}}'::jsonb
    CHECK (jsonb_typeof(configuration)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id,owner_id)
    REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX workspace_dashboard_owner_name_unique
  ON workspace_dashboards(workspace_id,owner_id,lower(name));

CREATE INDEX workspace_dashboards_shared_idx
  ON workspace_dashboards(workspace_id,is_shared);
