'use strict';

const crypto = require('crypto');
const { SCHEMA, clean, OPTION_TYPES, validateTaskDates } = require('../domain/validation');
const { validateTaskParent } = require('../domain/task-hierarchy');
const { changedFields, recordTaskHistory, taskCreationChanges } = require('../domain/task-history');
const { emitDomainEvent } = require('../services/foundation');

function routeError(status, message) {
  return Object.assign(new Error(message), { status });
}

function statusCategory(status) {
  if (status === 'todo') return 'todo';
  if (status === 'doing') return 'active';
  return 'done';
}

module.exports = function registerLegacyRoutes(app, { pool, requireUser, workspaceMembership, write }) {
  const requireLegacyWorkspace = async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    const workspaceId = req.get('x-workspace-id');
    if (!workspaceId) return res.status(404).json({ error: 'That workspace was not found.' });

    try {
      const membership = await workspaceMembership(pool, workspaceId, req.user.id);
      if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
      const project = await pool.query(
        `SELECT p.id
         FROM projects p
         JOIN workspaces w ON w.id=p.workspace_id
         WHERE p.workspace_id=$1 AND p.is_legacy_default AND w.deleted_at IS NULL`,
        [workspaceId],
      );
      if (!project.rowCount) return res.status(404).json({ error: 'That workspace was not found.' });
      req.workspaceId = workspaceId;
      req.workspaceRole = membership.role;
      req.legacyProjectId = project.rows[0].id;
      next();
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not verify workspace access.' });
    }
  };

  const requireJson = (req, res, next) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '') && req.method !== 'DELETE') {
      return res.status(415).json({ error: 'JSON required.' });
    }
    next();
  };

  const collOk = (req, res, next) => {
    if (!SCHEMA[req.params.coll]) return res.status(404).json({ error: 'Unknown collection.' });
    next();
  };

  const requireLegacyWriter = (req, res, next) => {
    if (!['member', 'admin', 'owner'].includes(req.workspaceRole)) {
      return res.status(403).json({ error: 'You do not have permission to change tasks.' });
    }
    next();
  };

  app.get('/healthz', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.get('/api/sync', requireUser, requireLegacyWorkspace, async (req, res) => {
    try {
      const { rows: meta } = await pool.query("SELECT v FROM meta WHERE k='rev'");
      const rev = Number(meta[0].v);
      if (req.query.since !== undefined && Number(req.query.since) === rev) {
        return res.json({ rev, unchanged: true });
      }
      const [
        { rows },
        { rows: settings },
        { rows: assignees },
        { rows: labels },
        { rows: watching },
        { rows: customFields },
        { rows: customFieldValues },
      ] = await Promise.all([
        pool.query(
          `SELECT d.coll,d.id,d.data,d.created_by,d.project_id,u.display_name AS subtask_assignee_name
           FROM docs d
           LEFT JOIN workspace_members wm
             ON wm.workspace_id=d.workspace_id AND wm.user_id::text=d.data->>'assigneeId'
           LEFT JOIN users u ON u.id=wm.user_id
           WHERE d.workspace_id=$1 AND d.project_id=$2::text AND d.deleted_at IS NULL
           ORDER BY d.created_at,d.id`,
          [req.workspaceId, req.legacyProjectId],
        ),
        pool.query('SELECT name,value FROM app_settings WHERE workspace_id=$1', [req.workspaceId]),
        pool.query(
          `SELECT a.task_id,a.user_id,u.display_name
           FROM task_assignees a
           JOIN docs d ON d.coll='tasks' AND d.id=a.task_id
           JOIN users u ON u.id=a.user_id
           WHERE a.workspace_id=$1 AND d.project_id=$2::text AND d.deleted_at IS NULL`,
          [req.workspaceId, req.legacyProjectId],
        ),
        pool.query(
          `SELECT link.task_id,link.label_id,label.name,label.colour
           FROM project_task_labels link
           JOIN project_labels label ON label.id=link.label_id AND label.project_id=link.project_id
           JOIN docs d ON d.coll='tasks' AND d.id=link.task_id AND d.project_id=link.project_id::text
           WHERE d.workspace_id=$1 AND d.project_id=$2::text AND d.deleted_at IS NULL
           ORDER BY label.name`,
          [req.workspaceId, req.legacyProjectId],
        ),
        pool.query(
          `SELECT task_id FROM task_watchers
           WHERE workspace_id=$1 AND project_id=$2::text AND user_id=$3`,
          [req.workspaceId, req.legacyProjectId, req.user.id],
        ),
        pool.query(
          `SELECT id,name,field_type,choices,position
           FROM project_custom_fields
           WHERE workspace_id=$1 AND project_id=$2::uuid
           ORDER BY position,name`,
          [req.workspaceId, req.legacyProjectId],
        ),
        pool.query(
          `SELECT value.task_id,value.field_id,value.value
           FROM task_custom_field_values value
           JOIN docs d
             ON d.coll=value.task_coll AND d.id=value.task_id
              AND d.workspace_id=value.workspace_id AND d.project_id=value.task_project_id
           WHERE value.workspace_id=$1 AND value.project_id=$2::uuid
             AND d.deleted_at IS NULL`,
          [req.workspaceId, req.legacyProjectId],
        ),
      ]);
      const out = {
        rev,
        tasks: [],
        subtasks: [],
        workstreams: [],
        owners: [],
        assignees: [],
        customFields: customFields.map((field) => ({
          id: field.id,
          name: field.name,
          field_type: field.field_type,
          choices: field.choices,
          position: field.position,
        })),
      };
      const assigneesByTask = new Map();
      const labelsByTask = new Map();
      const customFieldsByTask = new Map();
      for (const assignee of assignees) {
        const values = assigneesByTask.get(assignee.task_id) || [];
        values.push(assignee);
        assigneesByTask.set(assignee.task_id, values);
      }
      for (const label of labels) {
        const values = labelsByTask.get(label.task_id) || [];
        values.push({ id: label.label_id, name: label.name, colour: label.colour });
        labelsByTask.set(label.task_id, values);
      }
      for (const fieldValue of customFieldValues) {
        const values = customFieldsByTask.get(fieldValue.task_id) || {};
        values[fieldValue.field_id] = fieldValue.value;
        customFieldsByTask.set(fieldValue.task_id, values);
      }
      for (const row of rows) {
        if (!out[row.coll]) continue;
        const taskAssignees = row.coll === 'tasks' ? assigneesByTask.get(row.id) || [] : [];
        const taskLabels = row.coll === 'tasks' ? labelsByTask.get(row.id) || [] : [];
        const data = row.coll === 'tasks' ? {
          ...row.data,
          createdBy: row.created_by,
          projectId: row.project_id,
          assigneeId: row.data.assigneeId || taskAssignees[0]?.user_id || null,
          assigneeName: taskAssignees[0]?.display_name || '',
          assigneeIds: taskAssignees.map((item) => item.user_id),
          labelIds: taskLabels.map((item) => item.id),
          customFieldValues: customFieldsByTask.get(row.id) || {},
          labels: taskLabels,
          watching: watching.some((item) => item.task_id === row.id),
        } : row.coll === 'subtasks' ? {
          ...row.data,
          status: row.data.status || (row.data.done ? 'done' : 'todo'),
          assigneeName: row.subtask_assignee_name || '',
        } : row.data;
        out[row.coll].push({ id: row.id, data });
      }
      out.assignees = assignees.map(({ task_id, user_id, display_name }) => ({
        taskId: task_id,
        userId: user_id,
        displayName: display_name,
      }));
      for (const setting of settings) if (out[setting.name]) out[setting.name] = setting.value;
      res.json(out);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load.' });
    }
  });

  app.post('/api/options/:kind', requireUser, requireLegacyWorkspace, requireJson, async (req, res) => {
    const { kind } = req.params;
    const option = OPTION_TYPES[kind];
    if (!option) return res.status(404).json({ error: 'Unknown option list.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > option.maxLength) {
      return res.status(400).json({ error: `Enter a name of 1-${option.maxLength} characters.` });
    }

    try {
      const { rev } = await write(pool, async (client) => {
        const { rows } = await client.query(
          'SELECT value FROM app_settings WHERE workspace_id=$1 AND name=$2 FOR UPDATE',
          [req.workspaceId, kind],
        );
        const values = rows[0]?.value;
        if (!Array.isArray(values)) throw new Error('Option list is not configured.');
        if (values.some((value) => value.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          throw routeError(409, `That ${option.label} already exists.`);
        }
        await client.query(
          'UPDATE app_settings SET value=$3 WHERE workspace_id=$1 AND name=$2',
          [req.workspaceId, kind, JSON.stringify([...values, name])],
        );
        await client.query(
          'INSERT INTO audit (who,action,coll,doc,detail) VALUES ($1,$2,$3,$4,$5)',
          [req.user.displayName, 'create', 'settings', kind, { name }],
        );
      });
      res.status(201).json({ ok: true, rev });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: `Could not add ${option.label}.` });
    }
  });

  app.delete('/api/options/:kind/:name', requireUser, requireLegacyWorkspace, async (req, res) => {
    const { kind } = req.params;
    const option = OPTION_TYPES[kind];
    if (!option) return res.status(404).json({ error: 'Unknown option list.' });
    const name = req.params.name.trim();
    if (!name) return res.status(400).json({ error: 'Option name is required.' });

    try {
      const { rev } = await write(pool, async (client) => {
        const { rows } = await client.query(
          'SELECT value FROM app_settings WHERE workspace_id=$1 AND name=$2 FOR UPDATE',
          [req.workspaceId, kind],
        );
        const values = rows[0]?.value;
        if (!Array.isArray(values)) throw new Error('Option list is not configured.');
        const existing = values.find((value) => value.toLocaleLowerCase() === name.toLocaleLowerCase());
        if (!existing) throw routeError(404, `That ${option.label} was not found.`);
        const assigned = await client.query(
          `SELECT id FROM docs
           WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2::text AND deleted_at IS NULL
             AND lower(data->>'${option.field}')=lower($3)
           LIMIT 1`,
          [req.workspaceId, req.legacyProjectId, existing],
        );
        if (assigned.rowCount) {
          throw routeError(409, `Reassign tasks before removing this ${option.label}.`);
        }
        await client.query(
          'UPDATE app_settings SET value=$3 WHERE workspace_id=$1 AND name=$2',
          [req.workspaceId, kind, JSON.stringify(values.filter((value) => value !== existing))],
        );
        await client.query(
          'INSERT INTO audit (who,action,coll,doc,detail) VALUES ($1,$2,$3,$4,$5)',
          [req.user.displayName, 'delete', 'settings', kind, { name: existing }],
        );
      });
      res.json({ ok: true, rev });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: `Could not remove ${option.label}.` });
    }
  });

  app.post('/api/:coll', requireUser, requireLegacyWorkspace, requireLegacyWriter, collOk, requireJson, async (req, res) => {
    const { coll } = req.params;
    const validation = clean(coll, req.body && req.body.data, true);
    if (validation.error) return res.status(400).json({ error: validation.error });
    const id = crypto.randomBytes(9).toString('base64url');

    try {
      const { result, rev } = await write(pool, async (client) => {
        const data = validation.data;
        let projectNumber = null;
        let projectStatusId = null;
        if (coll === 'tasks') {
          const dateError = validateTaskDates(data);
          if (dateError) throw routeError(400, dateError);
          const project = await client.query(
            'SELECT next_task_number FROM projects WHERE id=$1 AND workspace_id=$2 FOR UPDATE',
            [req.legacyProjectId, req.workspaceId],
          );
          if (!project.rowCount) throw routeError(404, 'That project was not found.');
          await validateTaskParent(client, {
            parentId: data.parentTaskId,
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
          });
          projectNumber = project.rows[0].next_task_number;
          data.n = projectNumber;
          data.reporterId = req.user.id;
          data.reporterName = req.user.displayName;
          if (data.assigneeId) {
            const assignee = await client.query(
              'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
              [req.workspaceId, data.assigneeId],
            );
            if (!assignee.rowCount) throw routeError(400, 'Choose an assignee in this workspace.');
          }
          const status = await client.query(
            `SELECT id FROM project_statuses
             WHERE project_id=$1 AND category=$2 ORDER BY position LIMIT 1`,
            [req.legacyProjectId, statusCategory(data.status)],
          );
          if (!status.rowCount) throw new Error('Default tracker project has no matching status.');
          projectStatusId = status.rows[0].id;
          await client.query(
            'UPDATE projects SET next_task_number=next_task_number+1 WHERE id=$1',
            [req.legacyProjectId],
          );
        } else {
          data.status = data.status || (data.done ? 'done' : 'todo');
          data.done = data.status === 'done';
          if (data.assigneeId) {
            const assignee = await client.query(
              'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
              [req.workspaceId, data.assigneeId],
            );
            if (!assignee.rowCount) throw routeError(400, 'Choose an assignee in this workspace.');
          }
          const parent = await client.query(
            `SELECT id FROM docs
             WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3::text
               AND deleted_at IS NULL`,
            [data.parent, req.workspaceId, req.legacyProjectId],
          );
          if (!parent.rowCount) throw routeError(404, 'That parent task was not found.');
        }

        data.createdAt = data.createdAt || Date.now();
        await client.query(
          `INSERT INTO docs (coll,id,data,project_id,project_number,project_status_id,workspace_id,created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            coll,
            id,
            data,
            req.legacyProjectId,
            projectNumber,
            projectStatusId,
            req.workspaceId,
            req.user.id,
          ],
        );
        if (coll === 'tasks') {
          await recordTaskHistory(client, {
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'created',
            changes: taskCreationChanges(data),
          });
          await emitDomainEvent(client, {
            workspaceId: req.workspaceId,
            eventType: 'task.created',
            aggregateType: 'task',
            aggregateId: id,
            payload: { projectId: req.legacyProjectId, number: data.number, source: 'legacy' },
            destination: 'domain',
          });
          if (data.assigneeId) {
            await client.query(
              'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
              [id, data.assigneeId, req.workspaceId],
            );
          }
        }
        await client.query(
          'INSERT INTO audit (who,action,coll,doc,detail) VALUES ($1,$2,$3,$4,$5)',
          [req.user.displayName, 'create', coll, id, data],
        );
        return data;
      });
      res.status(201).json({ id, rev, n: result.n });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not save.' });
    }
  });

  app.patch('/api/:coll/:id', requireUser, requireLegacyWorkspace, requireLegacyWriter, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    const validation = clean(coll, req.body && req.body.data, false);
    if (validation.error) return res.status(400).json({ error: validation.error });
    const data = validation.data;
    if (coll === 'subtasks') {
      if (Object.hasOwn(data, 'status')) data.done = data.status === 'done';
      else if (Object.hasOwn(data, 'done')) data.status = data.done ? 'done' : 'todo';
    }
    if ('n' in data) delete data.n;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Nothing to change.' });

    try {
      const { rev } = await write(pool, async (client) => {
        const target = await client.query(
          `SELECT data,created_by FROM docs
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NULL
           FOR UPDATE`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (!target.rowCount) throw routeError(404, 'That item was not found.');
        if (coll === 'tasks') {
          const dateError = validateTaskDates({ ...target.rows[0].data, ...data });
          if (dateError) throw routeError(400, dateError);
          if (data.assigneeId) {
            const assignee = await client.query(
              'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
              [req.workspaceId, data.assigneeId],
            );
            if (!assignee.rowCount) throw routeError(400, 'Choose an assignee in this workspace.');
          }
        }
        if (coll === 'subtasks' && data.assigneeId) {
          const assignee = await client.query(
            'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
            [req.workspaceId, data.assigneeId],
          );
          if (!assignee.rowCount) throw routeError(400, 'Choose an assignee in this workspace.');
        }

        if (coll === 'tasks' && Object.hasOwn(data, 'parentTaskId')) {
          await validateTaskParent(client, {
            parentId: data.parentTaskId,
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
          });
        }

        if (coll === 'subtasks' && Object.hasOwn(data, 'parent')) {
          const parent = await client.query(
            `SELECT id FROM docs
             WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3::text
               AND deleted_at IS NULL`,
            [data.parent, req.workspaceId, req.legacyProjectId],
          );
          if (!parent.rowCount) throw routeError(404, 'That parent task was not found.');
        }

        const statusId = coll === 'tasks' && Object.hasOwn(data, 'status')
          ? await client.query(
            `SELECT id FROM project_statuses
             WHERE project_id=$1 AND category=$2 ORDER BY position LIMIT 1`,
            [req.legacyProjectId, statusCategory(data.status)],
          )
          : null;
        if (statusId && !statusId.rowCount) throw new Error('Default tracker project has no matching status.');
        const updated = statusId
          ? await client.query(
            `UPDATE docs SET data=data || $4::jsonb,project_status_id=$5,updated_at=now()
             WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$6::text AND deleted_at IS NULL`,
            [coll, id, req.workspaceId, JSON.stringify(data), statusId.rows[0].id, req.legacyProjectId],
          )
          : await client.query(
            `UPDATE docs SET data=data || $4::jsonb,updated_at=now()
             WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$5::text AND deleted_at IS NULL`,
            [coll, id, req.workspaceId, JSON.stringify(data), req.legacyProjectId],
          );
        if (!updated.rowCount) throw routeError(404, 'That item was not found.');
        if (coll === 'tasks') {
          await recordTaskHistory(client, {
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'updated',
            changes: changedFields(target.rows[0].data, data),
          });
          if (Object.hasOwn(data, 'assigneeId')) {
            await client.query(
              'DELETE FROM task_assignees WHERE task_id=$1 AND workspace_id=$2',
              [id, req.workspaceId],
            );
            if (data.assigneeId) {
              await client.query(
                'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
                [id, data.assigneeId, req.workspaceId],
              );
            }
          }
        }
        await client.query(
          'INSERT INTO audit (who,action,coll,doc,detail) VALUES ($1,$2,$3,$4,$5)',
          [req.user.displayName, 'update', coll, id, data],
        );
      });
      res.json({ ok: true, rev });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not save.' });
    }
  });

  app.delete('/api/:coll/:id', requireUser, requireLegacyWorkspace, requireLegacyWriter, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const { rev } = await write(pool, async (client) => {
        const target = await client.query(
          `SELECT id,data,created_by FROM docs
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NULL
           FOR UPDATE`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (!target.rowCount) throw routeError(404, 'That item was not found.');
        if (coll === 'tasks' && req.workspaceRole === 'member' && target.rows[0].created_by !== req.user.id) {
          throw routeError(403, 'You can only delete tasks you created.');
        }
        if (coll === 'tasks') {
          await recordTaskHistory(client, {
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'deleted',
            changes: [{ field: 'deleted', before: false, after: true }],
          });
          await client.query(
            `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=$4
             WHERE coll='subtasks' AND data->>'parent'=$1 AND workspace_id=$2 AND project_id=$3::text
               AND deleted_at IS NULL`,
            [id, req.workspaceId, req.legacyProjectId, req.user.id],
          );
        }
        await client.query(
          `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=$4
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$5::text AND deleted_at IS NULL`,
          [coll, id, req.workspaceId, req.user.id, req.legacyProjectId],
        );
        await client.query(
          'INSERT INTO audit (who,action,coll,doc) VALUES ($1,$2,$3,$4)',
          [req.user.displayName, 'delete', coll, id],
        );
        if (coll === 'tasks') {
          await recordTaskHistory(client, {
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'deleted',
            changes: [{ field: 'deleted', before: false, after: true }],
          });
        }
      });
      res.json({ ok: true, existed: true, rev });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not delete.' });
    }
  });

  app.post('/api/:coll/:id/restore', requireUser, requireLegacyWorkspace, requireLegacyWriter, collOk, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const { rev } = await write(pool, async (client) => {
        const target = await client.query(
          `SELECT id,data,created_by FROM docs
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NOT NULL AND purge_at > now()
           FOR UPDATE`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (!target.rowCount) throw routeError(404, 'That item cannot be restored.');
        if (coll === 'tasks' && req.workspaceRole === 'member' && target.rows[0].created_by !== req.user.id) {
          throw routeError(403, 'You can only restore tasks you created.');
        }
        await client.query(
          `UPDATE docs SET deleted_at=NULL,purge_at=NULL,deleted_by=NULL
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NOT NULL AND purge_at > now()`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (coll === 'tasks') {
          await client.query(
            `UPDATE docs SET deleted_at=NULL,purge_at=NULL,deleted_by=NULL
             WHERE coll='subtasks' AND data->>'parent'=$1 AND workspace_id=$2 AND project_id=$3::text
               AND deleted_at IS NOT NULL AND purge_at > now()`,
            [id, req.workspaceId, req.legacyProjectId],
          );
        }
        await client.query(
          'INSERT INTO audit (who,action,coll,doc) VALUES ($1,$2,$3,$4)',
          [req.user.displayName, 'restore', coll, id],
        );
        if (coll === 'tasks') {
          await recordTaskHistory(client, {
            taskId: id,
            workspaceId: req.workspaceId,
            projectId: req.legacyProjectId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'restored',
            changes: [{ field: 'deleted', before: true, after: false }],
          });
        }
      });
      res.json({ ok: true, rev });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not restore.' });
    }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
};
