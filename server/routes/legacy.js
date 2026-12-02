'use strict';
const crypto=require('crypto');
const {SCHEMA,clean,OPTION_TYPES}=require('../domain/validation');
module.exports=function registerLegacyRoutes(app,{pool,requireAppUser,write}){
  app.get('/healthz', async (req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true }); }
    catch (e) { res.status(503).json({ ok: false }); }
  });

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

  app.get('/api/sync', requireAppUser, async (req, res) => {
    try {
      const { rows: m } = await pool.query("SELECT v FROM meta WHERE k='rev'");
      const rev = Number(m[0].v);
      if (req.query.since !== undefined && Number(req.query.since) === rev) return res.json({ rev, unchanged: true });
      const [{ rows }, { rows: settings }, { rows: assignees }] = await Promise.all([
        pool.query('SELECT coll, id, data FROM docs WHERE deleted_at IS NULL ORDER BY created_at, id'),
        pool.query('SELECT name, value FROM app_settings'),
        pool.query('SELECT task_id,user_id FROM task_assignees'),
      ]);
      const out = { rev, tasks: [], subtasks: [], workstreams: [], owners: [], assignees: [] };
      for (const r of rows) if (out[r.coll]) out[r.coll].push({ id: r.id, data: r.data });
      out.assignees = assignees;
      for (const setting of settings) if (out[setting.name]) out[setting.name] = setting.value;
      res.json(out);
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not load.' }); }
  });

  app.post('/api/options/:kind', requireAppUser, requireJson, async (req, res) => {
    const { kind } = req.params;
    const option = OPTION_TYPES[kind];
    if (!option) return res.status(404).json({ error: 'Unknown option list.' });
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > option.maxLength) {
      return res.status(400).json({ error: `Enter a name of 1-${option.maxLength} characters.` });
    }

    try {
      const { rev } = await write(pool, async (c) => {
        const { rows } = await c.query('SELECT value FROM app_settings WHERE name=$1 FOR UPDATE', [kind]);
        const values = rows[0]?.value;
        if (!Array.isArray(values)) throw new Error('Option list is not configured.');
        if (values.some((value) => value.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          const error = new Error(`That ${option.label} already exists.`);
          error.status = 409;
          throw error;
        }
        await c.query('UPDATE app_settings SET value=$2 WHERE name=$1', [kind, JSON.stringify([...values, name])]);
        await c.query(
          'INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)',
          ['Anonymous', 'create', 'settings', kind, { name }],
        );
      });
      res.status(201).json({ ok: true, rev });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      console.error(e);
      res.status(500).json({ error: `Could not add ${option.label}.` });
    }
  });

  app.delete('/api/options/:kind/:name', requireAppUser, async (req, res) => {
    const { kind } = req.params;
    const option = OPTION_TYPES[kind];
    if (!option) return res.status(404).json({ error: 'Unknown option list.' });
    const name = req.params.name.trim();
    if (!name) return res.status(400).json({ error: 'Option name is required.' });

    try {
      const { rev } = await write(pool, async (c) => {
        const { rows } = await c.query('SELECT value FROM app_settings WHERE name=$1 FOR UPDATE', [kind]);
        const values = rows[0]?.value;
        if (!Array.isArray(values)) throw new Error('Option list is not configured.');
        const existing = values.find((value) => value.toLocaleLowerCase() === name.toLocaleLowerCase());
        if (!existing) {
          const error = new Error(`That ${option.label} was not found.`);
          error.status = 404;
          throw error;
        }
        const assigned = await c.query(
          `SELECT id FROM docs WHERE coll='tasks' AND deleted_at IS NULL AND lower(data->>'${option.field}')=lower($1) LIMIT 1`,
          [existing],
        );
        if (assigned.rowCount) {
          const error = new Error(`Reassign tasks before removing this ${option.label}.`);
          error.status = 409;
          throw error;
        }
        await c.query('UPDATE app_settings SET value=$2 WHERE name=$1', [
          kind,
          JSON.stringify(values.filter((value) => value !== existing)),
        ]);
        await c.query(
          'INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)',
          ['Anonymous', 'delete', 'settings', kind, { name: existing }],
        );
      });
      res.json({ ok: true, rev });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      console.error(e);
      res.status(500).json({ error: `Could not remove ${option.label}.` });
    }
  });

  app.post('/api/:coll', requireAppUser, collOk, requireJson, async (req, res) => {
    const { coll } = req.params;
    const v = clean(coll, req.body && req.body.data, true);
    if (v.error) return res.status(400).json({ error: v.error });
    const id = crypto.randomBytes(9).toString('base64url');
    try {
      const { result, rev } = await write(pool, async (c) => {
        const data = v.data;
        if (coll === 'tasks') {
          // The server numbers tasks so two people adding at once never share an ID.
          const { rows } = await c.query("SELECT COALESCE(MAX((data->>'n')::int),0)+1 AS n FROM docs WHERE coll='tasks'");
          data.n = rows[0].n;
        }
        data.createdAt = data.createdAt || Date.now();
        await c.query('INSERT INTO docs (coll, id, data) VALUES ($1,$2,$3)', [coll, id, data]);
        await c.query('INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)', ['Anonymous', 'create', coll, id, data]);
        return data;
      });
      res.status(201).json({ id, rev, n: result.n });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not save.' }); }
  });

  app.patch('/api/:coll/:id', requireAppUser, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    const v = clean(coll, req.body && req.body.data, false);
    if (v.error) return res.status(400).json({ error: v.error });
    if ('n' in v.data) delete v.data.n; // numbers are assigned once, by the server
    if (!Object.keys(v.data).length) return res.status(400).json({ error: 'Nothing to change.' });
    if (coll === 'tasks' && Object.hasOwn(v.data, 'parentTaskId')) {
      const parentId = v.data.parentTaskId;
      if (parentId === id) return res.status(400).json({ error: 'A task cannot be its own parent.' });
      if (parentId) {
        const visited = new Set([id]);
        let cursor = parentId;
        let depth = 1;
        while (cursor) {
          if (visited.has(cursor)) return res.status(400).json({ error: 'A task hierarchy cannot contain a cycle.' });
          visited.add(cursor);
          depth += 1;
          if (depth > 5) return res.status(400).json({ error: 'A task hierarchy can have at most 5 levels.' });
          const result = await pool.query(
            `SELECT data->>'parentTaskId' AS parent_id FROM docs
             WHERE coll='tasks' AND id=$1 AND deleted_at IS NULL`,
            [cursor],
          );
          if (!result.rowCount) return res.status(404).json({ error: 'That parent task was not found.' });
          cursor = result.rows[0].parent_id || null;
        }
      }
    }
    try {
      const out = await write(pool, async (c) => {
        const r = await c.query("UPDATE docs SET data = data || $3::jsonb, updated_at = now() WHERE coll=$1 AND id=$2 RETURNING id", [coll, id, JSON.stringify(v.data)]);
        if (!r.rowCount) return null;
        await c.query('INSERT INTO audit (who, action, coll, doc, detail) VALUES ($1,$2,$3,$4,$5)', ['Anonymous', 'update', coll, id, v.data]);
        return true;
      });
      if (!out.result) return res.status(404).json({ error: 'That item no longer exists.' });
      res.json({ ok: true, rev: out.rev });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not save.' }); }
  });

  app.delete('/api/:coll/:id', requireAppUser, collOk, requireJson, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const out = await write(pool, async (c) => {
        let gone = 0;
        if (coll === 'tasks') {
          const subtasks = await c.query(
            `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=NULL
             WHERE coll='subtasks' AND data->>'parent'= $1 AND deleted_at IS NULL`,
            [id],
          );
          gone += subtasks.rowCount;
        }
        const r = await c.query(
          `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=NULL
           WHERE coll=$1 AND id=$2 AND deleted_at IS NULL`,
          [coll, id],
        );
        gone += r.rowCount;
        if (r.rowCount) await c.query('INSERT INTO audit (who, action, coll, doc) VALUES ($1,$2,$3,$4)', ['Anonymous', 'delete', coll, id]);
        return r.rowCount;
      });
      res.json({ ok: true, existed: !!out.result, rev: out.rev });
    } catch (e) { console.error(e); res.status(500).json({ error: 'Could not delete.' }); }
  });

  app.post('/api/:coll/:id/restore', collOk, async (req, res) => {
    const { coll, id } = req.params;
    try {
      const out = await write(pool, async (c) => {
        const restored = await c.query(
          `UPDATE docs SET deleted_at=NULL,purge_at=NULL,deleted_by=NULL
           WHERE coll=$1 AND id=$2 AND deleted_at IS NOT NULL
             AND purge_at > now()
           RETURNING id`,
          [coll, id],
        );
        if (coll === 'tasks' && restored.rowCount) {
          await c.query(
            `UPDATE docs SET deleted_at=NULL,purge_at=NULL,deleted_by=NULL
             WHERE coll='subtasks' AND data->>'parent'= $1 AND deleted_at IS NOT NULL
               AND purge_at > now()`,
            [id],
          );
        }
        if (!restored.rowCount) return null;
        await c.query(
          'INSERT INTO audit (who, action, coll, doc) VALUES ($1,$2,$3,$4)',
          ['Anonymous', 'restore', coll, id],
        );
        return true;
      });
      if (!out.result) return res.status(404).json({ error: 'That item cannot be restored.' });
      res.json({ ok: true, rev: out.rev });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not restore.' });
    }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));


};
