'use strict';

const WRITER_ROLES = new Set(['member', 'admin', 'owner']);
const FINISHED = new Set(['done', 'merged', 'closed']);

function localDate(timeZone, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shapeTask(row) {
  const task = row.data;
  const status = task.status || 'todo';
  const today = localDate(row.timezone);
  const finished = FINISHED.has(status);
  let group;
  if (finished) {
    const doneAt = Number(task.doneAt);
    group = Number.isFinite(doneAt) && doneAt >= Date.now() - 7 * 24 * 60 * 60 * 1000 ? 'done-this-week' : null;
  } else if (!task.day) group = 'no-date';
  else if (task.day < today) group = 'overdue';
  else if (task.day === today) group = 'today';
  else group = 'upcoming';
  return {
    id: row.id,
    title: task.title,
    status,
    day: task.day || null,
    due: task.due || '',
    priority: task.priority || 'none',
    projectId: row.project_id,
    projectKey: row.project_key,
    projectName: row.project_name,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    timezone: row.timezone,
    number: task.number || (row.project_number ? `${row.project_key}-${row.project_number}` : row.id),
    storyPoints: row.story_points,
    sprintId: row.sprint_id,
    group,
    canWrite: WRITER_ROLES.has(row.role),
  };
}

module.exports = function registerMyWorkRoutes(app, { pool, requireUser }) {
  async function loadAssignedTasks(userId) {
    const { rows } = await pool.query(
      `SELECT DISTINCT d.id,d.data,d.workspace_id,d.project_id,d.project_number,
              p.project_key,p.name AS project_name,w.name AS workspace_name,w.timezone,wm.role,
              sa.sprint_id,sa.story_points
       FROM docs d
       JOIN projects p ON p.id::text=d.project_id AND p.workspace_id=d.workspace_id
       JOIN workspaces w ON w.id=d.workspace_id AND w.deleted_at IS NULL
       JOIN workspace_members wm ON wm.workspace_id=d.workspace_id AND wm.user_id=$1
       LEFT JOIN task_assignees ta
         ON ta.task_id=d.id AND ta.workspace_id=d.workspace_id AND ta.user_id=$1
       LEFT JOIN sprint_task_assignments sa
         ON sa.task_id=d.id AND sa.workspace_id=d.workspace_id AND sa.project_id=d.project_id
       WHERE d.coll='tasks' AND d.deleted_at IS NULL
         AND p.deleted_at IS NULL
         AND (ta.user_id IS NOT NULL OR d.data->>'assigneeId'=$1::text)
       ORDER BY d.workspace_id,p.project_key,d.project_number,d.id`,
      [userId],
    );
    return rows.map(shapeTask);
  }

  app.get('/api/me/tasks', requireUser, async (req, res) => {
    try {
      const tasks = await loadAssignedTasks(req.user.id);
      res.json({
        tasks: tasks.filter((task) => task.group),
        groups: ['overdue', 'today', 'upcoming', 'no-date', 'done-this-week'],
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load your tasks.' });
    }
  });

  app.get('/api/me/inbox', requireUser, async (req, res) => {
    try {
      const tasks = await loadAssignedTasks(req.user.id);
      res.json({
        reminders: tasks
          .filter((task) => ['overdue', 'today'].includes(task.group))
          .map((task) => ({ ...task, reminder: task.group === 'overdue' ? 'overdue' : 'due-today' })),
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load your inbox reminders.' });
    }
  });
};
