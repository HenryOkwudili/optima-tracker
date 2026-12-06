ALTER TABLE docs ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE docs ADD COLUMN IF NOT EXISTS purge_at timestamptz;
ALTER TABLE docs ADD COLUMN IF NOT EXISTS deleted_by uuid;

CREATE INDEX IF NOT EXISTS docs_deleted_idx ON docs(deleted_at, purge_at)
  WHERE deleted_at IS NOT NULL;
