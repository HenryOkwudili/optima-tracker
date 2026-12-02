import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

function inputValue(value) {
  return value === null || value === undefined ? '' : value;
}

export default function TaskCustomFieldsPanel({ task, workspaceId, canWrite, onChanged }) {
  const [fields, setFields] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyFieldId, setBusyFieldId] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/custom-fields`, { workspaceId });
      if (!Array.isArray(result.fields)) throw new Error('Custom task fields could not be loaded.');
      setFields(result.fields);
      setDrafts(Object.fromEntries(result.fields.map((field) => [field.id, inputValue(field.value)])));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function loadFields() {
      setLoading(true);
      setError('');
      try {
        const result = await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/custom-fields`, { workspaceId });
        if (!Array.isArray(result.fields)) throw new Error('Custom task fields could not be loaded.');
        if (active) {
          setFields(result.fields);
          setDrafts(Object.fromEntries(result.fields.map((field) => [field.id, inputValue(field.value)])));
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadFields();
    return () => { active = false; };
  }, [task.id, workspaceId]);

  async function save(field, clear = false) {
    if (busyFieldId) return;
    const draft = drafts[field.id];
    const value = clear || draft === '' ? null
      : field.type === 'checkbox' ? Boolean(draft)
        : field.type === 'number' ? Number(draft)
          : draft;
    setBusyFieldId(field.id);
    setError('');
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/custom-fields/${field.id}`, {
        method: 'PUT',
        body: { value },
        workspaceId,
      });
      setFields((current) => current.map((item) => item.id === field.id ? { ...item, value } : item));
      setDrafts((current) => ({ ...current, [field.id]: inputValue(value) }));
      await onChanged?.();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyFieldId('');
    }
  }

  return (
    <section aria-labelledby={`custom-fields-title-${task.id}`} className="grid gap-3 border-t border-slate-100 pt-4 dark:border-[#242a33]">
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100" id={`custom-fields-title-${task.id}`}>Custom fields</h3>
      {error && <div className="flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200" role="alert">
        <span>{error}</span>
        <button className="shrink-0 underline" onClick={load} type="button">Retry</button>
      </div>}
      {loading ? <p className="text-sm text-slate-500 dark:text-slate-400" role="status">Loading custom fields…</p>
        : fields.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">No custom fields defined for this project.</p>
          : (
            <div className="grid gap-3">
              {fields.map((field) => (
                <div className="grid gap-2 sm:grid-cols-[minmax(120px,1fr)_minmax(160px,2fr)_auto_auto]" key={field.id}>
                  <label className="self-center text-sm font-medium text-slate-700 dark:text-slate-200" htmlFor={`custom-field-${field.id}`}>{field.name}</label>
                  {field.type === 'choice' ? (
                    <select aria-label={field.name} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!canWrite || busyFieldId === field.id} id={`custom-field-${field.id}`} onChange={(event) => setDrafts((current) => ({ ...current, [field.id]: event.target.value }))} value={drafts[field.id] ?? ''}>
                      <option value="">No value</option>
                      {field.choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                    </select>
                  ) : field.type === 'checkbox' ? (
                    <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                      <input aria-label={field.name} checked={Boolean(drafts[field.id])} disabled={!canWrite || busyFieldId === field.id} id={`custom-field-${field.id}`} onChange={(event) => setDrafts((current) => ({ ...current, [field.id]: event.target.checked }))} type="checkbox" />
                      Checked
                    </label>
                  ) : (
                    <input aria-label={field.name} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!canWrite || busyFieldId === field.id} id={`custom-field-${field.id}`} onChange={(event) => setDrafts((current) => ({ ...current, [field.id]: event.target.value }))} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={drafts[field.id] ?? ''} />
                  )}
                  {canWrite && <>
                    <button className="rounded border border-slate-200 px-3 py-2 text-sm disabled:opacity-50 dark:border-[#343b47]" disabled={busyFieldId === field.id || Object.is(drafts[field.id] ?? '', inputValue(field.value))} onClick={() => save(field)} type="button">{busyFieldId === field.id ? 'Saving…' : 'Save'}</button>
                    <button className="rounded border border-slate-200 px-3 py-2 text-sm disabled:opacity-50 dark:border-[#343b47]" disabled={busyFieldId === field.id || field.value === null || field.value === undefined} onClick={() => save(field, true)} type="button">Clear</button>
                  </>}
                </div>
              ))}
            </div>
          )}
      {!canWrite && !loading && fields.length > 0 && <p className="text-xs text-slate-500 dark:text-slate-400" role="status">Your workspace role allows read-only task access.</p>}
    </section>
  );
}
