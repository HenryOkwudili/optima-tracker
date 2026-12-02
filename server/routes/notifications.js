'use strict';
module.exports=function registerNotificationRoutes(app,{pool,requireUser}){
  app.get('/api/me/notifications', requireUser, async (req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT n.id,n.task_id,n.project_id,n.notification_type,n.created_at,n.read_at,
                d.data->>'title' AS task_title,d.project_number,
                p.project_key,p.name AS project_name,
                actor.display_name AS actor_name
         FROM task_notifications n
         JOIN workspace_members wm ON wm.workspace_id=n.workspace_id AND wm.user_id=n.recipient_id
         JOIN docs d ON d.coll=n.coll AND d.id=n.task_id
           AND d.workspace_id=n.workspace_id AND d.project_id=n.project_id AND d.deleted_at IS NULL
         JOIN projects p ON p.id::text=n.project_id AND p.workspace_id=n.workspace_id
         LEFT JOIN users actor ON actor.id=n.actor_id
         WHERE n.recipient_id=$1
         ORDER BY n.created_at DESC,n.id DESC
         LIMIT 50`,
        [req.user.id],
      );
      res.json({ notifications: rows });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Could not load notifications.' });
    }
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
