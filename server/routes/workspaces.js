'use strict';
const crypto = require('crypto');
const { write } = require('../db/write');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');
const { hashSecret } = require('../services/security');
const { ensureWorkspaceDefaults } = require('../services/workspace-defaults');

function isValidTimezone(timezone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

async function unassignWorkspaceMember(client, workspaceId, userId) {
  await client.query(
    `UPDATE docs
     SET data=(data-'assigneeId') || jsonb_build_object('owner','')
     WHERE workspace_id=$1 AND coll IN ('tasks','subtasks')
       AND data->>'assigneeId'=$2`,
    [workspaceId, userId],
  );
  await client.query(
    'DELETE FROM task_assignees WHERE workspace_id=$1 AND user_id=$2',
    [workspaceId, userId],
  );
}

module.exports=function registerWorkspaceRoutes(app,{pool,requireUser,requireWorkspaceRole,workspaceMembership,emailService}){
  app.get('/api/workspaces', requireUser, async (req, res) => {
    const { rows } = await pool.query(`
      SELECT w.id,w.name,w.timezone,wm.role
      FROM workspaces w
      JOIN workspace_members wm ON wm.workspace_id=w.id
      WHERE wm.user_id=$1 AND w.deleted_at IS NULL
        AND ($2::uuid IS NULL OR w.id=$2)
      ORDER BY w.created_at,w.id
    `, [req.user.id, req.apiTokenRecord?.workspace_id || null]);
    const { rows: deletedRows } = await pool.query(`
      SELECT w.id,w.name,w.timezone,w.purge_at,wm.role
      FROM workspaces w
      JOIN workspace_members wm ON wm.workspace_id=w.id
      WHERE wm.user_id=$1 AND wm.role='owner'
        AND w.deleted_at IS NOT NULL AND w.purge_at>now()
        AND ($2::uuid IS NULL OR w.id=$2)
      ORDER BY w.purge_at,w.id
    `, [req.user.id, req.apiTokenRecord?.workspace_id || null]);
    res.json({
      workspaces: rows.map((row) => ({
        id: row.id,
        name: row.name,
        timezone: row.timezone,
        role: row.role,
      })),
      deletedWorkspaces: deletedRows.map((row) => ({
        id: row.id,
        name: row.name,
        timezone: row.timezone,
        role: row.role,
        restoreBefore: row.purge_at,
      })),
    });
  });

  app.post('/api/workspaces', requireUser, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 80) return res.status(400).json({ error: 'Enter a workspace name of 1-80 characters.' });
    const memberships = await pool.query(
      `SELECT role FROM workspace_members wm
       JOIN workspaces w ON w.id=wm.workspace_id
       WHERE wm.user_id=$1 AND w.deleted_at IS NULL`,
      [req.user.id],
    );
    if (!memberships.rows.some((row) => row.role === 'admin' || row.role === 'owner')) {
      return res.status(403).json({ error: 'Only an Admin or Owner can create a workspace.' });
    }
    const timezone = typeof req.body?.timezone === 'string' && req.body.timezone === 'Africa/Lagos'
      ? 'Africa/Lagos'
      : 'Africa/Lagos';
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const created = await client.query(
        'INSERT INTO workspaces (name,timezone) VALUES ($1,$2) RETURNING id,name,timezone',
        [name, timezone],
      );
      await client.query(
        'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
        [created.rows[0].id, req.user.id, 'owner'],
      );
      await ensureWorkspaceDefaults(client, created.rows[0].id);
      const workspace = created.rows[0];
      await recordAuditEvent(client, {
        workspaceId: workspace.id,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'create_workspace',
        targetType: 'workspace',
        targetId: workspace.id,
      });
      await emitDomainEvent(client, {
        workspaceId: workspace.id,
        eventType: 'workspace.created',
        aggregateType: 'workspace',
        aggregateId: workspace.id,
        payload: { name: workspace.name },
        destination: 'domain',
      });
      await client.query('COMMIT');
      res.status(201).json({
        workspace: { id: workspace.id, name: workspace.name, timezone: workspace.timezone, role: 'owner' },
      });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(error);
      res.status(500).json({ error: 'Could not create the workspace.' });
    } finally {
      client.release();
    }
  });

  app.get('/api/workspaces/:workspaceId/members', requireUser, requireWorkspaceRole('viewer','member','admin','owner'), async (req, res) => {
    const { rows } = await pool.query(`
      SELECT u.id,u.email,u.display_name,wm.role
      FROM workspace_members wm
      JOIN users u ON u.id=wm.user_id
      WHERE wm.workspace_id=$1
      ORDER BY u.display_name,u.email
    `, [req.params.workspaceId]);
    res.json({ members: rows.map((row) => ({
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
    })) });
  });

  app.get('/api/workspaces/:workspaceId/invitations', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id,email,role,expires_at,created_at
       FROM invitations
       WHERE workspace_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()
       ORDER BY created_at DESC`,
      [req.params.workspaceId],
    );
    res.json({ invitations: rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    })) });
  });

  app.post('/api/workspaces/:workspaceId/invitations', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = req.body?.role;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!['admin','member','viewer'].includes(role)) {
      return res.status(400).json({ error: 'Choose a valid invitation role.' });
    }
    if (role === 'admin' && req.workspaceRole !== 'owner') {
      return res.status(403).json({ error: 'Only an Owner can invite an Admin.' });
    }
    const workspaceId = req.params.workspaceId;
    const client = await pool.connect();
    const token = crypto.randomBytes(32).toString('base64url');
    let invitation;
    try {
      await client.query('BEGIN');
      const workspace = await client.query(
        'SELECT id,name FROM workspaces WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',
        [workspaceId],
      );
      if (!workspace.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'That workspace was not found.' });
      }
      const existingMember = await client.query(
        `SELECT 1 FROM workspace_members wm
         JOIN users u ON u.id=wm.user_id
         WHERE wm.workspace_id=$1 AND lower(u.email)=$2`,
        [workspaceId, email],
      );
      if (existingMember.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'That person is already a workspace member.' });
      }
      await client.query(
        `UPDATE invitations SET revoked_at=now()
         WHERE workspace_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [workspaceId, email],
      );
      const inserted = await client.query(
        `INSERT INTO invitations (workspace_id,email,role,token_hash,expires_at,created_by)
         VALUES ($1,$2,$3,$4,now()+interval '14 days',$5)
         RETURNING id,email,role,expires_at`,
        [workspaceId, email, role, hashSecret(token), req.user.id],
      );
      invitation = inserted.rows[0];
      await recordAuditEvent(client, {
        workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'invite_member',
        targetType: 'invitation',
        targetId: invitation.id,
        detail: { email, role },
      });
      await emitDomainEvent(client, {
        workspaceId,
        eventType: 'workspace.invitation_created',
        aggregateType: 'workspace',
        aggregateId: workspaceId,
        payload: { email, role },
        destination: 'domain',
      });
      await client.query('COMMIT');
      invitation.workspaceName = workspace.rows[0].name;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Workspace invitation could not be created:', error);
      return res.status(500).json({ error: 'The invitation could not be created.' });
    } finally {
      client.release();
    }
    const invitationUrl = emailService?.invitationUrl?.(token)
      || new URL(`/?invite=${encodeURIComponent(token)}`, `${req.protocol}://${req.get('host')}`).toString();
    let emailSent = false;
    let deliveryWarning = '';
    if (emailService?.configured) {
      try {
        emailSent = await emailService.sendWorkspaceInvitation({
          email,
          token,
          workspaceName: invitation.workspaceName,
          role,
        });
      } catch (error) {
        console.error('Workspace invitation email could not be sent:', error);
        deliveryWarning = 'Email delivery failed. Copy the invitation link and send it manually.';
      }
    }
    return res.status(201).json({
      invitation: {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expires_at,
        emailSent,
        invitationUrl,
        ...(deliveryWarning ? { deliveryWarning } : {}),
      },
    });
  });

  app.delete('/api/workspaces/:workspaceId/invitations/:invitationId', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const revoked = await write(pool, async (client) => {
      const result = await client.query(
        `UPDATE invitations SET revoked_at=now()
         WHERE id=$1 AND workspace_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL
         RETURNING id,email`,
        [req.params.invitationId, req.params.workspaceId],
      );
      if (!result.rowCount) return null;
      await recordAuditEvent(client, {
        workspaceId: req.params.workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'revoke_invitation',
        targetType: 'invitation',
        targetId: result.rows[0].id,
        detail: { email: result.rows[0].email },
      });
      return result.rows[0];
    });
    if (!revoked.result) return res.status(404).json({ error: 'That invitation was not found.' });
    return res.json({ ok: true });
  });

  app.patch('/api/workspaces/:workspaceId/members/:memberId', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const workspaceId = req.params.workspaceId;
    const memberId = req.params.memberId;
    const role = req.body?.role;
    if (!['member','viewer','admin','owner'].includes(role)) {
      return res.status(400).json({ error: 'Choose a valid workspace role.' });
    }
    const target = await workspaceMembership(pool, workspaceId, memberId);
    if (!target) return res.status(404).json({ error: 'That member was not found.' });
    if (req.workspaceRole !== 'owner' && (target.role === 'owner' || role === 'owner')) {
      return res.status(403).json({ error: 'Only an Owner can change Owner roles.' });
    }
    const ownerCount = await pool.query(
      "SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id=$1 AND role='owner'",
      [workspaceId],
    );
    if (target.role === 'owner' && role !== 'owner' && ownerCount.rows[0].count <= 1) {
      return res.status(409).json({ error: 'A workspace must keep at least one Owner.' });
    }
    await write(pool, async (client) => {
      await client.query(
        'UPDATE workspace_members SET role=$1 WHERE workspace_id=$2 AND user_id=$3',
        [role, workspaceId, memberId],
      );
      await recordAuditEvent(client, {
        workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'change_role',
        targetType: 'member',
        targetId: memberId,
        detail: { role },
      });
      await emitDomainEvent(client, {
        workspaceId,
        eventType: 'workspace.member_role_changed',
        aggregateType: 'workspace_member',
        aggregateId: memberId,
        payload: { role },
        destination: 'domain',
      });
    });
    res.json({ ok: true });
  });

  app.delete('/api/workspaces/:workspaceId/members/:memberId', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const workspaceId = req.params.workspaceId;
    const memberId = req.params.memberId;
    const target = await workspaceMembership(pool, workspaceId, memberId);
    if (!target) return res.status(404).json({ error: 'That member was not found.' });
    if (target.role === 'owner' && req.workspaceRole !== 'owner') {
      return res.status(403).json({ error: 'Only an Owner can remove an Owner.' });
    }
    const ownerCount = await pool.query(
      "SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id=$1 AND role='owner'",
      [workspaceId],
    );
    if (target.role === 'owner' && ownerCount.rows[0].count <= 1) {
      return res.status(409).json({ error: 'A workspace must keep at least one Owner.' });
    }
    await write(pool, async (client) => {
      await unassignWorkspaceMember(client, workspaceId, memberId);
      await client.query(
        'DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
        [workspaceId, memberId],
      );
      await recordAuditEvent(client, {
        workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'remove_member',
        targetType: 'member',
        targetId: memberId,
      });
      await emitDomainEvent(client, {
        workspaceId,
        eventType: 'workspace.member_removed',
        aggregateType: 'workspace_member',
        aggregateId: memberId,
        payload: {},
        destination: 'domain',
      });
    });
    res.json({ ok: true });
  });

  app.post('/api/workspaces/:workspaceId/leave', requireUser, async (req, res) => {
    const workspaceId = req.params.workspaceId;
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
    if (membership.role === 'owner') {
      const ownerCount = await pool.query(
        "SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id=$1 AND role='owner'",
        [workspaceId],
      );
      if (ownerCount.rows[0].count <= 1) {
        return res.status(409).json({ error: 'The last Owner cannot leave.' });
      }
    }
    await write(pool, async (client) => {
      await unassignWorkspaceMember(client, workspaceId, req.user.id);
      await client.query(
        'DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
        [workspaceId, req.user.id],
      );
      await recordAuditEvent(client, {
        workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'leave_workspace',
        targetType: 'member',
        targetId: req.user.id,
      });
      await emitDomainEvent(client, {
        workspaceId,
        eventType: 'workspace.member_left',
        aggregateType: 'workspace_member',
        aggregateId: req.user.id,
        payload: {},
        destination: 'domain',
      });
    });
    res.json({ ok: true });
  });

  app.patch('/api/workspaces/:workspaceId/settings', requireUser, requireWorkspaceRole('admin','owner'), async (req, res) => {
    const timezone = typeof req.body?.timezone === 'string' ? req.body.timezone.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (Object.hasOwn(req.body || {}, 'timezone') && !timezone) {
      return res.status(400).json({ error: 'Choose a workspace time zone.' });
    }
    if (timezone && !isValidTimezone(timezone)) return res.status(400).json({ error: 'Choose a valid IANA time zone.' });
    if (Object.hasOwn(req.body || {}, 'name') && (!name || name.length > 80)) {
      return res.status(400).json({ error: 'Enter a workspace name of 1-80 characters.' });
    }
    if (!timezone && !name) return res.status(400).json({ error: 'Enter a workspace setting to update.' });
    const workspaceId = req.params.workspaceId;
    const updated = await write(pool, async (client) => {
      const result = await client.query(
        `UPDATE workspaces
         SET timezone=COALESCE($1,timezone),name=COALESCE($2,name),updated_at=now()
         WHERE id=$3 AND deleted_at IS NULL RETURNING id,name,timezone`,
        [timezone || null, name || null, workspaceId],
      );
      if (!result.rowCount) return null;
      if (name) {
        await recordAuditEvent(client, {
          workspaceId,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'rename_workspace',
          targetType: 'workspace',
          targetId: workspaceId,
          detail: { name },
        });
        await emitDomainEvent(client, {
          workspaceId,
          eventType: 'workspace.renamed',
          aggregateType: 'workspace',
          aggregateId: workspaceId,
          payload: { name },
          destination: 'domain',
        });
      }
      if (timezone) {
        await recordAuditEvent(client, {
          workspaceId,
          actorId: req.user.id,
          actorName: req.user.displayName,
          action: 'update_timezone',
          targetType: 'workspace',
          targetId: workspaceId,
          detail: { timezone },
        });
        await emitDomainEvent(client, {
          workspaceId,
          eventType: 'workspace.timezone_changed',
          aggregateType: 'workspace',
          aggregateId: workspaceId,
          payload: { timezone },
          destination: 'domain',
        });
      }
      return result.rows[0];
    });
    if (!updated.result) return res.status(404).json({ error: 'That workspace was not found.' });
    res.json({ workspace: updated.result });
  });

  app.delete('/api/workspaces/:id', requireUser, async (req, res) => {
    const workspaceId = req.params.id;
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership || !['admin','owner'].includes(membership.role)) {
      return res.status(404).json({ error: 'That workspace was not found.' });
    }
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const workspaceResult = await pool.query(
      'SELECT id,name,deleted_at FROM workspaces WHERE id=$1',
      [workspaceId],
    );
    const workspace = workspaceResult.rows[0];
    if (!workspace || workspace.deleted_at) return res.status(404).json({ error: 'That workspace was not found.' });
    if (name !== workspace.name) return res.status(400).json({ error: 'Type the exact workspace name to delete it.' });
    const deletion = await write(pool, async (client) => {
      const result = await client.query(
        `UPDATE workspaces
         SET deleted_at=now(), purge_at=now()+interval '14 days', updated_at=now()
         WHERE id=$1 AND deleted_at IS NULL
         RETURNING purge_at`,
        [workspaceId],
      );
      if (!result.rowCount) return null;
      await recordAuditEvent(client, {
        workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'delete_workspace',
        targetType: 'workspace',
        targetId: workspaceId,
        detail: { name: workspace.name },
      });
      await emitDomainEvent(client, {
        workspaceId,
        eventType: 'workspace.deleted',
        aggregateType: 'workspace',
        aggregateId: workspaceId,
        payload: { purgeAt: result.rows[0].purge_at },
        destination: 'domain',
      });
      return result.rows[0].purge_at;
    });
    if (!deletion.result) return res.status(404).json({ error: 'That workspace was not found.' });
    return res.json({ ok: true, restoreBefore: deletion.result });
  });

  app.post('/api/workspaces/:id/restore', requireUser, async (req, res) => {
    const workspaceId = req.params.id;
    const membership = await workspaceMembership(pool, workspaceId, req.user.id);
    if (!membership || membership.role !== 'owner') {
      return res.status(404).json({ error: 'That workspace was not found.' });
    }
    const restored = await write(pool, async (client) => {
      const result = await client.query(
        `UPDATE workspaces
         SET deleted_at=NULL,purge_at=NULL,updated_at=now()
         WHERE id=$1 AND deleted_at IS NOT NULL AND purge_at > now()
         RETURNING id,name,timezone`,
        [workspaceId],
      );
      if (!result.rowCount) return null;
      await recordAuditEvent(client, {
        workspaceId,
        actorId: req.user.id,
        actorName: req.user.displayName,
        action: 'restore_workspace',
        targetType: 'workspace',
        targetId: workspaceId,
      });
      await emitDomainEvent(client, {
        workspaceId,
        eventType: 'workspace.restored',
        aggregateType: 'workspace',
        aggregateId: workspaceId,
        payload: { name: result.rows[0].name },
        destination: 'domain',
      });
      return result.rows[0];
    });
    if (!restored.result) return res.status(404).json({ error: 'That workspace cannot be restored.' });
    return res.json({ workspace: restored.result });
  });


};
