'use strict';

const { write } = require('../db/write');
const { recordAuditEvent } = require('../services/foundation');

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CSV_COLUMNS = [
  ['actor_name', 'Actor'],
  ['action', 'Action'],
  ['target_type', 'Target type'],
  ['target_id', 'Target ID'],
  ['created_at', 'Time'],
  ['ip_address', 'Address'],
  ['result', 'Result'],
  ['detail', 'Details'],
];

function validDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function getFilters(query) {
  const filters = {
    actor: typeof query.actor === 'string' ? query.actor.trim().slice(0, 120) : '',
    action: typeof query.action === 'string' ? query.action.trim().slice(0, 100) : '',
    target: typeof query.target === 'string' ? query.target.trim().slice(0, 120) : '',
    from: typeof query.from === 'string' ? query.from : '',
    to: typeof query.to === 'string' ? query.to : '',
  };
  if ((filters.from && !validDate(filters.from))
    || (filters.to && !validDate(filters.to))
    || (filters.from && filters.to && filters.from > filters.to)) return null;
  return filters;
}

function whereFor(workspaceId, filters) {
  const values = [workspaceId];
  const clauses = ['workspace_id=$1'];
  const add = (sql, ...parameters) => {
    let index = 0;
    clauses.push(sql.replaceAll('?', () => {
      values.push(parameters[index]);
      index += 1;
      return `$${values.length}`;
    }));
  };
  if (filters.actor) add("(actor_name ILIKE ? OR actor_id::text ILIKE ?)", `%${filters.actor}%`, `%${filters.actor}%`);
  if (filters.action) add('action ILIKE ?', `%${filters.action}%`);
  if (filters.target) {
    add('(target_type ILIKE ? OR target_id ILIKE ?)', `%${filters.target}%`, `%${filters.target}%`);
  }
  if (filters.from) add('created_at >= ?::date', filters.from);
  if (filters.to) add("created_at < (?::date + interval '1 day')", filters.to);
  return { clauses, values };
}

function csvCell(value) {
  let text = value === null || value === undefined
    ? ''
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `\t${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

module.exports = function registerAuditRoutes(app, { pool, requireUser, requireWorkspaceRole }) {
  async function loadEntries(workspaceId, filters, limit = null, offset = 0) {
    const { clauses, values } = whereFor(workspaceId, filters);
    const limitClause = limit
      ? ` LIMIT $${values.push(limit + 1)} OFFSET $${values.push(offset)}`
      : '';
    const { rows } = await pool.query(
      `SELECT id,actor_id,actor_name,action,target_type,target_id,detail,
              ip_address::text AS ip_address,result,created_at
       FROM audit_log
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at DESC,id DESC${limitClause}`,
      values,
    );
    return {
      entries: limit ? rows.slice(0, limit) : rows,
      nextOffset: limit && rows.length > limit ? offset + limit : null,
    };
  }

  app.get('/api/workspaces/:workspaceId/audit-log', requireUser, requireWorkspaceRole('admin', 'owner'), async (req, res) => {
    const filters = getFilters(req.query);
    if (!filters) return res.status(400).json({ error: 'Use valid audit date filters.' });
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
      return res.status(400).json({ error: 'Use a valid audit log offset.' });
    }
    try {
      const { entries, nextOffset } = await loadEntries(req.params.workspaceId, filters, 200, offset);
      return res.json({ entries, nextOffset, retentionMonthsMinimum: 12 });
    } catch (error) {
      console.error('Audit log could not be loaded:', error);
      return res.status(500).json({ error: 'The audit log could not be loaded.' });
    }
  });

  app.get('/api/workspaces/:workspaceId/audit-log/export.csv', requireUser, requireWorkspaceRole('admin', 'owner'), async (req, res) => {
    const filters = getFilters(req.query);
    if (!filters) return res.status(400).json({ error: 'Use valid audit date filters.' });
    try {
      const { entries } = await loadEntries(req.params.workspaceId, filters);
      const csv = [
        CSV_COLUMNS.map(([, title]) => csvCell(title)).join(','),
        ...entries.map((entry) => CSV_COLUMNS.map(([key]) => csvCell(entry[key])).join(',')),
      ].join('\r\n');
      await write(pool, (client) => recordAuditEvent(client, {
        workspaceId: req.params.workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'export_audit_log',
        targetType: 'audit_log',
        detail: filters,
      }));
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', 'attachment; filename="cortex-audit-log.csv"');
      return res.send(`\uFEFF${csv}`);
    } catch (error) {
      console.error('Audit log export failed:', error);
      return res.status(500).json({ error: 'The audit log export could not be completed.' });
    }
  });

  app.post('/api/workspaces/:workspaceId/projects/:projectId/exports', requireUser, requireWorkspaceRole('member', 'admin', 'owner'), async (req, res) => {
    const format = req.body?.format;
    if (!['csv', 'xlsx'].includes(format)) return res.status(400).json({ error: 'Choose CSV or Excel export.' });
    try {
      const project = await pool.query(
        'SELECT id FROM projects WHERE id=$1 AND workspace_id=$2 AND deleted_at IS NULL',
        [req.params.projectId, req.params.workspaceId],
      );
      if (!project.rowCount) return res.status(404).json({ error: 'That project was not found.' });
      await write(pool, (client) => recordAuditEvent(client, {
        workspaceId: req.params.workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'export_project_tasks',
        targetType: 'project',
        targetId: req.params.projectId,
        detail: { format },
      }));
      return res.status(201).json({ ok: true });
    } catch (error) {
      console.error('Project export audit failed:', error);
      return res.status(500).json({ error: 'The project export could not be audited.' });
    }
  });
};
