'use strict';
const UUID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
module.exports=function registerNotificationRoutes(app,{pool,requireUser}){
  app.get('/api/me/notifications', requireUser, async (req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT n.id,n.task_id,n.project_id,n.notification_type,n.created_at,n.read_at,
                d.data->>'title' AS task_title,d.project_number,
                p.project_key,p.name AS project_name,
                actor.display_name AS actor_name,w.name AS workspace_name,i.role AS invited_role
         FROM task_notifications n
         LEFT JOIN workspace_members wm ON wm.workspace_id=n.workspace_id AND wm.user_id=n.recipient_id
         LEFT JOIN docs d ON d.coll=n.coll AND d.id=n.task_id
           AND d.workspace_id=n.workspace_id AND d.project_id=n.project_id AND d.deleted_at IS NULL
         LEFT JOIN projects p ON p.id::text=n.project_id AND p.workspace_id=n.workspace_id
         LEFT JOIN users actor ON actor.id=n.actor_id
         LEFT JOIN workspaces w ON w.id=n.workspace_id
         LEFT JOIN invitations i ON i.id=n.invitation_id
         WHERE n.recipient_id=$1 AND (n.notification_type='invitation' OR wm.user_id IS NOT NULL)
           AND (cardinality($2::uuid[])=0 OR n.project_id::uuid=ANY($2::uuid[]))
         ORDER BY n.created_at DESC,n.id DESC
         LIMIT 50`,
        [req.user.id, req.apiTokenRecord?.project_ids || []],
      );
      const unread = await pool.query(
        `SELECT count(*)::int AS count FROM task_notifications n
         JOIN workspace_members wm ON wm.workspace_id=n.workspace_id AND wm.user_id=n.recipient_id
         WHERE n.recipient_id=$1 AND n.read_at IS NULL
           AND (cardinality($2::uuid[])=0 OR n.project_id::uuid=ANY($2::uuid[]))`,
        [req.user.id, req.apiTokenRecord?.project_ids || []],
      );
      res.json({ notifications: rows, unreadCount: unread.rows[0].count });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load notifications.' });
    }
  });

  app.patch('/api/me/notifications/:notificationId/read', requireUser, async (req, res) => {
    if (!UUID_PATTERN.test(req.params.notificationId)) {
      return res.status(404).json({ error: 'That notification was not found.' });
    }
    const updated = await pool.query(
      `UPDATE task_notifications SET read_at=COALESCE(read_at,now())
       WHERE id=$1 AND recipient_id=$2
         AND (cardinality($3::uuid[])=0 OR project_id::uuid=ANY($3::uuid[]))
       RETURNING id,read_at`,
      [req.params.notificationId, req.user.id, req.apiTokenRecord?.project_ids || []],
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'That notification was not found.' });
    const unread = await pool.query(
      `SELECT count(*)::int AS count FROM task_notifications n
       JOIN workspace_members wm ON wm.workspace_id=n.workspace_id AND wm.user_id=n.recipient_id
       WHERE n.recipient_id=$1 AND n.read_at IS NULL
         AND (cardinality($2::uuid[])=0 OR n.project_id::uuid=ANY($2::uuid[]))`,
      [req.user.id, req.apiTokenRecord?.project_ids || []],
    );
    res.json({
      notificationId: updated.rows[0].id,
      readAt: updated.rows[0].read_at,
      unreadCount: unread.rows[0].count,
    });
  });

  app.post('/api/me/notifications/read-all', requireUser, async (req, res) => {
    const updated = await pool.query(
      `UPDATE task_notifications SET read_at=now()
       WHERE recipient_id=$1 AND read_at IS NULL
         AND (cardinality($2::uuid[])=0 OR project_id::uuid=ANY($2::uuid[]))
       RETURNING id`,
      [req.user.id, req.apiTokenRecord?.project_ids || []],
    );
    res.json({ readCount: updated.rowCount, unreadCount: 0 });
  });

  app.get('/api/notifications/preferences', requireUser, async (req, res) => {
    const { rows } = await pool.query(
      'SELECT email_enabled,digest_minutes FROM notification_preferences WHERE user_id=$1',
      [req.user.id],
    );
    if (!rows.length) {
      await pool.query(
        'INSERT INTO notification_preferences (user_id) VALUES ($1)',
        [req.user.id],
      );
      return res.json({ emailEnabled: true, digestMinutes: 2 });
    }
    res.json({
      emailEnabled: rows[0].email_enabled,
      digestMinutes: rows[0].digest_minutes,
    });
  });

  app.patch('/api/notifications/preferences', requireUser, async (req, res) => {
    const emailEnabled = req.body?.emailEnabled;
    const digestMinutes = req.body?.digestMinutes;
    if (typeof emailEnabled !== 'boolean') return res.status(400).json({ error: 'emailEnabled must be a boolean.' });
    if (!Number.isInteger(digestMinutes) || digestMinutes < 2) {
      return res.status(400).json({ error: 'digestMinutes must be at least 2.' });
    }
    const updated = await pool.query(
      `INSERT INTO notification_preferences (user_id,email_enabled,digest_minutes,updated_at)
       VALUES ($1,$2,$3,now())
       ON CONFLICT (user_id) DO UPDATE SET
         email_enabled=EXCLUDED.email_enabled,
         digest_minutes=EXCLUDED.digest_minutes,
         updated_at=now()
       RETURNING email_enabled,digest_minutes`,
      [req.user.id, emailEnabled, digestMinutes],
    );
    res.json({
      emailEnabled: updated.rows[0].email_enabled,
      digestMinutes: updated.rows[0].digest_minutes,
    });
  });


};
