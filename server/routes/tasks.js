'use strict';

const { write } = require('../db/write');
const { recordTaskHistory } = require('../domain/task-history');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WRITER_ROLES = ['member', 'admin', 'owner'];

module.exports = function registerTaskRoutes(app, { pool, requireUser, workspaceMembership }) {
  async function loadScopedTask(req, res, { includeDeleted = false } = {}) {
    const workspaceId = req.get('x-workspace-id') || req.body?.workspaceId || '';
    if (!UUID_PATTERN.test(workspaceId)) {
      res.status(404).json({ error: 'That task was not found.' });
      return null;
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) {
      res.status(404).json({ error: 'That task was not found.' });
      return null;
    }
    const { rows } = await pool.query(
      `SELECT d.id,d.data,d.workspace_id,d.project_id,d.created_by,d.deleted_at
       FROM docs d
       JOIN projects p ON p.id::text=d.project_id AND p.workspace_id=d.workspace_id
       WHERE d.coll='tasks' AND d.id=$1 AND d.workspace_id=$2
         AND ($3::boolean OR d.deleted_at IS NULL)`,
      [req.params.taskId, workspaceId, includeDeleted],
    );
    if (!rows.length) {
      res.status(404).json({ error: 'That task was not found.' });
      return null;
    }
    req.workspaceRole = membership.role;
    return rows[0];
  }

  function requireWriter(req, res) {
    if (WRITER_ROLES.includes(req.workspaceRole)) return true;
    res.status(403).json({ error: 'You do not have permission to change this task.' });
    return false;
  }

  async function verifyAssignees(client, workspaceId, assigneeIds) {
    for (const userId of assigneeIds) {
      if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
        throw Object.assign(new Error('Choose valid workspace members.'), { status: 400 });
      }
      const member = await client.query(
        'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
        [workspaceId, userId],
      );
      if (!member.rowCount) throw Object.assign(new Error('Every assignee must be a workspace member.'), { status: 400 });
    }
  }

  app.put('/api/tasks/:taskId/assignees', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    const assigneeIds = Array.isArray(req.body?.assigneeIds) ? [...new Set(req.body.assigneeIds)] : null;
    if (!assigneeIds) return res.status(400).json({ error: 'assigneeIds are required.' });
    if (assigneeIds.length > 50) return res.status(400).json({ error: 'A task can have at most 50 assignees.' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await verifyAssignees(client, task.workspace_id, assigneeIds);
      const current = await client.query(
        'SELECT user_id FROM task_assignees WHERE task_id=$1 AND workspace_id=$2 ORDER BY user_id',
        [task.id, task.workspace_id],
      );
      await client.query(
        'DELETE FROM task_assignees WHERE task_id=$1 AND workspace_id=$2',
        [task.id, task.workspace_id],
      );
      for (const userId of assigneeIds) {
        await client.query(
          'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
          [task.id, userId, task.workspace_id],
        );
      }
      await recordTaskHistory(client, {
        taskId: task.id,
        workspaceId: task.workspace_id,
        projectId: task.project_id,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'updated',
        changes: [{
          field: 'assignees',
          before: current.rows.map((row) => row.user_id),
          after: assigneeIds,
        }],
      });
      await client.query('COMMIT');
      res.json({ assigneeIds });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not update assignees.' });
    } finally {
      client.release();
    }
  });

  app.put('/api/tasks/:taskId/labels', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    const labelIds = req.body?.labelIds;
    if (!Array.isArray(labelIds) || labelIds.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
      return res.status(400).json({ error: 'Provide valid project labels.' });
    }
    const uniqueIds = [...new Set(labelIds)];
    try {
      const { result } = await write(pool, async (client) => {
        if (uniqueIds.length) {
          const labels = await client.query(
            'SELECT id FROM project_labels WHERE project_id=$1 AND id=ANY($2::uuid[])',
            [task.project_id, uniqueIds],
          );
          if (labels.rowCount !== uniqueIds.length) {
            throw Object.assign(new Error('Choose labels from this project.'), { status: 400 });
          }
        }
        const current = await client.query(
          'SELECT label_id FROM project_task_labels WHERE project_id=$1 AND task_id=$2 ORDER BY label_id',
          [task.project_id, task.id],
        );
        await client.query(
          'DELETE FROM project_task_labels WHERE project_id=$1 AND task_id=$2',
          [task.project_id, task.id],
        );
        for (const labelId of uniqueIds) {
          await client.query(
            'INSERT INTO project_task_labels (project_id,task_id,label_id) VALUES ($1,$2,$3)',
            [task.project_id, task.id, labelId],
          );
        }
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'updated',
          changes: [{
            field: 'labels',
            before: current.rows.map((row) => row.label_id),
            after: uniqueIds,
          }],
        });
        return true;
      });
      res.json({ ok: result });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not update task labels.' });
    }
  });

  app.put('/api/tasks/:taskId/watch', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task) return;
    if (typeof req.body?.watching !== 'boolean') {
      return res.status(400).json({ error: 'Set watching to true or false.' });
    }
    try {
      await write(pool, async (client) => {
        const existing = await client.query(
          'SELECT 1 FROM task_watchers WHERE task_id=$1 AND workspace_id=$2 AND user_id=$3',
          [task.id, task.workspace_id, req.user.id],
        );
        if (Boolean(existing.rowCount) === req.body.watching) return;
        if (req.body.watching) {
          await client.query(
            `INSERT INTO task_watchers (task_id,workspace_id,project_id,user_id)
             VALUES ($1,$2,$3,$4)`,
            [task.id, task.workspace_id, task.project_id, req.user.id],
          );
        } else {
          await client.query(
            'DELETE FROM task_watchers WHERE task_id=$1 AND workspace_id=$2 AND user_id=$3',
            [task.id, task.workspace_id, req.user.id],
          );
        }
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: req.body.watching ? 'started_watching' : 'stopped_watching',
          changes: [{ field: 'watching', before: !req.body.watching, after: req.body.watching }],
        });
      });
      res.json({ watching: req.body.watching });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not update task watch preference.' });
    }
  });

  app.get('/api/tasks/:taskId/history', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res, { includeDeleted: true });
    if (!task) return;
    try {
      const { rows } = await pool.query(
        `SELECT id,actor_id,actor_name,action,field,before_value,after_value,created_at
         FROM task_history
         WHERE task_id=$1 AND workspace_id=$2 AND project_id=$3
         ORDER BY created_at,id`,
        [task.id, task.workspace_id, task.project_id],
      );
      res.json({ history: rows });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load task history.' });
    }
  });

  app.get('/api/tasks/activity', requireUser, async (req, res) => {
    const workspaceId = req.get('x-workspace-id') || '';
    if (!UUID_PATTERN.test(workspaceId)) {
      return res.status(404).json({ error: 'That activity feed was not found.' });
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That activity feed was not found.' });
    try {
      const { rows } = await pool.query(
        `SELECT h.id,h.task_id,d.data->>'title' AS task_title,d.project_number,
                h.actor_name,h.action,h.field,h.before_value,h.after_value,h.created_at
         FROM task_history h
         JOIN docs d ON d.coll='tasks' AND d.id=h.task_id
           AND d.workspace_id=h.workspace_id AND d.project_id=h.project_id
         WHERE h.workspace_id=$1 AND d.deleted_at IS NULL
         ORDER BY h.created_at DESC,h.id DESC LIMIT 50`,
        [workspaceId],
      );
      res.json({ activity: rows });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load task activity.' });
    }
  });

  app.get('/api/tasks/:taskId/comments', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task) return;
    try {
      const { rows } = await pool.query(
        `SELECT c.id,c.body,c.author_id,c.created_at,c.updated_at,u.display_name AS author_name
         FROM task_comments c JOIN users u ON u.id=c.author_id
         WHERE c.task_id=$1 AND c.workspace_id=$2 AND c.project_id=$3
         ORDER BY c.created_at,c.id`,
        [task.id, task.workspace_id, task.project_id],
      );
      res.json({ comments: rows });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load task comments.' });
    }
  });

  app.post('/api/tasks/:taskId/comments', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > 5000) return res.status(400).json({ error: 'Enter a comment of 1-5000 characters.' });
    try {
      const { result } = await write(pool, async (client) => {
        const inserted = await client.query(
          `INSERT INTO task_comments (task_id,workspace_id,project_id,author_id,body)
           VALUES ($1,$2,$3,$4,$5)
           RETURNING id,task_id,body,author_id,created_at,updated_at`,
          [task.id, task.workspace_id, task.project_id, req.user.id, body],
        );
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'commented',
          changes: [{ field: 'comment', after: { id: inserted.rows[0].id, body } }],
        });
        return { ...inserted.rows[0], author_name: req.user.displayName };
      });
      res.status(201).json({ comment: result });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not add task comment.' });
    }
  });

  app.patch('/api/comments/:commentId', requireUser, async (req, res) => {
    const workspaceId = req.get('x-workspace-id') || '';
    if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(req.params.commentId)) {
      return res.status(404).json({ error: 'That comment was not found.' });
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That comment was not found.' });
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > 5000) return res.status(400).json({ error: 'Enter a comment of 1-5000 characters.' });
    try {
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          `SELECT c.*,d.project_id,u.display_name AS author_name
           FROM task_comments c
           JOIN docs d ON d.coll='tasks' AND d.id=c.task_id AND d.workspace_id=c.workspace_id
           JOIN users u ON u.id=c.author_id
           WHERE c.id=$1 AND c.workspace_id=$2 AND d.deleted_at IS NULL
           FOR UPDATE OF c`,
          [req.params.commentId, workspaceId],
        );
        if (!selected.rowCount) return { status: 404 };
        const comment = selected.rows[0];
        if (comment.author_id !== req.user.id && !['admin', 'owner'].includes(membership.role)) {
          return { status: 403 };
        }
        const updated = await client.query(
          'UPDATE task_comments SET body=$1,updated_at=now() WHERE id=$2 RETURNING id,task_id,body,author_id,created_at,updated_at',
          [body, comment.id],
        );
        await recordTaskHistory(client, {
          taskId: comment.task_id,
          workspaceId,
          projectId: comment.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'comment_updated',
          changes: [{ field: 'comment', before: comment.body, after: body }],
        });
        return { status: 200, comment: { ...updated.rows[0], author_name: comment.author_name } };
      });
      if (result.status !== 200) {
        const error = result.status === 403 ? 'You can only edit your own comments.' : 'That comment was not found.';
        return res.status(result.status).json({ error });
      }
      res.json({ comment: result.comment });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not update task comment.' });
    }
  });

  app.delete('/api/comments/:commentId', requireUser, async (req, res) => {
    const workspaceId = req.get('x-workspace-id') || '';
    if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(req.params.commentId)) {
      return res.status(404).json({ error: 'That comment was not found.' });
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That comment was not found.' });
    try {
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          `SELECT c.*,d.project_id
           FROM task_comments c
           JOIN docs d ON d.coll='tasks' AND d.id=c.task_id AND d.workspace_id=c.workspace_id
           WHERE c.id=$1 AND c.workspace_id=$2 AND d.deleted_at IS NULL
           FOR UPDATE OF c`,
          [req.params.commentId, workspaceId],
        );
        if (!selected.rowCount) return { status: 404 };
        const comment = selected.rows[0];
        if (comment.author_id !== req.user.id && !['admin', 'owner'].includes(membership.role)) {
          return { status: 403 };
        }
        await client.query('DELETE FROM task_comments WHERE id=$1', [comment.id]);
        await recordTaskHistory(client, {
          taskId: comment.task_id,
          workspaceId,
          projectId: comment.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'comment_deleted',
          changes: [{ field: 'comment', before: { id: comment.id, body: comment.body } }],
        });
        return { status: 200 };
      });
      if (result.status !== 200) {
        const error = result.status === 403 ? 'You can only delete your own comments.' : 'That comment was not found.';
        return res.status(result.status).json({ error });
      }
      res.json({ ok: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not delete task comment.' });
    }
  });
};
