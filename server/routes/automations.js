'use strict';

const { write } = require('../db/write');
const { recordAuditEvent } = require('../services/foundation');
const { matchesConditions, normalizedAction } = require('../services/automations');

const PROJECT_PATH = '/api/workspaces/:workspaceId/projects/:projectId/automation-rules';
const ALL_ROLES = ['viewer', 'member', 'admin', 'owner'];
const ADMIN_ROLES = ['admin', 'owner'];
const TRIGGERS = new Set(['task.created', 'task.updated', 'comment.created']);
const FIELDS = new Set(['title', 'status', 'priority', 'due', 'assigneeId', 'event.field']);
const OPERATORS = new Set(['equals', 'not_equals', 'contains', 'empty', 'not_empty']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateDefinition(input) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 120) throw Object.assign(new Error('Rule names must contain 1-120 characters.'), { status: 400 });
  if (!TRIGGERS.has(input.triggerEvent)) throw Object.assign(new Error('Choose a supported task or comment trigger.'), { status: 400 });
  if (!Array.isArray(input.conditions) || input.conditions.length > 10) {
    throw Object.assign(new Error('Add no more than 10 rule conditions.'), { status: 400 });
  }
  const conditions = input.conditions.map((condition) => {
    if (!condition || !FIELDS.has(condition.field) || !OPERATORS.has(condition.operator)) {
      throw Object.assign(new Error('A rule condition is invalid.'), { status: 400 });
    }
    if (!['empty', 'not_empty'].includes(condition.operator)
      && (typeof condition.value !== 'string' || condition.value.length > 200)) {
      throw Object.assign(new Error('Condition values must be 200 characters or fewer.'), { status: 400 });
    }
    return {
      field: condition.field,
      operator: condition.operator,
      ...(condition.value === undefined ? {} : { value: condition.value }),
    };
  });
  let action;
  try {
    action = normalizedAction(input.action);
  } catch (error) {
    throw Object.assign(error, { status: 400 });
  }
  return { name, triggerEvent: input.triggerEvent, conditions, action: input.action };
}

function sendError(res, error, fallback) {
  if (error.status) return res.status(error.status).json({ error: error.message });
  console.error(error);
  return res.status(500).json({ error: fallback });
}

module.exports = function registerAutomationRoutes(app, { pool, requireUser, requireWorkspaceRole }) {
  const loadProject = async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id,workspace_id,name,archived_at FROM projects
         WHERE id=$1 AND workspace_id=$2 AND deleted_at IS NULL`,
        [req.params.projectId, req.params.workspaceId],
      );
      if (!rows.length) return res.status(404).json({ error: 'That project was not found.' });
      req.automationProject = rows[0];
      next();
    } catch (error) {
      return sendError(res, error, 'Could not load the project.');
    }
  };

  app.get(
    PROJECT_PATH,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      try {
        const { rows } = await pool.query(
          `SELECT rule.id,rule.name,rule.trigger_event,rule.conditions,rule.action,rule.enabled,rule.created_at,rule.updated_at,
             COALESCE((
               SELECT json_agg(json_build_object(
                 'id',run.id,'taskId',run.task_id,'triggerEvent',run.trigger_event,'status',run.status,
                 'reason',run.reason,'actionsTaken',run.actions_taken,'createdAt',run.created_at,'completedAt',run.completed_at
               ) ORDER BY run.created_at DESC)
               FROM (
                 SELECT * FROM automation_runs WHERE rule_id=rule.id ORDER BY created_at DESC LIMIT 10
               ) run
             ),'[]'::json) AS runs
           FROM automation_rules rule
           WHERE rule.workspace_id=$1 AND rule.project_id=$2
           ORDER BY rule.created_at DESC,rule.id`,
          [req.params.workspaceId, req.params.projectId],
        );
        res.json({ rules: rows });
      } catch (error) {
        sendError(res, error, 'Could not load automation rules.');
      }
    },
  );

  app.post(
    `${PROJECT_PATH}/test`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      try {
        const definition = validateDefinition(req.body || {});
        const { rows } = await pool.query(
          `SELECT id,data FROM docs
           WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND project_id=$3 AND deleted_at IS NULL`,
          [req.body.taskId, req.params.workspaceId, req.params.projectId],
        );
        if (!rows.length) return res.status(404).json({ error: 'That task was not found.' });
        const event = { type: definition.triggerEvent, payload: { field: 'status' } };
        const matched = matchesConditions(definition.conditions, rows[0].data, event);
        const wouldDo = matched ? normalizedAction(definition.action) : null;
        res.json({ matched, wouldDo });
      } catch (error) {
        sendError(res, error, 'Could not test this automation rule.');
      }
    },
  );

  app.post(
    PROJECT_PATH,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      try {
        if (req.automationProject.archived_at) {
          return res.status(409).json({ error: 'Archived projects cannot add automation rules.' });
        }
        const definition = validateDefinition(req.body || {});
        const { result } = await write(pool, async (client) => {
          const count = await client.query(
            'SELECT count(*)::int AS count FROM automation_rules WHERE project_id=$1',
            [req.params.projectId],
          );
          if (count.rows[0].count >= 50) return null;
          const inserted = await client.query(
            `INSERT INTO automation_rules
               (workspace_id,project_id,created_by,name,trigger_event,conditions,action)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)
             RETURNING id,name,trigger_event,conditions,action,enabled,created_at,updated_at`,
            [
              req.params.workspaceId, req.params.projectId, req.user.id, definition.name,
              definition.triggerEvent, JSON.stringify(definition.conditions), JSON.stringify(definition.action),
            ],
          );
          await recordAuditEvent(client, {
            workspaceId: req.params.workspaceId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_automation_rule',
            targetType: 'automation_rule',
            targetId: inserted.rows[0].id,
            detail: { projectId: req.params.projectId, name: definition.name },
          });
          return inserted.rows[0];
        });
        if (!result) return res.status(409).json({ error: 'A project can have at most 50 automation rules.' });
        res.status(201).json({ rule: result });
      } catch (error) {
        sendError(res, error, 'Could not create the automation rule.');
      }
    },
  );

  app.patch(
    `${PROJECT_PATH}/:ruleId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      try {
        const current = await pool.query(
          `SELECT id,name,trigger_event,conditions,action,enabled
           FROM automation_rules WHERE id=$1 AND workspace_id=$2 AND project_id=$3`,
          [req.params.ruleId, req.params.workspaceId, req.params.projectId],
        );
        if (!current.rowCount) return res.status(404).json({ error: 'That automation rule was not found.' });
        const enabled = req.body?.enabled === undefined ? current.rows[0].enabled : req.body.enabled;
        if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'Rule enabled must be true or false.' });
        const definitionChanged = ['name', 'triggerEvent', 'conditions', 'action']
          .some((key) => Object.hasOwn(req.body || {}, key));
        if (!definitionChanged) {
          const updated = await pool.query(
            `UPDATE automation_rules SET enabled=$4,updated_at=now()
             WHERE id=$1 AND workspace_id=$2 AND project_id=$3
             RETURNING id,name,trigger_event,conditions,action,enabled,created_at,updated_at`,
            [req.params.ruleId, req.params.workspaceId, req.params.projectId, enabled],
          );
          return res.json({ rule: updated.rows[0] });
        }
        const definition = validateDefinition({
          name: req.body?.name ?? current.rows[0].name,
          triggerEvent: req.body?.triggerEvent ?? current.rows[0].trigger_event,
          conditions: req.body?.conditions ?? current.rows[0].conditions,
          action: req.body?.action ?? current.rows[0].action,
        });
        const updated = await pool.query(
          `UPDATE automation_rules SET name=$4,trigger_event=$5,conditions=$6::jsonb,action=$7::jsonb,
             enabled=$8,updated_at=now()
           WHERE id=$1 AND workspace_id=$2 AND project_id=$3
           RETURNING id,name,trigger_event,conditions,action,enabled,created_at,updated_at`,
          [
            req.params.ruleId, req.params.workspaceId, req.params.projectId, definition.name,
            definition.triggerEvent, JSON.stringify(definition.conditions), JSON.stringify(definition.action), enabled,
          ],
        );
        res.json({ rule: updated.rows[0] });
      } catch (error) {
        sendError(res, error, 'Could not update the automation rule.');
      }
    },
  );

  app.get(
    `${PROJECT_PATH}/:ruleId/runs`,
    requireUser,
    requireWorkspaceRole(...ALL_ROLES),
    loadProject,
    async (req, res) => {
      if (!UUID_PATTERN.test(req.params.ruleId)) return res.status(404).json({ error: 'That automation rule was not found.' });
      try {
        const runs = await pool.query(
          `SELECT run.id,run.task_id,run.trigger_event,run.status,run.matched_conditions,run.actions_taken,
                  run.reason,run.chain_depth,run.created_at,run.completed_at
           FROM automation_runs run
           JOIN automation_rules rule ON rule.id=run.rule_id
           WHERE rule.id=$1 AND rule.workspace_id=$2 AND rule.project_id=$3
           ORDER BY run.created_at DESC LIMIT 100`,
          [req.params.ruleId, req.params.workspaceId, req.params.projectId],
        );
        if (!runs.rowCount && !(await pool.query(
          'SELECT 1 FROM automation_rules WHERE id=$1 AND workspace_id=$2 AND project_id=$3',
          [req.params.ruleId, req.params.workspaceId, req.params.projectId],
        )).rowCount) {
          return res.status(404).json({ error: 'That automation rule was not found.' });
        }
        res.json({ runs: runs.rows });
      } catch (error) {
        sendError(res, error, 'Could not load automation history.');
      }
    },
  );

  app.delete(
    `${PROJECT_PATH}/:ruleId`,
    requireUser,
    requireWorkspaceRole(...ADMIN_ROLES),
    loadProject,
    async (req, res) => {
      if (!UUID_PATTERN.test(req.params.ruleId)) return res.status(404).json({ error: 'That automation rule was not found.' });
      try {
        const removed = await pool.query(
          'DELETE FROM automation_rules WHERE id=$1 AND workspace_id=$2 AND project_id=$3 RETURNING id',
          [req.params.ruleId, req.params.workspaceId, req.params.projectId],
        );
        if (!removed.rowCount) return res.status(404).json({ error: 'That automation rule was not found.' });
        res.json({ id: removed.rows[0].id });
      } catch (error) {
        sendError(res, error, 'Could not delete the automation rule.');
      }
    },
  );
};
