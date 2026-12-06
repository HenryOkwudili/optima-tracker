'use strict';
const { parseCookies, hashSecret, setSessionCookie } = require('../services/security');
function createSessionMiddleware(pool) {
  return async function loadSession(req,res,next) {
    const bearer=/^Bearer\s+(.+)$/i.exec(req.headers.authorization||'');
    if(bearer){
      req.apiToken=bearer[1];
      req.user=null;
      req.authMethod='token';
      if (!req.path.startsWith('/api/v1/') && req.path !== '/api/v1/workspaces') return next();
      try {
        const { rows } = await pool.query(
          `SELECT token.id,token.workspace_id,token.user_id,token.kind,token.role,
                  token.scopes,token.project_ids,token.expires_at,
                 member.role AS member_role,person.email,person.display_name
           FROM api_tokens token
          JOIN users person ON person.id=token.user_id
           LEFT JOIN workspace_members member
             ON member.workspace_id=token.workspace_id AND member.user_id=token.user_id
           WHERE token.token_hash=$1 AND token.revoked_at IS NULL
             AND (token.expires_at IS NULL OR token.expires_at>now())`,
          [hashSecret(req.apiToken)],
        );
        if (rows.length) {
          req.apiTokenRecord = rows[0];
          req.user = {
            id: rows[0].user_id,
            email: rows[0].email,
            displayName: rows[0].display_name,
          };
        }
      } catch (error) {
        return next(error);
      }
      return next();
    }
    const cookie=parseCookies(req).session; if(!cookie)return next();
    try {
      const {rows}=await pool.query(
        'SELECT s.id,s.expires_at,s.last_seen_at,u.id AS user_id,u.email,u.display_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > now()',
        [hashSecret(cookie)],
      );
      if(rows.length){
        const session=rows[0];
        const halfLifeMs=15*24*60*60*1000;
        if(session.expires_at.getTime()-Date.now()<=halfLifeMs){
          const renewed=await pool.query(
            `UPDATE sessions
             SET expires_at=now()+interval '30 days',last_seen_at=now()
             WHERE id=$1 AND revoked_at IS NULL
               AND expires_at<=now()+interval '15 days'
             RETURNING expires_at`,
            [session.id],
          );
          if(renewed.rowCount)setSessionCookie(res,cookie,renewed.rows[0].expires_at);
        }
        req.user={id:session.user_id,email:session.email,displayName:session.display_name};
        req.sessionId=session.id;
        req.authMethod='cookie';
      }
    } catch(error) { /* Legacy mode remains available before foundation migrations. */ }
    next();
  };
}
function cookieWriteAllowed(req,res,next){
  if(req.authMethod==='token')return next();
  const origin=req.get('origin');
  if(req.method!=='GET'&&req.method!=='HEAD'&&req.method!=='OPTIONS'){
    if(req.authMethod==='cookie'){
      const multipartUpload=req.method==='POST'&&(
        /^\/api\/tasks\/[^/]+\/attachments$/.test(req.path)
        || /^\/api\/workspaces\/[^/]+\/projects\/[^/]+\/imports(?:\/(?:preview|dry-run))?$/.test(req.path)
      );
      const contentType=req.headers['content-type']||'';
      const acceptedType=multipartUpload
        ? /^multipart\/form-data;\s*boundary=/i.test(contentType)
        : /^application\/json(?:;|$)/i.test(contentType);
      if(!acceptedType)return res.status(415).json({error:multipartUpload?'Multipart form data required.':'JSON required.'});
      if(multipartUpload&&!origin)return res.status(403).json({error:'Request origin is not allowed.'});
    }
    if(origin){const host=req.get('host');let originHost='';try{originHost=new URL(origin).host;}catch(_){return res.status(403).json({error:'Request origin is not allowed.'});}if(originHost!==host)return res.status(403).json({error:'Request origin is not allowed.'});}
  }
  next();
}
module.exports={createSessionMiddleware,cookieWriteAllowed};
