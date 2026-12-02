export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest(path, { method = 'GET', body, signal, workspaceId } = {}) {
  const requestBody = body === undefined && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())
    ? {}
    : body;
  const isFormData = typeof FormData !== 'undefined' && requestBody instanceof FormData;
  const headers = {};
  if (requestBody !== undefined && !isFormData) headers['Content-Type'] = 'application/json';
  if (workspaceId) headers['X-Workspace-Id'] = workspaceId;
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: Object.keys(headers).length ? headers : undefined,
      body: requestBody === undefined ? undefined : isFormData ? requestBody : JSON.stringify(requestBody),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }

  let result;
  try {
    result = await response.json();
  } catch {
    result = null;
  }
  if (!response.ok) {
    throw new ApiError(result?.error || `Request failed (${response.status}).`, response.status, result);
  }
  return result;
}

export const collectionApi = (collection, workspaceId) => ({
  create: (data) => apiRequest(`/api/${collection}`, { method: 'POST', body: { data }, workspaceId }),
  update: (id, data) => apiRequest(`/api/${collection}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { data }, workspaceId }),
  remove: (id) => apiRequest(`/api/${collection}/${encodeURIComponent(id)}`, { method: 'DELETE', workspaceId }),
});
