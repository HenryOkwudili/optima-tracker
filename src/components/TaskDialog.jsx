import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import Icon from './Icon.jsx';
import MarkdownContent from './MarkdownContent.jsx';
import { PRIORITIES, STATUSES, toDateInput } from '../utils.js';

const blankTask = (status = 'todo', day = toDateInput()) => ({
  title: '', ws: '', owner: '', watcher: '', priority: 'med',
  status, startDate: '', day, due: '', note: '', assigneeId: '',
  estimateMinutes: '', storyPoints: '',
});

export default function TaskDialog({ task, subtasks, workstreams, owners, members, labels, canWrite, defaultDay, workspaceId, onClose, onSave, onDelete, onAddSubtask, onUpdateSubtask, onDeleteSubtask, onToggleWatch, saving, optionsLoading }) {
  const [form, setForm] = useState(() => task ? { ...blankTask(task.status, defaultDay), ...task } : blankTask('todo', defaultDay));
  const [newSubtask, setNewSubtask] = useState('');
  const [error, setError] = useState('');
  const [panelError, setPanelError] = useState('');
  const [panelLoading, setPanelLoading] = useState(Boolean(task?.id));
  const [comments, setComments] = useState([]);
  const [history, setHistory] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [watching, setWatching] = useState(Boolean(task?.watching));
  const [copied, setCopied] = useState(false);
  const isNew = !task?.id;
  const workstreamOptions = form.ws && !workstreams.includes(form.ws) ? [form.ws, ...workstreams] : workstreams;
  const ownerOptions = form.owner && !owners.includes(form.owner) ? [form.owner, ...owners] : owners;

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose();
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        document.getElementById('task-form')?.requestSubmit();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!task?.id) {
      setPanelLoading(false);
      setComments([]);
      setHistory([]);
      setPanelError('');
      return;
    }
    let active = true;
    setPanelLoading(true);
    setPanelError('');
    Promise.all([
      apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/comments`, { workspaceId }),
      apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/history`, { workspaceId }),
    ]).then(([commentResult, historyResult]) => {
      if (!active) return;
      if (!Array.isArray(commentResult.comments) || !Array.isArray(historyResult.history)) {
        throw new Error('Task comments and history could not be loaded.');
      }
      setComments(commentResult.comments);
      setHistory(historyResult.history);
    }).catch((loadError) => {
      if (active) setPanelError(loadError.message);
    }).finally(() => {
      if (active) setPanelLoading(false);
    });
    return () => { active = false; };
  }, [task?.id, workspaceId]);

  useEffect(() => {
    setForm(task ? { ...blankTask(task.status, defaultDay), ...task } : blankTask('todo', defaultDay));
    setWatching(Boolean(task?.watching));
  }, [task?.id, defaultDay]);

  function change(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      await onSave({
        title: form.title.trim(),
        ws: form.ws,
        owner: form.owner.trim(),
        watcher: form.watcher.trim(),
        priority: form.priority,
        status: form.status,
        startDate: form.startDate,
        day: form.day,
        due: form.due,
        note: form.note.trim(),
        assigneeId: form.assigneeId || null,
        estimateMinutes: form.estimateMinutes === '' ? null : Number(form.estimateMinutes),
        storyPoints: form.storyPoints === '' ? null : Number(form.storyPoints),
        labelIds: form.labelIds || task?.labelIds || [],
      });
    } catch (saveError) {
      setError(saveError.message);
    }
  }

  async function addSubtask(event) {
    event.preventDefault();
    const title = newSubtask.trim();
    if (!title) return;
    try {
      await onAddSubtask(title);
      setNewSubtask('');
    } catch (saveError) {
      setError(saveError.message);
    }
  }

  async function addComment() {
    const body = commentText.trim();
    if (!body || commentBusy) return;
    setCommentBusy(true);
    setPanelError('');
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/comments`, {
        method: 'POST',
        body: { body },
        workspaceId,
      });
      const [commentResult, historyResult] = await Promise.all([
        apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/comments`, { workspaceId }),
        apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/history`, { workspaceId }),
      ]);
      if (!Array.isArray(commentResult.comments) || !Array.isArray(historyResult.history)) {
        throw new Error('Task comments and history could not be loaded.');
      }
      setComments(commentResult.comments);
      setHistory(historyResult.history);
      setCommentText('');
    } catch (requestError) {
      setPanelError(requestError.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function copyTaskLink() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('task', task.id);
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
    } catch (copyError) {
      setPanelError(`Could not copy the task link: ${copyError.message}`);
    }
  }

  async function toggleWatch() {
    const next = !watching;
    try {
      await onToggleWatch(next);
      setWatching(next);
    } catch (watchError) {
      setPanelError(watchError.message);
    }
  }

  function displayHistoryValue(field, value) {
    if (value === null || value === undefined) return '—';
    const displayMember = (id) => members.find((member) => member.id === id)?.displayName || 'Former member';
    const displayLabel = (id) => labels.find((label) => label.id === id)?.name || 'Removed label';
    if (field === 'assigneeId' || field === 'reporterId') return displayMember(value);
    if (field === 'assignees') return Array.isArray(value) ? value.map(displayMember).join(', ') || 'Unassigned' : String(value);
    if (field === 'labels' || field === 'labelIds') return Array.isArray(value) ? value.map(displayLabel).join(', ') || 'No labels' : String(value);
    if (field === 'comment' && typeof value === 'object') return value.body || 'Comment';
    if (field === 'task' && typeof value === 'object') return value.title || 'Task';
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  function displayHistoryField(field) {
    return ({
      assigneeId: 'Assignee',
      assignees: 'Assignees',
      day: 'Due date',
      due: 'Due time',
      estimateMinutes: 'Estimate',
      labelIds: 'Labels',
      note: 'Description',
      reporterId: 'Reporter',
      startDate: 'Start date',
      storyPoints: 'Story points',
      title: 'Title',
      watching: 'Watch state',
      ws: 'Workstream',
    })[field] || field;
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form aria-labelledby="task-dialog-title" aria-modal="true" className="my-auto flex max-h-[min(90vh,850px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#343b47] dark:bg-[#14171c]" id="task-form" onSubmit={submit} role="dialog">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#242a33]">
          <div><p className="text-xs text-slate-600 dark:text-slate-400">{isNew ? 'Cortex Tracker / New task' : `Task ${String(task.n || '').padStart(3, '0')}`}</p><h2 className="mt-1 font-semibold text-slate-900 dark:text-white" id="task-dialog-title">{isNew ? 'Create task' : 'Task details'}</h2></div>
          <div className="flex items-center gap-1">
            {!isNew && <button aria-label={copied ? 'Task link copied' : 'Copy task link'} className="rounded-lg px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40" onClick={copyTaskLink} type="button">{copied ? 'Task link copied' : 'Copy task link'}</button>}
            {!isNew && <button aria-label={watching ? 'Stop watching task' : 'Watch task'} aria-pressed={watching} className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#242a33]" onClick={toggleWatch} type="button">{watching ? 'Stop watching task' : 'Watch task'}</button>}
            <button aria-label="Close dialog" className="grid size-8 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#242a33]" onClick={onClose} type="button"><Icon name="close" /></button>
          </div>
        </div>
        <div className="grid gap-5 overflow-y-auto p-5">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Task name
            <input autoFocus className="mt-2 w-full border-0 border-b border-slate-200 bg-transparent px-0 py-2 text-xl font-semibold text-slate-950 placeholder:text-slate-300 dark:border-[#343b47] dark:text-white dark:placeholder:text-slate-600" disabled={!canWrite} maxLength={300} onChange={(event) => change('title', event.target.value)} placeholder="What needs to be done?" required value={form.title} />
          </label>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Description
            <textarea className="mt-2 min-h-24 w-full resize-y rounded-lg border border-slate-200 bg-transparent p-3 text-sm text-slate-800 placeholder:text-slate-400 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} maxLength={5000} onChange={(event) => change('note', event.target.value)} placeholder="Description, blockers, or who you are waiting on" value={form.note} />
          </label>
          {form.note && <section aria-label="Description preview" className="rounded-lg bg-slate-50 p-3 dark:bg-[#181c22]"><MarkdownContent>{form.note}</MarkdownContent></section>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Status<select className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('status', event.target.value)} value={form.status}>{STATUSES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Priority<select className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('priority', event.target.value)} value={form.priority}>{PRIORITIES.map((value) => <option key={value} value={value}>{value === 'med' ? 'Medium' : value[0].toUpperCase() + value.slice(1)}</option>)}</select></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Workstream<select className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('ws', event.target.value)} value={form.ws}><option value="">No workstream</option>{workstreamOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Due date<input className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('day', event.target.value)} type="date" value={form.day || ''} /></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Start date<input className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('startDate', event.target.value)} type="date" value={form.startDate || ''} /></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Assignee<select className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite || optionsLoading} onChange={(event) => change('assigneeId', event.target.value)} value={form.assigneeId || ''}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}</select></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Owner<select className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('owner', event.target.value)} value={form.owner}><option value="">Unassigned</option>{ownerOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Due time<input className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} onChange={(event) => change('due', event.target.value)} type="time" value={form.due} /></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Estimate (minutes)<input className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} min="0" onChange={(event) => change('estimateMinutes', event.target.value)} step="1" type="number" value={form.estimateMinutes ?? ''} /></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Story points<input className="h-10 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-800 dark:border-[#343b47] dark:text-slate-100" disabled={!canWrite} min="0" onChange={(event) => change('storyPoints', event.target.value)} step="0.5" type="number" value={form.storyPoints ?? ''} /></label>
            <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 sm:col-span-2">Reporter<input className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 dark:border-[#343b47] dark:bg-[#181c22] dark:text-slate-300" readOnly value={form.reporterName || 'Set when task is created'} /></label>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">Labels</legend>
              {optionsLoading && <p className="text-xs text-slate-500">Loading labels…</p>}
              {!optionsLoading && labels.length === 0 && <p className="text-xs text-slate-500">No labels are available for this project.</p>}
              <div className="flex flex-wrap gap-2">
                {labels.map((label) => {
                  const selected = (form.labelIds || task?.labelIds || []).includes(label.id);
                  return <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2 py-1 text-xs dark:border-[#343b47]" key={label.id}><input checked={selected} disabled={!canWrite} onChange={(event) => change('labelIds', event.target.checked ? [...(form.labelIds || task?.labelIds || []), label.id] : (form.labelIds || task?.labelIds || []).filter((id) => id !== label.id))} type="checkbox" />{label.name}</label>;
                })}
              </div>
            </fieldset>
          </div>
          {!isNew && (
            <section className="border-t border-slate-100 pt-4 dark:border-[#242a33]">
              <h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Subtasks <span className="font-normal text-slate-600 dark:text-slate-400">{subtasks.filter((item) => item.done).length}/{subtasks.length}</span></h3>
              <div className="grid gap-2">
                {subtasks.map((subtask) => (
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 sm:flex" key={subtask.id}>
                    <input aria-label={`Complete ${subtask.title}`} checked={subtask.done} className="size-4 accent-[#86bc25]" disabled={!canWrite} onChange={(event) => onUpdateSubtask(subtask, { done: event.target.checked })} type="checkbox" />
                    <input aria-label="Subtask title" className={`min-w-0 flex-1 border-b border-transparent bg-transparent py-1 text-sm text-slate-700 focus:border-slate-300 dark:text-slate-300 dark:focus:border-[#343b47] ${subtask.done ? 'text-slate-600 dark:text-slate-400 line-through' : ''}`} defaultValue={subtask.title} onBlur={(event) => { const title = event.target.value.trim(); if (title && title !== subtask.title) onUpdateSubtask(subtask, { title }); else if (!title) event.currentTarget.value = subtask.title; }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
                    <select aria-label={`Owner for ${subtask.title}`} className="col-start-2 col-end-4 w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 text-xs text-slate-600 dark:border-[#343b47] dark:text-slate-300 sm:max-w-28 sm:w-auto" disabled={!canWrite} onChange={(event) => onUpdateSubtask(subtask, { owner: event.target.value })} value={subtask.owner || ''}>
                      <option value="">Unassigned</option>
                      {(subtask.owner && !owners.includes(subtask.owner) ? [subtask.owner, ...owners] : owners).map((owner) => <option key={owner}>{owner}</option>)}
                    </select>
                    <button aria-label={`Delete ${subtask.title}`} className="grid size-7 place-items-center rounded text-slate-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-red-950/40" disabled={!canWrite} onClick={() => onDeleteSubtask(subtask)} type="button"><Icon className="size-3.5" name="trash" /></button>
                  </div>
                ))}
                <div className="mt-1 flex gap-2">
                  <input aria-label="New subtask" className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-transparent px-3 text-sm dark:border-[#343b47] dark:text-slate-100" maxLength={300} onChange={(event) => setNewSubtask(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addSubtask(event); } }} placeholder="Add a subtask" value={newSubtask} />
                  <button className="rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 disabled:opacity-40 dark:border-[#343b47] dark:text-slate-200" disabled={!newSubtask.trim() || !canWrite} onClick={addSubtask} type="button">Add</button>
                </div>
              </div>
            </section>
          )}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200" role="alert">{error}</p>}
          {!isNew && (
            <section className="grid gap-4 border-t border-slate-100 pt-4 dark:border-[#242a33]">
              <div>
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Comments</h3>
                {panelLoading && <p className="mt-2 text-sm text-slate-500" role="status">Loading comments and history…</p>}
                {panelError && <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">{panelError}</p>}
                {!panelLoading && !panelError && comments.length === 0 && <p className="mt-2 text-sm text-slate-500">No comments yet.</p>}
                <div className="mt-2 grid gap-3">
                  {comments.map((comment) => <article className="rounded-lg bg-slate-50 p-3 dark:bg-[#181c22]" key={comment.id}><p className="mb-2 text-xs text-slate-600 dark:text-slate-400">{comment.author_name}</p><MarkdownContent>{comment.body}</MarkdownContent></article>)}
                </div>
                {canWrite && <div className="mt-3 grid gap-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300" htmlFor="task-comment">Add a comment</label>
                  <textarea className="min-h-20 rounded-lg border border-slate-200 bg-transparent p-3 text-sm dark:border-[#343b47] dark:text-slate-100" id="task-comment" maxLength={5000} onChange={(event) => setCommentText(event.target.value)} value={commentText} />
                  <div className="flex justify-end"><button className="rounded-lg bg-[#86bc25] px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50" disabled={!commentText.trim() || commentBusy} onClick={addComment} type="button">{commentBusy ? 'Posting…' : 'Post comment'}</button></div>
                </div>}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">History</h3>
                {!panelLoading && !panelError && history.length === 0 && <p className="mt-2 text-sm text-slate-500">No history yet.</p>}
                <ol className="mt-2 grid gap-2">
                  {history.map((item) => <li className="border-l-2 border-slate-200 pl-3 text-xs dark:border-[#343b47]" key={item.id}><span className="font-medium text-slate-700 dark:text-slate-200">{item.actor_name}</span> {item.action} <span className="font-medium">{displayHistoryField(item.field)}</span>{item.before_value !== null && <>: {displayHistoryValue(item.field, item.before_value)} →</>} {displayHistoryValue(item.field, item.after_value)} <time className="ml-1 text-slate-600 dark:text-slate-400">{new Date(item.created_at).toLocaleString()}</time></li>)}
                </ol>
              </div>
            </section>
          )}
        </div>
        <footer className="flex items-center gap-2 border-t border-slate-100 bg-slate-50 px-5 py-4 dark:border-[#242a33] dark:bg-[#181c22]">
          {!isNew && canWrite && <button className="mr-auto inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40" onClick={onDelete} type="button"><Icon className="size-4" name="trash" />Delete</button>}
          {isNew && <span className="mr-auto text-xs text-slate-600 dark:text-slate-400">Ctrl/⌘ + Enter to save</span>}
          <button className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white dark:border-[#343b47] dark:text-slate-200 dark:hover:bg-[#242a33]" onClick={onClose} type="button">Cancel</button>
          {canWrite && <button className="rounded-lg bg-[#86bc25] px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e] disabled:opacity-50" disabled={saving} type="submit">{saving ? 'Saving…' : isNew ? 'Create task' : 'Save changes'}</button>}
        </footer>
      </form>
    </div>
  );
}
