'use strict';
const crypto = require('node:crypto');
const { write } = require('../db/write');
const { clean } = require('../domain/validation');
const { FIELD_TYPES, normalizeChoices } = require('../domain/custom-fields');
const { validateTaskParent } = require('../domain/task-hierarchy');
const { localDate } = require('../domain/dates');
const { recordTaskHistory, taskCreationChanges } = require('../domain/task-history');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');

const PROJECT_PATH = '/api/workspaces/:workspaceId/projects/:projectId';
const ADMIN_ROLES = ['admin', 'owner'];
const MEMBER_ROLES = ['member', 'admin', 'owner'];
const ALL_ROLES = ['viewer', ...MEMBER_ROLES];
const FINISHED_STATUSES = new Set(['done', 'merged', 'closed']);
const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,7}$/;
const COLOUR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function categoryTaskStatus(category) {
  return category === 'active' ? 'doing' : category;
}

function validName(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function validDate(value) {
  if (value === undefined || value === null || value === '') return true;
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function addDays(date, days) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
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

  async function assignSubtasksToSprint(client, { taskId, workspaceId, projectId, sprintId }) {
    await client.query(
      `INSERT INTO sprint_task_assignments
         (coll,task_id,workspace_id,project_id,sprint_id,position)
       SELECT 'subtasks',d.id,d.workspace_id,d.project_id,$4::uuid,0
       FROM docs d
       WHERE d.coll='subtasks' AND d.workspace_id=$2 AND d.project_id=$3
         AND d.data->>'parent'=$1 AND d.deleted_at IS NULL
       ON CONFLICT (workspace_id,project_id,task_id)
       DO UPDATE SET sprint_id=EXCLUDED.sprint_id,position=EXCLUDED.position,updated_at=now()`,
      [taskId, workspaceId, projectId, sprintId],
    );
  }

  async function getProjectDetails(projectId) {
    const [statuses, labels, customFields] = await Promise.all([
      pool.query(
        'SELECT id,name,category,colour,position FROM project_statuses WHERE project_id=$1 ORDER BY position,id',
        [projectId],
      ),
      pool.query(
        'SELECT id,name,colour FROM project_labels WHERE project_id=$1 ORDER BY lower(name),id',
        [projectId],
      ),
      pool.query(
        'SELECT id,name,field_type,choices,position FROM project_custom_fields WHERE project_id=$1 ORDER BY position,id',
        [projectId],
      ),
    ]);
    return { statuses: statuses.rows, labels: labels.rows, customFields: customFields.rows };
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
    `${PROJECT_PATH}/custom-fields`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const fieldType = req.body?.fieldType;
      if (!validName(name, 80)) return res.status(400).json({ error: 'Enter a custom field name of 1-80 characters.' });
      if (!FIELD_TYPES.includes(fieldType)) return res.status(400).json({ error: 'Choose a supported custom field type.' });
      const { choices, error } = normalizeChoices(fieldType, req.body?.choices ?? []);
      if (error) return res.status(400).json({ error });
      try {
        const { result } = await write(pool, async (client) => {
          const position = await client.query(
            'SELECT COALESCE(MAX(position)+1,0) AS position FROM project_custom_fields WHERE project_id=$1',
            [req.project.id],
          );
          const inserted = await client.query(
            `INSERT INTO project_custom_fields
               (workspace_id,project_id,name,field_type,choices,position,created_by)
             VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)
             RETURNING id,name,field_type,choices,position`,
            [req.project.workspace_id, req.project.id, name, fieldType, JSON.stringify(choices), position.rows[0].position, req.user.id],
          );
          const field = inserted.rows[0];
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_custom_field',
            targetType: 'custom_field',
            targetId: field.id,
            detail: { projectId: req.project.id, name, fieldType },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.custom_field_created',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { fieldId: field.id, name, fieldType },
            destination: 'domain',
          });
          return field;
        });
        res.status(201).json({ field: result });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not create the custom field.', {
          project_custom_field_name_unique: 'A custom field with that name already exists.',
        });
      }
    },
  );

  app.get(
    `${PROJECT_PATH}/custom-fields`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      try {
        const { rows } = await pool.query(
          `SELECT id,name,field_type,choices,position FROM project_custom_fields
           WHERE project_id=$1 AND workspace_id=$2 ORDER BY position,id`,
          [req.project.id, req.project.workspace_id],
        );
        res.json({ fields: rows });
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Could not load project custom fields.' });
      }
    },
  );

  app.get(
    `${PROJECT_PATH}/field-views`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      try {
        const { rows } = await pool.query(
          `SELECT id,name,field_filters,owner_id,created_at
           FROM project_field_views
           WHERE project_id=$1 AND workspace_id=$2 AND owner_id=$3
           ORDER BY lower(name),id`,
          [req.project.id, req.project.workspace_id, req.user.id],
        );
        res.json({ views: rows.map((row) => ({
          id: row.id,
          name: row.name,
          fieldFilters: row.field_filters,
          ownerId: row.owner_id,
          createdAt: row.created_at,
        })) });
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Could not load saved field views.' });
      }
    },
  );

  app.post(
    `${PROJECT_PATH}/field-views`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const fieldFilters = req.body?.fieldFilters;
      if (!validName(name, 60)) return res.status(400).json({ error: 'Enter a saved view name of 1-60 characters.' });
      if (!fieldFilters || typeof fieldFilters !== 'object' || Array.isArray(fieldFilters)) {
        return res.status(400).json({ error: 'Provide custom field filters for the saved view.' });
      }
      const entries = Object.entries(fieldFilters);
      if (entries.length > 50 || entries.some(([id, value]) => !UUID_PATTERN.test(id)
        || typeof value !== 'string' || value.length > 2000)) {
        return res.status(400).json({ error: 'Saved view filters must use valid custom fields and text values.' });
      }
      try {
        const { result } = await write(pool, async (client) => {
          if (entries.length) {
            const fields = await client.query(
              'SELECT id,field_type,choices FROM project_custom_fields WHERE project_id=$1 AND workspace_id=$2 AND id=ANY($3::uuid[])',
              [req.project.id, req.project.workspace_id, entries.map(([id]) => id)],
            );
            if (fields.rowCount !== entries.length) return { status: 400, error: 'Choose filters from this project.' };
            const fieldById = new Map(fields.rows.map((field) => [field.id, field]));
            for (const [fieldId, value] of entries) {
              const field = fieldById.get(fieldId);
              if (field.field_type === 'choice' && !field.choices.includes(value)) {
                return { status: 400, error: 'Choose an available option for each choice filter.' };
              }
              if (field.field_type === 'checkbox' && !['true', 'false'].includes(value)) {
                return { status: 400, error: 'Choose true or false for each checkbox filter.' };
              }
            }
          }
          const inserted = await client.query(
            `INSERT INTO project_field_views (workspace_id,project_id,owner_id,name,field_filters)
             VALUES ($1,$2,$3,$4,$5::jsonb)
             RETURNING id,name,field_filters,owner_id,created_at`,
            [req.project.workspace_id, req.project.id, req.user.id, name, JSON.stringify(fieldFilters)],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_field_view',
            targetType: 'field_view',
            targetId: inserted.rows[0].id,
            detail: { projectId: req.project.id, name },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.field_view_created',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { viewId: inserted.rows[0].id },
            destination: 'domain',
          });
          return { status: 201, view: inserted.rows[0] };
        });
        if (result.status !== 201) return res.status(result.status).json({ error: result.error });
        res.status(201).json({ view: {
          id: result.view.id,
          name: result.view.name,
          fieldFilters: result.view.field_filters,
          ownerId: result.view.owner_id,
          createdAt: result.view.created_at,
        } });
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not save the field view.', {
          project_field_view_name_unique: 'A saved view with that name already exists.',
        });
      }
    },
  );

  app.delete(
    `${PROJECT_PATH}/field-views/:viewId`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadWritableProject,
    async (req, res) => {
      if (!UUID_PATTERN.test(req.params.viewId)) return res.status(404).json({ error: 'That saved view was not found.' });
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          `SELECT id,name,owner_id FROM project_field_views
           WHERE id=$1 AND project_id=$2 AND workspace_id=$3 FOR UPDATE`,
          [req.params.viewId, req.project.id, req.project.workspace_id],
        );
        if (!selected.rowCount) return { status: 404 };
        if (selected.rows[0].owner_id !== req.user.id && !ADMIN_ROLES.includes(req.workspaceRole)) {
          return { status: 403 };
        }
        await client.query('DELETE FROM project_field_views WHERE id=$1', [req.params.viewId]);
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_field_view',
          targetType: 'field_view',
          targetId: req.params.viewId,
          detail: { name: selected.rows[0].name },
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.field_view_deleted',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: { viewId: req.params.viewId },
          destination: 'domain',
        });
        return { status: 200 };
      });
      if (result.status === 404) return res.status(404).json({ error: 'That saved view was not found.' });
      if (result.status === 403) return res.status(403).json({ error: 'You do not have permission to delete this saved view.' });
      res.json({ ok: true });
    },
  );

  app.patch(
    `${PROJECT_PATH}/custom-fields/:fieldId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      if (!UUID_PATTERN.test(req.params.fieldId)) return res.status(404).json({ error: 'That custom field was not found.' });
      const input = req.body || {};
      if (input.name === undefined && input.choices === undefined) {
        return res.status(400).json({ error: 'Change the custom field name or its choices.' });
      }
      if (input.name !== undefined && !validName(input.name, 80)) {
        return res.status(400).json({ error: 'Enter a custom field name of 1-80 characters.' });
      }
      try {
        const { result } = await write(pool, async (client) => {
          const selected = await client.query(
            `SELECT id,name,field_type,choices FROM project_custom_fields
             WHERE id=$1 AND project_id=$2 AND workspace_id=$3 FOR UPDATE`,
            [req.params.fieldId, req.project.id, req.project.workspace_id],
          );
          if (!selected.rowCount) return null;
          const current = selected.rows[0];
          if (input.choices !== undefined && current.field_type !== 'choice') {
            return { status: 400, error: 'Only choice fields can have choices.' };
          }
          const choiceResult = input.choices === undefined
            ? { choices: current.choices, error: null }
            : normalizeChoices(current.field_type, input.choices);
          if (choiceResult.error) return { status: 400, error: choiceResult.error };
          const name = input.name === undefined ? current.name : input.name.trim();
          const updated = await client.query(
            `UPDATE project_custom_fields SET name=$1,choices=$2::jsonb,updated_at=now()
             WHERE id=$3 AND project_id=$4 AND workspace_id=$5
             RETURNING id,name,field_type,choices,position`,
            [name, JSON.stringify(choiceResult.choices), req.params.fieldId, req.project.id, req.project.workspace_id],
          );
          const removedChoices = current.field_type === 'choice'
            ? current.choices.filter((choice) => !choiceResult.choices.includes(choice))
            : [];
          if (removedChoices.length) {
            await client.query(
              `DELETE FROM task_custom_field_values
               WHERE field_id=$1 AND workspace_id=$2 AND project_id=$3
                 AND value #>> '{}' = ANY($4::text[])`,
              [current.id, req.project.workspace_id, req.project.id, removedChoices],
            );
            await client.query(
              `UPDATE project_field_views
               SET field_filters=field_filters - $1,updated_at=now()
               WHERE project_id=$2 AND workspace_id=$3
                 AND field_filters->>$1 = ANY($4::text[])`,
              [current.id, req.project.id, req.project.workspace_id, removedChoices],
            );
          }
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'update_custom_field',
            targetType: 'custom_field',
            targetId: current.id,
            detail: { name, removedChoices },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'project.custom_field_updated',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { fieldId: current.id, removedChoices },
            destination: 'domain',
          });
          return { field: updated.rows[0] };
        });
        if (!result) return res.status(404).json({ error: 'That custom field was not found.' });
        if (result.status) return res.status(result.status).json({ error: result.error });
        res.json(result);
      } catch (error) {
        return sendDatabaseError(res, error, 'Could not update the custom field.', {
          project_custom_field_name_unique: 'A custom field with that name already exists.',
        });
      }
    },
  );

  app.delete(
    `${PROJECT_PATH}/custom-fields/:fieldId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadWritableProject,
    async (req, res) => {
      if (!UUID_PATTERN.test(req.params.fieldId)) return res.status(404).json({ error: 'That custom field was not found.' });
      const { result } = await write(pool, async (client) => {
        await client.query(
          `UPDATE project_field_views SET field_filters=field_filters - $1,updated_at=now()
           WHERE project_id=$2 AND workspace_id=$3 AND field_filters ? $1`,
          [req.params.fieldId, req.project.id, req.project.workspace_id],
        );
        const removed = await client.query(
          `DELETE FROM project_custom_fields WHERE id=$1 AND project_id=$2 AND workspace_id=$3
           RETURNING id,name`,
          [req.params.fieldId, req.project.id, req.project.workspace_id],
        );
        if (!removed.rowCount) return false;
        await recordAuditEvent(client, {
          workspaceId: req.project.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_custom_field',
          targetType: 'custom_field',
          targetId: removed.rows[0].id,
          detail: { name: removed.rows[0].name },
        });
        await emitDomainEvent(client, {
          workspaceId: req.project.workspace_id,
          eventType: 'project.custom_field_deleted',
          aggregateType: 'project',
          aggregateId: req.project.id,
          payload: { fieldId: removed.rows[0].id },
          destination: 'domain',
        });
        return true;
      });
      if (!result) return res.status(404).json({ error: 'That custom field was not found.' });
      res.json({ ok: true });
    },
  );

  app.post(
    `${PROJECT_PATH}/sprints`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const { name, goal = '', startDate = null, endDate = null } = req.body || {};
      if (!validName(name, 100)) return res.status(400).json({ error: 'Sprint name must contain 1 to 100 characters.' });
      if (typeof goal !== 'string' || goal.length > 2000) return res.status(400).json({ error: 'Sprint goal must be 2000 characters or fewer.' });
      if (!validDate(startDate) || !validDate(endDate)) return res.status(400).json({ error: 'Use valid sprint dates in YYYY-MM-DD format.' });
      if (startDate && endDate && endDate < startDate) return res.status(400).json({ error: 'Sprint end date cannot precede its start date.' });
      try {
        const id = crypto.randomUUID();
        const { result, rev } = await write(pool, async (client) => {
          await client.query(
            `INSERT INTO project_sprints
               (id,workspace_id,project_id,name,goal,start_date,end_date,created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [id, req.project.workspace_id, req.project.id, name.trim(), goal, startDate || null, endDate || null, req.user.id],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_sprint',
            targetType: 'sprint',
            targetId: id,
            detail: { projectId: req.project.id, name: name.trim() },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'sprint.created',
            aggregateType: 'sprint',
            aggregateId: id,
            payload: { projectId: req.project.id },
            destination: 'domain',
          });
          return {
            id,
            workspaceId: req.project.workspace_id,
            projectId: req.project.id,
            name: name.trim(),
            goal,
            startDate: startDate || null,
            endDate: endDate || null,
            state: 'planned',
          };
        });
        res.status(201).json({ sprint: result, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not create the sprint.');
      }
    },
  );

  app.get(
    `${PROJECT_PATH}/sprints`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      try {
        const { rows } = await pool.query(
          `SELECT id,workspace_id,project_id,name,goal,start_date,end_date,state,
                  completed_at,completed_snapshot,created_at,updated_at
           FROM project_sprints WHERE workspace_id=$1 AND project_id=$2
           ORDER BY CASE state WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END,
             start_date NULLS LAST,created_at,id`,
          [req.project.workspace_id, req.project.id],
        );
        res.json({
          sprints: rows.map((row) => ({
            id: row.id,
            name: row.name,
            goal: row.goal,
            startDate: row.start_date?.toISOString?.().slice(0, 10) || row.start_date || null,
            endDate: row.end_date?.toISOString?.().slice(0, 10) || row.end_date || null,
            state: row.state,
            completedAt: row.completed_at,
            snapshot: row.completed_snapshot,
          })),
        });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not load project sprints.');
      }
    },
  );

  app.patch(
    `${PROJECT_PATH}/sprints/:sprintId`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const input = req.body || {};
      if (!['name', 'goal', 'startDate', 'endDate'].some((key) => Object.hasOwn(input, key))) {
        return res.status(400).json({ error: 'Choose sprint details to update.' });
      }
      if (Object.hasOwn(input, 'name') && !validName(input.name, 100)) {
        return res.status(400).json({ error: 'Sprint name must contain 1 to 100 characters.' });
      }
      if (Object.hasOwn(input, 'goal') && (typeof input.goal !== 'string' || input.goal.length > 2000)) {
        return res.status(400).json({ error: 'Sprint goal must be 2000 characters or fewer.' });
      }
      for (const key of ['startDate', 'endDate']) {
        if (Object.hasOwn(input, key) && !validDate(input[key])) {
          return res.status(400).json({ error: 'Use valid sprint dates in YYYY-MM-DD format.' });
        }
      }
      try {
        const { result, rev } = await write(pool, async (client) => {
          await client.query('SELECT id FROM projects WHERE id=$1 AND workspace_id=$2 FOR UPDATE', [
            req.project.id,
            req.project.workspace_id,
          ]);
          const selected = await client.query(
            `SELECT id,name,goal,start_date,end_date,state
             FROM project_sprints
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3 FOR UPDATE`,
            [req.params.sprintId, req.project.workspace_id, req.project.id],
          );
          if (!selected.rowCount) return { status: 404 };
          const sprint = selected.rows[0];
          if (sprint.state === 'completed') return { status: 409 };
          const startDate = Object.hasOwn(input, 'startDate') ? input.startDate || null : sprint.start_date;
          const endDate = Object.hasOwn(input, 'endDate') ? input.endDate || null : sprint.end_date;
          if (startDate && endDate && endDate < startDate) {
            return { status: 400, error: 'Sprint end date cannot precede its start date.' };
          }
          const updated = await client.query(
            `UPDATE project_sprints
             SET name=$4,goal=$5,start_date=$6,end_date=$7,updated_at=now()
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3
             RETURNING id,name,goal,start_date,end_date,state`,
            [
              req.params.sprintId,
              req.project.workspace_id,
              req.project.id,
              Object.hasOwn(input, 'name') ? input.name.trim() : sprint.name,
              Object.hasOwn(input, 'goal') ? input.goal : sprint.goal,
              startDate,
              endDate,
            ],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'update_sprint',
            targetType: 'sprint',
            targetId: req.params.sprintId,
            detail: { projectId: req.project.id },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'sprint.updated',
            aggregateType: 'sprint',
            aggregateId: req.params.sprintId,
            payload: { projectId: req.project.id },
            destination: 'domain',
          });
          return { status: 200, sprint: updated.rows[0] };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That sprint was not found.' });
        if (result.status === 409) return res.status(409).json({ error: 'Completed sprints are read-only.' });
        if (result.status === 400) return res.status(400).json({ error: result.error });
        res.json({ sprint: result.sprint, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not update the sprint.');
      }
    },
  );

  app.delete(
    `${PROJECT_PATH}/sprints/:sprintId`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      try {
        const { result, rev } = await write(pool, async (client) => {
          await client.query('SELECT id FROM projects WHERE id=$1 AND workspace_id=$2 FOR UPDATE', [
            req.project.id,
            req.project.workspace_id,
          ]);
          const sprint = await client.query(
            `SELECT id,state FROM project_sprints
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3 FOR UPDATE`,
            [req.params.sprintId, req.project.workspace_id, req.project.id],
          );
          if (!sprint.rowCount) return { status: 404 };
          if (sprint.rows[0].state !== 'planned') return { status: 409 };
          await client.query(
            `UPDATE sprint_task_assignments
             SET sprint_id=NULL,updated_at=now()
             WHERE workspace_id=$1 AND project_id=$2 AND sprint_id=$3`,
            [req.project.workspace_id, req.project.id, req.params.sprintId],
          );
          await client.query(
            'DELETE FROM project_sprints WHERE id=$1 AND workspace_id=$2 AND project_id=$3',
            [req.params.sprintId, req.project.workspace_id, req.project.id],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'delete_sprint',
            targetType: 'sprint',
            targetId: req.params.sprintId,
            detail: { projectId: req.project.id },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'sprint.deleted',
            aggregateType: 'sprint',
            aggregateId: req.params.sprintId,
            payload: { projectId: req.project.id },
            destination: 'domain',
          });
          return { status: 200 };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That sprint was not found.' });
        if (result.status === 409) return res.status(409).json({ error: 'Only planned sprints can be deleted.' });
        res.json({ ok: true, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not delete the sprint.');
      }
    },
  );

  app.post(
    `${PROJECT_PATH}/sprints/:sprintId/start`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      try {
        const { result, rev } = await write(pool, async (client) => {
          await client.query('SELECT id FROM projects WHERE id=$1 AND workspace_id=$2 FOR UPDATE', [
            req.project.id,
            req.project.workspace_id,
          ]);
          const selected = await client.query(
            `SELECT id,start_date,end_date,state
             FROM project_sprints
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3 FOR UPDATE`,
            [req.params.sprintId, req.project.workspace_id, req.project.id],
          );
          if (!selected.rowCount) return { status: 404 };
          const sprint = selected.rows[0];
          if (sprint.state !== 'planned') return { status: 409 };
          const active = await client.query(
            `SELECT id FROM project_sprints
             WHERE workspace_id=$1 AND project_id=$2 AND state='active' LIMIT 1`,
            [req.project.workspace_id, req.project.id],
          );
          if (active.rowCount) return { status: 409 };
          const workspace = await client.query('SELECT timezone FROM workspaces WHERE id=$1', [
            req.project.workspace_id,
          ]);
          const startDate = sprint.start_date || localDate(workspace.rows[0]?.timezone || 'UTC');
          const endDate = sprint.end_date || addDays(startDate, 14);
          if (endDate < startDate) return { status: 400 };
          const updated = await client.query(
            `UPDATE project_sprints
             SET state='active',start_date=$4,end_date=$5,updated_at=now()
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3
             RETURNING id,name,goal,start_date,end_date,state`,
            [req.params.sprintId, req.project.workspace_id, req.project.id, startDate, endDate],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'start_sprint',
            targetType: 'sprint',
            targetId: req.params.sprintId,
            detail: { projectId: req.project.id, startDate, endDate },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'sprint.started',
            aggregateType: 'sprint',
            aggregateId: req.params.sprintId,
            payload: { projectId: req.project.id, startDate, endDate },
            destination: 'domain',
          });
          return { status: 200, sprint: updated.rows[0] };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That sprint was not found.' });
        if (result.status === 409) return res.status(409).json({ error: 'Only one sprint can be active per project.' });
        if (result.status === 400) return res.status(400).json({ error: 'Sprint end date cannot precede its start date.' });
        res.json({ sprint: result.sprint, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not start the sprint.', {
          project_sprints_single_active_per_project_idx: 'Only one sprint can be active per project.',
        });
      }
    },
  );

  app.post(
    `${PROJECT_PATH}/sprints/:sprintId/complete`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const destinationSprintId = req.body?.destinationSprintId ?? null;
      if (destinationSprintId !== null && (typeof destinationSprintId !== 'string' || !UUID_PATTERN.test(destinationSprintId))) {
        return res.status(400).json({ error: 'Choose a planned sprint or the backlog for unfinished tasks.' });
      }
      try {
        const { result, rev } = await write(pool, async (client) => {
          await client.query('SELECT id FROM projects WHERE id=$1 AND workspace_id=$2 FOR UPDATE', [
            req.project.id,
            req.project.workspace_id,
          ]);
          const selected = await client.query(
            `SELECT id,state FROM project_sprints
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3 FOR UPDATE`,
            [req.params.sprintId, req.project.workspace_id, req.project.id],
          );
          if (!selected.rowCount) return { status: 404 };
          if (selected.rows[0].state !== 'active') return { status: 409 };
          if (destinationSprintId) {
            const destination = await client.query(
              `SELECT id FROM project_sprints
               WHERE id=$1 AND workspace_id=$2 AND project_id=$3 AND state='planned'`,
              [destinationSprintId, req.project.workspace_id, req.project.id],
            );
            if (!destination.rowCount || destinationSprintId === req.params.sprintId) return { status: 404 };
          }
          const { rows } = await client.query(
            `SELECT d.id,d.data,a.story_points,a.position,
                    COALESCE(
                      jsonb_agg(jsonb_build_object(
                        'id',sub.id,'title',sub.data->>'title',
                        'status',COALESCE(sub.data->>'status',CASE WHEN sub.data->>'done'='true' THEN 'done' ELSE 'todo' END)
                      ) ORDER BY sub.created_at,sub.id) FILTER (WHERE sub.id IS NOT NULL),
                      '[]'::jsonb
                    ) AS subtasks
             FROM sprint_task_assignments a
             JOIN docs d ON d.coll='tasks' AND d.id=a.task_id
               AND d.workspace_id=a.workspace_id AND d.project_id=a.project_id
             LEFT JOIN docs sub ON sub.coll='subtasks' AND sub.workspace_id=d.workspace_id
               AND sub.project_id=d.project_id AND sub.data->>'parent'=d.id AND sub.deleted_at IS NULL
             WHERE a.coll='tasks' AND a.workspace_id=$1 AND a.project_id=$2 AND a.sprint_id=$3
             GROUP BY d.id,d.data,a.story_points,a.position
             ORDER BY a.position,d.id`,
            [req.project.workspace_id, req.project.id, req.params.sprintId],
          );
          const snapshotTasks = rows.map((row) => ({
            id: row.id,
            number: row.data.number || `${req.project.project_key}-${row.data.n}`,
            title: row.data.title,
            status: row.data.status || 'todo',
            storyPoints: row.story_points === null ? null : Number(row.story_points),
            subtasks: row.subtasks,
          }));
          const doneTasks = snapshotTasks.filter((task) => FINISHED_STATUSES.has(task.status));
          const snapshot = {
            tasks: snapshotTasks,
            totals: {
              tasks: snapshotTasks.length,
              done: doneTasks.length,
              storyPoints: snapshotTasks.reduce((sum, task) => sum + (task.storyPoints || 0), 0),
              doneStoryPoints: doneTasks.reduce((sum, task) => sum + (task.storyPoints || 0), 0),
            },
          };
          const unfinishedIds = snapshotTasks
            .filter((task) => !FINISHED_STATUSES.has(task.status))
            .map((task) => task.id);
          if (unfinishedIds.length) {
            await client.query(
              `WITH moved AS (
                 SELECT task_id,row_number() OVER (ORDER BY position,task_id)-1 AS offset
                 FROM sprint_task_assignments
                 WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2 AND sprint_id=$3
                   AND task_id=ANY($4::text[])
               ), destination AS (
                 SELECT COALESCE(MAX(position)+1,0) AS first_position
                 FROM sprint_task_assignments
                 WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2
                   AND sprint_id IS NOT DISTINCT FROM $5::uuid
               )
               UPDATE sprint_task_assignments a
               SET sprint_id=$5::uuid,position=destination.first_position+moved.offset,updated_at=now()
               FROM moved,destination
               WHERE a.coll='tasks' AND a.workspace_id=$1 AND a.project_id=$2 AND a.task_id=moved.task_id`,
              [req.project.workspace_id, req.project.id, req.params.sprintId, unfinishedIds, destinationSprintId],
            );
            for (const taskId of unfinishedIds) {
              await assignSubtasksToSprint(client, {
                taskId,
                workspaceId: req.project.workspace_id,
                projectId: req.project.id,
                sprintId: destinationSprintId,
              });
            }
          }
          const completed = await client.query(
            `UPDATE project_sprints
             SET state='completed',completed_at=now(),completed_snapshot=$4::jsonb,updated_at=now()
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3
             RETURNING id,name,goal,start_date,end_date,state,completed_at,completed_snapshot`,
            [req.params.sprintId, req.project.workspace_id, req.project.id, JSON.stringify(snapshot)],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'complete_sprint',
            targetType: 'sprint',
            targetId: req.params.sprintId,
            detail: { projectId: req.project.id, destinationSprintId, totals: snapshot.totals },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'sprint.completed',
            aggregateType: 'sprint',
            aggregateId: req.params.sprintId,
            payload: { projectId: req.project.id, destinationSprintId, totals: snapshot.totals },
            destination: 'domain',
          });
          return { status: 200, sprint: completed.rows[0], totals: snapshot.totals };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That sprint or destination was not found.' });
        if (result.status === 409) return res.status(409).json({ error: 'Only an active sprint can be completed.' });
        res.json({ sprint: result.sprint, totals: result.totals, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not complete the sprint.');
      }
    },
  );

  app.put(
    `${PROJECT_PATH}/tasks/:taskId/sprint`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const sprintId = req.body?.sprintId ?? null;
      if (sprintId !== null && (typeof sprintId !== 'string' || !UUID_PATTERN.test(sprintId))) {
        return res.status(400).json({ error: 'Choose a sprint in this project or move the task to the backlog.' });
      }
      try {
        const { result, rev } = await write(pool, async (client) => {
          const task = await client.query(
            `SELECT id FROM docs WHERE coll='tasks' AND id=$1 AND workspace_id=$2
              AND project_id=$3::text AND deleted_at IS NULL`,
            [req.params.taskId, req.project.workspace_id, req.project.id],
          );
          if (!task.rowCount) return { status: 404 };
          if (sprintId) {
            const sprint = await client.query(
              `SELECT id FROM project_sprints
               WHERE id=$1 AND workspace_id=$2 AND project_id=$3 AND state IN ('planned','active')`,
              [sprintId, req.project.workspace_id, req.project.id],
            );
            if (!sprint.rowCount) return { status: 404 };
          }
          const position = await client.query(
            `SELECT COALESCE(MAX(position)+1,0) AS position FROM sprint_task_assignments
             WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2 AND sprint_id IS NOT DISTINCT FROM $3::uuid`,
            [req.project.workspace_id, req.project.id, sprintId],
          );
          await client.query(
            `INSERT INTO sprint_task_assignments
               (coll,task_id,workspace_id,project_id,sprint_id,position)
             VALUES ('tasks',$1,$2,$3,$4,$5)
             ON CONFLICT (workspace_id,project_id,task_id)
             DO UPDATE SET sprint_id=EXCLUDED.sprint_id,position=EXCLUDED.position,updated_at=now()`,
            [req.params.taskId, req.project.workspace_id, req.project.id, sprintId, position.rows[0].position],
          );
          await assignSubtasksToSprint(client, {
            taskId: req.params.taskId,
            workspaceId: req.project.workspace_id,
            projectId: req.project.id,
            sprintId,
          });
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: sprintId ? 'assign_task_to_sprint' : 'move_task_to_backlog',
            targetType: 'task',
            targetId: req.params.taskId,
            detail: { projectId: req.project.id, sprintId },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: sprintId ? 'task.added_to_sprint' : 'task.returned_to_backlog',
            aggregateType: 'task',
            aggregateId: req.params.taskId,
            payload: { projectId: req.project.id, sprintId },
            destination: 'domain',
          });
          return { status: 200, sprintId };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That task or sprint was not found.' });
        res.json({ ok: true, sprintId: result.sprintId, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not change the task sprint.');
      }
    },
  );

  app.put(
    `${PROJECT_PATH}/tasks/sprint`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const taskIds = req.body?.taskIds;
      const sprintId = req.body?.sprintId ?? null;
      if (!Array.isArray(taskIds) || taskIds.length < 1 || taskIds.length > 100
        || taskIds.some((id) => typeof id !== 'string' || id.length === 0)
        || new Set(taskIds).size !== taskIds.length) {
        return res.status(400).json({ error: 'Choose between 1 and 100 unique tasks.' });
      }
      if (sprintId !== null && (typeof sprintId !== 'string' || !UUID_PATTERN.test(sprintId))) {
        return res.status(400).json({ error: 'Choose a planned or active sprint in this project.' });
      }
      try {
        const { result, rev } = await write(pool, async (client) => {
          if (sprintId) {
            const sprint = await client.query(
              `SELECT id FROM project_sprints
               WHERE id=$1 AND workspace_id=$2 AND project_id=$3 AND state IN ('planned','active')`,
              [sprintId, req.project.workspace_id, req.project.id],
            );
            if (!sprint.rowCount) return { status: 404 };
          }
          const tasks = await client.query(
            `SELECT id FROM docs
             WHERE coll='tasks' AND id=ANY($1::text[]) AND workspace_id=$2
               AND project_id=$3::text AND deleted_at IS NULL
             ORDER BY project_number,id`,
            [taskIds, req.project.workspace_id, req.project.id],
          );
          if (tasks.rowCount !== taskIds.length) return { status: 404 };
          const position = await client.query(
            `SELECT COALESCE(MAX(position)+1,0) AS position
             FROM sprint_task_assignments
             WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2
               AND sprint_id IS NOT DISTINCT FROM $3::uuid`,
            [req.project.workspace_id, req.project.id, sprintId],
          );
          for (const [index, task] of tasks.rows.entries()) {
            await client.query(
              `INSERT INTO sprint_task_assignments
                 (coll,task_id,workspace_id,project_id,sprint_id,position)
               VALUES ('tasks',$1,$2,$3,$4,$5)
               ON CONFLICT (workspace_id,project_id,task_id)
               DO UPDATE SET sprint_id=EXCLUDED.sprint_id,position=EXCLUDED.position,updated_at=now()`,
              [
                task.id,
                req.project.workspace_id,
                req.project.id,
                sprintId,
                Number(position.rows[0].position) + index,
              ],
            );
            await assignSubtasksToSprint(client, {
              taskId: task.id,
              workspaceId: req.project.workspace_id,
              projectId: req.project.id,
              sprintId,
            });
          }
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'bulk_assign_tasks_to_sprint',
            targetType: 'project',
            targetId: req.project.id,
            detail: { taskIds: tasks.rows.map((task) => task.id), sprintId },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'tasks.sprint_changed',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { taskIds: tasks.rows.map((task) => task.id), sprintId },
            destination: 'domain',
          });
          return { status: 200 };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That task or sprint was not found.' });
        res.json({ ok: true, sprintId, taskIds, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not change the selected task sprints.');
      }
    },
  );

  app.patch(
    `${PROJECT_PATH}/tasks/:taskId/story-points`,
    requireUser,
    requireWorkspaceRole(...MEMBER_ROLES),
    loadWritableProject,
    async (req, res) => {
      const storyPoints = req.body?.storyPoints;
      if (storyPoints !== null && (typeof storyPoints !== 'number' || !Number.isFinite(storyPoints) || storyPoints < 0 || storyPoints > 1000 || Math.round(storyPoints * 10) !== storyPoints * 10)) {
        return res.status(400).json({ error: 'Story points must be from 0 to 1000 in increments of 0.1, or empty.' });
      }
      try {
        const { result, rev } = await write(pool, async (client) => {
          const task = await client.query(
            `SELECT id FROM docs WHERE coll='tasks' AND id=$1 AND workspace_id=$2
              AND project_id=$3::text AND deleted_at IS NULL`,
            [req.params.taskId, req.project.workspace_id, req.project.id],
          );
          if (!task.rowCount) return { status: 404 };
          const currentSprint = await client.query(
            `SELECT s.state FROM sprint_task_assignments a
             JOIN project_sprints s ON s.id=a.sprint_id AND s.workspace_id=a.workspace_id
             WHERE a.coll='tasks' AND a.task_id=$1 AND a.workspace_id=$2 AND a.project_id=$3`,
            [req.params.taskId, req.project.workspace_id, req.project.id],
          );
          if (currentSprint.rows[0]?.state === 'completed') return { status: 409 };
          await client.query(
            `INSERT INTO sprint_task_assignments
               (coll,task_id,workspace_id,project_id,story_points)
             VALUES ('tasks',$1,$2,$3,$4)
             ON CONFLICT (workspace_id,project_id,task_id)
             DO UPDATE SET story_points=EXCLUDED.story_points,updated_at=now()`,
            [req.params.taskId, req.project.workspace_id, req.project.id, storyPoints],
          );
          await recordAuditEvent(client, {
            workspaceId: req.project.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'set_task_story_points',
            targetType: 'task',
            targetId: req.params.taskId,
            detail: { projectId: req.project.id, storyPoints },
          });
          await emitDomainEvent(client, {
            workspaceId: req.project.workspace_id,
            eventType: 'task.story_points_changed',
            aggregateType: 'task',
            aggregateId: req.params.taskId,
            payload: { projectId: req.project.id, storyPoints },
            destination: 'domain',
          });
          return { status: 200 };
        });
        if (result.status === 404) return res.status(404).json({ error: 'That task was not found.' });
        if (result.status === 409) return res.status(409).json({ error: 'Completed sprints are read-only.' });
        res.json({ ok: true, storyPoints, rev });
      } catch (error) {
        sendDatabaseError(res, error, 'Could not update story points.');
      }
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
      const sprintId = req.body?.sprintId ?? null;
      if (sprintId !== null && (typeof sprintId !== 'string' || !UUID_PATTERN.test(sprintId))) {
        return res.status(400).json({ error: 'Choose a planned or active sprint in this project.' });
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
          if (sprintId) {
            const sprint = await client.query(
              `SELECT id FROM project_sprints
               WHERE id=$1 AND workspace_id=$2 AND project_id=$3 AND state IN ('planned','active')`,
              [sprintId, req.project.workspace_id, req.project.id],
            );
            if (!sprint.rowCount) return { status: 404 };
          }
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
          if (sprintId) {
            const position = await client.query(
              `SELECT COALESCE(MAX(position)+1,0) AS position
               FROM sprint_task_assignments
               WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2 AND sprint_id=$3`,
              [req.project.workspace_id, req.project.id, sprintId],
            );
            await client.query(
              `INSERT INTO sprint_task_assignments
                 (coll,task_id,workspace_id,project_id,sprint_id,position)
               VALUES ('tasks',$1,$2,$3,$4,$5)`,
              [id, req.project.workspace_id, req.project.id, sprintId, position.rows[0].position],
            );
            await assignSubtasksToSprint(client, {
              taskId: id,
              workspaceId: req.project.workspace_id,
              projectId: req.project.id,
              sprintId,
            });
          }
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
        if (result?.status === 404) return res.status(404).json({ error: 'That sprint was not found.' });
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
      const searchQuery = req.query.q === undefined ? '' : req.query.q;
      if (typeof searchQuery !== 'string' || searchQuery.length > 200) {
        return res.status(400).json({ error: 'Search query must be 200 characters or fewer.' });
      }
      const { rows } = await pool.query(
        `SELECT d.id,d.project_number,d.data,d.project_status_id,d.created_at,d.updated_at,
                s.name AS status_name,s.category AS status_category,
                sa.sprint_id,sa.story_points,
                COALESCE(cf.field_values,'{}'::jsonb) AS custom_field_values,
                COALESCE(subtask_data.items,'[]'::jsonb) AS subtasks,
                COALESCE(
                  json_agg(json_build_object('id',l.id,'name',l.name,'colour',l.colour))
                    FILTER (WHERE l.id IS NOT NULL),
                  '[]'::json
                ) AS labels
         FROM docs d
         LEFT JOIN project_statuses s ON s.id=d.project_status_id
         LEFT JOIN sprint_task_assignments sa
           ON sa.coll='tasks' AND sa.task_id=d.id AND sa.workspace_id=d.workspace_id AND sa.project_id=d.project_id
         LEFT JOIN LATERAL (
           SELECT jsonb_object_agg(f.id::text,v.value) AS field_values
           FROM task_custom_field_values v
           JOIN project_custom_fields f
             ON f.id=v.field_id AND f.workspace_id=v.workspace_id AND f.project_id=v.project_id
           WHERE v.task_id=d.id AND v.workspace_id=d.workspace_id AND v.project_id=$1
         ) cf ON true
         LEFT JOIN LATERAL (
           SELECT jsonb_agg(jsonb_build_object(
             'id',sub.id,'title',sub.data->>'title','status',sub.data->>'status',
             'assigneeId',sub.data->>'assigneeId','owner',sub.data->>'owner',
             'createdAt',sub.created_at,'updatedAt',sub.updated_at
           ) ORDER BY sub.created_at,sub.id) AS items
           FROM docs sub
           WHERE sub.coll='subtasks' AND sub.workspace_id=d.workspace_id
             AND sub.project_id=d.project_id AND sub.data->>'parent'=d.id
             AND sub.deleted_at IS NULL
         ) subtask_data ON true
         LEFT JOIN project_task_labels tl ON tl.task_id=d.id AND tl.project_id=$1
         LEFT JOIN project_labels l ON l.id=tl.label_id
         WHERE d.coll='tasks' AND d.project_id=$1::text AND d.deleted_at IS NULL
           AND (
             $2::text = '' OR position(
               lower($2::text) IN lower(concat_ws(
                 ' ',d.data->>'title',d.data->>'number',concat($3::text,'-',d.project_number::text)
               ))
             ) > 0
           )
         GROUP BY d.id,d.project_number,d.data,d.project_status_id,s.name,s.category,
           d.created_at,d.updated_at,sa.sprint_id,sa.story_points,cf.field_values,subtask_data.items
         ORDER BY d.project_number`,
        [req.project.id, searchQuery.trim(), req.project.key],
      );
      res.json({
        tasks: rows.map((row) => ({
          ...row.data,
          id: row.id,
          number: row.data.number || `${req.project.key}-${row.project_number}`,
          statusId: row.project_status_id,
          statusName: row.status_name,
          statusCategory: row.status_category,
          sprintId: row.sprint_id,
          storyPoints: row.story_points,
          customFieldValues: row.custom_field_values,
          labels: row.labels,
          subtasks: row.subtasks,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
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
