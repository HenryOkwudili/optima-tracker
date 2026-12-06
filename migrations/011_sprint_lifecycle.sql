ALTER TABLE project_sprints
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN completed_snapshot jsonb;

CREATE UNIQUE INDEX project_sprints_single_active_per_project_idx
  ON project_sprints(workspace_id,project_id)
  WHERE state='active';

ALTER TABLE sprint_task_assignments
  DROP CONSTRAINT sprint_task_assignments_coll_check,
  ADD CONSTRAINT sprint_task_assignments_coll_check
    CHECK (coll IN ('tasks','subtasks'));
