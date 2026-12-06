'use strict';
const crypto=require('crypto');
const {setSessionCookie,clearSessionCookie,hashSecret,hashPassword,verifyPassword,validatePassword}=require('../services/security');
const {ensureWorkspaceDefaults}=require('../services/workspace-defaults');
const { write } = require('../db/write');
const { emitDomainEvent, recordAuditEvent } = require('../services/foundation');
module.exports=function registerAuthRoutes(app,pool,{emailService}={}){
 const signInAttempts=new Map(),registrationAttempts=new Map(),resetAttempts=new Map();
 const dummyPasswordHash=hashPassword(crypto.randomBytes(32).toString('hex'));
 function clientAddress(req){return req.ip||null;}
 async function recordAuthenticationEvent(client, req, {
  userId = null, email = '', displayName = '', action, result = 'success', detail = {},
 }) {
  const memberships = userId
    ? await client.query('SELECT workspace_id FROM workspace_members WHERE user_id=$1', [userId])
    : { rows: [] };
  const workspaceIds = memberships.rows.length
    ? memberships.rows.map((row) => row.workspace_id)
    : [null];
  for (const workspaceId of workspaceIds) {
   await recordAuditEvent(client, {
    workspaceId,
    actorId: userId,
    actorName: displayName || email || 'Unknown account',
    action,
    targetType: 'authentication',
    detail: { ...(email ? { email } : {}), ...detail },
    ipAddress: clientAddress(req),
    result,
   });
  }
 }
 function rateLimited(map,key,limit,windowMs){const now=Date.now();const recent=(map.get(key)||[]).filter(at=>now-at<windowMs);recent.push(now);map.set(key,recent);return recent.length>limit;}
  app.get('/api/auth/status', async (req, res) => {
    try {
      const { rows } = await pool.query('SELECT count(*)::int AS count FROM users');
      res.json({ setupRequired: rows[0].count === 0 });
    } catch (error) {
      res.status(503).json({ error: 'Authentication is not ready.' });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    const address = clientAddress(req);
    if (rateLimited(registrationAttempts, address, 20, 60 * 60 * 1000)) {
      res.set('Retry-After', '3600');
      return res.status(429).json({ error: 'Too many sign-up attempts.' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const workspaceName = typeof req.body?.workspaceName === 'string' ? req.body.workspaceName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!displayName || displayName.length > 80) return res.status(400).json({ error: 'Enter a display name of 1-80 characters.' });
    if (!workspaceName || workspaceName.length > 80) return res.status(400).json({ error: 'Enter a workspace name of 1-80 characters.' });
    const passwordError = validatePassword(password, email);
    if (passwordError) return res.status(400).json({ error: passwordError });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query('SELECT 1 FROM users LIMIT 1');
      if (existing.rowCount) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Initial setup is already complete.' });
      }
      const userResult = await client.query(
        'INSERT INTO users (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id,email,display_name',
        [email, displayName, hashPassword(password)],
      );
      const availableWorkspace = await client.query(`
        SELECT w.id
        FROM workspaces w
        WHERE NOT EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id=w.id)
        ORDER BY w.created_at,w.id
        LIMIT 1
        FOR UPDATE
      `);
      const workspaceResult = availableWorkspace.rowCount
        ? await client.query(
          'UPDATE workspaces SET name=$1,timezone=$2,updated_at=now() WHERE id=$3 RETURNING id,name,timezone',
          [workspaceName, 'Africa/Lagos', availableWorkspace.rows[0].id],
        )
        : await client.query(
          'INSERT INTO workspaces (name,timezone) VALUES ($1,$2) RETURNING id,name,timezone',
          [workspaceName, 'Africa/Lagos'],
        );
      const user = userResult.rows[0];
      const workspace = workspaceResult.rows[0];
      await ensureWorkspaceDefaults(client, workspace.id);
      await client.query(
        'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
        [workspace.id, user.id, 'owner'],
      );
      await client.query(
        'INSERT INTO notification_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
        [user.id],
      );
      const token = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await client.query(
        'INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
        [user.id, hashSecret(token), expiresAt],
      );
      await client.query('COMMIT');
      setSessionCookie(res, token, expiresAt);
      return res.status(201).json({
        user: { id: user.id, email: user.email, displayName: user.display_name },
        workspace: { id: workspace.id, name: workspace.name, timezone: workspace.timezone, role: 'owner' },
      });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.code === '23505') return res.status(409).json({ error: 'That account already exists.' });
      console.error(error);
      return res.status(500).json({ error: 'Could not complete setup.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const address = clientAddress(req);
    if (rateLimited(signInAttempts, address, 10, 15 * 60 * 1000)) {
      res.set('Retry-After', '900');
      try {
        await write(pool, (client) => recordAuthenticationEvent(client, req, {
          action: 'sign_in_rate_limited',
          result: 'failure',
        }));
      } catch (error) {
        console.error('Rate-limited sign-in audit failed:', error);
        return res.status(503).json({ error: 'Sign-in is temporarily unavailable.' });
      }
      return res.status(429).json({ error: 'Too many sign-in attempts.' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = await pool.query(
      'SELECT id,email,display_name,password_hash FROM users WHERE email=$1',
      [email],
    );
    const user = result.rows[0];
    const passwordMatches = verifyPassword(password, user?.password_hash || dummyPasswordHash);
    if (!user || !passwordMatches) {
      try {
        await write(pool, (client) => recordAuthenticationEvent(client, req, {
          userId: user?.id || null,
          email,
          displayName: user?.display_name || '',
          action: 'sign_in_failure',
          result: 'failure',
        }));
      } catch (error) {
        console.error('Failed sign-in audit could not be recorded:', error);
        return res.status(503).json({ error: 'Sign-in is temporarily unavailable.' });
      }
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    try {
      await write(pool, async (client) => {
        await client.query(
          'INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
          [user.id, hashSecret(token), expiresAt],
        );
        await recordAuthenticationEvent(client, req, {
          userId: user.id,
          email: user.email,
          displayName: user.display_name,
          action: 'sign_in_success',
        });
      });
    } catch (error) {
      console.error('Successful sign-in could not be recorded:', error);
      return res.status(503).json({ error: 'Sign-in is temporarily unavailable.' });
    }
    setSessionCookie(res, token, expiresAt);
    return res.json({ user: { id: user.id, email: user.email, displayName: user.display_name } });
  });

  app.post('/api/auth/password-reset/request', async (req, res) => {
    if (rateLimited(resetAttempts, clientAddress(req), 10, 15 * 60 * 1000)) {
      res.set('Retry-After', '900');
      return res.status(429).json({ error: 'Too many password reset requests.' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const generic = { ok: true, message: 'If an account exists, reset instructions have been sent.' };
    if (!email) return res.json(generic);
    try {
      const found = await pool.query('SELECT id,email FROM users WHERE email=$1', [email]);
      let token = '';
      if (found.rowCount) {
        token = crypto.randomBytes(32).toString('base64url');
      }
      await write(pool, async (client) => {
        if (found.rowCount) {
          await client.query(
            `INSERT INTO password_resets (user_id,token_hash,expires_at)
             VALUES ($1,$2,now()+interval '1 hour')`,
            [found.rows[0].id, hashSecret(token)],
          );
        }
        await recordAuthenticationEvent(client, req, {
          userId: found.rows[0]?.id || null,
          email,
          displayName: found.rows[0]?.email || '',
          action: 'request_password_reset',
        });
      });
      if (found.rowCount) {
        if (emailService) {
          try {
            const sent = await emailService.sendPasswordReset({ email: found.rows[0].email, token });
            if (!sent) console.warn('Password reset email was not sent because SMTP is not configured.');
          } catch (error) {
            console.error('Password reset email could not be sent:', error);
          }
        }
      }
    } catch (error) {
      console.error('Password reset request audit failed:', error);
      return res.status(503).json({ error: 'Password reset is temporarily unavailable.' });
    }
    return res.json(generic);
  });

  app.post('/api/auth/password-reset/submit', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!token) return res.status(400).json({ error: 'The reset link is invalid.' });
    const reset = await pool.query(
      `SELECT pr.id,pr.user_id,u.email
       FROM password_resets pr
       JOIN users u ON u.id=pr.user_id
       WHERE pr.token_hash=$1 AND pr.used_at IS NULL AND pr.expires_at > now()`,
      [hashSecret(token)],
    );
    if (!reset.rowCount) return res.status(400).json({ error: 'The reset link is invalid or has expired.' });
    const passwordError = validatePassword(password, reset.rows[0].email);
    if (passwordError) return res.status(400).json({ error: passwordError });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const consumed = await client.query(
        'UPDATE password_resets SET used_at=now() WHERE id=$1 AND used_at IS NULL AND expires_at>now() RETURNING user_id',
        [reset.rows[0].id],
      );
      if (!consumed.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'The reset link is invalid or has expired.' });
      }
      await client.query('UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2', [
        hashPassword(password),
        consumed.rows[0].user_id,
      ]);
      await client.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [consumed.rows[0].user_id],
      );
      await recordAuthenticationEvent(client, req, {
        userId: consumed.rows[0].user_id,
        email: reset.rows[0].email,
        action: 'use_password_reset',
      });
      await recordAuthenticationEvent(client, req, {
        userId: consumed.rows[0].user_id,
        email: reset.rows[0].email,
        action: 'password_change',
      });
      await recordAuthenticationEvent(client, req, {
        userId: consumed.rows[0].user_id,
        email: reset.rows[0].email,
        action: 'session_revoked',
      });
      await client.query('COMMIT');
      clearSessionCookie(res);
      return res.json({ ok: true });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(error);
      return res.status(500).json({ error: 'Could not reset the password.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/auth/password/change', async (req, res) => {
    if (!req.user || !req.sessionId || req.authMethod !== 'cookie') {
      return res.status(401).json({ error: 'Sign in with your password to change it.' });
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const passwordError = validatePassword(newPassword, req.user.email);
    if (passwordError) return res.status(400).json({ error: passwordError });

    try {
      await write(pool, async (client) => {
        const account = await client.query(
          'SELECT id,email,password_hash FROM users WHERE id=$1 FOR UPDATE',
          [req.user.id],
        );
        if (!account.rowCount || !verifyPassword(currentPassword, account.rows[0].password_hash)) {
          throw Object.assign(new Error('The current password is incorrect.'), { status: 401 });
        }
        await client.query(
          'UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2',
          [hashPassword(newPassword), req.user.id],
        );
        const revoked = await client.query(
          `UPDATE sessions SET revoked_at=now()
           WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL
           RETURNING id`,
          [req.user.id, req.sessionId],
        );
        await recordAuthenticationEvent(client, req, {
          userId: req.user.id,
          email: req.user.email,
          displayName: req.user.displayName,
          action: 'password_change',
        });
        if (revoked.rowCount) {
          await recordAuthenticationEvent(client, req, {
            userId: req.user.id,
            email: req.user.email,
            displayName: req.user.displayName,
            action: 'session_revoked',
            detail: { count: revoked.rowCount },
          });
        }
        return { ok: true };
      });
      return res.json({ ok: true });
    } catch (error) {
      if (error.status === 401) return res.status(401).json({ error: error.message });
      console.error('Password change failed:', error);
      return res.status(500).json({ error: 'The password could not be changed.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    if (req.sessionId || req.user) {
      await write(pool, async (client) => {
        if (req.sessionId) {
          await client.query('UPDATE sessions SET revoked_at=now() WHERE id=$1', [req.sessionId]);
          if (req.user) {
            await recordAuthenticationEvent(client, req, {
              userId: req.user.id,
              email: req.user.email,
              displayName: req.user.displayName,
              action: 'session_revoked',
            });
          }
        }
        if (req.user) {
          await recordAuthenticationEvent(client, req, {
            userId: req.user.id,
            email: req.user.email,
            displayName: req.user.displayName,
            action: 'sign_out',
          });
        }
      });
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    res.json({ user: req.user });
  });

  app.get('/api/invitations/:token', async (req, res) => {
    const token = typeof req.params.token === 'string' ? req.params.token : '';
    const { rows } = await pool.query(
      `SELECT invitation.email,invitation.role,invitation.expires_at,workspace.name AS workspace_name
       FROM invitations invitation
       JOIN workspaces workspace ON workspace.id=invitation.workspace_id
       WHERE invitation.token_hash=$1 AND invitation.accepted_at IS NULL
         AND invitation.revoked_at IS NULL AND invitation.expires_at>now()
         AND workspace.deleted_at IS NULL`,
      [hashSecret(token)],
    );
    if (!rows.length) return res.status(404).json({ error: 'This invitation is invalid or has expired.' });
    const invitation = rows[0];
    return res.json({
      invitation: {
        email: invitation.email,
        role: invitation.role,
        workspaceName: invitation.workspace_name,
        expiresAt: invitation.expires_at,
      },
    });
  });

  app.post('/api/invitations/:token/accept', async (req, res) => {
    if (!req.user && rateLimited(registrationAttempts, clientAddress(req), 20, 60 * 60 * 1000)) {
      res.set('Retry-After', '3600');
      return res.status(429).json({ error: 'Too many sign-up attempts.' });
    }
    const token = typeof req.params.token === 'string' ? req.params.token : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    let sessionToken = null;
    let sessionExpiry = null;
    try {
      const result = await write(pool, async (client) => {
        const invitationResult = await client.query(
          `SELECT invitation.id,invitation.workspace_id,invitation.email,invitation.role,
                  workspace.name AS workspace_name
           FROM invitations invitation
           JOIN workspaces workspace ON workspace.id=invitation.workspace_id
           WHERE invitation.token_hash=$1 AND invitation.accepted_at IS NULL
             AND invitation.revoked_at IS NULL AND invitation.expires_at>now()
             AND workspace.deleted_at IS NULL
           FOR UPDATE OF invitation`,
          [hashSecret(token)],
        );
        if (!invitationResult.rowCount) {
          throw Object.assign(new Error('This invitation is invalid or has expired.'), { status: 404 });
        }
        const invitation = invitationResult.rows[0];
        let user;
        if (req.user) {
          const account = await client.query(
            'SELECT id,email,display_name FROM users WHERE id=$1',
            [req.user.id],
          );
          if (!account.rowCount || account.rows[0].email.toLowerCase() !== invitation.email.toLowerCase()) {
            throw Object.assign(new Error('Sign in with the invited email address to accept.'), { status: 403 });
          }
          user = account.rows[0];
        } else {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invitation.email)) {
            throw Object.assign(new Error('This invitation has an invalid email address.'), { status: 400 });
          }
          if (!displayName || displayName.length > 80) {
            throw Object.assign(new Error('Enter a display name of 1-80 characters.'), { status: 400 });
          }
          const passwordError = validatePassword(password, invitation.email);
          if (passwordError) throw Object.assign(new Error(passwordError), { status: 400 });
          const created = await client.query(
            `INSERT INTO users (email,display_name,password_hash)
             VALUES ($1,$2,$3) RETURNING id,email,display_name`,
            [invitation.email.toLowerCase(), displayName, hashPassword(password)],
          );
          user = created.rows[0];
          sessionToken = crypto.randomBytes(32).toString('base64url');
          sessionExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
          await client.query(
            'INSERT INTO sessions (user_id,token_hash,expires_at) VALUES ($1,$2,$3)',
            [user.id, hashSecret(sessionToken), sessionExpiry],
          );
          await client.query(
            'INSERT INTO notification_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
            [user.id],
          );
        }
        const existingMembership = await client.query(
          'SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
          [invitation.workspace_id, user.id],
        );
        if (existingMembership.rowCount) {
          throw Object.assign(new Error('This account already belongs to the workspace.'), { status: 409 });
        }
        await client.query(
          'INSERT INTO workspace_members (workspace_id,user_id,role) VALUES ($1,$2,$3)',
          [invitation.workspace_id, user.id, invitation.role],
        );
        await client.query(
          'UPDATE invitations SET accepted_at=now() WHERE id=$1 AND accepted_at IS NULL',
          [invitation.id],
        );
        await recordAuditEvent(client, {
          workspaceId: invitation.workspace_id,
          actorId: user.id,
          actorName: user.display_name,
          action: 'accept_invitation',
          targetType: 'invitation',
          targetId: invitation.id,
          detail: { role: invitation.role },
        });
        await emitDomainEvent(client, {
          workspaceId: invitation.workspace_id,
          eventType: 'workspace.invitation_accepted',
          aggregateType: 'workspace',
          aggregateId: invitation.workspace_id,
          payload: { email: invitation.email, role: invitation.role },
          destination: 'domain',
        });
        return {
          user: { id: user.id, email: user.email, displayName: user.display_name },
          workspace: {
            id: invitation.workspace_id,
            name: invitation.workspace_name,
            role: invitation.role,
          },
        };
      });
      if (sessionToken) setSessionCookie(res, sessionToken, sessionExpiry);
      return res.json({ ...result.result, ok: true });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      if (error.code === '23505') {
        return res.status(409).json({ error: 'An account with the invited email already exists. Sign in to accept.' });
      }
      console.error('Invitation acceptance failed:', error);
      return res.status(500).json({ error: 'The invitation could not be accepted.' });
    }
  });

};
