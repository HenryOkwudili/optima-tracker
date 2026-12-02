import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const relationNames = {
  blocks: 'Blocks',
  blocked_by: 'Blocked by',
  related_to: 'Related to',
  duplicates: 'Duplicates',
  duplicated_by: 'Duplicated by',
};
const statuses = [
  { value: 'todo', label: 'To do' },
  { value: 'doing', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

export default function TaskRelationshipsPanel({ task, workspaceId, members, canWrite, onChanged }) {
  const [relations, setRelations] = useState([]);
  const [subtasks, setSubtasks] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [query, setQuery] = useState('');
  const [relatedTaskId, setRelatedTaskId] = useState('');
  const [relationType, setRelationType] = useState('blocks');
  const [newSubtask, setNewSubtask] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const completed = subtasks.filter((subtask) => subtask.done).length;
  const progress = subtasks.length ? Math.round((completed / subtasks.length) * 100) : 0;

  async function load() {
    setLoading(true);
    setError('');
    try {
      const [relationResult, subtaskResult] = await Promise.all([
        apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/relations`, { workspaceId }),
        apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/subtasks`, { workspaceId }),
      ]);
      if (!Array.isArray(relationResult.relations) || !Array.isArray(subtaskResult.subtasks)) {
        throw new Error('Task relations and subtasks could not be loaded.');
      }
      setRelations(relationResult.relations);
      setSubtasks(subtaskResult.subtasks);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function loadForTask() {
      setLoading(true);
      setError('');
      try {
        const [relationResult, subtaskResult] = await Promise.all([
          apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/relations`, { workspaceId }),
          apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/subtasks`, { workspaceId }),
        ]);
        if (!Array.isArray(relationResult.relations) || !Array.isArray(subtaskResult.subtasks)) {
          throw new Error('Task relations and subtasks could not be loaded.');
        }
        if (active) {
          setRelations(relationResult.relations);
          setSubtasks(subtaskResult.subtasks);
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadForTask();
    return () => { active = false; };
  }, [task.id, workspaceId]);

  useEffect(() => {
    const search = query.trim();
    if (search.length < 2) {
      setCandidates([]);
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await apiRequest(
          `/api/tasks/${encodeURIComponent(task.id)}/relations?q=${encodeURIComponent(search)}`,
          { workspaceId },
        );
        if (active) setCandidates(Array.isArray(result.candidates) ? result.candidates : []);
      } catch (searchError) {
        if (active) setError(searchError.message);
      }
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, task.id, workspaceId]);

  async function addSubtask() {
    const title = newSubtask.trim();
    if (!title || busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/subtasks`, {
        method: 'POST',
        body: { title, assigneeId: assigneeId || null, status: 'todo' },
        workspaceId,
      });
      setNewSubtask('');
      setAssigneeId('');
      await load();
      await onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateSubtask(subtask, changes) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/subtasks/${encodeURIComponent(subtask.id)}`, {
        method: 'PATCH',
        body: { data: changes },
        workspaceId,
      });
      await load();
      await onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeSubtask(subtask) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/subtasks/${encodeURIComponent(subtask.id)}`, {
        method: 'DELETE',
        workspaceId,
      });
      await load();
      await onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function addRelation() {
    if (!relatedTaskId || busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/relations`, {
        method: 'POST',
        body: { relatedTaskId, type: relationType },
        workspaceId,
      });
      setRelatedTaskId('');
      setQuery('');
      setCandidates([]);
      await load();
      await onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeRelation(relation) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/relations/${encodeURIComponent(relation.id)}`, {
        method: 'DELETE',
        workspaceId,
      });
      await load();
      await onChanged?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={`Subtasks and relations for ${task.number || task.title}`} className="grid gap-5 border-t border-slate-100 pt-4 dark:border-[#242a33]">
      {error && <div className="flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200" role="alert">
        <span>{error}</span>
        <button className="shrink-0 underline" onClick={load} type="button">Retry</button>
      </div>}
      {loading && <p className="text-sm text-slate-500 dark:text-slate-400" role="status">Loading subtasks and relations…</p>}
      {!loading && (
        <>
          <section aria-labelledby={`subtasks-title-${task.id}`} className="grid gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100" id={`subtasks-title-${task.id}`}>
                Subtasks <span className="font-normal text-slate-600 dark:text-slate-400">{completed}/{subtasks.length} done</span>
              </h3>
              <div aria-label={`${completed} of ${subtasks.length} subtasks complete`} aria-valuemax="100" aria-valuemin="0" aria-valuenow={progress} className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" role="progressbar">
                <div className="h-full rounded-full bg-lime-600 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
            {subtasks.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">No subtasks yet.</p>}
            {subtasks.map((subtask) => (
              <div className="grid gap-2 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22] sm:grid-cols-[minmax(120px,1fr)_140px_160px_auto]" key={subtask.id}>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Subtask
                  <input aria-label={`Title for ${subtask.title}`} className="h-9 min-w-0 rounded border border-slate-200 bg-white px-2 text-sm text-slate-800 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" defaultValue={subtask.title} disabled={!canWrite || busy} maxLength={300} onBlur={(event) => {
                    const title = event.target.value.trim();
                    if (title && title !== subtask.title) updateSubtask(subtask, { title });
                    else if (!title) event.currentTarget.value = subtask.title;
                  }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Status
                  <select aria-label={`Status for ${subtask.title}`} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm text-slate-800 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!canWrite || busy} onChange={(event) => updateSubtask(subtask, { status: event.target.value })} value={subtask.status || (subtask.done ? 'done' : 'todo')}>
                    {statuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Assignee
                  <select aria-label={`Assignee for ${subtask.title}`} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm text-slate-800 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!canWrite || busy} onChange={(event) => updateSubtask(subtask, { assigneeId: event.target.value || null })} value={subtask.assigneeId || ''}>
                    <option value="">Unassigned</option>
                    {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
                  </select>
                </label>
                {canWrite && <button aria-label={`Delete ${subtask.title}`} className="self-end rounded px-2 py-2 text-sm text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40" disabled={busy} onClick={() => removeSubtask(subtask)} type="button">Delete</button>}
              </div>
            ))}
            {canWrite ? (
              <div className="grid gap-2 sm:grid-cols-[minmax(120px,1fr)_180px_auto]">
                <label className="sr-only" htmlFor={`new-subtask-${task.id}`}>New subtask</label>
                <input className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" id={`new-subtask-${task.id}`} maxLength={300} onChange={(event) => setNewSubtask(event.target.value)} placeholder="Add a subtask" value={newSubtask} />
                <label className="sr-only" htmlFor={`new-subtask-assignee-${task.id}`}>Subtask assignee</label>
                <select className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" id={`new-subtask-assignee-${task.id}`} onChange={(event) => setAssigneeId(event.target.value)} value={assigneeId}>
                  <option value="">Unassigned</option>
                  {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
                </select>
                <button className="rounded border border-slate-200 px-3 text-sm font-medium disabled:opacity-50 dark:border-[#343b47] dark:text-slate-100" disabled={busy || !newSubtask.trim()} onClick={addSubtask} type="button">{busy ? 'Saving…' : 'Add subtask'}</button>
              </div>
            ) : <p className="text-xs text-slate-500 dark:text-slate-400" role="status">Your workspace role allows read-only task access.</p>}
          </section>

          <section aria-labelledby={`relations-title-${task.id}`} className="grid gap-3">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100" id={`relations-title-${task.id}`}>Relations</h3>
            {relations.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">No relations yet.</p>}
            <ul className="grid gap-2">
              {relations.map((relation) => (
                <li className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-[#181c22]" key={relation.id}>
                  <span className="rounded bg-slate-200 px-2 py-1 text-xs font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-100">{relationNames[relation.type] || relation.type}</span>
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{relation.otherNumber || relation.otherProjectKey}</span>
                  <span>{relation.otherTitle}</span>
                  {canWrite && <button aria-label={`Remove ${relationNames[relation.type] || relation.type} relation to ${relation.otherTitle}`} className="ml-auto text-xs text-red-700 underline dark:text-red-300" disabled={busy} onClick={() => removeRelation(relation)} type="button">Remove</button>}
                </li>
              ))}
            </ul>
            {canWrite ? (
              <div className="grid gap-2 sm:grid-cols-[160px_minmax(140px,1fr)_auto]">
                <label className="sr-only" htmlFor={`relation-type-${task.id}`}>Relation type</label>
                <select className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" id={`relation-type-${task.id}`} onChange={(event) => setRelationType(event.target.value)} value={relationType}>
                  {['blocks', 'blocked_by', 'related_to', 'duplicates'].map((type) => <option key={type} value={type}>{relationNames[type]}</option>)}
                </select>
                <label className="sr-only" htmlFor={`relation-search-${task.id}`}>Find a task in this workspace</label>
                <input autoComplete="off" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" id={`relation-search-${task.id}`} onChange={(event) => setQuery(event.target.value)} placeholder="Search tasks across projects" value={query} />
                <button className="rounded border border-slate-200 px-3 text-sm font-medium disabled:opacity-50 dark:border-[#343b47] dark:text-slate-100" disabled={busy || !relatedTaskId} onClick={addRelation} type="button">{busy ? 'Saving…' : 'Add relation'}</button>
                {query.trim().length >= 2 && <div className="grid gap-1 sm:col-span-3" role="listbox" aria-label="Matching tasks">
                  {candidates.map((candidate) => (
                    <button aria-selected={relatedTaskId === candidate.id} className={`rounded px-2 py-1 text-left text-sm ${relatedTaskId === candidate.id ? 'bg-lime-100 dark:bg-lime-950/40' : 'hover:bg-slate-100 dark:hover:bg-[#242a33]'}`} key={candidate.id} onClick={() => setRelatedTaskId(candidate.id)} role="option" type="button">
                      <span className="font-mono text-xs">{candidate.number || candidate.projectKey}</span> {candidate.title}
                      <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">({candidate.projectName})</span>
                    </button>
                  ))}
                  {candidates.length === 0 && <p className="text-xs text-slate-500 dark:text-slate-400" role="status">No matching tasks found in this workspace.</p>}
                </div>}
              </div>
            ) : <p className="text-xs text-slate-500 dark:text-slate-400" role="status">Your workspace role allows read-only task access.</p>}
          </section>
        </>
      )}
    </section>
  );
}
