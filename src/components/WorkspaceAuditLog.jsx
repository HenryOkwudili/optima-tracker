import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

function filtersQuery(filters, offset = null) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }
  if (offset !== null) query.set('offset', String(offset));
  const value = query.toString();
  return value ? `?${value}` : '';
}

export default function WorkspaceAuditLog({ workspace, canAdmin }) {
  const [entries, setEntries] = useState([]);
  const [nextOffset, setNextOffset] = useState(null);
  const [filters, setFilters] = useState({ actor: '', action: '', target: '', from: '', to: '' });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [loading, setLoading] = useState(canAdmin);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const path = `/api/workspaces/${workspace.id}/audit-log`;

  const loadEntries = useCallback(async (nextFilters = appliedFilters, offset = 0, append = false) => {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(`${path}${filtersQuery(nextFilters, offset)}`, { workspaceId: workspace.id });
      setEntries((current) => append ? [...current, ...result.entries] : result.entries);
      setNextOffset(result.nextOffset);
    } catch (requestError) {
      setError(requestError.message || 'The audit log could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [appliedFilters, path, workspace.id]);

  useEffect(() => {
    if (canAdmin) loadEntries();
    else setLoading(false);
  }, [canAdmin, loadEntries]);

  async function exportCsv() {
    setExporting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`${path}/export.csv${filtersQuery(appliedFilters)}`, {
        credentials: 'same-origin',
        headers: { 'X-Workspace-Id': workspace.id },
      });
      if (!response.ok) {
        let body = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        throw new Error(body?.error || 'The audit log export could not be completed.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'cortex-audit-log.csv';
      link.click();
      URL.revokeObjectURL(url);
      setNotice('Audit log CSV exported.');
    } catch (requestError) {
      setError(requestError.message || 'The audit log export could not be completed.');
    } finally {
      setExporting(false);
    }
  }

  function applyFilters(event) {
    event.preventDefault();
    setAppliedFilters({ ...filters });
  }

  return (
    <section aria-labelledby="workspace-audit-title" className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h3 className="text-sm font-semibold" id="workspace-audit-title">Security audit log</h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Append-only records are retained for at least 12 months.</p>
        </div>
        {canAdmin && <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]" disabled={exporting || loading} onClick={exportCsv} type="button">{exporting ? 'Exporting…' : 'Export CSV'}</button>}
      </div>

      {!canAdmin && <p className="text-sm text-slate-600 dark:text-slate-400" role="status">Only workspace Admins and Owners can view the audit log.</p>}

      {canAdmin && (
        <>
          <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6" onSubmit={applyFilters}>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
              Actor
              <input className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" onChange={(event) => setFilters({ ...filters, actor: event.target.value })} value={filters.actor} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
              Action
              <input className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" onChange={(event) => setFilters({ ...filters, action: event.target.value })} value={filters.action} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
              Target
              <input className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" onChange={(event) => setFilters({ ...filters, target: event.target.value })} value={filters.target} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
              From date
              <input className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" onChange={(event) => setFilters({ ...filters, from: event.target.value })} type="date" value={filters.from} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">
              To date
              <input className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#15191f] dark:text-slate-100" onChange={(event) => setFilters({ ...filters, to: event.target.value })} type="date" value={filters.to} />
            </label>
            <div className="flex items-end gap-2">
              <button className="rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-[#96cc35]" type="submit">Apply filters</button>
              <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]" onClick={() => {
                const cleared = { actor: '', action: '', target: '', from: '', to: '' };
                setFilters(cleared);
                setAppliedFilters(cleared);
              }} type="button">Clear</button>
            </div>
          </form>

          {loading && <p role="status">Loading audit log…</p>}
          {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error} <button className="underline" onClick={() => loadEntries()} type="button">Retry</button></p>}
          {notice && <p className="text-sm text-green-700 dark:text-green-300" role="status">{notice}</p>}
          {!loading && !error && entries.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-400">No audit events match these filters.</p>}
          {!loading && entries.length > 0 && (
            <ul aria-label="Audit log entries" className="grid gap-2">
              {entries.map((entry) => (
                <li className="grid gap-1 rounded border border-slate-200 p-2 text-sm dark:border-[#343b47]" key={entry.id}>
                  <div className="flex flex-wrap items-center gap-x-2">
                    <strong>{entry.actor_name}</strong>
                    <span>{entry.action.replaceAll('_', ' ')}</span>
                    <span className="text-slate-600 dark:text-slate-400">{entry.result}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {entry.target_type}{entry.target_id ? ` · ${entry.target_id}` : ''} · {entry.ip_address || 'Address unavailable'} · {new Date(entry.created_at).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {!loading && nextOffset !== null && <button className="justify-self-start rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]" onClick={() => loadEntries(appliedFilters, nextOffset, true)} type="button">Load more audit events</button>}
        </>
      )}
    </section>
  );
}
