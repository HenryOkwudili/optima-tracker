'use strict';

const crypto = require('node:crypto');
const PAGINATED_COLLECTIONS = new Set([
  'activity', 'attachments', 'comments', 'dashboards', 'deliveries', 'endpoints',
  'fields', 'imports', 'members', 'notifications', 'projects', 'relations',
  'reminders', 'sprints', 'subtasks', 'tasks', 'views', 'workspaces',
]);

function publicApiError(res, status, code, message, field = null) {
  return res.status(status).json({ code, message, field });
}

function pageResponse(body, { limit, offset }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const collection = Object.keys(body).find((key) => PAGINATED_COLLECTIONS.has(key) && Array.isArray(body[key]));
  if (!collection) return body;
  const allItems = body[collection];
  const items = allItems.slice(offset, offset + limit);
  const nextOffset = offset + items.length;
  return {
    ...body,
    [collection]: items,
    nextCursor: nextOffset < allItems.length
      ? Buffer.from(JSON.stringify({ offset: nextOffset })).toString('base64url')
      : null,
  };
}

function createPublicApiMiddleware(pool) {
  return async function publicApi(req, res, next) {
    if (!req.path.startsWith('/api/v1/') && req.path !== '/api/v1/workspaces') return next();
    if (!req.apiTokenRecord || !req.user) {
      return publicApiError(res, 401, 'unauthorized', 'A valid API token is required.');
    }
    if (/^\/api\/v1\/auth(?:\/|$)/.test(req.path)) {
      return publicApiError(res, 404, 'not_found', 'Not found.');
    }

    try {
      const token = req.apiTokenRecord;
      if (!token.member_role) {
        return publicApiError(res, 401, 'unauthorized', 'This token no longer has workspace access.');
      }
      const minute = await pool.query(
        `INSERT INTO api_token_rate_limits (token_id,window_start,request_count)
         VALUES ($1,date_trunc('minute',now()),1)
         ON CONFLICT (token_id,window_start)
         DO UPDATE SET request_count=api_token_rate_limits.request_count+1
         RETURNING request_count`,
        [token.id],
      );
      const count = minute.rows[0].request_count;
      const resetAt = Math.floor(Date.now() / 60000) * 60 + 60;
      res.setHeader('X-RateLimit-Limit', '600');
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, 600 - count)));
      res.setHeader('X-RateLimit-Reset', String(resetAt));
      await pool.query(
        `UPDATE api_tokens SET last_used_at=now(),last_used_address=$2
         WHERE id=$1`,
        [token.id, String(req.ip || '').slice(0, 80)],
      );
      if (count === 1) {
        await pool.query("DELETE FROM api_token_rate_limits WHERE window_start < now()-interval '2 hours'");
        await pool.query("DELETE FROM api_idempotency_keys WHERE created_at < now()-interval '7 days'");
      }
      if (count > 600) {
        res.setHeader('Retry-After', String(Math.max(1, resetAt - Math.floor(Date.now() / 1000))));
        return publicApiError(res, 429, 'rate_limited', 'API token request limit exceeded.');
      }

      const originalPath = req.path;
      if (token.project_ids?.length
        && /^\/api\/v1\/(?:sync|options|tasks|subtasks)(?:\/|$)/.test(originalPath)
        && !/^\/api\/v1\/tasks\/[^/]+(?:\/|$)/.test(originalPath)
        && !/^\/api\/v1\/tasks\/activity(?:\/|$)/.test(originalPath)
        && !/^\/api\/v1\/subtasks\/[^/]+$/.test(originalPath)) {
        return publicApiError(res, 404, 'not_found', 'That resource was not found.');
      }
      const workspaceMatch = /^\/api\/v1\/workspaces\/([^/]+)/.exec(originalPath);
      const workspaceId = workspaceMatch?.[1] || req.get('x-workspace-id') || token.workspace_id;
      if (workspaceId !== token.workspace_id) {
        return publicApiError(res, 404, 'not_found', 'That workspace was not found.');
      }
      req.headers['x-workspace-id'] = workspaceId;

      const adminResource = /\/(?:api-tokens|webhooks)(?:\/|$)/.test(originalPath);
      const requiredScope = adminResource
        ? 'admin'
        : ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? 'read' : 'write';
      const scopes = token.scopes || [];
      if (!scopes.includes(requiredScope) && !scopes.includes('admin')) {
        return publicApiError(res, 403, 'insufficient_scope', `The token requires the ${requiredScope} scope.`);
      }
      if (adminResource && token.kind === 'service' && token.role !== 'admin') {
        return publicApiError(res, 403, 'insufficient_role', 'This service token cannot manage workspace integrations.');
      }
      if (adminResource && token.project_ids?.length) {
        return publicApiError(res, 403, 'project_scope_required', 'Workspace integrations are not available to project-scoped tokens.');
      }
      if (token.kind === 'service' && token.role === 'viewer' && requiredScope !== 'read') {
        return publicApiError(res, 403, 'insufficient_role', 'This service token is read-only.');
      }
      const requestedLimit = req.query?.limit === undefined ? 100 : Number(req.query.limit);
      if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
        return publicApiError(res, 400, 'invalid_pagination', 'limit must be an integer from 1 to 100.', 'limit');
      }
      let offset = 0;
      if (req.query?.cursor !== undefined) {
        try {
          const parsed = JSON.parse(Buffer.from(req.query.cursor, 'base64url').toString('utf8'));
          if (!Number.isSafeInteger(parsed.offset) || parsed.offset < 0) throw new Error('Invalid cursor.');
          offset = parsed.offset;
        } catch {
          return publicApiError(res, 400, 'invalid_pagination', 'cursor is invalid.', 'cursor');
        }
      }
      req.apiPage = { limit: requestedLimit, offset };

      const projectMatch = /^\/api\/v1\/workspaces\/[^/]+\/projects\/([^/]+)/.exec(originalPath);
      let projectId = projectMatch?.[1] || req.query?.projectId;
      if (token.project_ids?.length
        && /^\/api\/v1\/workspaces\/[^/]+\/(?:reports|dashboards)(?:\/|$)/.test(originalPath)) {
        return publicApiError(res, 404, 'not_found', 'That workspace resource was not found.');
      }
      if (token.project_ids?.length
        && /^\/api\/v1\/tasks\/activity(?:\/|$)/.test(originalPath)
        && !projectId) {
        return publicApiError(res, 404, 'not_found', 'That project activity was not found.');
      }
      if (token.project_ids?.length
        && /^\/api\/v1\/workspaces\/[^/]+\/projects(?:\/|$)/.test(originalPath)
        && !projectId
        && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return publicApiError(res, 403, 'project_scope_required', 'This token is limited to selected projects.');
      }
      const taskMatch = /^\/api\/v1\/tasks\/([^/]+)/.exec(originalPath);
      const legacySubtaskMatch = /^\/api\/v1\/subtasks\/([^/]+)$/.exec(originalPath);
      if (!projectId && taskMatch && taskMatch[1] !== 'activity') {
        const resource = await pool.query(
          `SELECT project_id FROM docs
           WHERE coll='tasks' AND id=$1 AND workspace_id=$2 AND deleted_at IS NULL
           UNION ALL
           SELECT project_id FROM docs
           WHERE coll='subtasks' AND id=$1 AND workspace_id=$2 AND deleted_at IS NULL
           LIMIT 1`,
          [taskMatch[1], workspaceId],
        );
        if (!resource.rowCount) {
          return publicApiError(res, 404, 'not_found', 'That task was not found.');
        }
        projectId = resource.rows[0].project_id;
      }
      if (!projectId && legacySubtaskMatch) {
        const resource = await pool.query(
          `SELECT project_id FROM docs
           WHERE coll='subtasks' AND id=$1 AND workspace_id=$2 AND deleted_at IS NULL`,
          [legacySubtaskMatch[1], workspaceId],
        );
        if (!resource.rowCount) return publicApiError(res, 404, 'not_found', 'That subtask was not found.');
        projectId = resource.rows[0].project_id;
      }
      const attachmentMatch = /^\/api\/v1\/attachments\/([^/]+)/.exec(originalPath);
      if (!projectId && attachmentMatch) {
        const attachment = await pool.query(
          `SELECT task.project_id
           FROM task_attachments attachment
           JOIN docs task ON task.coll='tasks' AND task.id=attachment.task_id
             AND task.workspace_id=attachment.workspace_id
           WHERE attachment.id=$1 AND attachment.workspace_id=$2`,
          [attachmentMatch[1], workspaceId],
        );
        if (!attachment.rowCount) {
          return publicApiError(res, 404, 'not_found', 'That attachment was not found.');
        }
        projectId = attachment.rows[0].project_id;
      }
      if (projectId) {
        const project = await pool.query(
          'SELECT 1 FROM projects WHERE id::text=$1 AND workspace_id=$2',
          [projectId, workspaceId],
        );
        if (!project.rowCount || (token.project_ids?.length && !token.project_ids.includes(projectId))) {
          return publicApiError(res, 404, 'not_found', 'That project was not found.');
        }
      }
      const commentMatch = /^\/api\/v1\/comments\/([^/]+)/.exec(originalPath);
      if (commentMatch && token.project_ids?.length) {
        const comment = await pool.query(
          `SELECT project_id FROM task_comments
           WHERE id=$1 AND workspace_id=$2`,
          [commentMatch[1], workspaceId],
        );
        if (!comment.rowCount || !token.project_ids.includes(comment.rows[0].project_id)) {
          return publicApiError(res, 404, 'not_found', 'That comment was not found.');
        }
      }

      const idempotencyExempt = /\/(?:preview|dry-run|undo|restore|read|read-all|leave|logout|resend|test)$/.test(originalPath);
      if (req.method === 'POST' && !idempotencyExempt) {
        const requestKey = req.get('Idempotency-Key');
        if (!requestKey || !/^[A-Za-z0-9._:-]{8,128}$/.test(requestKey)) {
          return publicApiError(res, 400, 'invalid_request_key', 'Provide an Idempotency-Key header of 8 to 128 safe characters.', 'Idempotency-Key');
        }
        const isMultipart = /^multipart\/form-data(?:;|$)/i.test(req.get('content-type') || '');
        const contentHash = req.get('X-Content-SHA256') || '';
        if (isMultipart && !/^[0-9a-f]{64}$/i.test(contentHash)) {
          return publicApiError(res, 400, 'invalid_content_hash', 'Multipart creates require an X-Content-SHA256 header.', 'X-Content-SHA256');
        }
        const requestHash = crypto.createHash('sha256')
          .update(JSON.stringify({
            method: req.method,
            path: originalPath,
            body: req.body || {},
            contentHash: isMultipart ? contentHash.toLowerCase() : null,
          }))
          .digest('hex');
        const inserted = await pool.query(
          `INSERT INTO api_idempotency_keys (token_id,request_key,request_hash)
           VALUES ($1,$2,$3)
           ON CONFLICT (token_id,request_key) DO NOTHING
           RETURNING token_id`,
          [token.id, requestKey, requestHash],
        );
        if (!inserted.rowCount) {
          const existing = await pool.query(
            `SELECT request_hash,response_status,response_body
             FROM api_idempotency_keys WHERE token_id=$1 AND request_key=$2`,
            [token.id, requestKey],
          );
          if (existing.rows[0].request_hash !== requestHash) {
            return publicApiError(res, 409, 'idempotency_conflict', 'This Idempotency-Key was already used for a different request.');
          }
          if (existing.rows[0].response_status === null) {
            res.setHeader('Retry-After', '1');
            return publicApiError(res, 409, 'request_in_progress', 'A request with this Idempotency-Key is still in progress.');
          }
          return res.status(existing.rows[0].response_status).json(existing.rows[0].response_body);
        }
        const originalJson = res.json.bind(res);
        res.json = (body) => {
          const status = res.statusCode;
          const responseBody = status >= 400 && body?.error
            ? {
              code: body.code || `http_${status}`,
              message: body.error,
              field: body.field || null,
            }
            : body;
          const storedBody = responseBody && typeof responseBody === 'object'
            ? { ...responseBody }
            : responseBody;
          if (storedBody && typeof storedBody === 'object') {
            delete storedBody.token;
            delete storedBody.secret;
          }
          pool.query(
            `UPDATE api_idempotency_keys
             SET response_status=$3,response_body=$4::jsonb
             WHERE token_id=$1 AND request_key=$2`,
            [token.id, requestKey, status, JSON.stringify(storedBody)],
          ).then(() => originalJson(responseBody), next);
          return res;
        };
      }

      const originalJson = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode < 400) {
          return originalJson(['GET', 'HEAD'].includes(req.method)
            ? pageResponse(body, req.apiPage)
            : body);
        }
        if (!body?.error) return originalJson(body);
        return originalJson({
          code: body.code || `http_${res.statusCode}`,
          message: body.error,
          field: body.field || null,
        });
      };
      req.url = req.url.replace(/^\/api\/v1(?=\/|$)/, '/api');
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = createPublicApiMiddleware;
