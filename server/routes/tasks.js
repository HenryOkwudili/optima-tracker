'use strict';
module.exports=function registerTaskRoutes(app,{pool,requireUser,workspaceMembership}){
  app.put('/api/tasks/:taskId/assignees', requireUser, async (req, res) => {
    const taskId = req.params.taskId;
    const workspaceId = typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : '';
    const assigneeIds = Array.isArray(req.body?.assigneeIds) ? req.body.assigneeIds : null;
    if (!workspaceId || !assigneeIds) return res.status(400).json({ error: 'workspaceId and assigneeIds are required.' });
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That task was not found.' });
    const uniqueIds = [...new Set(assigneeIds)];
    if (uniqueIds.length > 50) return res.status(400).json({ error: 'A task can have at most 50 assignees.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const task = await client.query(
        `SELECT d.id
         FROM docs d
         JOIN projects p ON p.id::text=d.project_id AND p.workspace_id=d.workspace_id
         WHERE d.coll='tasks' AND d.id=$1 AND d.workspace_id=$2
           AND d.deleted_at IS NULL
         FOR UPDATE OF d`,
        [taskId, workspaceId],
      );
      if (!task.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'That task was not found.' });
      }
      for (const userId of uniqueIds) {
        if (typeof userId !== 'string') throw new Error('Assignee ids must be strings.');
        const member = await client.query(
          'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
          [workspaceId, userId],
        );
        if (!member.rowCount) throw Object.assign(new Error('Assignee must be a workspace member.'), { status: 400 });
      }
      await client.query(
        'DELETE FROM task_assignees WHERE task_id=$1 AND workspace_id=$2',
        [taskId, workspaceId],
      );
      for (const userId of uniqueIds) {
        await client.query(
          'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
          [taskId, userId, workspaceId],
        );
      }
      await client.query('COMMIT');
      res.json({ assigneeIds: uniqueIds });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not update assignees.' });
    } finally {
      client.release();
    }
  });


};
