CREATE TABLE IF NOT EXISTS automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  trigger_event text NOT NULL CHECK (trigger_event IN ('task.created','task.updated','comment.created')),
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(conditions)='array'),
  action jsonb NOT NULL CHECK (jsonb_typeof(action)='object'),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS automation_rules_project_idx
  ON automation_rules(workspace_id,project_id,enabled);

CREATE TABLE IF NOT EXISTS automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
  event_id bigint NOT NULL REFERENCES domain_events(id) ON DELETE CASCADE,
  task_id text,
  trigger_event text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','running','success','skipped','failed','rate_limited')),
  matched_conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions_taken jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason text,
  chain_depth integer NOT NULL DEFAULT 0 CHECK (chain_depth BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (rule_id,event_id)
);

CREATE INDEX IF NOT EXISTS automation_runs_rule_recent_idx
  ON automation_runs(rule_id,created_at DESC);

CREATE OR REPLACE FUNCTION enqueue_automation_jobs() RETURNS trigger AS $$
DECLARE
  chain_depth integer := COALESCE(NULLIF(NEW.payload->>'automationChainDepth','')::integer,0);
BEGIN
  IF NEW.workspace_id IS NULL OR chain_depth >= 5 THEN
    RETURN NEW;
  END IF;

  INSERT INTO jobs (job_type,payload,unique_key)
  SELECT
    'automation.execute',
    jsonb_build_object(
      'ruleId',rule.id,
      'eventId',NEW.id,
      'chainDepth',chain_depth
    ),
    'automation:' || rule.id::text || ':' || NEW.id::text
  FROM automation_rules rule
  WHERE rule.workspace_id=NEW.workspace_id
    AND rule.enabled
    AND rule.trigger_event=NEW.event_type
    AND (
      NEW.aggregate_type <> 'task'
      OR rule.project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM docs task
        WHERE task.coll='tasks'
          AND task.id=NEW.aggregate_id
          AND task.workspace_id=NEW.workspace_id
          AND task.project_id=rule.project_id::text
          AND task.deleted_at IS NULL
      )
    )
  ON CONFLICT (unique_key) WHERE unique_key IS NOT NULL DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS domain_event_automation_enqueue ON domain_events;
CREATE TRIGGER domain_event_automation_enqueue
  AFTER INSERT ON domain_events
  FOR EACH ROW EXECUTE FUNCTION enqueue_automation_jobs();

CREATE OR REPLACE FUNCTION publish_task_history_event() RETURNS trigger AS $$
DECLARE
  published_type text;
  automation_depth integer;
BEGIN
  published_type := CASE NEW.action
    WHEN 'updated' THEN 'task.updated'
    WHEN 'deleted' THEN 'task.deleted'
    WHEN 'commented' THEN 'comment.created'
    WHEN 'comment_updated' THEN 'comment.updated'
    WHEN 'comment_deleted' THEN 'comment.deleted'
    ELSE NULL
  END;
  automation_depth := COALESCE(NULLIF(current_setting('app.automation_chain_depth',true),'')::integer,0);
  IF published_type IS NOT NULL THEN
    INSERT INTO domain_events
      (workspace_id,event_type,aggregate_type,aggregate_id,payload)
    VALUES (
      NEW.workspace_id,published_type,'task',NEW.task_id,
      jsonb_build_object(
        'taskId',NEW.task_id,
        'field',NEW.field,
        'before',NEW.before_value,
        'after',NEW.after_value,
        'automationChainDepth',automation_depth
      )
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
