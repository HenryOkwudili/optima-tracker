CREATE TABLE IF NOT EXISTS api_tokens (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('personal','service')),
  role text CHECK (role IN ('viewer','member','admin')),
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
  project_ids uuid[] NOT NULL DEFAULT '{}',
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  last_used_address text,
  expires_at timestamptz,
  revoked_at timestamptz,
  CHECK ((kind='personal' AND role IS NULL) OR (kind='service' AND role IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS api_tokens_workspace_idx
  ON api_tokens(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_token_rate_limits (
  token_id uuid NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL,
  PRIMARY KEY (token_id, window_start)
);

CREATE TABLE IF NOT EXISTS api_idempotency_keys (
  token_id uuid NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  request_hash text NOT NULL,
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (token_id, request_key)
);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id),
  name text NOT NULL,
  url text NOT NULL,
  secret_hash text NOT NULL,
  secret_ciphertext text NOT NULL,
  events text[] NOT NULL,
  active boolean NOT NULL DEFAULT true,
  paused_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webhook_endpoints_workspace_idx
  ON webhook_endpoints(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id bigserial PRIMARY KEY,
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event_id bigint NOT NULL REFERENCES domain_events(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','sending','delivered','failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  response_status integer,
  response_body text,
  response_ms integer,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  UNIQUE (endpoint_id,event_id)
);

CREATE INDEX IF NOT EXISTS webhook_deliveries_ready_idx
  ON webhook_deliveries(next_attempt_at,id) WHERE state='queued';
CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint_idx
  ON webhook_deliveries(endpoint_id,created_at DESC);

CREATE TABLE IF NOT EXISTS webhook_delivery_attempts (
  id bigserial PRIMARY KEY,
  delivery_id bigint NOT NULL REFERENCES webhook_deliveries(id) ON DELETE CASCADE,
  attempt_number integer NOT NULL,
  request_body jsonb NOT NULL,
  response_status integer,
  response_body text,
  response_ms integer,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (delivery_id,attempt_number)
);

CREATE INDEX IF NOT EXISTS webhook_delivery_attempts_recent_idx
  ON webhook_delivery_attempts(delivery_id,created_at DESC);

CREATE TABLE IF NOT EXISTS domain_event_sequences (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  aggregate_type text NOT NULL,
  aggregate_id text NOT NULL,
  sequence_number bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id,aggregate_type,aggregate_id)
);

ALTER TABLE domain_events
  ADD COLUMN IF NOT EXISTS sequence_number bigint;

CREATE OR REPLACE FUNCTION assign_domain_event_sequence() RETURNS trigger AS $$
DECLARE
  next_sequence bigint;
BEGIN
  IF NEW.workspace_id IS NULL THEN
    NEW.sequence_number := 1;
    RETURN NEW;
  END IF;
  INSERT INTO domain_event_sequences (workspace_id,aggregate_type,aggregate_id,sequence_number)
  VALUES (NEW.workspace_id,NEW.aggregate_type,NEW.aggregate_id,1)
  ON CONFLICT (workspace_id,aggregate_type,aggregate_id)
  DO UPDATE SET sequence_number=domain_event_sequences.sequence_number+1
  RETURNING sequence_number INTO next_sequence;
  NEW.sequence_number := next_sequence;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS domain_event_sequence ON domain_events;
CREATE TRIGGER domain_event_sequence
  BEFORE INSERT ON domain_events
  FOR EACH ROW EXECUTE FUNCTION assign_domain_event_sequence();

CREATE OR REPLACE FUNCTION enqueue_webhook_deliveries() RETURNS trigger AS $$
BEGIN
  IF NEW.workspace_id IS NULL THEN
    RETURN NEW;
  END IF;
  INSERT INTO webhook_deliveries (endpoint_id,event_id)
  SELECT endpoint.id,NEW.id
  FROM webhook_endpoints endpoint
  WHERE endpoint.workspace_id=NEW.workspace_id
    AND endpoint.active
    AND NEW.event_type=ANY(endpoint.events)
  ON CONFLICT (endpoint_id,event_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS domain_event_webhook_enqueue ON domain_events;
CREATE TRIGGER domain_event_webhook_enqueue
  AFTER INSERT ON domain_events
  FOR EACH ROW EXECUTE FUNCTION enqueue_webhook_deliveries();

CREATE OR REPLACE FUNCTION publish_task_history_event() RETURNS trigger AS $$
DECLARE
  published_type text;
BEGIN
  published_type := CASE NEW.action
    WHEN 'updated' THEN 'task.updated'
    WHEN 'deleted' THEN 'task.deleted'
    WHEN 'commented' THEN 'comment.created'
    WHEN 'comment_updated' THEN 'comment.updated'
    WHEN 'comment_deleted' THEN 'comment.deleted'
    ELSE NULL
  END;
  IF published_type IS NOT NULL THEN
    INSERT INTO domain_events
      (workspace_id,event_type,aggregate_type,aggregate_id,payload)
    VALUES (
      NEW.workspace_id,published_type,'task',NEW.task_id,
      jsonb_build_object(
        'taskId',NEW.task_id,
        'field',NEW.field,
        'before',NEW.before_value,
        'after',NEW.after_value
      )
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS task_history_publish_event ON task_history;
CREATE TRIGGER task_history_publish_event
  AFTER INSERT ON task_history
  FOR EACH ROW EXECUTE FUNCTION publish_task_history_event();
