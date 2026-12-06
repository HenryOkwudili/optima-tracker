ALTER TABLE audit_log
  ADD COLUMN IF NOT EXISTS ip_address inet,
  ADD COLUMN IF NOT EXISTS result text NOT NULL DEFAULT 'success'
    CHECK (result IN ('success', 'failure'));

CREATE INDEX IF NOT EXISTS audit_log_workspace_created_idx
  ON audit_log(workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_log_workspace_action_created_idx
  ON audit_log(workspace_id, action, created_at DESC);
