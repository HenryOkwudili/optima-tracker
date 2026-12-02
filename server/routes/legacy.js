'use strict';

const crypto = require('crypto');
const { SCHEMA, clean, OPTION_TYPES } = require('../domain/validation');
const { validateTaskParent } = require('../domain/task-hierarchy');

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
      const [{ rows }, { rows: settings }, { rows: assignees }] = await Promise.all([
        pool.query(
          `SELECT coll,id,data FROM docs
           WHERE workspace_id=$1 AND project_id=$2::text AND deleted_at IS NULL
           ORDER BY created_at,id`,
          [req.workspaceId, req.legacyProjectId],
        ),
        pool.query('SELECT name,value FROM app_settings WHERE workspace_id=$1', [req.workspaceId]),
        pool.query(
          `SELECT a.task_id,a.user_id
           FROM task_assignees a
           JOIN docs d ON d.coll='tasks' AND d.id=a.task_id
           WHERE a.workspace_id=$1 AND d.project_id=$2::text AND d.deleted_at IS NULL`,
          [req.workspaceId, req.legacyProjectId],
        ),
      ]);
      const out = { rev, tasks: [], subtasks: [], workstreams: [], owners: [], assignees: [] };
      for (const row of rows) if (out[row.coll]) out[row.coll].push({ id: row.id, data: row.data });
      out.assignees = assignees;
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

  app.post('/api/:coll', requireUser, requireLegacyWorkspace, collOk, requireJson, async (req, res) => {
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
          `INSERT INTO docs (coll,id,data,project_id,project_number,project_status_id,workspace_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            coll,
            id,
            data,
            req.legacyProjectId,
            projectNumber,
            projectStatusId,
            req.workspaceId,
          ],
        );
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

  app.patch('/api/:coll/:id', requireUser, requireLegacyWorkspace, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    const validation = clean(coll, req.body && req.body.data, false);
    if (validation.error) return res.status(400).json({ error: validation.error });
    const data = validation.data;
    if ('n' in data) delete data.n;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Nothing to change.' });

    try {
      const { rev } = await write(pool, async (client) => {
        const target = await client.query(
          `SELECT data FROM docs
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NULL
           FOR UPDATE`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (!target.rowCount) throw routeError(404, 'That item was not found.');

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

  app.delete('/api/:coll/:id', requireUser, requireLegacyWorkspace, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const { rev } = await write(pool, async (client) => {
        const target = await client.query(
          `SELECT id FROM docs
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NULL
           FOR UPDATE`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (!target.rowCount) throw routeError(404, 'That item was not found.');
        if (coll === 'tasks') {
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
      });
      res.json({ ok: true, existed: true, rev });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not delete.' });
    }
  });

  app.post('/api/:coll/:id/restore', requireUser, requireLegacyWorkspace, collOk, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const { rev } = await write(pool, async (client) => {
        const target = await client.query(
          `SELECT id FROM docs
           WHERE coll=$1 AND id=$2 AND workspace_id=$3 AND project_id=$4::text
             AND deleted_at IS NOT NULL AND purge_at > now()
           FOR UPDATE`,
          [coll, id, req.workspaceId, req.legacyProjectId],
        );
        if (!target.rowCount) throw routeError(404, 'That item cannot be restored.');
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
