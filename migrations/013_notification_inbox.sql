ALTER TABLE task_notifications
  ALTER COLUMN comment_id DROP NOT NULL,
  ALTER COLUMN project_id DROP NOT NULL,
  ALTER COLUMN task_id DROP NOT NULL,
  ADD COLUMN history_id bigint REFERENCES task_history(id) ON DELETE CASCADE,
  ADD COLUMN invitation_id uuid REFERENCES invitations(id) ON DELETE CASCADE;

ALTER TABLE task_notifications
  DROP CONSTRAINT task_notifications_notification_type_check,
  ADD CONSTRAINT task_notifications_notification_type_check
    CHECK (notification_type IN ('assignment','comment','invitation','mention','status')),
  ADD CONSTRAINT task_notifications_source_check
    CHECK (num_nonnulls(comment_id,history_id,invitation_id)=1);

CREATE UNIQUE INDEX task_notifications_history_recipient_unique
  ON task_notifications(history_id,recipient_id) WHERE history_id IS NOT NULL;
CREATE UNIQUE INDEX task_notifications_invitation_recipient_unique
  ON task_notifications(invitation_id,recipient_id) WHERE invitation_id IS NOT NULL;

CREATE OR REPLACE FUNCTION notify_task_history_recipients() RETURNS trigger AS $$
DECLARE
  notification_kind text;
  recipients uuid[];
  comment_id_text text;
BEGIN
  IF NEW.actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.action='commented' AND NEW.field='comment' THEN
    notification_kind := 'comment';
    comment_id_text := NEW.after_value->>'id';
    SELECT COALESCE(array_agg(w.user_id),ARRAY[]::uuid[])
    INTO recipients
    FROM task_watchers w
    WHERE w.task_id=NEW.task_id AND w.workspace_id=NEW.workspace_id
      AND w.user_id<>NEW.actor_id
      AND NOT EXISTS (
        SELECT 1 FROM task_notifications n
        WHERE n.comment_id::text=comment_id_text AND n.recipient_id=w.user_id
      );
  ELSIF NEW.field IN ('status','statusId')
    AND NEW.before_value IS DISTINCT FROM NEW.after_value THEN
    notification_kind := 'status';
    SELECT COALESCE(array_agg(w.user_id),ARRAY[]::uuid[])
    INTO recipients
    FROM task_watchers w
    WHERE w.task_id=NEW.task_id AND w.workspace_id=NEW.workspace_id
      AND w.user_id<>NEW.actor_id;
  ELSIF NEW.field IN ('assigneeId','assignees')
    AND NEW.after_value IS NOT NULL THEN
    notification_kind := 'assignment';
    SELECT COALESCE(array_agg(assigned.user_id),ARRAY[]::uuid[])
    INTO recipients
    FROM (
      SELECT DISTINCT value::uuid AS user_id
      FROM jsonb_array_elements_text(
        CASE jsonb_typeof(NEW.after_value)
          WHEN 'array' THEN NEW.after_value
          WHEN 'string' THEN jsonb_build_array(NEW.after_value #>> '{}')
          ELSE '[]'::jsonb
        END
      ) AS after_values(value)
      WHERE value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        AND NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(
            CASE jsonb_typeof(NEW.before_value)
              WHEN 'array' THEN NEW.before_value
              WHEN 'string' THEN jsonb_build_array(NEW.before_value #>> '{}')
              ELSE '[]'::jsonb
            END
          ) AS before_values(value)
          WHERE before_values.value=after_values.value
        )
    ) assigned
    WHERE assigned.user_id<>NEW.actor_id;
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO task_notifications
    (workspace_id,project_id,task_id,history_id,recipient_id,actor_id,notification_type)
  SELECT NEW.workspace_id,NEW.project_id,NEW.task_id,NEW.id,recipients_to_notify.user_id,NEW.actor_id,notification_kind
  FROM unnest(recipients) AS recipients_to_notify(user_id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER task_history_notify_recipients
  AFTER INSERT ON task_history
  FOR EACH ROW EXECUTE FUNCTION notify_task_history_recipients();

CREATE OR REPLACE FUNCTION notify_invitation_accepted() RETURNS trigger AS $$
DECLARE
  accepted_user_id uuid;
BEGIN
  IF OLD.accepted_at IS NOT NULL OR NEW.accepted_at IS NULL OR NEW.created_by IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT u.id INTO accepted_user_id
  FROM users u
  JOIN workspace_members wm ON wm.user_id=u.id AND wm.workspace_id=NEW.workspace_id
  WHERE lower(u.email)=lower(NEW.email)
  LIMIT 1;

  IF accepted_user_id IS NOT NULL AND accepted_user_id<>NEW.created_by THEN
    INSERT INTO task_notifications
      (workspace_id,invitation_id,recipient_id,actor_id,notification_type)
    VALUES (NEW.workspace_id,NEW.id,NEW.created_by,accepted_user_id,'invitation')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invitation_accepted_notify_creator
  AFTER UPDATE OF accepted_at ON invitations
  FOR EACH ROW EXECUTE FUNCTION notify_invitation_accepted();
