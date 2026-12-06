'use strict';
const { write } = require('../db/write');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');

const DEFAULT_STATUSES = [
  { name: 'To do', category: 'todo', colour: '#64748B', position: 0 },
  { name: 'In progress', category: 'active', colour: '#3B82F6', position: 1 },
  { name: 'Done', category: 'done', colour: '#22C55E', position: 2 },
];

module.exports = function registerProjectRoutes(app, { pool, requireUser, requireWorkspaceRole }) {
  app.get(
    '/api/workspaces/:workspaceId/projects',
    requireUser,
    requireWorkspaceRole('viewer', 'member', 'admin', 'owner'),
    async (req, res) => {
      const workspace = await pool.query(
        'SELECT 1 FROM workspaces WHERE id=$1 AND deleted_at IS NULL',
        [req.params.workspaceId],
      );
      if (!workspace.rowCount) return res.status(404).json({ error: 'That workspace was not found.' });
      const { rows } = await pool.query(
        `SELECT p.id,p.name,p.project_key,p.colour,p.description,p.lead_id,p.archived_at,p.is_legacy_default,
                COALESCE(
                  json_agg(
                    json_build_object(
                      'id',s.id,'name',s.name,'category',s.category,'colour',s.colour,'position',s.position
                    ) ORDER BY s.position
                  ) FILTER (WHERE s.id IS NOT NULL),
                  '[]'::json
                ) AS statuses
         FROM projects p
         LEFT JOIN project_statuses s ON s.project_id=p.id
         WHERE p.workspace_id=$1 AND p.deleted_at IS NULL
           AND (cardinality($2::uuid[])=0 OR p.id=ANY($2::uuid[]))
         GROUP BY p.id
         ORDER BY p.created_at,p.id`,
        [req.params.workspaceId, req.apiTokenRecord?.project_ids || []],
      );
      res.json({
        projects: rows.map((row) => ({
          id: row.id,
          name: row.name,
          key: row.project_key,
          colour: row.colour,
          description: row.description,
          leadId: row.lead_id,
          archivedAt: row.archived_at,
          isLegacyDefault: row.is_legacy_default,
          statuses: row.statuses,
        })),
      });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/projects',
    requireUser,
    requireWorkspaceRole('member', 'admin', 'owner'),
    async (req, res) => {
      const workspace = await pool.query(
        'SELECT 1 FROM workspaces WHERE id=$1 AND deleted_at IS NULL',
        [req.params.workspaceId],
      );
      if (!workspace.rowCount) return res.status(404).json({ error: 'That workspace was not found.' });
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const key = typeof req.body?.key === 'string' ? req.body.key.trim().toUpperCase() : '';
      const colour = typeof req.body?.colour === 'string' ? req.body.colour.trim() : '';
      const description = typeof req.body?.description === 'string' ? req.body.description : '';
      const rawLeadId = req.body?.leadId;
      if (req.body?.description !== undefined && typeof req.body.description !== 'string') {
        return res.status(400).json({ error: 'Enter a text project description.' });
      }
      if (rawLeadId !== undefined && rawLeadId !== null && typeof rawLeadId !== 'string') {
        return res.status(400).json({ error: 'Choose a valid workspace member as project lead.' });
      }
      const leadId = typeof rawLeadId === 'string' ? rawLeadId.trim() : null;

      if (!name || name.length > 80) {
        return res.status(400).json({ error: 'Enter a project name of 1-80 characters.' });
      }
      if (!/^[A-Z][A-Z0-9]{1,7}$/.test(key)) {
        return res.status(400).json({ error: 'Enter a project key of 2-8 characters beginning with a letter.' });
      }
      if (!/^#[0-9A-Fa-f]{6}$/.test(colour)) {
        return res.status(400).json({ error: 'Choose a project colour in #RRGGBB format.' });
      }
      if (leadId) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId)) {
          return res.status(400).json({ error: 'Choose a valid workspace member as project lead.' });
        }
        const lead = await pool.query(
          'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
          [req.params.workspaceId, leadId],
        );
        if (!lead.rowCount) return res.status(400).json({ error: 'The project lead must be a workspace member.' });
      }

      try {
        const { result } = await write(pool, async (client) => {
          const created = await client.query(
            `INSERT INTO projects (workspace_id,name,project_key,colour,description,lead_id,created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             RETURNING id,name,project_key,colour,description,lead_id,archived_at`,
            [req.params.workspaceId, name, key, colour, description, leadId, req.user.id],
          );
          const project = created.rows[0];
          const statusRows = [];
          for (const status of DEFAULT_STATUSES) {
            const inserted = await client.query(
              `INSERT INTO project_statuses (project_id,name,category,colour,position)
               VALUES ($1,$2,$3,$4,$5)
               RETURNING id,name,category,colour,position`,
              [project.id, status.name, status.category, status.colour, status.position],
            );
            statusRows.push(inserted.rows[0]);
          }
          await recordAuditEvent(client, {
            workspaceId: req.params.workspaceId,
            actorId: req.user.id,
            actorName: req.user.displayName,
            action: 'create_project',
            targetType: 'project',
            targetId: project.id,
            detail: { name, key },
          });
          await emitDomainEvent(client, {
            workspaceId: req.params.workspaceId,
            eventType: 'project.created',
            aggregateType: 'project',
            aggregateId: project.id,
            payload: { name, key },
            destination: 'domain',
          });
          return { ...project, statuses: statusRows };
        });
        res.status(201).json({
          project: {
            id: result.id,
            name: result.name,
            key: result.project_key,
            colour: result.colour,
            description: result.description,
            leadId: result.lead_id,
            archivedAt: result.archived_at,
            statuses: result.statuses,
          },
        });
      } catch (error) {
        if (error.code === '23505' && error.constraint === 'project_workspace_key_unique') {
          return res.status(409).json({ error: 'That project key is already in use in this workspace.' });
        }
        console.error(error);
        res.status(500).json({ error: 'Could not create the project.' });
      }
    },
  );
};
