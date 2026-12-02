'use strict';
module.exports = function createAuthorization(pool) {
  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    next();
  }

  async function requireAppUser(req, res, next) {
    if (req.user) return next();
    try {
      const { rows } = await pool.query('SELECT count(*)::int AS count FROM users');
      if (rows[0].count > 0) return res.status(401).json({ error: 'Sign in to continue.' });
      return next();
    } catch (error) {
      return next();
    }
  }

  async function workspaceMembership(pool, workspaceId, userId) {
    const { rows } = await pool.query(
      'SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
      [workspaceId, userId],
    );
    return rows[0] || null;
  }

  function requireWorkspaceRole(...roles) {
    return async (req, res, next) => {
      if (!req.user) return res.status(404).json({ error: 'That workspace was not found.' });
      const workspaceId = req.params.workspaceId || req.params.id;
      if (!workspaceId) return res.status(404).json({ error: 'That workspace was not found.' });
      try {
        const membership = await workspaceMembership(pool, workspaceId, req.user.id);
        if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
        if (!roles.includes(membership.role)) {
          return res.status(403).json({ error: 'You do not have permission to do that.' });
        }
        req.workspaceRole = membership.role;
        next();
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Could not verify workspace access.' });
      }
    };
  }


  return { requireUser, requireAppUser, workspaceMembership, requireWorkspaceRole };
};
