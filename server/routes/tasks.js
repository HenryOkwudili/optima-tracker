'use strict';

const crypto = require('node:crypto');
const multer = require('multer');
const { write } = require('../db/write');
const { recordTaskHistory } = require('../domain/task-history');
const { validateCustomFieldValue } = require('../domain/custom-fields');
const { clean } = require('../domain/validation');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WRITER_ROLES = ['member', 'admin', 'owner'];
const BOARD_STATUSES = new Set(['todo', 'doing', 'done', 'merged', 'closed']);
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_TASK = 25;
const INLINE_ATTACHMENT_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);
const parseAttachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_SIZE, files: 1, fields: 0, parts: 1 },
}).single('file');

function attachmentContentType(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  const gifHeader = buffer.subarray(0, 6).toString('ascii');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') return 'image/gif';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return 'application/octet-stream';
}

function attachmentFilename(originalname) {
  return originalname.replaceAll('\\', '/').split('/').pop()
    .replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function attachmentQuotaBytes() {
  const megabytes = process.env.ATTACHMENT_LIMIT_MB === undefined ? 500 : Number(process.env.ATTACHMENT_LIMIT_MB);
  if (!Number.isSafeInteger(megabytes) || megabytes < 1 || megabytes > Math.floor(Number.MAX_SAFE_INTEGER / (1024 * 1024))) {
    throw new Error('ATTACHMENT_LIMIT_MB must be a positive whole number.');
  }
  return megabytes * 1024 * 1024;
}

function findMentionedMembers(body, members) {
  const mentions = new Set();
  for (let index = body.indexOf('@'); index >= 0; index = body.indexOf('@', index + 1)) {
    const previous = body[index - 1];
    if (previous && /[\p{L}\p{N}_.+-]/u.test(previous)) continue;
    const followingText = body.slice(index + 1);
    const match = members
      .filter((member) => {
        const name = member.display_name;
        if (followingText.slice(0, name.length).toLocaleLowerCase() !== name.toLocaleLowerCase()) return false;
        const boundary = followingText[name.length];
        return !boundary || !/[\p{L}\p{N}_]/u.test(boundary);
      })
      .sort((left, right) => right.display_name.length - left.display_name.length)[0];
    if (match) mentions.add(match.id);
  }
  return [...mentions];
}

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
      `SELECT d.id,d.data,d.workspace_id,d.project_id,d.created_by,d.deleted_at,p.archived_at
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
    const roleOrder = ['viewer', 'member', 'admin', 'owner'];
    req.workspaceRole = req.apiTokenRecord?.kind === 'service'
      && roleOrder.indexOf(req.apiTokenRecord.role) < roleOrder.indexOf(membership.role)
      ? req.apiTokenRecord.role
      : membership.role;
    return rows[0];
  }

  function requireWriter(req, res) {
    if (WRITER_ROLES.includes(req.workspaceRole)) return true;
    res.status(403).json({ error: 'You do not have permission to change this task.' });
    return false;
  }

  app.put('/api/tasks/:taskId/position', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    if (task.archived_at) return res.status(409).json({ error: 'This project is archived and read-only.' });
    const status = req.body?.status ?? task.data.status ?? 'todo';
    const beforeTaskId = req.body?.beforeTaskId ?? null;
    if (!BOARD_STATUSES.has(status) || (beforeTaskId !== null && typeof beforeTaskId !== 'string')) {
      return res.status(400).json({ error: 'Choose a valid board status and position.' });
    }
    if (beforeTaskId === task.id) return res.status(400).json({ error: 'A task cannot be positioned before itself.' });
    try {
      const { result, rev } = await write(pool, async (client) => {
        const lockedTask = await client.query(
          `SELECT data FROM docs
           WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3
             AND deleted_at IS NULL
           FOR UPDATE`,
          [task.id, task.workspace_id, task.project_id],
        );
        if (!lockedTask.rowCount) return { statusCode: 404 };
        const currentData = lockedTask.rows[0].data;
        const category = status === 'todo' ? 'todo' : status === 'doing' ? 'active' : 'done';
        const projectStatus = await client.query(
          `SELECT id FROM project_statuses
           WHERE project_id=$1 AND category=$2 ORDER BY position LIMIT 1`,
          [task.project_id, category],
        );
        if (!projectStatus.rowCount) return { statusCode: 400 };
        const siblings = await client.query(
          `SELECT id,data FROM docs
           WHERE coll='tasks' AND workspace_id=$1 AND project_id=$2 AND id<>$3
             AND deleted_at IS NULL AND COALESCE(data->>'status','todo')=$4
           ORDER BY
             CASE WHEN COALESCE(data->>'boardOrder','') ~ '^-?[0-9]+$'
               THEN (data->>'boardOrder')::bigint END NULLS LAST,
             project_number NULLS LAST,created_at,id
           FOR UPDATE`,
          [task.workspace_id, task.project_id, task.id, status],
        );
        const ordered = siblings.rows.map((row) => ({ id: row.id, data: row.data }));
        const insertAt = beforeTaskId === null ? ordered.length : ordered.findIndex((row) => row.id === beforeTaskId);
        if (insertAt < 0) return { statusCode: 404 };
        ordered.splice(insertAt, 0, { id: task.id, data: currentData });
        const isFinished = ['done', 'merged', 'closed'].includes(status);
        for (const [position, row] of ordered.entries()) {
          const wasFinished = ['done', 'merged', 'closed'].includes(row.data.status);
          const updatedData = {
            ...row.data,
            status,
            boardOrder: position,
            doneAt: isFinished ? (wasFinished ? row.data.doneAt || Date.now() : Date.now()) : null,
          };
          await client.query(
            `UPDATE docs SET data=$4::jsonb,project_status_id=$5,updated_at=now()
             WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3`,
            [row.id, task.workspace_id, task.project_id, JSON.stringify(updatedData), projectStatus.rows[0].id],
          );
        }
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'updated',
          changes: [
            { field: 'status', before: currentData.status, after: status },
            { field: 'boardOrder', before: currentData.boardOrder, after: insertAt },
          ],
        });
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'move_task_on_board',
          targetType: 'task',
          targetId: task.id,
          detail: { status, boardOrder: insertAt },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.board_position_changed',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { status, boardOrder: insertAt },
          destination: 'domain',
        });
        return { statusCode: 200, boardOrder: insertAt, status };
      });
      if (result.statusCode === 404) return res.status(404).json({ error: 'That task position was not found.' });
      if (result.statusCode === 400) return res.status(400).json({ error: 'This project has no matching board status.' });
      res.json({ ok: true, boardOrder: result.boardOrder, status: result.status, rev });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not move the task.' });
    }
  });

  app.get('/api/tasks/:taskId/custom-fields', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task) return;
    try {
      const { rows } = await pool.query(
        `SELECT f.id,f.name,f.field_type,f.choices,f.position,v.value
         FROM project_custom_fields f
         LEFT JOIN task_custom_field_values v
           ON v.field_id=f.id AND v.task_id=$1 AND v.workspace_id=f.workspace_id
             AND v.project_id=f.project_id AND v.task_project_id=$2
         WHERE f.workspace_id=$3 AND f.project_id=$2::uuid
         ORDER BY f.position,f.id`,
        [task.id, task.project_id, task.workspace_id],
      );
      res.json({
        fields: rows.map((row) => ({
          id: row.id,
          name: row.name,
          type: row.field_type,
          choices: row.choices,
          position: row.position,
          value: row.value,
        })),
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load custom task fields.' });
    }
  });

  app.put('/api/tasks/:taskId/custom-fields/:fieldId', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    if (task.archived_at) return res.status(409).json({ error: 'This project is archived and read-only.' });
    if (!UUID_PATTERN.test(req.params.fieldId)) return res.status(404).json({ error: 'That custom field was not found.' });
    try {
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          `SELECT id,name,field_type,choices FROM project_custom_fields
           WHERE id=$1 AND workspace_id=$2 AND project_id=$3::uuid`,
          [req.params.fieldId, task.workspace_id, task.project_id],
        );
        if (!selected.rowCount) return { status: 404 };
        const field = selected.rows[0];
        const validated = validateCustomFieldValue(field, req.body?.value);
        if (validated.error) return { status: 400, error: validated.error };
        if (validated.value === null) {
          await client.query(
            `DELETE FROM task_custom_field_values
             WHERE field_id=$1 AND task_id=$2 AND workspace_id=$3 AND project_id=$4`,
            [field.id, task.id, task.workspace_id, task.project_id],
          );
        } else {
          await client.query(
            `INSERT INTO task_custom_field_values
               (field_id,task_coll,task_id,workspace_id,project_id,task_project_id,value,updated_by)
             VALUES ($1,'tasks',$2,$3,$4,$5,$6::jsonb,$7)
             ON CONFLICT (field_id,task_id) DO UPDATE
             SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()`,
            [field.id, task.id, task.workspace_id, task.project_id, task.project_id, JSON.stringify(validated.value), req.user.id],
          );
        }
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: validated.value === null ? 'clear_custom_field_value' : 'set_custom_field_value',
          targetType: 'task',
          targetId: task.id,
          detail: { fieldId: field.id, fieldName: field.name },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.custom_field_value_changed',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { fieldId: field.id },
          destination: 'domain',
        });
        return { value: validated.value };
      });
      if (result.status === 404) return res.status(404).json({ error: 'That custom field was not found.' });
      if (result.status === 400) return res.status(400).json({ error: result.error });
      res.json(result);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not update the custom task field.' });
    }
  });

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

  app.get('/api/tasks/:taskId/subtasks', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task) return;
    try {
      const { rows } = await pool.query(
        `SELECT d.id,d.data,u.display_name AS assignee_name
         FROM docs d
         LEFT JOIN workspace_members wm
           ON wm.workspace_id=d.workspace_id AND wm.user_id::text=d.data->>'assigneeId'
         LEFT JOIN users u ON u.id=wm.user_id
         WHERE d.coll='subtasks' AND d.workspace_id=$1 AND d.project_id=$2
           AND d.data->>'parent'=$3 AND d.deleted_at IS NULL
         ORDER BY d.created_at,d.id`,
        [task.workspace_id, task.project_id, task.id],
      );
      res.json({
        subtasks: rows.map((row) => ({
          id: row.id,
          ...row.data,
          status: row.data.status || (row.data.done ? 'done' : 'todo'),
          assigneeName: row.assignee_name || '',
        })),
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load task subtasks.' });
    }
  });

  app.post('/api/tasks/:taskId/subtasks', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const status = req.body?.status === undefined ? 'todo' : req.body.status;
    const assigneeId = req.body?.assigneeId ?? null;
    const parsed = clean('subtasks', {
      parent: task.id,
      title,
      status,
      done: status === 'done',
      owner: '',
      assigneeId,
      createdAt: Date.now(),
    }, true);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    try {
      const { result } = await write(pool, async (client) => {
        await verifyAssignees(client, task.workspace_id, assigneeId ? [assigneeId] : []);
        const parentSprint = await client.query(
          `SELECT s.state
           FROM sprint_task_assignments a
           JOIN project_sprints s ON s.id=a.sprint_id AND s.workspace_id=a.workspace_id
           WHERE a.coll='tasks' AND a.task_id=$1 AND a.workspace_id=$2 AND a.project_id=$3`,
          [task.id, task.workspace_id, task.project_id],
        );
        if (parentSprint.rows[0]?.state === 'completed') {
          return { status: 409 };
        }
        const id = crypto.randomBytes(9).toString('base64url');
        await client.query(
          `INSERT INTO docs (coll,id,data,project_id,workspace_id,created_by)
           VALUES ('subtasks',$1,$2,$3,$4,$5)`,
          [id, JSON.stringify(parsed.data), task.project_id, task.workspace_id, req.user.id],
        );
        await client.query(
          `INSERT INTO sprint_task_assignments
             (coll,task_id,workspace_id,project_id,sprint_id,position)
           SELECT 'subtasks',$1,a.workspace_id,a.project_id,a.sprint_id,a.position
           FROM sprint_task_assignments a
           WHERE a.coll='tasks' AND a.task_id=$2 AND a.workspace_id=$3 AND a.project_id=$4
           ON CONFLICT (workspace_id,project_id,task_id)
           DO UPDATE SET sprint_id=EXCLUDED.sprint_id,position=EXCLUDED.position,updated_at=now()`,
          [id, task.id, task.workspace_id, task.project_id],
        );
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'subtask_added',
          changes: [{ field: 'subtask', after: { id, title, status } }],
        });
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'create_subtask',
          targetType: 'task',
          targetId: task.id,
          detail: { subtaskId: id, title, status },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.subtask_added',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { subtaskId: id, title },
          destination: 'domain',
        });
        return { id, ...parsed.data };
      });
      if (result?.status === 409) {
        return res.status(409).json({ error: 'Tasks in a completed sprint are read-only.' });
      }
      res.status(201).json({ subtask: result });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not create task subtask.' });
    }
  });

  app.patch('/api/tasks/:taskId/subtasks/:subtaskId', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    const parsed = clean('subtasks', req.body?.data, false);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const changes = parsed.data;
    if (Object.hasOwn(changes, 'parent') || !Object.keys(changes).length) {
      return res.status(400).json({ error: 'Choose subtask fields to update.' });
    }
    if (Object.hasOwn(changes, 'status')) changes.done = changes.status === 'done';
    else if (Object.hasOwn(changes, 'done')) changes.status = changes.done ? 'done' : 'todo';
    try {
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          `SELECT id,data FROM docs
           WHERE coll='subtasks' AND id=$1 AND workspace_id=$2 AND project_id=$3
             AND data->>'parent'=$4 AND deleted_at IS NULL FOR UPDATE`,
          [req.params.subtaskId, task.workspace_id, task.project_id, task.id],
        );
        if (!selected.rowCount) return null;
        if (Object.hasOwn(changes, 'assigneeId') && changes.assigneeId) {
          await verifyAssignees(client, task.workspace_id, [changes.assigneeId]);
        }
        await client.query(
          `UPDATE docs SET data=data || $1::jsonb,updated_at=now()
           WHERE coll='subtasks' AND id=$2 AND workspace_id=$3 AND project_id=$4`,
          [JSON.stringify(changes), req.params.subtaskId, task.workspace_id, task.project_id],
        );
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'subtask_updated',
          changes: Object.entries(changes).map(([field, value]) => ({
            field: `subtask.${field}`,
            before: selected.rows[0].data[field] ?? null,
            after: value,
          })),
        });
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'update_subtask',
          targetType: 'task',
          targetId: task.id,
          detail: { subtaskId: req.params.subtaskId, changes },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.subtask_updated',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { subtaskId: req.params.subtaskId, changes },
          destination: 'domain',
        });
        return { id: req.params.subtaskId, ...selected.rows[0].data, ...changes };
      });
      if (!result) return res.status(404).json({ error: 'That subtask was not found.' });
      res.json({ subtask: result });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      console.error(error);
      res.status(500).json({ error: 'Could not update task subtask.' });
    }
  });

  app.delete('/api/tasks/:taskId/subtasks/:subtaskId', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    try {
      const { result } = await write(pool, async (client) => {
        const removed = await client.query(
          `UPDATE docs SET deleted_at=now(),purge_at=now()+interval '30 days',deleted_by=$1
           WHERE coll='subtasks' AND id=$2 AND workspace_id=$3 AND project_id=$4
             AND data->>'parent'=$5 AND deleted_at IS NULL
           RETURNING data`,
          [req.user.id, req.params.subtaskId, task.workspace_id, task.project_id, task.id],
        );
        if (!removed.rowCount) return false;
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'subtask_removed',
          changes: [{ field: 'subtask', before: { id: req.params.subtaskId, title: removed.rows[0].data.title } }],
        });
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_subtask',
          targetType: 'task',
          targetId: task.id,
          detail: { subtaskId: req.params.subtaskId },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.subtask_removed',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { subtaskId: req.params.subtaskId },
          destination: 'domain',
        });
        return true;
      });
      if (!result) return res.status(404).json({ error: 'That subtask was not found.' });
      res.json({ ok: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not remove task subtask.' });
    }
  });

  app.get('/api/tasks/:taskId/relations', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task) return;
    try {
      const { rows: relations } = await pool.query(
        `SELECT r.id,
                CASE
                  WHEN r.source_task_id=$1 THEN r.relation_type
                  WHEN r.relation_type='blocks' THEN 'blocked_by'
                  WHEN r.relation_type='duplicates' THEN 'duplicated_by'
                  ELSE r.relation_type
                END AS type,
                other.id AS other_task_id,other.data->>'title' AS other_title,
                other.data->>'number' AS other_number,p.project_key AS other_project_key
         FROM task_relations r
         JOIN docs source_task ON source_task.coll='tasks'
           AND source_task.id=r.source_task_id AND source_task.workspace_id=r.workspace_id
         JOIN docs target_task ON target_task.coll='tasks'
           AND target_task.id=r.target_task_id AND target_task.workspace_id=r.workspace_id
         JOIN docs other ON other.coll='tasks' AND other.workspace_id=r.workspace_id
           AND other.id=CASE WHEN r.source_task_id=$1 THEN r.target_task_id ELSE r.source_task_id END
         JOIN projects p ON p.id::text=other.project_id AND p.workspace_id=other.workspace_id
         WHERE r.workspace_id=$2 AND (r.source_task_id=$1 OR r.target_task_id=$1)
           AND source_task.deleted_at IS NULL AND target_task.deleted_at IS NULL
         ORDER BY r.created_at,r.id`,
        [task.id, task.workspace_id],
      );
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      let candidates = [];
      if (query.length >= 2) {
        const found = await pool.query(
          `SELECT d.id,d.data->>'title' AS title,d.data->>'number' AS number,
                  p.project_key,p.name AS project_name
           FROM docs d JOIN projects p ON p.id::text=d.project_id AND p.workspace_id=d.workspace_id
           WHERE d.coll='tasks' AND d.workspace_id=$1 AND d.id<>$2 AND d.deleted_at IS NULL
             AND (d.data->>'title' ILIKE $3 OR d.data->>'number' ILIKE $3
                  OR p.project_key ILIKE $3)
           ORDER BY p.project_key,d.project_number NULLS LAST,d.id LIMIT 50`,
          [task.workspace_id, task.id, `%${query}%`],
        );
        candidates = found.rows.map((row) => ({
          id: row.id,
          title: row.title,
          number: row.number || '',
          projectKey: row.project_key,
          projectName: row.project_name,
        }));
      }
      res.json({ relations: relations.map((row) => ({
        id: row.id,
        type: row.type,
        otherTaskId: row.other_task_id,
        otherTitle: row.other_title || '',
        otherNumber: row.other_number || '',
        otherProjectKey: row.other_project_key,
      })), candidates });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load task relations.' });
    }
  });

  app.post('/api/tasks/:taskId/relations', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task || !requireWriter(req, res)) return;
    const requestedType = req.body?.type;
    const relatedTaskId = typeof req.body?.relatedTaskId === 'string' ? req.body.relatedTaskId : '';
    if (!['blocks', 'blocked_by', 'related_to', 'duplicates'].includes(requestedType)
      || !relatedTaskId || relatedTaskId.length > 100) {
      return res.status(400).json({ error: 'Choose a relation type and a valid task.' });
    }
    if (relatedTaskId === task.id) {
      return res.status(400).json({ error: 'A task cannot be related to itself.' });
    }
    try {
      const { result } = await write(pool, async (client) => {
        const related = await client.query(
          `SELECT id,project_id FROM docs
           WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND deleted_at IS NULL`,
          [relatedTaskId, task.workspace_id],
        );
        if (!related.rowCount) return { status: 404 };
        let sourceTaskId = task.id;
        let sourceProjectId = task.project_id;
        let targetTaskId = related.rows[0].id;
        let targetProjectId = related.rows[0].project_id;
        let relationType = requestedType === 'related_to' ? 'related_to'
          : requestedType === 'duplicates' ? 'duplicates' : 'blocks';
        if (requestedType === 'blocked_by') {
          sourceTaskId = related.rows[0].id;
          sourceProjectId = related.rows[0].project_id;
          targetTaskId = task.id;
          targetProjectId = task.project_id;
        } else if (relationType === 'related_to' && sourceTaskId > targetTaskId) {
          [sourceTaskId, targetTaskId] = [targetTaskId, sourceTaskId];
          [sourceProjectId, targetProjectId] = [targetProjectId, sourceProjectId];
        }
        await client.query('SELECT id FROM workspaces WHERE id=$1 FOR UPDATE', [task.workspace_id]);
        if (relationType === 'blocks') {
          const cycle = await client.query(
            `WITH RECURSIVE reachable(task_id) AS (
               SELECT $1::text
               UNION
               SELECT relation.target_task_id
               FROM task_relations relation
               JOIN reachable ON relation.source_task_id=reachable.task_id
               WHERE relation.workspace_id=$3 AND relation.relation_type='blocks'
             )
             SELECT EXISTS (SELECT 1 FROM reachable WHERE task_id=$2) AS cycle`,
            [targetTaskId, sourceTaskId, task.workspace_id],
          );
          if (cycle.rows[0].cycle) return { status: 400, error: 'This blocking relation would create a cycle.' };
        }
        const inserted = await client.query(
          `INSERT INTO task_relations
             (workspace_id,source_task_id,source_project_id,target_task_id,target_project_id,
              relation_type,created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (workspace_id,source_task_id,target_task_id,relation_type) DO NOTHING
           RETURNING id`,
          [task.workspace_id, sourceTaskId, sourceProjectId, targetTaskId, targetProjectId, relationType, req.user.id],
        );
        if (!inserted.rowCount) return { status: 409, error: 'That relation already exists.' };
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'relation_added',
          changes: [{ field: 'relation', after: { id: inserted.rows[0].id, type: requestedType, relatedTaskId } }],
        });
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'create_task_relation',
          targetType: 'task_relation',
          targetId: inserted.rows[0].id,
          detail: { taskId: task.id, relatedTaskId, type: requestedType },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.relation_added',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { relationId: inserted.rows[0].id, relatedTaskId, type: requestedType },
          destination: 'domain',
        });
        return { status: 201, relationId: inserted.rows[0].id };
      });
      if (result.status !== 201) return res.status(result.status).json({ error: result.error || 'That task was not found.' });
      res.status(201).json({ relationId: result.relationId });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not create task relation.' });
    }
  });

  app.delete('/api/relations/:relationId', requireUser, async (req, res) => {
    const workspaceId = req.get('x-workspace-id') || '';
    if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(req.params.relationId)) {
      return res.status(404).json({ error: 'That relation was not found.' });
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That relation was not found.' });
    if (!WRITER_ROLES.includes(membership.role)) {
      return res.status(403).json({ error: 'You do not have permission to change this task.' });
    }
    try {
      const { result } = await write(pool, async (client) => {
        const selected = await client.query(
          `SELECT r.*,source.data->>'title' AS source_title
           FROM task_relations r
           JOIN docs source ON source.coll='tasks' AND source.id=r.source_task_id
             AND source.workspace_id=r.workspace_id AND source.project_id=r.source_project_id
           JOIN docs target ON target.coll='tasks' AND target.id=r.target_task_id
             AND target.workspace_id=r.workspace_id AND target.project_id=r.target_project_id
           WHERE r.id=$1 AND r.workspace_id=$2
             AND source.deleted_at IS NULL AND target.deleted_at IS NULL
           FOR UPDATE OF r`,
          [req.params.relationId, workspaceId],
        );
        if (!selected.rowCount) return false;
        const relation = selected.rows[0];
        await client.query('DELETE FROM task_relations WHERE id=$1', [relation.id]);
        await recordTaskHistory(client, {
          taskId: relation.source_task_id,
          workspaceId,
          projectId: relation.source_project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'relation_removed',
          changes: [{ field: 'relation', before: { id: relation.id, type: relation.relation_type } }],
        });
        await recordAuditEvent(client, {
          workspaceId,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'delete_task_relation',
          targetType: 'task_relation',
          targetId: relation.id,
          detail: { sourceTaskId: relation.source_task_id, targetTaskId: relation.target_task_id },
        });
        await emitDomainEvent(client, {
          workspaceId,
          eventType: 'task.relation_removed',
          aggregateType: 'task',
          aggregateId: relation.source_task_id,
          payload: { relationId: relation.id },
          destination: 'domain',
        });
        return true;
      });
      if (!result) return res.status(404).json({ error: 'That relation was not found.' });
      res.json({ ok: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not remove task relation.' });
    }
  });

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
    const projectId = req.query.projectId === undefined ? null : req.query.projectId;
    if (projectId !== null) {
      if (typeof projectId !== 'string' || !UUID_PATTERN.test(projectId)) {
        return res.status(404).json({ error: 'That activity feed was not found.' });
      }
      const project = await pool.query(
        'SELECT id FROM projects WHERE id=$1 AND workspace_id=$2',
        [projectId, workspaceId],
      );
      if (!project.rowCount) return res.status(404).json({ error: 'That activity feed was not found.' });
    }
    try {
      const { rows } = await pool.query(
        `SELECT h.id,h.task_id,h.project_id,d.data->>'title' AS task_title,d.project_number,
                p.project_key,p.name AS project_name,
                h.actor_name,h.action,h.field,h.before_value,h.after_value,h.created_at
         FROM task_history h
         JOIN docs d ON d.coll='tasks' AND d.id=h.task_id
           AND d.workspace_id=h.workspace_id AND d.project_id=h.project_id
         JOIN projects p ON p.id::text=h.project_id AND p.workspace_id=h.workspace_id
         WHERE h.workspace_id=$1 AND ($2::text IS NULL OR h.project_id=$2) AND d.deleted_at IS NULL
         ORDER BY h.created_at DESC,h.id DESC LIMIT 50`,
        [workspaceId, projectId],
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
        const workspaceMembers = await client.query(
          `SELECT u.id,u.display_name
           FROM workspace_members wm JOIN users u ON u.id=wm.user_id
           WHERE wm.workspace_id=$1`,
          [task.workspace_id],
        );
        const mentionedIds = findMentionedMembers(body, workspaceMembers.rows)
          .filter((memberId) => memberId !== req.user.id);
        for (const recipientId of mentionedIds) {
          await client.query(
            `INSERT INTO task_watchers (task_id,workspace_id,project_id,user_id)
             VALUES ($1,$2,$3,$4) ON CONFLICT (task_id,user_id) DO NOTHING`,
            [task.id, task.workspace_id, task.project_id, recipientId],
          );
          await client.query(
            `INSERT INTO task_notifications
              (workspace_id,project_id,task_id,comment_id,recipient_id,actor_id,notification_type)
             VALUES ($1,$2,$3,$4,$5,$6,'mention')
             ON CONFLICT (comment_id,recipient_id) DO NOTHING`,
            [task.workspace_id, task.project_id, task.id, inserted.rows[0].id, recipientId, req.user.id],
          );
        }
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
        if (comment.author_id !== req.user.id) {
          return { status: 403 };
        }
        const updated = await client.query(
          `UPDATE task_comments
           SET body=$1,updated_at=GREATEST(now(),created_at+interval '1 millisecond')
           WHERE id=$2
           RETURNING id,task_id,body,author_id,created_at,updated_at`,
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
        const effectiveRole = req.apiTokenRecord?.kind === 'service'
          && ['viewer', 'member', 'admin'].indexOf(req.apiTokenRecord.role) < ['viewer', 'member', 'admin', 'owner'].indexOf(membership.role)
          ? req.apiTokenRecord.role
          : membership.role;
        if (comment.author_id !== req.user.id && !['admin', 'owner'].includes(effectiveRole)) {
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

  app.get('/api/tasks/:taskId/attachments', requireUser, async (req, res) => {
    const task = await loadScopedTask(req, res);
    if (!task) return;
    try {
      const { rows } = await pool.query(
        `SELECT a.id,a.filename,a.content_type,a.size_bytes,a.uploaded_by,
                u.display_name AS uploaded_by_name,a.created_at
         FROM task_attachments a
         LEFT JOIN users u ON u.id=a.uploaded_by
         WHERE a.task_id=$1 AND a.workspace_id=$2 AND a.project_id=$3
         ORDER BY a.created_at,a.id`,
        [task.id, task.workspace_id, task.project_id],
      );
      res.json({ attachments: rows });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load task attachments.' });
    }
  });

  async function authorizeAttachmentUpload(req, res, next) {
    try {
      const task = await loadScopedTask(req, res);
      if (!task || !requireWriter(req, res)) return;
      if (task.archived_at) return res.status(409).json({ error: 'This project is archived and read-only.' });
      req.attachmentTask = task;
      parseAttachmentUpload(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: 'Files must be 10 MB or smaller.' });
        }
        const message = error instanceof multer.MulterError
          ? 'Upload one file at a time.'
          : 'The uploaded file could not be read.';
        return res.status(400).json({ error: message });
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not authorize the attachment upload.' });
    }
  }

  app.post('/api/tasks/:taskId/attachments', requireUser, authorizeAttachmentUpload, async (req, res) => {
    const file = req.file;
    if (!file || file.size === 0) return res.status(400).json({ error: 'Choose a non-empty file to upload.' });
    if (req.authMethod === 'token' && req.originalUrl.startsWith('/api/v1/')) {
      const expectedHash = crypto.createHash('sha256').update(file.buffer).digest('hex');
      if (expectedHash !== req.get('X-Content-SHA256')?.toLowerCase()) {
        return res.status(400).json({ error: 'X-Content-SHA256 does not match the uploaded file.' });
      }
    }
    const filename = attachmentFilename(file.originalname);
    if (!filename || filename.length > 255) {
      return res.status(400).json({ error: 'File names must contain 1-255 characters.' });
    }
    let quotaBytes;
    try {
      quotaBytes = attachmentQuotaBytes();
    } catch (error) {
      console.error(error);
      return res.status(500).json({ error: 'Attachment storage is not configured correctly.' });
    }
    const task = req.attachmentTask;
    const contentType = attachmentContentType(file.buffer);
    try {
      const { result } = await write(pool, async (client) => {
        await client.query('SELECT id FROM workspaces WHERE id=$1 FOR UPDATE', [task.workspace_id]);
        const count = await client.query(
          'SELECT count(*)::int AS count FROM task_attachments WHERE task_id=$1 AND workspace_id=$2',
          [task.id, task.workspace_id],
        );
        if (count.rows[0].count >= MAX_ATTACHMENTS_PER_TASK) {
          return { status: 413, error: 'A task can have at most 25 files.' };
        }
        const usage = await client.query(
          'SELECT COALESCE(sum(size_bytes),0)::bigint AS bytes FROM task_attachments WHERE workspace_id=$1',
          [task.workspace_id],
        );
        if (BigInt(usage.rows[0].bytes) + BigInt(file.size) > BigInt(quotaBytes)) {
          return { status: 413, error: 'This upload would exceed the workspace storage quota.' };
        }
        const inserted = await client.query(
          `INSERT INTO task_attachments
             (workspace_id,project_id,task_id,filename,content_type,size_bytes,data,uploaded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           RETURNING id,filename,content_type,size_bytes,uploaded_by,created_at`,
          [task.workspace_id, task.project_id, task.id, filename, contentType, file.size, file.buffer, req.user.id],
        );
        const attachment = inserted.rows[0];
        const historyValue = {
          id: attachment.id,
          filename: attachment.filename,
          size: attachment.size_bytes,
          contentType: attachment.content_type,
        };
        await recordTaskHistory(client, {
          taskId: task.id,
          workspaceId: task.workspace_id,
          projectId: task.project_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'attached_file',
          changes: [{ field: 'attachment', before: null, after: historyValue }],
        });
        await recordAuditEvent(client, {
          workspaceId: task.workspace_id,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'upload_task_attachment',
          targetType: 'attachment',
          targetId: attachment.id,
          detail: { taskId: task.id, filename: attachment.filename, size: attachment.size_bytes },
        });
        await emitDomainEvent(client, {
          workspaceId: task.workspace_id,
          eventType: 'task.attachment_added',
          aggregateType: 'task',
          aggregateId: task.id,
          payload: { attachmentId: attachment.id, filename: attachment.filename, size: attachment.size_bytes },
          destination: 'domain',
        });
        return { status: 201, attachment };
      });
      if (result.status !== 201) return res.status(result.status).json({ error: result.error });
      res.status(201).json({ attachment: result.attachment });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not save the attachment.' });
    }
  });

  app.get('/api/attachments/:attachmentId', requireUser, async (req, res) => {
    const workspaceId = req.get('x-workspace-id') || req.query.workspaceId || '';
    if (typeof workspaceId !== 'string'
      || !UUID_PATTERN.test(workspaceId)
      || !UUID_PATTERN.test(req.params.attachmentId)) {
      return res.status(404).json({ error: 'That attachment was not found.' });
    }
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That attachment was not found.' });
    try {
      const { rows } = await pool.query(
        `SELECT a.filename,a.content_type,a.data
         FROM task_attachments a
         JOIN docs d ON d.coll='tasks' AND d.id::text=a.task_id::text
           AND d.workspace_id::text=a.workspace_id::text AND d.project_id::text=a.project_id::text
         JOIN projects p ON p.id::text=a.project_id::text AND p.workspace_id::text=a.workspace_id::text
         WHERE a.id=$1 AND a.workspace_id=$2 AND d.deleted_at IS NULL`,
        [req.params.attachmentId, workspaceId],
      );
      if (!rows.length) return res.status(404).json({ error: 'That attachment was not found.' });
      const attachment = rows[0];
      const inline = req.query.inline === '1' && INLINE_ATTACHMENT_TYPES.has(attachment.content_type);
      const fallbackName = attachment.filename.replace(/[^\x20-\x7e]|["\\;]/g, '_');
      const encodedName = encodeURIComponent(attachment.filename).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; frame-ancestors 'none'");
      res.setHeader('Content-Type', attachment.content_type);
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
      );
      return res.send(attachment.data);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not download the attachment.' });
    }
  });
};
