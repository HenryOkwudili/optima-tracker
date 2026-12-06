'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const multer = require('multer');
const { write } = require('../db/write');
const { clean } = require('../domain/validation');
const { validateCustomFieldValue } = require('../domain/custom-fields');
const { parseCsv } = require('../domain/csv');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');
const { recordTaskHistory, taskCreationChanges } = require('../domain/task-history');

const PROJECT_PATH = '/api/workspaces/:workspaceId/projects/:projectId';
const ALL_ROLES = ['viewer', 'member', 'admin', 'owner'];
const WRITE_ROLES = ['member', 'admin', 'owner'];
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const BATCH_SIZE = 200;
const activeRuns = new Set();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 1, parts: 2 },
});

function receiveCsv(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'CSV files cannot exceed 20 MB.' });
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Choose one CSV file and a column mapping.' });
    }
    console.error(error);
    return res.status(400).json({ error: 'Could not receive the CSV file.' });
  });
}

function parseUpload(req) {
  if (!req.file || path.extname(req.file.originalname).toLowerCase() !== '.csv') {
    throw Object.assign(new Error('Choose a CSV file.'), { status: 400 });
  }
  if (req.authMethod === 'token'
    && req.originalUrl.startsWith('/api/v1/')
    && req.originalUrl.split('?')[0].endsWith('/imports')) {
    const expectedHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    if (expectedHash !== req.get('X-Content-SHA256')?.toLowerCase()) {
      throw Object.assign(new Error('X-Content-SHA256 does not match the uploaded CSV.'), { status: 400 });
    }
  }
  const parsed = parseCsv(req.file.buffer);
  if (parsed.rows.length > 50000) {
    throw Object.assign(new Error('CSV files cannot exceed 50,000 data rows.'), { status: 400 });
  }
  return parsed;
}

function readMapping(req, headers) {
  let input;
  try {
    input = req.body?.mapping ? JSON.parse(req.body.mapping) : {};
  } catch {
    throw Object.assign(new Error('Column mapping must be valid JSON.'), { status: 400 });
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('Column mapping must be an object.'), { status: 400 });
  }
  const columns = input.columns && typeof input.columns === 'object' && !Array.isArray(input.columns)
    ? input.columns
    : {};
  if (Object.keys(columns).some((header) => !headers.includes(header)
    || typeof columns[header] !== 'string' || columns[header].length > 100)) {
    throw Object.assign(new Error('Choose a valid mapping for each CSV column.'), { status: 400 });
  }
  const statusMap = input.statusMap && typeof input.statusMap === 'object' && !Array.isArray(input.statusMap)
    ? input.statusMap
    : {};
  return { columns, statusMap };
}

function autoMapping(headers) {
  const targets = new Map([
    ['title', 'title'], ['task title', 'title'],
    ['status', 'status'], ['priority', 'priority'],
    ['date', 'day'], ['due date', 'day'], ['day', 'day'],
    ['time', 'due'], ['due', 'due'],
    ['notes', 'note'], ['note', 'note'], ['summary', 'note'],
    ['owner', 'owner'], ['assignee', 'owner'],
    ['assignee email', 'assigneeEmail'], ['assigneeemail', 'assigneeEmail'],
    ['labels', 'labels'], ['sprint', 'sprint'], ['story points', 'storyPoints'],
    ['storypoints', 'storyPoints'], ['repeat rule', 'repeatRule'], ['repeatrule', 'repeatRule'],
    ['subtasks', 'subtasks'], ['custom fields', 'customFieldValues'],
    ['customfieldvalues', 'customFieldValues'], ['task key', 'externalKey'],
    ['id', 'externalKey'],
  ]);
  return Object.fromEntries(headers.map((header) => {
    const target = targets.get(header.toLocaleLowerCase());
    return target ? [header, target] : [header, ''];
  }));
}

function parseJsonCell(value, label) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${label} must contain valid JSON.`);
  }
}

function csvCell(value) {
  const text = String(value ?? '');
  return text.startsWith('\t') && /^[=+\-@]/.test(text.slice(1).trimStart()) ? text.slice(1) : text;
}

function typedFieldValue(field, value) {
  if (value === '') return null;
  if (field.field_type === 'number') {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  }
  if (field.field_type === 'checkbox') {
    if (['true', 'yes', '1'].includes(String(value).toLowerCase())) return true;
    if (['false', 'no', '0'].includes(String(value).toLowerCase())) return false;
  }
  return value;
}

function categoryTaskStatus(category) {
  return category === 'active' ? 'doing' : category;
}

function validDate(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

async function validateRows(pool, project, rows, mapping) {
  const [statuses, labels, fields, sprints, members] = await Promise.all([
    pool.query('SELECT id,name,category FROM project_statuses WHERE project_id=$1', [project.id]),
    pool.query('SELECT id,name FROM project_labels WHERE project_id=$1', [project.id]),
    pool.query('SELECT id,name,field_type,choices FROM project_custom_fields WHERE project_id=$1 AND workspace_id=$2', [project.id, project.workspace_id]),
    pool.query('SELECT id,name FROM project_sprints WHERE project_id=$1 AND workspace_id=$2', [project.id, project.workspace_id]),
    pool.query(
      `SELECT u.id,u.email,u.display_name
       FROM workspace_members m JOIN users u ON u.id=m.user_id
       WHERE m.workspace_id=$1`,
      [project.workspace_id],
    ),
  ]);
  const statusById = new Map(statuses.rows.map((status) => [status.id, status]));
  const statusByName = new Map(statuses.rows.map((status) => [status.name.toLocaleLowerCase(), status]));
  const labelByName = new Map(labels.rows.map((label) => [label.name.toLocaleLowerCase(), label]));
  const fieldById = new Map(fields.rows.map((field) => [field.id, field]));
  const fieldByName = new Map(fields.rows.map((field) => [field.name.toLocaleLowerCase(), field]));
  const sprintByName = new Map(sprints.rows.map((sprint) => [sprint.name.toLocaleLowerCase(), sprint]));
  const sprintById = new Map(sprints.rows.map((sprint) => [sprint.id, sprint]));
  const memberByEmail = new Map(members.rows.map((member) => [member.email.toLocaleLowerCase(), member]));
  const prepared = [];
  const errors = [];
  let skipped = 0;

  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 2;
    if (Object.values(row).every((value) => !String(value || '').trim())) {
      skipped += 1;
      continue;
    }
    try {
      const source = {};
      for (const [header, target] of Object.entries(mapping.columns)) {
        if (target) source[target] = csvCell(row[header] ?? '');
      }
      const title = String(source.title || '').trim();
      if (!title || title.length > 300) throw new Error('Task title must contain 1-300 characters.');
      const statusValue = String(source.status || '').trim();
      const statusId = mapping.statusMap[statusValue] || statusValue;
      const status = statusById.get(statusId) || statusByName.get(statusValue.toLocaleLowerCase());
      if (!status) throw new Error('Map this status to a status in the project.');
      const priorityValue = String(source.priority || 'med').trim().toLowerCase();
      const priority = priorityValue === 'medium' ? 'med' : priorityValue;
      if (!['urgent', 'high', 'med', 'low', 'none'].includes(priority)) {
        throw new Error('Priority must be Urgent, High, Medium, Low or None.');
      }
      const day = String(source.day || '').trim();
      const due = String(source.due || '').trim();
      if (day && !validDate(day)) throw new Error('Date must use YYYY-MM-DD.');
      if (due && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(due)) throw new Error('Due time must use HH:MM.');
      if (due && !day) throw new Error('A due time requires a due date.');
      const note = String(source.note || '');
      const owner = String(source.owner || '').trim();
      if (note.length > 5000) throw new Error('Notes cannot exceed 5,000 characters.');
      if (owner.length > 80) throw new Error('Owner names cannot exceed 80 characters.');

      let assigneeId = null;
      if (source.assigneeEmail) {
        const member = memberByEmail.get(String(source.assigneeEmail).trim().toLocaleLowerCase());
        if (member) {
          assigneeId = member.id;
        } else if (!owner) {
          throw new Error('The assignee email is not a member of this workspace; map the person to an owner name.');
        }
      }
      const rawLabels = String(source.labels || '').trim();
      const labelNames = rawLabels.startsWith('[')
        ? parseJsonCell(rawLabels, 'Labels')
        : rawLabels.split(';').map((value) => value.trim()).filter(Boolean);
      if (!Array.isArray(labelNames) || labelNames.some((name) => typeof name !== 'string')) {
        throw new Error('Labels must be a JSON array or semicolon-separated names.');
      }
      const taskLabels = labelNames.map((name) => labelByName.get(name.toLocaleLowerCase()));
      if (taskLabels.some((label) => !label)) throw new Error('Labels must match labels already in the project.');

      let sprintId = null;
      if (source.sprint) {
        const sprintValue = String(source.sprint).trim();
        const sprint = sprintById.get(sprintValue) || sprintByName.get(sprintValue.toLocaleLowerCase());
        if (!sprint) throw new Error('Sprint must match a sprint in the project.');
        sprintId = sprint.id;
      }
      let storyPoints = null;
      if (source.storyPoints !== undefined && String(source.storyPoints).trim() !== '') {
        storyPoints = Number(source.storyPoints);
        if (!Number.isFinite(storyPoints) || storyPoints < 0 || storyPoints > 1000
          || Math.round(storyPoints * 10) !== storyPoints * 10) {
          throw new Error('Story points must be from 0 to 1,000 in increments of 0.1.');
        }
      }

      const customValues = {};
      if (source.customFieldValues) {
        const values = parseJsonCell(String(source.customFieldValues), 'Custom fields');
        if (!values || typeof values !== 'object' || Array.isArray(values)) {
          throw new Error('Custom fields must be a JSON object keyed by field ID or name.');
        }
        for (const [key, rawValue] of Object.entries(values)) {
          const field = fieldById.get(key) || fieldByName.get(key.toLocaleLowerCase());
          if (!field) throw new Error(`Unknown custom field: ${key}.`);
          const result = validateCustomFieldValue(field, typedFieldValue(field, rawValue));
          if (result.error) throw new Error(result.error);
          customValues[field.id] = result.value;
        }
      }
      for (const [header, target] of Object.entries(mapping.columns)) {
        if (!target.startsWith('customField:') || !row[header]) continue;
        const field = fieldById.get(target.slice('customField:'.length));
        if (!field) throw new Error('Choose a custom field from this project.');
        const result = validateCustomFieldValue(field, typedFieldValue(field, row[header]));
        if (result.error) throw new Error(result.error);
        customValues[field.id] = result.value;
      }

      const rawSubtasks = source.subtasks ? parseJsonCell(String(source.subtasks), 'Subtasks') : [];
      if (!Array.isArray(rawSubtasks) || rawSubtasks.length > 500) {
        throw new Error('Subtasks must be a JSON array with no more than 500 items.');
      }
      const subtasks = rawSubtasks.map((subtask) => {
        if (!subtask || typeof subtask !== 'object' || Array.isArray(subtask)) {
          throw new Error('Each subtask must be an object.');
        }
        const done = subtask.done === true || subtask.status === 'done';
        const cleanSubtask = clean('subtasks', {
          parent: 'import-parent',
          title: subtask.title,
          done,
          status: done ? 'done' : ['todo', 'doing'].includes(subtask.status) ? subtask.status : 'todo',
          ...(typeof subtask.owner === 'string' ? { owner: subtask.owner.slice(0, 80) } : {}),
        }, true);
        if (cleanSubtask.error) throw new Error(`Invalid subtask: ${cleanSubtask.error}`);
        return cleanSubtask.data;
      });
      const rawTask = {
        title,
        status: categoryTaskStatus(status.category),
        priority,
        ...(day ? { day } : {}),
        ...(due ? { due } : {}),
        note,
        ...(owner ? { owner } : {}),
        ...(assigneeId ? { assigneeId } : {}),
      };
      const validatedTask = clean('tasks', rawTask, true);
      if (validatedTask.error) throw new Error(validatedTask.error);
      prepared.push({
        id: crypto.randomBytes(9).toString('base64url'),
        task: {
          ...validatedTask.data,
          ...(source.repeatRule ? { repeatRule: String(source.repeatRule).slice(0, 200) } : {}),
          ...(source.externalKey ? { externalKey: String(source.externalKey).slice(0, 200) } : {}),
        },
        statusId: status.id,
        labels: taskLabels.map((label) => label.id),
        sprintId,
        storyPoints,
        customValues,
        subtasks,
      });
    } catch (error) {
      errors.push({ row: rowNumber, message: error.message });
    }
  }
  return {
    rows: prepared,
    errors: errors.slice(0, 50),
    created: prepared.length,
    failed: errors.length,
    skipped,
    total: rows.length,
  };
}

function publicRun(row) {
  const total = Number(row.total_rows);
  const processed = Number(row.processed_rows);
  return {
    id: row.id,
    state: row.state,
    sourceName: row.source_name,
    createdBy: row.created_by,
    totalRows: total,
    processedRows: processed,
    progress: row.state === 'completed' || row.state === 'undone'
      ? 100
      : total ? Math.floor(processed / total * 100) : 0,
    createdCount: Number(row.created_count),
    failedCount: Number(row.failed_count),
    skippedCount: Number(row.skipped_count),
    errors: row.errors,
    error: row.error_message,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

async function processRun(pool, runId) {
  if (activeRuns.has(runId)) return;
  activeRuns.add(runId);
  try {
    while (true) {
      const { result } = await write(pool, async (client) => {
        const runResult = await client.query(
          'SELECT * FROM project_import_runs WHERE id=$1 FOR UPDATE',
          [runId],
        );
        if (!runResult.rowCount || ['completed', 'undone', 'failed'].includes(runResult.rows[0].state)) {
          return { done: true };
        }
        const run = runResult.rows[0];
        const rows = run.prepared_rows;
        const offset = Number(run.processed_rows);
        const batch = rows.slice(offset, offset + BATCH_SIZE);
        if (!batch.length) {
          await client.query(
            `UPDATE project_import_runs
             SET state='completed',prepared_rows='[]'::jsonb,completed_at=now(),updated_at=now()
             WHERE id=$1`,
            [runId],
          );
          await recordAuditEvent(client, {
            workspaceId: run.workspace_id,
            actorId: run.created_by,
            actorName: 'Import',
            action: 'import_project_tasks',
            targetType: 'project',
            targetId: run.project_id,
            detail: { importId: run.id, createdCount: run.created_count },
          });
          await emitDomainEvent(client, {
            workspaceId: run.workspace_id,
            eventType: 'project.import.completed',
            aggregateType: 'project',
            aggregateId: run.project_id,
            payload: { importId: run.id, createdCount: run.created_count },
            destination: 'domain',
          });
          return { done: true };
        }
        const projectResult = await client.query(
          `UPDATE projects
           SET next_task_number=next_task_number+$3,updated_at=now()
           WHERE id=$1 AND workspace_id=$2 AND archived_at IS NULL AND deleted_at IS NULL
           RETURNING name,project_key,next_task_number-$3 AS first_number`,
          [run.project_id, run.workspace_id, batch.length],
        );
        if (!projectResult.rowCount) throw new Error('The project is no longer available for import.');
        const project = projectResult.rows[0];
        for (const [index, item] of batch.entries()) {
          const number = Number(project.first_number) + index;
          const data = {
            ...item.task,
            n: number,
            number: `${project.project_key}-${number}`,
            projectId: run.project_id,
            ws: project.name,
            createdAt: Date.now(),
            reporterId: run.created_by,
            reporterName: 'CSV import',
          };
          await client.query(
            `INSERT INTO docs
               (coll,id,data,project_id,project_number,project_status_id,workspace_id,created_by,import_id)
             VALUES ('tasks',$1,$2,$3,$4,$5,$6,$7,$8)`,
            [item.id, JSON.stringify(data), run.project_id, number, item.statusId, run.workspace_id, run.created_by, run.id],
          );
          if (item.sprintId || item.storyPoints !== null) {
            await client.query(
              `INSERT INTO sprint_task_assignments
                 (coll,task_id,workspace_id,project_id,sprint_id,story_points,position)
               VALUES ('tasks',$1,$2,$3,$4,$5,0)
               ON CONFLICT (workspace_id,project_id,task_id)
               DO UPDATE SET sprint_id=EXCLUDED.sprint_id,story_points=EXCLUDED.story_points`,
              [item.id, run.workspace_id, run.project_id, item.sprintId, item.storyPoints],
            );
          }
          if (item.task.assigneeId) {
            await client.query(
              'INSERT INTO task_assignees (task_id,user_id,workspace_id) VALUES ($1,$2,$3)',
              [item.id, item.task.assigneeId, run.workspace_id],
            );
          }
          for (const labelId of item.labels) {
            await client.query(
              'INSERT INTO project_task_labels (project_id,task_id,label_id) VALUES ($1,$2,$3)',
              [run.project_id, item.id, labelId],
            );
          }
          for (const [fieldId, value] of Object.entries(item.customValues)) {
            if (value === null) continue;
            await client.query(
              `INSERT INTO task_custom_field_values
                 (field_id,task_id,workspace_id,project_id,task_project_id,value,updated_by)
               VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
              [fieldId, item.id, run.workspace_id, run.project_id, String(run.project_id), JSON.stringify(value), run.created_by],
            );
          }
          for (const subtask of item.subtasks) {
            const subtaskId = crypto.randomBytes(9).toString('base64url');
            const dataValue = {
              ...subtask,
              parent: item.id,
              projectId: run.project_id,
              createdAt: Date.now(),
              reporterId: run.created_by,
              reporterName: 'CSV import',
            };
            await client.query(
              `INSERT INTO docs (coll,id,data,project_id,workspace_id,created_by,import_id)
               VALUES ('subtasks',$1,$2,$3,$4,$5,$6)`,
              [subtaskId, JSON.stringify(dataValue), run.project_id, run.workspace_id, run.created_by, run.id],
            );
            if (item.sprintId) {
              await client.query(
                `INSERT INTO sprint_task_assignments
                   (coll,task_id,workspace_id,project_id,sprint_id,position)
                 VALUES ('subtasks',$1,$2,$3,$4,0)`,
                [subtaskId, run.workspace_id, run.project_id, item.sprintId],
              );
            }
          }
          await recordTaskHistory(client, {
            taskId: item.id,
            workspaceId: run.workspace_id,
            projectId: run.project_id,
            actorId: run.created_by,
            actorName: 'CSV import',
            action: 'created',
            changes: taskCreationChanges(data),
          });
          await emitDomainEvent(client, {
            workspaceId: run.workspace_id,
            eventType: 'task.created',
            aggregateType: 'task',
            aggregateId: item.id,
            payload: { projectId: run.project_id, number: data.number, source: 'import' },
            destination: 'domain',
          });
        }
        const processed = offset + batch.length;
        const completed = processed >= rows.length;
        await client.query(
          `UPDATE project_import_runs
           SET state=$2,processed_rows=$3,created_count=created_count+$4,
               prepared_rows=CASE WHEN $5 THEN '[]'::jsonb ELSE prepared_rows END,
               completed_at=CASE WHEN $5 THEN now() ELSE NULL END,updated_at=now()
           WHERE id=$1`,
          [runId, completed ? 'completed' : 'running', processed, batch.length, completed],
        );
        if (completed) {
          await recordAuditEvent(client, {
            workspaceId: run.workspace_id,
            actorId: run.created_by,
            actorName: 'Import',
            action: 'import_project_tasks',
            targetType: 'project',
            targetId: run.project_id,
            detail: { importId: run.id, createdCount: Number(run.created_count) + batch.length },
          });
          await emitDomainEvent(client, {
            workspaceId: run.workspace_id,
            eventType: 'project.import.completed',
            aggregateType: 'project',
            aggregateId: run.project_id,
            payload: { importId: run.id, createdCount: Number(run.created_count) + batch.length },
            destination: 'domain',
          });
        }
        return { done: completed };
      });
      if (result.done) return;
    }
  } finally {
    activeRuns.delete(runId);
  }
}

function scheduleRun(pool, runId) {
  setImmediate(() => {
    processRun(pool, runId).catch(async (error) => {
      console.error(error);
      try {
        await pool.query(
          `UPDATE project_import_runs SET state='failed',error_message=$2,updated_at=now()
           WHERE id=$1 AND state IN ('queued','running')`,
          [runId, 'The import stopped unexpectedly. You can undo the tasks already created.'],
        );
      } catch (updateError) {
        console.error(updateError);
      }
    });
  });
}

module.exports = function registerImportRoutes(app, { pool, requireUser, requireWorkspaceRole }) {
  const loadProject = async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT p.*,w.deleted_at AS workspace_deleted_at
         FROM projects p JOIN workspaces w ON w.id=p.workspace_id
         WHERE p.id=$1 AND p.workspace_id=$2 AND p.deleted_at IS NULL`,
        [req.params.projectId, req.params.workspaceId],
      );
      if (!result.rowCount || result.rows[0].workspace_deleted_at) {
        return res.status(404).json({ error: 'That project was not found.' });
      }
      req.project = result.rows[0];
      next();
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load the project.' });
    }
  };
  const loadWritableProject = async (req, res, next) => {
    await loadProject(req, res, () => {
      if (req.project.archived_at) return res.status(409).json({ error: 'This project is archived and read-only.' });
      next();
    });
  };

  app.get(
    `${PROJECT_PATH}/imports`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      const result = await pool.query(
        `SELECT id,state,source_name,created_by,total_rows,processed_rows,created_count,failed_count,
                skipped_count,errors,error_message,created_at,completed_at
         FROM project_import_runs WHERE workspace_id=$1 AND project_id=$2
         ORDER BY created_at DESC LIMIT 20`,
        [req.project.workspace_id, req.project.id],
      );
      for (const run of result.rows) {
        if (run.state === 'queued' || run.state === 'running') scheduleRun(pool, run.id);
      }
      res.json({ imports: result.rows.map(publicRun) });
    },
  );

  for (const action of ['preview', 'dry-run']) {
    app.post(
      `${PROJECT_PATH}/imports/${action}`,
      requireUser,
      requireWorkspaceRole(...WRITE_ROLES),
      loadWritableProject,
      receiveCsv,
      async (req, res) => {
        try {
          const parsed = parseUpload(req);
          const mapping = readMapping(req, parsed.headers);
          if (action === 'preview') {
            const effectiveColumns = Object.keys(mapping.columns).length ? mapping.columns : autoMapping(parsed.headers);
            const values = {};
            for (const header of parsed.headers) {
              const distinct = new Set();
              for (const row of parsed.rows) {
                if (row[header] !== '') distinct.add(row[header]);
                if (distinct.size === 100) break;
              }
              values[header] = [...distinct];
            }
            return res.json({
              headers: parsed.headers,
              rows: parsed.rows.slice(0, 10),
              rowCount: parsed.rows.length,
              values,
              mapping: { ...mapping, columns: effectiveColumns },
            });
          }
          const result = await validateRows(pool, req.project, parsed.rows, mapping);
          return res.json({
            ...result,
            rowCount: parsed.rows.length,
            statusOptions: (await pool.query(
              'SELECT id,name,category FROM project_statuses WHERE project_id=$1 ORDER BY position,id',
              [req.project.id],
            )).rows,
          });
        } catch (error) {
          if (error.status) return res.status(error.status).json({ error: error.message });
          console.error(error);
          return res.status(400).json({ error: error.message || 'Could not read the CSV file.' });
        }
      },
    );
  }

  app.post(
    `${PROJECT_PATH}/imports`,
    requireUser,
    requireWorkspaceRole(...WRITE_ROLES),
    loadWritableProject,
    receiveCsv,
    async (req, res) => {
      try {
        const parsed = parseUpload(req);
        const mapping = readMapping(req, parsed.headers);
        const validation = await validateRows(pool, req.project, parsed.rows, mapping);
        if (!validation.created) return res.status(400).json({ error: 'The dry run found no valid tasks to import.' });
        const id = crypto.randomUUID();
        const inserted = await pool.query(
          `INSERT INTO project_import_runs
             (id,workspace_id,project_id,created_by,source_name,state,mapping,prepared_rows,errors,
              total_rows,failed_count,skipped_count)
           VALUES ($1,$2,$3,$4,$5,'queued',$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11)
           RETURNING id,state,source_name,created_by,total_rows,processed_rows,created_count,failed_count,
                     skipped_count,errors,error_message,created_at,completed_at`,
          [
            id, req.project.workspace_id, req.project.id, req.user.id, path.basename(req.file.originalname),
            JSON.stringify(mapping), JSON.stringify(validation.rows), JSON.stringify(validation.errors),
            parsed.rows.length, validation.failed, validation.skipped,
          ],
        );
        scheduleRun(pool, id);
        return res.status(202).json({ import: publicRun(inserted.rows[0]) });
      } catch (error) {
        if (error.status) return res.status(error.status).json({ error: error.message });
        console.error(error);
        return res.status(400).json({ error: error.message || 'Could not start the import.' });
      }
    },
  );

  app.get(
    `${PROJECT_PATH}/imports/:importId`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      const result = await pool.query(
        `SELECT id,state,source_name,created_by,total_rows,processed_rows,created_count,failed_count,
                skipped_count,errors,error_message,created_at,completed_at
         FROM project_import_runs WHERE id=$1 AND workspace_id=$2 AND project_id=$3`,
        [req.params.importId, req.project.workspace_id, req.project.id],
      );
      if (!result.rowCount) return res.status(404).json({ error: 'That import was not found.' });
      const run = result.rows[0];
      if (run.state === 'queued' || run.state === 'running') scheduleRun(pool, run.id);
      return res.json({ import: publicRun(run) });
    },
  );

  app.post(
    `${PROJECT_PATH}/imports/:importId/undo`,
    requireUser,
    requireWorkspaceRole(...WRITE_ROLES),
    loadWritableProject,
    async (req, res) => {
      const runResult = await pool.query(
        `SELECT * FROM project_import_runs
         WHERE id=$1 AND workspace_id=$2 AND project_id=$3`,
        [req.params.importId, req.project.workspace_id, req.project.id],
      );
      if (!runResult.rowCount) return res.status(404).json({ error: 'That import was not found.' });
      const run = runResult.rows[0];
      if (run.created_by !== req.user.id && !['admin', 'owner'].includes(req.workspaceRole)) {
        return res.status(403).json({ error: 'Only the importer or a workspace Admin can undo this import.' });
      }
      if (!['completed', 'failed'].includes(run.state)) {
        return res.status(409).json({ error: 'Only completed or failed imports can be undone.' });
      }
      if (Date.now() - new Date(run.created_at).getTime() > 7 * 24 * 60 * 60 * 1000) {
        return res.status(410).json({ error: 'Imports can only be undone within 7 days.' });
      }
      const edited = await pool.query(
        `SELECT id,data->>'number' AS number,data->>'title' AS title
         FROM docs WHERE import_id=$1 AND updated_at>created_at
         ORDER BY project_number NULLS LAST,id LIMIT 50`,
        [run.id],
      );
      if (edited.rowCount && req.body?.confirmEdited !== true) {
        return res.status(409).json({
          error: 'Some imported tasks changed after import. Review them before confirming undo.',
          editedTasks: edited.rows,
        });
      }
      try {
        const { result } = await write(pool, async (client) => {
          const ids = await client.query('SELECT id FROM docs WHERE import_id=$1', [run.id]);
          const taskIds = ids.rows.map((row) => row.id);
          if (taskIds.length) {
            await client.query('DELETE FROM task_custom_field_values WHERE task_id=ANY($1::text[])', [taskIds]);
            await client.query('DELETE FROM project_task_labels WHERE task_id=ANY($1::text[])', [taskIds]);
            await client.query('DELETE FROM task_assignees WHERE task_id=ANY($1::text[])', [taskIds]);
            await client.query('DELETE FROM sprint_task_assignments WHERE task_id=ANY($1::text[])', [taskIds]);
            await client.query('DELETE FROM task_attachments WHERE task_id=ANY($1::text[])', [taskIds]);
            await client.query('DELETE FROM docs WHERE import_id=$1', [run.id]);
          }
          await client.query(
            `UPDATE project_import_runs SET state='undone',prepared_rows='[]'::jsonb,updated_at=now()
             WHERE id=$1`,
            [run.id],
          );
          await recordAuditEvent(client, {
            workspaceId: run.workspace_id,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'undo_project_import',
            targetType: 'project',
            targetId: req.project.id,
            detail: { importId: run.id, deletedCount: taskIds.length, confirmedEdited: Boolean(edited.rowCount) },
          });
          await emitDomainEvent(client, {
            workspaceId: run.workspace_id,
            eventType: 'project.import.undone',
            aggregateType: 'project',
            aggregateId: req.project.id,
            payload: { importId: run.id, deletedCount: taskIds.length },
            destination: 'domain',
          });
          return { deletedCount: taskIds.length };
        });
        return res.json({ ok: true, deletedCount: result.deletedCount });
      } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Could not undo the project import.' });
      }
    },
  );
};
