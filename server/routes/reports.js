'use strict';

const { localDate } = require('../domain/dates');
const { write } = require('../db/write');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WRITER_ROLES = new Set(['member', 'admin', 'owner']);
const FINISHED = new Set(['done', 'merged', 'closed']);
const STATUSES = new Set(['todo', 'doing', 'done', 'merged', 'closed']);
const PRIORITIES = new Set(['none', 'low', 'med', 'high', 'urgent']);
const WIDGETS = new Set(['summary', 'status', 'assignee', 'priority', 'time']);
const NOT_FOUND = 'That dashboard was not found.';

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateConfiguration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const widgets = value.widgets;
  const filters = value.filters ?? {};
  if (!Array.isArray(widgets) || widgets.length < 1 || widgets.length > WIDGETS.size
    || widgets.some((widget) => !WIDGETS.has(widget)) || new Set(widgets).size !== widgets.length
    || !filters || typeof filters !== 'object' || Array.isArray(filters)) return null;
  const { status = 'all', priority = 'all', assigneeId = 'all', dueFrom = '', dueTo = '' } = filters;
  if (!(status === 'all' || STATUSES.has(status))
    || !(priority === 'all' || PRIORITIES.has(priority))
    || !(assigneeId === 'all' || assigneeId === 'unassigned' || (typeof assigneeId === 'string' && UUID_PATTERN.test(assigneeId)))
    || !(dueFrom === '' || isDate(dueFrom))
    || !(dueTo === '' || isDate(dueTo))
    || (dueFrom && dueTo && dueFrom > dueTo)) return null;
  return {
    widgets: [...widgets],
    filters: { status, priority, assigneeId, dueFrom, dueTo },
  };
}

function dashboardView(row, userId, workspaceRole) {
  return {
    id: row.id,
    name: row.name,
    isShared: row.is_shared,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    configuration: row.configuration,
    canEdit: row.owner_id === userId && WRITER_ROLES.has(workspaceRole),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

module.exports = function registerReportRoutes(app, { pool, requireUser, workspaceMembership }) {
  async function loadWorkspace(req, res) {
    const workspaceId = req.params.workspaceId;
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: 'That workspace was not found.' });
      return null;
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) {
      res.status(404).json({ error: 'That workspace was not found.' });
      return null;
    }
    const { rows } = await pool.query(
      'SELECT id,timezone FROM workspaces WHERE id=$1 AND deleted_at IS NULL',
      [workspaceId],
    );
    if (!rows.length) {
      res.status(404).json({ error: 'That workspace was not found.' });
      return null;
    }
    req.workspaceRole = membership.role;
    return { ...rows[0], role: membership.role };
  }

  function requireWriter(req, res) {
    if (WRITER_ROLES.has(req.workspaceRole)) return true;
    res.status(403).json({ error: 'You do not have permission to change this dashboard.' });
    return false;
  }

  async function validateDashboardBody(req, res, workspace) {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const isShared = req.body?.isShared;
    const configuration = validateConfiguration(req.body?.configuration);
    if (!name || name.length > 60 || typeof isShared !== 'boolean' || !configuration) {
      res.status(400).json({ error: 'Provide a name, sharing setting, and valid dashboard widgets and filters.' });
      return null;
    }
    const { assigneeId } = configuration.filters;
    if (assigneeId !== 'all' && assigneeId !== 'unassigned') {
      const { rowCount } = await pool.query(
        'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
        [workspace.id, assigneeId],
      );
      if (!rowCount) {
        res.status(400).json({ error: 'Choose a dashboard assignee from this workspace.' });
        return null;
      }
    }
    return { name, isShared, configuration };
  }

  app.get('/api/workspaces/:workspaceId/reports', requireUser, async (req, res) => {
    try {
      const workspace = await loadWorkspace(req, res);
      if (!workspace) return;
      const [{ rows: taskRows }, { rows: memberRows }, { rows: assignmentRows }, { rows: activityRows }] = await Promise.all([
        pool.query(
          `SELECT d.id,d.data,d.project_id,d.created_at,p.project_key,p.name AS project_name
           FROM docs d
           JOIN projects p ON p.id::text=d.project_id AND p.workspace_id=d.workspace_id
           WHERE d.coll='tasks' AND d.workspace_id=$1 AND d.deleted_at IS NULL AND p.deleted_at IS NULL
           ORDER BY p.project_key,d.project_number,d.id`,
          [workspace.id],
        ),
        pool.query(
          `SELECT u.id,u.display_name,u.email,wm.role
           FROM workspace_members wm JOIN users u ON u.id=wm.user_id
           WHERE wm.workspace_id=$1
           ORDER BY lower(u.display_name),u.id`,
          [workspace.id],
        ),
        pool.query(
          'SELECT task_id,user_id::text AS user_id FROM task_assignees WHERE workspace_id=$1',
          [workspace.id],
        ),
        pool.query(
          `WITH recent AS (
             SELECT DISTINCT ON (h.task_id,h.action,h.created_at)
                    h.id,h.task_id,h.project_id,h.actor_name,h.action,h.field,h.created_at,
                    d.data->>'title' AS task_title,d.project_number,p.project_key,p.name AS project_name
             FROM task_history h
             JOIN docs d ON d.coll='tasks' AND d.id=h.task_id
               AND d.workspace_id=h.workspace_id AND d.project_id=h.project_id
             JOIN projects p ON p.id::text=h.project_id AND p.workspace_id=h.workspace_id
             WHERE h.workspace_id=$1 AND d.deleted_at IS NULL AND p.deleted_at IS NULL
             ORDER BY h.task_id,h.action,h.created_at,h.id DESC
           )
           SELECT id,task_id,project_id,actor_name,action,field,created_at,
                  task_title,project_number,project_key,project_name
           FROM recent ORDER BY created_at DESC,id DESC LIMIT 15`,
          [workspace.id],
        ),
      ]);
      const assigneesByTask = new Map();
      for (const assignment of assignmentRows) {
        const ids = assigneesByTask.get(assignment.task_id) || new Set();
        ids.add(assignment.user_id);
        assigneesByTask.set(assignment.task_id, ids);
      }
      const now = Date.now();
      const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
      const today = localDate(workspace.timezone);
      const projectStats = new Map();
      const workload = new Map(memberRows.map((member) => [member.id, {
        userId: member.id,
        displayName: member.display_name,
        openTasks: 0,
      }]));
      let myOpen = 0;
      let dueToday = 0;
      let overdue = 0;
      let doneThisWeek = 0;
      let unassignedOpen = 0;
      const taskMetrics = taskRows.map((row) => {
        const task = row.data;
        const status = task.status || 'todo';
        const finished = FINISHED.has(status);
        const assigneeIds = assigneesByTask.get(row.id) || new Set();
        if (typeof task.assigneeId === 'string') assigneeIds.add(task.assigneeId);
        const doneAt = Number(task.doneAt);
        const assignedToMe = assigneeIds.has(req.user.id);
        if (assignedToMe && !finished) {
          myOpen += 1;
          if (task.day === today) dueToday += 1;
          if (typeof task.day === 'string' && task.day < today) overdue += 1;
        }
        if (assignedToMe && finished && Number.isFinite(doneAt) && doneAt >= weekAgo && doneAt <= now) doneThisWeek += 1;
        if (!finished && assigneeIds.size === 0) unassignedOpen += 1;
        if (!finished) {
          for (const userId of assigneeIds) {
            const member = workload.get(userId);
            if (member) member.openTasks += 1;
          }
        }
        const project = projectStats.get(row.project_id) || {
          id: row.project_id,
          key: row.project_key,
          name: row.project_name,
          total: 0,
          completed: 0,
        };
        project.total += 1;
        if (finished) project.completed += 1;
        projectStats.set(row.project_id, project);
        return {
          id: row.id,
          projectId: row.project_id,
          status,
          priority: task.priority || 'none',
          assigneeIds: [...assigneeIds],
          day: task.day || '',
          doneAt: Number.isFinite(doneAt) ? doneAt : null,
          createdAt: row.created_at,
        };
      });
      const projects = [...projectStats.values()].map((project) => ({
        ...project,
        percent: project.total ? Math.round(project.completed / project.total * 100) : 0,
      }));
      res.json({
        summary: { myOpen, dueToday, overdue, doneThisWeek, unassignedOpen },
        projects,
        workload: [...workload.values()],
        members: memberRows.map(({ id, display_name: displayName, role }) => ({ id, displayName, role })),
        taskMetrics,
        activity: activityRows,
        today,
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load workspace reports.' });
    }
  });

  app.get('/api/workspaces/:workspaceId/dashboards', requireUser, async (req, res) => {
    try {
      const workspace = await loadWorkspace(req, res);
      if (!workspace) return;
      const { rows } = await pool.query(
        `SELECT d.id,d.name,d.is_shared,d.owner_id,d.configuration,d.created_at,d.updated_at,
                u.display_name AS owner_name
         FROM workspace_dashboards d JOIN users u ON u.id=d.owner_id
         WHERE d.workspace_id=$1 AND (d.is_shared OR d.owner_id=$2)
         ORDER BY d.created_at,d.id`,
        [workspace.id, req.user.id],
      );
      res.json({ dashboards: rows.map((row) => dashboardView(row, req.user.id, workspace.role)) });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load dashboards.' });
    }
  });

  app.get('/api/workspaces/:workspaceId/dashboards/:dashboardId', requireUser, async (req, res) => {
    try {
      const workspace = await loadWorkspace(req, res);
      if (!workspace) return;
      if (!UUID_PATTERN.test(req.params.dashboardId)) return res.status(404).json({ error: NOT_FOUND });
      const { rows } = await pool.query(
        `SELECT d.id,d.name,d.is_shared,d.owner_id,d.configuration,d.created_at,d.updated_at,
                u.display_name AS owner_name
         FROM workspace_dashboards d JOIN users u ON u.id=d.owner_id
         WHERE d.id=$1 AND d.workspace_id=$2 AND (d.is_shared OR d.owner_id=$3)`,
        [req.params.dashboardId, workspace.id, req.user.id],
      );
      if (!rows.length) return res.status(404).json({ error: NOT_FOUND });
      res.json({ dashboard: dashboardView(rows[0], req.user.id, workspace.role) });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load this dashboard.' });
    }
  });

  app.post('/api/workspaces/:workspaceId/dashboards', requireUser, async (req, res) => {
    try {
      const workspace = await loadWorkspace(req, res);
      if (!workspace || !requireWriter(req, res)) return;
      const input = await validateDashboardBody(req, res, workspace);
      if (!input) return;
      const { result } = await write(pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO workspace_dashboards (workspace_id,owner_id,name,is_shared,configuration)
           VALUES ($1,$2,$3,$4,$5) RETURNING id,name,is_shared,owner_id,configuration,created_at,updated_at`,
          [workspace.id, req.user.id, input.name, input.isShared, input.configuration],
        );
        await recordAuditEvent(client, {
          workspaceId: workspace.id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'create_workspace_dashboard',
          targetType: 'dashboard',
          targetId: rows[0].id,
          detail: { name: input.name, isShared: input.isShared },
        });
        await emitDomainEvent(client, {
          workspaceId: workspace.id,
          eventType: 'dashboard.created',
          aggregateType: 'dashboard',
          aggregateId: rows[0].id,
          payload: { name: input.name, isShared: input.isShared },
          destination: 'domain',
        });
        return rows[0];
      });
      const ownerName = await pool.query('SELECT display_name AS owner_name FROM users WHERE id=$1', [req.user.id]);
      return res.status(201).json({
        dashboard: dashboardView({ ...result, owner_name: ownerName.rows[0].owner_name }, req.user.id, workspace.role),
      });
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'workspace_dashboard_owner_name_unique') {
        return res.status(409).json({ error: 'You already have a dashboard with that name.' });
      }
      console.error(error);
      res.status(500).json({ error: 'Could not create this dashboard.' });
    }
  });

  app.patch('/api/workspaces/:workspaceId/dashboards/:dashboardId', requireUser, async (req, res) => {
    try {
      const workspace = await loadWorkspace(req, res);
      if (!workspace) return;
      if (!UUID_PATTERN.test(req.params.dashboardId)) return res.status(404).json({ error: NOT_FOUND });
      if (!requireWriter(req, res)) return;
      const input = await validateDashboardBody(req, res, workspace);
      if (!input) return;
      const { result } = await write(pool, async (client) => {
        const existing = await client.query(
          'SELECT id,owner_id FROM workspace_dashboards WHERE id=$1 AND workspace_id=$2 AND (is_shared OR owner_id=$3) FOR UPDATE',
          [req.params.dashboardId, workspace.id, req.user.id],
        );
        if (!existing.rowCount) return { status: 404 };
        if (existing.rows[0].owner_id !== req.user.id) return { status: 403 };
        const { rows } = await client.query(
          `UPDATE workspace_dashboards SET name=$1,is_shared=$2,configuration=$3,updated_at=now()
           WHERE id=$4 AND workspace_id=$5 AND owner_id=$6
           RETURNING id,name,is_shared,owner_id,configuration,created_at,updated_at`,
          [input.name, input.isShared, input.configuration, req.params.dashboardId, workspace.id, req.user.id],
        );
        await recordAuditEvent(client, {
          workspaceId: workspace.id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'update_workspace_dashboard',
          targetType: 'dashboard',
          targetId: rows[0].id,
          detail: { name: input.name, isShared: input.isShared },
        });
        await emitDomainEvent(client, {
          workspaceId: workspace.id,
          eventType: 'dashboard.updated',
          aggregateType: 'dashboard',
          aggregateId: rows[0].id,
          payload: { name: input.name, isShared: input.isShared },
          destination: 'domain',
        });
        return { status: 200, dashboard: rows[0] };
      });
      if (result.status === 404) return res.status(404).json({ error: NOT_FOUND });
      if (result.status === 403) return res.status(403).json({ error: 'Only the dashboard owner can change it.' });
      const ownerName = await pool.query('SELECT display_name AS owner_name FROM users WHERE id=$1', [req.user.id]);
      res.json({ dashboard: dashboardView({ ...result.dashboard, owner_name: ownerName.rows[0].owner_name }, req.user.id, workspace.role) });
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'workspace_dashboard_owner_name_unique') {
        return res.status(409).json({ error: 'You already have a dashboard with that name.' });
      }
      console.error(error);
      res.status(500).json({ error: 'Could not update this dashboard.' });
    }
  });

  app.delete('/api/workspaces/:workspaceId/dashboards/:dashboardId', requireUser, async (req, res) => {
    try {
      const workspace = await loadWorkspace(req, res);
      if (!workspace) return;
      if (!UUID_PATTERN.test(req.params.dashboardId)) return res.status(404).json({ error: NOT_FOUND });
      if (!requireWriter(req, res)) return;
      const { result } = await write(pool, async (client) => {
        const dashboard = await client.query(
          'SELECT id,owner_id,name FROM workspace_dashboards WHERE id=$1 AND workspace_id=$2 AND (is_shared OR owner_id=$3) FOR UPDATE',
          [req.params.dashboardId, workspace.id, req.user.id],
        );
        if (!dashboard.rowCount) return { status: 404 };
        if (dashboard.rows[0].owner_id !== req.user.id) return { status: 403 };
        await client.query(
          'DELETE FROM workspace_dashboards WHERE id=$1 AND workspace_id=$2 AND owner_id=$3',
          [req.params.dashboardId, workspace.id, req.user.id],
        );
        await recordAuditEvent(client, {
          workspaceId: workspace.id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_workspace_dashboard',
          targetType: 'dashboard',
          targetId: req.params.dashboardId,
          detail: { name: dashboard.rows[0].name },
        });
        await emitDomainEvent(client, {
          workspaceId: workspace.id,
          eventType: 'dashboard.deleted',
          aggregateType: 'dashboard',
          aggregateId: req.params.dashboardId,
          payload: { name: dashboard.rows[0].name },
          destination: 'domain',
        });
        return { status: 200 };
      });
      if (result.status === 404) return res.status(404).json({ error: NOT_FOUND });
      if (result.status === 403) return res.status(403).json({ error: 'Only the dashboard owner can delete it.' });
      res.json({ ok: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not delete this dashboard.' });
    }
  });
};
