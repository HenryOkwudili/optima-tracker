'use strict';
module.exports = function createAuthorization(pool) {
  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
    next();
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
        const { rows } = await pool.query(
          `SELECT wm.role
           FROM workspace_members wm
           JOIN workspaces w ON w.id=wm.workspace_id AND w.deleted_at IS NULL
           WHERE wm.workspace_id=$1 AND wm.user_id=$2`,
          [workspaceId, req.user.id],
        );
        const membership = rows[0] || null;
        if (!membership) return res.status(404).json({ error: 'That workspace was not found.' });
        const effectiveRole = req.apiTokenRecord?.kind === 'service'
          && ['viewer', 'member', 'admin'].indexOf(req.apiTokenRecord.role) < ['viewer', 'member', 'admin', 'owner'].indexOf(membership.role)
          ? req.apiTokenRecord.role
          : membership.role;
        if (!roles.includes(effectiveRole)) {
          return res.status(403).json({ error: 'You do not have permission to do that.' });
        }
        req.workspaceRole = effectiveRole;
        next();
      } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Could not verify workspace access.' });
      }
    };
  }


  return { requireUser, workspaceMembership, requireWorkspaceRole };
};
