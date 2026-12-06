CREATE TABLE IF NOT EXISTS project_import_runs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  source_name text NOT NULL,
  state text NOT NULL DEFAULT 'queued',
  mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  prepared_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_rows integer NOT NULL DEFAULT 0,
  processed_rows integer NOT NULL DEFAULT 0,
  created_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT project_import_run_state CHECK (state IN ('queued','running','completed','failed','undone')),
  CONSTRAINT project_import_run_counts CHECK (
    total_rows >= 0 AND processed_rows >= 0 AND created_count >= 0
    AND failed_count >= 0 AND skipped_count >= 0
  )
);

ALTER TABLE docs
  ADD COLUMN IF NOT EXISTS import_id uuid REFERENCES project_import_runs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS project_import_runs_scope_idx
  ON project_import_runs(workspace_id,project_id,created_at DESC);
CREATE INDEX IF NOT EXISTS docs_import_id_idx ON docs(import_id) WHERE import_id IS NOT NULL;
