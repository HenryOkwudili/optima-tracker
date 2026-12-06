import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const webhookEventOptions = [
  'task.created',
  'task.updated',
  'task.deleted',
  'comment.created',
  'comment.updated',
  'comment.deleted',
  'sprint.started',
  'sprint.completed',
  'project.created',
  'project.archived',
  'workspace.member_role_changed',
];

const inputClass = 'h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]';

export default function WorkspaceIntegrations({ workspace, project }) {
  const [tokens, setTokens] = useState([]);
  const [endpoints, setEndpoints] = useState([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenKind, setTokenKind] = useState('personal');
  const [tokenRole, setTokenRole] = useState('member');
  const [tokenScopes, setTokenScopes] = useState(['read', 'write']);
  const [limitToProject, setLimitToProject] = useState(false);
  const [webhookName, setWebhookName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvents, setWebhookEvents] = useState(['task.created', 'task.updated']);
  const [oneTimeSecret, setOneTimeSecret] = useState('');
  const [selectedDeliveryLog, setSelectedDeliveryLog] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const canManageWebhooks = ['admin', 'owner'].includes(workspace.role);
  const root = `/api/workspaces/${workspace.id}`;

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [tokenResult, webhookResult] = await Promise.all([
        apiRequest(`${root}/api-tokens`, { workspaceId: workspace.id }),
        apiRequest(`${root}/webhooks`, { workspaceId: workspace.id }),
      ]);
      setTokens(tokenResult.tokens);
      setEndpoints(webhookResult.endpoints);
    } catch (requestError) {
      setError(requestError.message || 'Workspace integrations could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [root]);

  function toggleScope(scope) {
    setTokenScopes((current) => current.includes(scope)
      ? current.filter((value) => value !== scope)
      : [...current, scope]);
  }

  async function createToken(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setOneTimeSecret('');
    try {
      const result = await apiRequest(`${root}/api-tokens`, {
        method: 'POST',
        body: {
          name: tokenName,
          kind: tokenKind,
          role: tokenKind === 'service' ? tokenRole : null,
          scopes: tokenScopes,
          projectIds: limitToProject ? [project.id] : [],
        },
        workspaceId: workspace.id,
      });
      setOneTimeSecret(result.token);
      setTokenName('');
      await load();
    } catch (requestError) {
      setError(requestError.message || 'The API token could not be created.');
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken(tokenId) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${root}/api-tokens/${tokenId}`, {
        method: 'DELETE',
        workspaceId: workspace.id,
      });
      await load();
    } catch (requestError) {
      setError(requestError.message || 'The API token could not be revoked.');
    } finally {
      setBusy(false);
    }
  }

  async function createWebhook(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setOneTimeSecret('');
    try {
      const result = await apiRequest(`${root}/webhooks`, {
        method: 'POST',
        body: { name: webhookName, url: webhookUrl, events: webhookEvents },
        workspaceId: workspace.id,
      });
      setOneTimeSecret(result.secret);
      setWebhookName('');
      setWebhookUrl('');
      await load();
    } catch (requestError) {
      setError(requestError.message || 'The webhook endpoint could not be created.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleWebhook(endpoint) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${root}/webhooks/${endpoint.id}`, {
        method: 'PATCH',
        body: { active: !endpoint.active },
        workspaceId: workspace.id,
      });
      await load();
    } catch (requestError) {
      setError(requestError.message || 'The webhook endpoint could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  async function loadDeliveryLog(endpointId) {
    setError('');
    try {
      const result = await apiRequest(`${root}/webhooks/${endpointId}/deliveries`, {
        workspaceId: workspace.id,
      });
      setSelectedDeliveryLog({ endpointId, deliveries: result.deliveries });
    } catch (requestError) {
      setError(requestError.message || 'Webhook delivery history could not be loaded.');
    }
  }

  async function resendDelivery(endpointId, deliveryId) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${root}/webhooks/${endpointId}/deliveries/${deliveryId}/resend`, {
        method: 'POST',
        body: {},
        workspaceId: workspace.id,
      });
      await loadDeliveryLog(endpointId);
      setNotice('Webhook delivery queued for resend.');
    } catch (requestError) {
      setError(requestError.message || 'The webhook delivery could not be queued again.');
    } finally {
      setBusy(false);
    }
  }

  async function testWebhook(endpointId) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${root}/webhooks/${endpointId}/test`, {
        method: 'POST',
        body: {},
        workspaceId: workspace.id,
      });
      await loadDeliveryLog(endpointId);
      setNotice('Webhook test queued. Its attempt will appear after the worker sends it.');
    } catch (requestError) {
      setError(requestError.message || 'The webhook test could not be queued.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-lg border border-slate-200 p-3 dark:border-[#343b47]">
      <summary className="cursor-pointer text-sm font-semibold">API tokens and webhooks</summary>
      <div className="mt-3 grid gap-4">
        {notice && <p className="text-sm text-green-800 dark:text-green-200" role="status">{notice}</p>}
        {loading && <p className="text-sm text-slate-600 dark:text-slate-300" role="status">Loading workspace integrations…</p>}
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        {!loading && error && <button className={buttonClass} onClick={load} type="button">Retry</button>}
        {!loading && !error && (
          <>
            <section aria-labelledby="api-token-title" className="grid gap-3">
              <h4 className="text-sm font-semibold" id="api-token-title">API tokens</h4>
              <form className="grid gap-2 sm:grid-cols-2" onSubmit={createToken}>
                <label className="grid gap-1 text-xs">Token name
                  <input className={inputClass} maxLength={100} onChange={(event) => setTokenName(event.target.value)} required value={tokenName} />
                </label>
                <label className="grid gap-1 text-xs">Token kind
                  <select className={inputClass} onChange={(event) => setTokenKind(event.target.value)} value={tokenKind}>
                    <option value="personal">Personal</option>
                    {canManageWebhooks && <option value="service">Service</option>}
                  </select>
                </label>
                {tokenKind === 'service' && (
                  <label className="grid gap-1 text-xs">Service role
                    <select className={inputClass} onChange={(event) => setTokenRole(event.target.value)} value={tokenRole}>
                      <option value="viewer">Viewer</option>
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>
                )}
                <fieldset className="grid gap-1 sm:col-span-2">
                  <legend className="text-xs">Scopes</legend>
                  <div className="flex flex-wrap gap-3">
                    {['read', 'write', 'admin'].map((scope) => (
                      <label className="flex items-center gap-1 text-sm" key={scope}>
                        <input checked={tokenScopes.includes(scope)} onChange={() => toggleScope(scope)} type="checkbox" />
                        {scope}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {project && (
                  <label className="flex items-center gap-2 text-sm sm:col-span-2">
                    <input checked={limitToProject} onChange={(event) => setLimitToProject(event.target.checked)} type="checkbox" />
                    Limit token to current project ({project.name})
                  </label>
                )}
                <button className={buttonClass} disabled={busy || !tokenScopes.length} type="submit">Create token</button>
              </form>
              {tokens.length === 0
                ? <p className="text-sm text-slate-600 dark:text-slate-300">No API tokens yet.</p>
                : <ul className="grid gap-2">{tokens.map((token) => (
                  <li className="flex flex-wrap items-center gap-2 text-sm" key={token.id}>
                    <span className="mr-auto">{token.name} · {token.kind} · {token.scopes.join(', ')}{token.revokedAt ? ' · revoked' : ''}</span>
                    {!token.revokedAt && <button className={buttonClass} disabled={busy} onClick={() => revokeToken(token.id)} type="button">Revoke {token.name}</button>}
                  </li>
                ))}</ul>}
            </section>

            <section aria-labelledby="webhook-title" className="grid gap-3 border-t border-slate-200 pt-3 dark:border-[#343b47]">
              <h4 className="text-sm font-semibold" id="webhook-title">Webhooks</h4>
              {canManageWebhooks && (
                <form className="grid gap-2 sm:grid-cols-2" onSubmit={createWebhook}>
                  <label className="grid gap-1 text-xs">Webhook name
                    <input className={inputClass} maxLength={100} onChange={(event) => setWebhookName(event.target.value)} required value={webhookName} />
                  </label>
                  <label className="grid gap-1 text-xs">HTTPS endpoint
                    <input className={inputClass} onChange={(event) => setWebhookUrl(event.target.value)} placeholder="https://example.com/hooks/cortex" required type="url" value={webhookUrl} />
                  </label>
                  <fieldset className="grid gap-1 sm:col-span-2">
                    <legend className="text-xs">Events</legend>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {webhookEventOptions.map((eventName) => (
                        <label className="flex items-center gap-1 text-xs" key={eventName}>
                          <input
                            checked={webhookEvents.includes(eventName)}
                            onChange={() => setWebhookEvents((current) => current.includes(eventName)
                              ? current.filter((item) => item !== eventName)
                              : [...current, eventName])}
                            type="checkbox"
                          />
                          {eventName}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <button className={buttonClass} disabled={busy || !webhookEvents.length} type="submit">Add webhook</button>
                </form>
              )}
              {endpoints.length === 0
                ? <p className="text-sm text-slate-600 dark:text-slate-300">No webhook endpoints yet.</p>
                : <ul className="grid gap-3">{endpoints.map((endpoint) => (
                  <li className="grid gap-2 rounded border border-slate-200 p-2 text-sm dark:border-[#343b47]" key={endpoint.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-auto">{endpoint.name} · {endpoint.active ? 'Active' : 'Paused'} · {endpoint.events.join(', ')}</span>
                      {canManageWebhooks && (
                        <>
                          <button className={buttonClass} disabled={busy} onClick={() => toggleWebhook(endpoint)} type="button">
                            {endpoint.active ? 'Pause' : 'Resume'}
                          </button>
                          <button className={buttonClass} disabled={busy} onClick={() => testWebhook(endpoint.id)} type="button">Send test</button>
                        </>
                      )}
                      <button className={buttonClass} onClick={() => loadDeliveryLog(endpoint.id)} type="button">Delivery log</button>
                    </div>
                    {selectedDeliveryLog?.endpointId === endpoint.id && (
                      selectedDeliveryLog.deliveries.length
                        ? <ul aria-label={`${endpoint.name} delivery attempts`} className="grid gap-1">
                          {selectedDeliveryLog.deliveries.map((delivery) => (
                            <li className="flex flex-wrap items-center gap-2 text-xs" key={delivery.id}>
                              <span className="mr-auto">Attempt {delivery.attempt_number} · HTTP {delivery.response_status || 'not delivered'} · {delivery.error || delivery.state}</span>
                              {canManageWebhooks && <button className={buttonClass} disabled={busy} onClick={() => resendDelivery(endpoint.id, delivery.delivery_id)} type="button">Resend</button>}
                            </li>
                          ))}
                        </ul>
                        : <p className="text-xs text-slate-600 dark:text-slate-300">No delivery attempts yet.</p>
                    )}
                  </li>
                ))}</ul>}
              {!canManageWebhooks && <p className="text-sm text-amber-800 dark:text-amber-200">Webhook management is limited to workspace Admins and Owners.</p>}
            </section>
          </>
        )}
        {oneTimeSecret && (
          <div className="grid gap-1 rounded bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" role="alert">
            <strong>Copy this secret now. It will not be shown again.</strong>
            <code className="break-all">{oneTimeSecret}</code>
            <button className={buttonClass} onClick={() => setOneTimeSecret('')} type="button">Dismiss secret</button>
          </div>
        )}
      </div>
    </details>
  );
}
