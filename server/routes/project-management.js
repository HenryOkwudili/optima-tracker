'use strict';
const crypto = require('node:crypto');
const { write } = require('../db/write');
const { clean } = require('../domain/validation');
const { validateTaskParent } = require('../domain/task-hierarchy');
const { recordTaskHistory, taskCreationChanges } = require('../domain/task-history');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');

const PROJECT_PATH = '/api/workspaces/:workspaceId/projects/:projectId';
const ADMIN_ROLES = ['admin', 'owner'];
const MEMBER_ROLES = ['member', 'admin', 'owner'];
const ALL_ROLES = ['viewer', ...MEMBER_ROLES];
const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,7}$/;
const COLOUR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function categoryTaskStatus(category) {
  return category === 'active' ? 'doing' : category;
}

function validName(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function sendDatabaseError(res, error, fallback, constraintMessages = {}) {
  if (error.code === '23505' && constraintMessages[error.constraint]) {
    return res.status(409).json({ error: constraintMessages[error.constraint] });
  }
  console.error(error);
  return res.status(500).json({ error: fallback });
}

module.exports = function registerProjectManagementRoutes(app, { pool, requireUser, requireWorkspaceRole }) {
  const loadProject = async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT p.*,w.deleted_at AS workspace_deleted_at
         FROM projects p JOIN workspaces w ON w.id=p.workspace_id
         WHERE p.id=$1 AND p.workspace_id=$2 AND p.deleted_at IS NULL`,
        [req.params.projectId, req.params.workspaceId],
      );
      if (!rows.length || rows[0].workspace_deleted_at) {
        return res.status(404).json({ error: 'That project was not found.' });
      }
      req.project = rows[0];
      next();
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load the project.' });
    }
  };

  const loadWritableProject = async (req, res, next) => {
    await loadProject(req, res, () => {
      if (req.project.archived_at) {
        return res.status(409).json({ error: 'This project is archived and read-only.' });
      }
      next();
    });
  };

  async function getProjectDetails(projectId) {
    const [statuses, labels] = await Promise.all([
      pool.query(
        'SELECT id,name,category,colour,position FROM project_statuses WHERE project_id=$1 ORDER BY position,id',
        [projectId],
      ),
      pool.query(
        'SELECT id,name,colour FROM project_labels WHERE project_id=$1 ORDER BY lower(name),id',
        [projectId],
      ),
    ]);
    return { statuses: statuses.rows, labels: labels.rows };
  }

  app.get(
    PROJECT_PATH,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      const details = await getProjectDetails(req.project.id);
      res.json({
        project: {
          id: req.project.id,
          workspaceId: req.project.workspace_id,
          name: req.project.name,
          key: req.project.project_key,
          colour: req.project.colour,
          description: req.project.description,
          leadId: req.project.lead_id,
          archivedAt: req.project.archived_at,
          nextTaskNumber: req.project.next_task_number,
          ...details,
        },
      });
    },
  );

  app.patch(
    PROJECT_PATH,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const input = req.body || {};
      const name = input.name === undefined ? req.project.name : input.name.trim();
      const key = input.key === undefined ? req.project.project_key : input.key.trim().toUpperCase();
      const colour = input.colour === undefined ? req.project.colour : input.colour.trim();
      const description = input.description === undefined ? req.project.description : input.description;
      const leadId = input.leadId === undefined ? req.project.lead_id : input.leadId;
      if (!validName(name, 80)) return res.status(400).json({ error: 'Enter a project name of 1-80 characters.' });
      if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
        return res.status(400).json({ error: 'Enter a project key of 2-8 characters beginning with a letter.' });
      }
      if (typeof colour !== 'string' || !COLOUR_PATTERN.test(colour)) {
        return res.status(400).json({ error: 'Choose a project colour in #RRGGBB format.' });
      }
      if (typeof description !== 'string') return res.status(400).json({ error: 'Enter a text project description.' });
      if (leadId !== null && leadId !== undefined) {
        if (typeof leadId !== 'string' || !UUID_PATTERN.test(leadId)) {
          return res.status(400).json({ error: 'Choose a valid workspace member as project lead.' });
        }
        const lead = await pool.query(
          'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
          [req.project.workspace_id, leadId],
        );
        if (!lead.rowCount) return res.status(400).json({ error: 'The project lead must be a workspace member.' });
      }
      try {
        const { result } = await write(pool, async (client) => {
          const updated = await client.query(
            `UPDATE projects
             SET name=$1,project_key=$2,colour=$3,description=$4,lead_id=$5,updated_at=now()
             WHERE id=$6 AND archived_at IS NULL AND deleted_at IS NULL
             RETURNING id,workspace_id,name,project_key,colour,description,lead_id,archived_at,next_task_number`,
            [name, key, colour, description, leadId, req.project.id],
          );
          if (!updated.rowCount) return null;
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'update_project',
            targetType: 'project',
            targetId: req.project.id,
            detail: { name, key, colour, description, leadId },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.updated',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { name, key },
            destination: 'domain',
          });
          return updated.rows[0];
        });
        if (!result) return res.status(409).json({ error: 'This project is archived and read-only.' });
        return res.json({
          project: {
            id: result.id,
            workspaceId: result.workspace_id,
            name: result.name,
            key: result.project_key,
            colour: result.colour,
            description: result.description,
            leadId: result.lead_id,
            archivedAt: result.archived_at,
            nextTaskNumber: result.next_task_number,
          },
        });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not update the project.', {
          project_workspace_key_unique: 'That project key is already in use in this workspace.',
        });
      }
    },
  );

  app.post(
    `${PROJECT_PATH}/archive`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      if (req.project.archived_at) return res.status(409).json({ error: 'This project is already archived.' });
      const { result } = await write(pool, async (client) => {
        const updated = await client.query(
          'UPDATE projects SET archived_at=now(),updated_at=now() WHERE id=$1 AND archived_at IS NULL RETURNING archived_at',
          [req.project.id],
        );
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'archive_project',
          targetType: 'project',
          targetId: req.project.id,
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.archived',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: {},
          destination: 'domain',
        });
        return updated.rows[0];
      });
      res.json({ archivedAt: result.archived_at });
    },
  );

  app.post(
    `${PROJECT_PATH}/restore`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      if (!req.project.archived_at) return res.status(409).json({ error: 'This project is not archived.' });
      await write(pool, async (client) => {
        await client.query(
          'UPDATE projects SET archived_at=NULL,updated_at=now() WHERE id=$1',
          [req.project.id],
        );
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'restore_project',
          targetType: 'project',
          targetId: req.project.id,
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.restored',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: {},
          destination: 'domain',
        });
      });
      res.json({ ok: true });
    },
  );

  app.delete(
    PROJECT_PATH,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      if (req.body?.name !== req.project.name) {
        return res.status(400).json({ error: 'Type the exact project name to delete it.' });
      }
      await write(pool, async (client) => {
        const taskIds = await client.query(
          "SELECT id FROM docs WHERE coll='tasks' AND project_id=$1::text",
          [req.project.id],
        );
        const ids = taskIds.rows.map((row) => row.id);
        if (ids.length) {
          await client.query('DELETE FROM task_assignees WHERE task_id=ANY($1::text[])', [ids]);
          await client.query(
            `DELETE FROM docs
             WHERE coll='subtasks' AND (data->>'parent'=ANY($1::text[]) OR parent_task_id=ANY($1::text[]))`,
            [ids],
          );
        }
        await client.query("DELETE FROM docs WHERE coll='tasks' AND project_id=$1::text", [req.project.id]);
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_project',
          targetType: 'project',
          targetId: req.project.id,
          detail: { name: req.project.name, taskCount: ids.length },
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.deleted',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: { name: req.project.name },
          destination: 'domain',
        });
        await client.query('DELETE FROM projects WHERE id=$1', [req.project.id]);
      });
      res.json({ ok: true });
    },
  );

  app.post(
    `${PROJECT_PATH}/statuses`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const { name, category, colour } = req.body || {};
      if (!validName(name, 40)) return res.status(400).json({ error: 'Enter a status name of 1-40 characters.' });
      if (!['todo', 'active', 'done'].includes(category)) {
        return res.status(400).json({ error: 'Choose To do, In progress, or Done.' });
      }
      if (typeof colour !== 'string' || !COLOUR_PATTERN.test(colour)) {
        return res.status(400).json({ error: 'Choose a status colour in #RRGGBB format.' });
      }
      try {
        const { result } = await write(pool, async (client) => {
          const inserted = await client.query(
            `INSERT INTO project_statuses (project_id,name,category,colour,position)
             SELECT $1,$2,$3,$4,COALESCE(MAX(position),-1)+1
             FROM project_statuses WHERE project_id=$1
             RETURNING id,name,category,colour,position`,
            [req.project.id, name.trim(), category, colour],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_project_status',
            targetType: 'project_status',
            targetId: inserted.rows[0].id,
            detail: { projectId: req.project.id, name: name.trim(), category },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.status_created',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { statusId: inserted.rows[0].id },
            destination: 'domain',
          });
          return inserted.rows[0];
        });
        res.status(201).json({ status: result });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not create the status.', {
          project_status_name_unique: 'A status with that name already exists.',
        });
      }
    },
  );

  app.post(
    `${PROJECT_PATH}/statuses/reorder`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const ids = req.body?.statusIds;
      if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) {
        return res.status(400).json({ error: 'Provide each project status exactly once.' });
      }
      const { result } = await write(pool, async (client) => {
        const statuses = await client.query(
          'SELECT id FROM project_statuses WHERE project_id=$1 FOR UPDATE',
          [req.project.id],
        );
        const expected = new Set(statuses.rows.map((row) => row.id));
        if (ids.length !== expected.size || ids.some((id) => !expected.has(id))) return null;
        await client.query(
          'UPDATE project_statuses SET position=position+1000000 WHERE project_id=$1',
          [req.project.id],
        );
        for (const [position, id] of ids.entries()) {
          await client.query(
            'UPDATE project_statuses SET position=$1 WHERE id=$2 AND project_id=$3',
            [position, id, req.project.id],
          );
        }
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'reorder_project_statuses',
          targetType: 'project',
          targetId: req.project.id,
          detail: { statusIds: ids },
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.statuses_reordered',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: { statusIds: ids },
          destination: 'domain',
        });
        return true;
      });
      if (!result) return res.status(400).json({ error: 'Provide each project status exactly once.' });
      res.json({ ok: true });
    },
  );

  app.patch(
    `${PROJECT_PATH}/statuses/:statusId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const { name, category, colour } = req.body || {};
      if (name !== undefined && !validName(name, 40)) {
        return res.status(400).json({ error: 'Enter a status name of 1-40 characters.' });
      }
      if (category !== undefined && !['todo', 'active', 'done'].includes(category)) {
        return res.status(400).json({ error: 'Choose To do, In progress, or Done.' });
      }
      if (colour !== undefined && (typeof colour !== 'string' || !COLOUR_PATTERN.test(colour))) {
        return res.status(400).json({ error: 'Choose a status colour in #RRGGBB format.' });
      }
      if (name === undefined && category === undefined && colour === undefined) {
        return res.status(400).json({ error: 'Change at least one status setting.' });
      }
      try {
        const { result } = await write(pool, async (client) => {
          const selected = await client.query(
            'SELECT * FROM project_statuses WHERE id=$1 AND project_id=$2 FOR UPDATE',
            [req.params.statusId, req.project.id],
          );
          if (!selected.rowCount) return null;
          const oldStatus = selected.rows[0];
          const nextCategory = category === undefined ? oldStatus.category : category;
          if (oldStatus.category !== nextCategory) {
            const counts = await client.query(
              `SELECT count(*) FILTER (WHERE category IN ('todo','active'))::int AS open_count,
                      count(*) FILTER (WHERE category='done')::int AS done_count
               FROM project_statuses WHERE project_id=$1`,
              [req.project.id],
            );
            const { open_count: openCount, done_count: doneCount } = counts.rows[0];
            const oldOpen = ['todo', 'active'].includes(oldStatus.category);
            const nextOpen = ['todo', 'active'].includes(nextCategory);
            if (oldOpen && !nextOpen && openCount <= 1) {
              return { error: 'A project must keep at least one To do or In progress status.' };
            }
            if (oldStatus.category === 'done' && nextCategory !== 'done' && doneCount <= 1) {
              return { error: 'A project must keep at least one Done status.' };
            }
            if (oldOpen !== nextOpen || oldStatus.category === 'done' || nextCategory === 'done') {
              const nextOpenCount = openCount - Number(oldOpen) + Number(nextOpen);
              const nextDoneCount = doneCount - Number(oldStatus.category === 'done') + Number(nextCategory === 'done');
              if (!nextOpenCount) return { error: 'A project must keep at least one To do or In progress status.' };
              if (!nextDoneCount) return { error: 'A project must keep at least one Done status.' };
            }
          }
          const updated = await client.query(
            `UPDATE project_statuses SET name=$1,category=$2,colour=$3
             WHERE id=$4 AND project_id=$5 RETURNING id,name,category,colour,position`,
            [name === undefined ? oldStatus.name : name.trim(), nextCategory, colour === undefined ? oldStatus.colour : colour, oldStatus.id, req.project.id],
          );
          if (oldStatus.category !== nextCategory) {
            await client.query(
              `UPDATE docs SET data=jsonb_set(data,'{status}',to_jsonb($1::text),true)
               WHERE coll='tasks' AND project_id=$2::text AND project_status_id=$3 AND deleted_at IS NULL`,
              [categoryTaskStatus(nextCategory), req.project.id, oldStatus.id],
            );
          }
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'update_project_status',
            targetType: 'project_status',
            targetId: oldStatus.id,
            detail: { name: updated.rows[0].name, category: nextCategory, colour: updated.rows[0].colour },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.status_updated',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { statusId: oldStatus.id },
            destination: 'domain',
          });
          return updated.rows[0];
        });
        if (!result) return res.status(404).json({ error: 'That status was not found.' });
        if (result.error) return res.status(409).json({ error: result.error });
        res.json({ status: result });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not update the status.', {
          project_status_name_unique: 'A status with that name already exists.',
        });
      }
    },
  );

  app.delete(
    `${PROJECT_PATH}/statuses/:statusId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const replacementId = req.body?.replacementStatusId || null;
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          'SELECT * FROM project_statuses WHERE id=$1 AND project_id=$2 FOR UPDATE',
          [req.params.statusId, req.project.id],
        );
        if (!selected.rowCount) return { status: 404 };
        const status = selected.rows[0];
        const counts = await client.query(
          `SELECT count(*) FILTER (WHERE category IN ('todo','active'))::int AS open_count,
                  count(*) FILTER (WHERE category='done')::int AS done_count
           FROM project_statuses WHERE project_id=$1`,
          [req.project.id],
        );
        const { open_count: openCount, done_count: doneCount } = counts.rows[0];
        if (['todo', 'active'].includes(status.category) && openCount <= 1) {
          return { status: 409, error: 'A project must keep at least one To do or In progress status.' };
        }
        if (status.category === 'done' && doneCount <= 1) {
          return { status: 409, error: 'A project must keep at least one Done status.' };
        }
        const taskCount = await client.query(
          `SELECT count(*)::int AS count FROM docs
           WHERE coll='tasks' AND project_id=$1::text AND project_status_id=$2 AND deleted_at IS NULL`,
          [req.project.id, status.id],
        );
        let replacement = null;
        if (taskCount.rows[0].count) {
          if (!replacementId || replacementId === status.id) {
            return { status: 409, error: 'Choose a replacement status for the tasks using this status.' };
          }
          const result = await client.query(
            'SELECT id,category FROM project_statuses WHERE id=$1 AND project_id=$2',
            [replacementId, req.project.id],
          );
          if (!result.rowCount) return { status: 400, error: 'Choose a replacement status in this project.' };
          replacement = result.rows[0];
          await client.query(
            `UPDATE docs SET project_status_id=$1,
                    data=jsonb_set(data,'{status}',to_jsonb($2::text),true)
             WHERE coll='tasks' AND project_id=$3::text AND project_status_id=$4`,
            [replacement.id, categoryTaskStatus(replacement.category), req.project.id, status.id],
          );
        }
        await client.query('DELETE FROM project_statuses WHERE id=$1 AND project_id=$2', [status.id, req.project.id]);
        await client.query('UPDATE project_statuses SET position=-position-1 WHERE project_id=$1', [req.project.id]);
        const remaining = await client.query(
          'SELECT id FROM project_statuses WHERE project_id=$1 ORDER BY position DESC',
          [req.project.id],
        );
        for (const [position, row] of remaining.rows.entries()) {
          await client.query(
            'UPDATE project_statuses SET position=$1 WHERE id=$2',
            [position, row.id],
          );
        }
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_project_status',
          targetType: 'project_status',
          targetId: status.id,
          detail: { replacementStatusId: replacement?.id || null, reassignedTasks: taskCount.rows[0].count },
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.status_deleted',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: { statusId: status.id, replacementStatusId: replacement?.id || null },
          destination: 'domain',
        });
        return { status: 200 };
      });
      if (result.status !== 200) return res.status(result.status).json({ error: result.error });
      res.json({ ok: true });
    },
  );

  app.post(
    `${PROJECT_PATH}/labels`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const { name, colour } = req.body || {};
      if (!validName(name, 40)) return res.status(400).json({ error: 'Enter a label name of 1-40 characters.' });
      if (typeof colour !== 'string' || !COLOUR_PATTERN.test(colour)) {
        return res.status(400).json({ error: 'Choose a label colour in #RRGGBB format.' });
      }
      try {
        const { result } = await write(pool, async (client) => {
          const inserted = await client.query(
            'INSERT INTO project_labels (project_id,name,colour,created_by) VALUES ($1,$2,$3,$4) RETURNING id,name,colour',
            [req.project.id, name.trim(), colour, req.user.id],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_project_label',
            targetType: 'project_label',
            targetId: inserted.rows[0].id,
            detail: { projectId: req.project.id, name: name.trim() },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.label_created',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { labelId: inserted.rows[0].id },
            destination: 'domain',
          });
          return inserted.rows[0];
        });
        res.status(201).json({ label: result });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not create the label.', {
          project_label_name_unique: 'A label with that name already exists.',
        });
      }
    },
  );

  app.patch(
    `${PROJECT_PATH}/labels/:labelId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const { name, colour } = req.body || {};
      if (name !== undefined && !validName(name, 40)) {
        return res.status(400).json({ error: 'Enter a label name of 1-40 characters.' });
      }
      if (colour !== undefined && (typeof colour !== 'string' || !COLOUR_PATTERN.test(colour))) {
        return res.status(400).json({ error: 'Choose a label colour in #RRGGBB format.' });
      }
      if (name === undefined && colour === undefined) return res.status(400).json({ error: 'Change the label name or colour.' });
      try {
        const { result } = await write(pool, async (client) => {
          const updated = await client.query(
            `UPDATE project_labels
             SET name=COALESCE($1,name),colour=COALESCE($2,colour)
             WHERE id=$3 AND project_id=$4 RETURNING id,name,colour`,
            [name === undefined ? null : name.trim(), colour === undefined ? null : colour, req.params.labelId, req.project.id],
          );
          if (!updated.rowCount) return null;
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'update_project_label',
            targetType: 'project_label',
            targetId: req.params.labelId,
            detail: { name: updated.rows[0].name, colour: updated.rows[0].colour },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.label_updated',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { labelId: req.params.labelId },
            destination: 'domain',
          });
          return updated.rows[0];
        });
        if (!result) return res.status(404).json({ error: 'That label was not found.' });
        res.json({ label: result });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not update the label.', {
          project_label_name_unique: 'A label with that name already exists.',
        });
      }
    },
  );

  app.delete(
    `${PROJECT_PATH}/labels/:labelId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const { result } = await write(pool, async (client) => {
        const removed = await client.query(
          'DELETE FROM project_labels WHERE id=$1 AND project_id=$2 RETURNING id',
          [req.params.labelId, req.project.id],
        );
        if (!removed.rowCount) return false;
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_project_label',
          targetType: 'project_label',
          targetId: req.params.labelId,
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.label_deleted',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: { labelId: req.params.labelId },
          destination: 'domain',
        });
        return true;
      });
      if (!result) return res.status(404).json({ error: 'That label was not found.' });
      res.json({ ok: true });
    },
  );

  app.post(
    `${PROJECT_PATH}/tasks`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const parsed = clean('tasks', req.body?.data, true);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const labelIds = req.body?.labelIds === undefined ? [] : req.body.labelIds;
      if (!Array.isArray(labelIds) || labelIds.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
        return res.status(400).json({ error: 'Choose valid project labels.' });
      }
      const requestedStatusId = req.body?.statusId;
      if (requestedStatusId !== undefined && (typeof requestedStatusId !== 'string' || !UUID_PATTERN.test(requestedStatusId))) {
        return res.status(400).json({ error: 'Choose a status from this project.' });
      }
      const uniqueLabelIds = [...new Set(labelIds)];
      const id = crypto.randomBytes(9).toString('base64url');
      try {
        const { result, rev } = await write(pool, async (client) => {
          const project = await client.query(
            `UPDATE projects
             SET next_task_number=next_task_number+1,updated_at=now()
             WHERE id=$1 AND workspace_id=$2 AND archived_at IS NULL AND deleted_at IS NULL
             RETURNING project_key,name,next_task_number-1 AS task_number`,
            [req.project.id, req.params.workspaceId],
          );
          if (!project.rowCount) return null;
          await validateTaskParent(client, {
            parentId: parsed.data.parentTaskId,
            taskId: id,
            workspaceId: req.project.workspace_id,
            projectId: req.project.id,
          });
          if (uniqueLabelIds.length) {
            const labels = await client.query(
              'SELECT id FROM project_labels WHERE project_id=$1 AND id=ANY($2::uuid[])',
              [req.project.id, uniqueLabelIds],
            );
            if (labels.rowCount !== uniqueLabelIds.length) {
              throw Object.assign(new Error('Choose labels from this project.'), { status: 400 });
            }
          }
          const taskNumber = Number(project.rows[0].task_number);
          const data = {
            ...parsed.data,
            n: taskNumber,
            number: `${project.rows[0].project_key}-${taskNumber}`,
            projectId: req.project.id,
            ws: project.rows[0].name,
            createdAt: parsed.data.createdAt || Date.now(),
            reporterId: req.user.id,
            reporterName: req.user.displayName,
          };
          if (data.assigneeId) {
            const assignee = await client.query(
              'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
              [req.project.workspace_id, data.assigneeId],
            );
            if (!assignee.rowCount) throw Object.assign(new Error('Choose an assignee in this workspace.'), { status: 400 });
          }
          const status = requestedStatusId
            ? await client.query(
              'SELECT id,category FROM project_statuses WHERE project_id=$1 AND id=$2',
              [req.project.id, requestedStatusId],
            )
            : await client.query(
              `SELECT id,category FROM project_statuses
               WHERE project_id=$1 AND category='todo' ORDER BY position LIMIT 1`,
              [req.project.id],
            );
          if (!status.rowCount) {
            if (requestedStatusId) throw Object.assign(new Error('Choose a status from this project.'), { status: 400 });
            throw new Error('Project has no To do status.');
          }
          data.status = categoryTaskStatus(status.rows[0].category);
          await client.query(
            `INSERT INTO docs (coll,id,data,project_id,project_number,project_status_id,workspace_id,created_by)
             VALUES ('tasks',$1,$2,$3,$4,$5,$6,$7)`,
            [id, JSON.stringify(data), req.project.id, taskNumber, status.rows[0].id, req.project.workspace_id, req.user.id],
          );
          await recordTaskHistory(client, {
            taskId: id,
            workspaceId: req.project.workspace_id,
            projectId: req.project.id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'created',
            changes: taskCreationChanges(data),
          });
          if (data.assigneeId) {
            await client.query(
              'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
              [id, data.assigneeId, req.project.workspace_id],
            );
          }
          for (const labelId of uniqueLabelIds) {
            await client.query(
              'INSERT INTO project_task_labels (project_id,task_id,label_id) VALUES ($1,$2,$3)',
              [req.project.id, id, labelId],
            );
          }
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_project_task',
            targetType: 'task',
            targetId: id,
            detail: { projectId: req.project.id, number: data.number },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'task.created',
            aggregateType: 'task',
            aggregateId: id,
            payload: { projectId: req.project.id, number: data.number },
            destination: 'domain',
          });
          return { ...data, statusId: status.rows[0].id };
        });
        if (!result) return res.status(409).json({ error: 'This project is archived and read-only.' });
        res.status(201).json({ id, task: result, number: result.number, rev });
      } catch (error) {
        if (error.status) return res.status(error.status).json({ error: error.message });
        console.error(error);
        res.status(500).json({ error: 'Could not create the project task.' });
      }
    },
  );

  app.get(
    `${PROJECT_PATH}/tasks`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      const { rows } = await pool.query(
        `SELECT d.id,d.project_number,d.data,d.project_status_id,
                s.name AS status_name,s.category AS status_category,
                COALESCE(
                  json_agg(json_build_object('id',l.id,'name',l.name,'colour',l.colour))
                    FILTER (WHERE l.id IS NOT NULL),
                  '[]'::json
                ) AS labels
         FROM docs d
         LEFT JOIN project_statuses s ON s.id=d.project_status_id
         LEFT JOIN project_task_labels tl ON tl.task_id=d.id AND tl.project_id=$1
         LEFT JOIN project_labels l ON l.id=tl.label_id
         WHERE d.coll='tasks' AND d.project_id=$1::text AND d.deleted_at IS NULL
         GROUP BY d.id,d.project_number,d.data,d.project_status_id,s.name,s.category
         ORDER BY d.project_number`,
        [req.project.id],
      );
      res.json({
        tasks: rows.map((row) => ({
          id: row.id,
          number: row.data.number,
          statusId: row.project_status_id,
          statusName: row.status_name,
          statusCategory: row.status_category,
          labels: row.labels,
          ...row.data,
        })),
      });
    },
  );

  app.put(
    `${PROJECT_PATH}/tasks/:taskId/labels`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const labelIds = req.body?.labelIds;
      if (!Array.isArray(labelIds) || labelIds.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
        return res.status(400).json({ error: 'Provide valid project labels.' });
      }
      const uniqueLabelIds = [...new Set(labelIds)];
      const { result } = await write(pool, async (client) => {
        const task = await client.query(
          `SELECT id FROM docs
           WHERE coll='tasks' AND id=$1 AND project_id=$2::text AND deleted_at IS NULL`,
          [req.params.taskId, req.project.id],
        );
        if (!task.rowCount) return { status: 404 };
        if (uniqueLabelIds.length) {
          const labels = await client.query(
            'SELECT id FROM project_labels WHERE project_id=$1 AND id=ANY($2::uuid[])',
            [req.project.id, uniqueLabelIds],
          );
          if (labels.rowCount !== uniqueLabelIds.length) return { status: 400 };
        }
        await client.query(
          'DELETE FROM project_task_labels WHERE project_id=$1 AND task_id=$2',
          [req.project.id, req.params.taskId],
        );
        for (const labelId of uniqueLabelIds) {
          await client.query(
            'INSERT INTO project_task_labels (project_id,task_id,label_id) VALUES ($1,$2,$3)',
            [req.project.id, req.params.taskId, labelId],
          );
        }
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'update_task_labels',
          targetType: 'task',
          targetId: req.params.taskId,
          detail: { labelIds: uniqueLabelIds },
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'task.labels_changed',
          aggregateType: 'task',
          aggregateId: req.params.taskId,
          payload: { labelIds: uniqueLabelIds },
          destination: 'domain',
        });
        return { status: 200 };
      });
      if (result.status !== 200) {
        const message = result.status === 404 ? 'That task was not found.' : 'Choose labels from this project.';
        return res.status(result.status).json({ error: message });
      }
      res.json({ labelIds: uniqueLabelIds });
    },
  );
};
