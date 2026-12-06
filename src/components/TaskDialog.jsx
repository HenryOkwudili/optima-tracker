import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api.js';
import Icon from './Icon.jsx';
import MarkdownContent from './MarkdownContent.jsx';
import TaskCustomFieldsPanel from './TaskCustomFieldsPanel.jsx';
import TaskRelationshipsPanel from './TaskRelationshipsPanel.jsx';
import TaskAttachmentsPanel from './TaskAttachmentsPanel.jsx';
import { PRIORITIES, STATUSES, toDateInput } from '../utils.js';

const blankTask = (status = 'todo', day = toDateInput()) => ({
  title: '', ws: '', owner: '', watcher: '', priority: 'med',
  status, startDate: '', day, due: '', note: '', assigneeId: '',
  estimateMinutes: '', storyPoints: '',
});

async function loadTaskCollaboration(taskId, workspaceId) {
  const [commentResult, historyResult] = await Promise.all([
    apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/comments`, { workspaceId }),
    apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/history`, { workspaceId }),
  ]);
  if (!Array.isArray(commentResult.comments) || !Array.isArray(historyResult.history)) {
    throw new Error('Task comments and history could not be loaded.');
  }
  return { comments: commentResult.comments, history: historyResult.history };
}

export default function TaskDialog({ task, workstreams, owners, members, labels, canWrite, currentUserId, workspaceRole, defaultDay, workspaceId, onClose, onSave, onDelete, onToggleWatch, onDataChanged, saving, optionsLoading }) {
  const [form, setForm] = useState(() => task ? { ...blankTask(task.status, defaultDay), ...task } : blankTask('todo', defaultDay));
  const [error, setError] = useState('');
  const [panelError, setPanelError] = useState('');
  const [panelLoading, setPanelLoading] = useState(Boolean(task?.id));
  const [comments, setComments] = useState([]);
  const [history, setHistory] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState('');
  const [editCommentText, setEditCommentText] = useState('');
  const [mentionQuery, setMentionQuery] = useState(null);
  const commentInput = useRef(null);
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
    let loading = false;
    const refresh = async (initial = false) => {
      if (loading) return;
      loading = true;
      if (initial) setPanelLoading(true);
      try {
        const result = await loadTaskCollaboration(task.id, workspaceId);
        if (active) {
          setComments(result.comments);
          setHistory(result.history);
          setPanelError('');
        }
      } catch (loadError) {
        if (active) setPanelError(loadError.message);
      } finally {
        loading = false;
        if (active && initial) setPanelLoading(false);
      }
    };
    refresh(true);
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [task?.id, workspaceId]);

  useEffect(() => {
    setForm(task ? { ...blankTask(task.status, defaultDay), ...task } : blankTask('todo', defaultDay));
    setWatching(Boolean(task?.watching));
    setEditingCommentId('');
    setMentionQuery(null);
  }, [task?.id, defaultDay]);

  function change(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function reloadCollaboration() {
    const result = await loadTaskCollaboration(task.id, workspaceId);
    setComments(result.comments);
    setHistory(result.history);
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
      await reloadCollaboration();
      await onDataChanged?.();
      setCommentText('');
      setMentionQuery(null);
    } catch (requestError) {
      setPanelError(requestError.message);
    } finally {
      setCommentBusy(false);
    }
  }

  function updateMentionQuery(event) {
    const { value, selectionStart } = event.target;
    setCommentText(value);
    const match = value.slice(0, selectionStart).match(/(?:^|[\s([{])@([^\s@]*)$/u);
    setMentionQuery(match ? match[1] : null);
  }

  function insertMention(member) {
    const input = commentInput.current;
    if (!input) return;
    const cursor = input.selectionStart;
    const before = commentText.slice(0, cursor);
    const match = before.match(/(?:^|[\s([{])@([^\s@]*)$/u);
    if (!match) return;
    const mentionStart = cursor - match[1].length - 1;
    const next = `${commentText.slice(0, mentionStart)}@${member.displayName} ${commentText.slice(cursor)}`;
    setCommentText(next);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      input.focus();
      const nextCursor = mentionStart + member.displayName.length + 2;
      input.setSelectionRange(nextCursor, nextCursor);
    });
  }

  async function saveCommentEdit(commentId) {
    if (!editCommentText.trim() || commentBusy) return;
    setCommentBusy(true);
    setPanelError('');
    try {
      await apiRequest(`/api/comments/${encodeURIComponent(commentId)}`, {
        method: 'PATCH',
        body: { body: editCommentText.trim() },
        workspaceId,
      });
      await reloadCollaboration();
      await onDataChanged?.();
      setEditingCommentId('');
      setEditCommentText('');
    } catch (requestError) {
      setPanelError(requestError.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function deleteComment(commentId) {
    if (commentBusy || !window.confirm('Delete this comment?')) return;
    setCommentBusy(true);
    setPanelError('');
    try {
      await apiRequest(`/api/comments/${encodeURIComponent(commentId)}`, {
        method: 'DELETE',
        workspaceId,
      });
      await reloadCollaboration();
      await onDataChanged?.();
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
            <TaskCustomFieldsPanel
              canWrite={canWrite}
              onChanged={onDataChanged}
              task={task}
              workspaceId={workspaceId}
            />
          )}
          {!isNew && (
            <TaskRelationshipsPanel
              canWrite={canWrite}
              members={members}
              onChanged={onDataChanged}
              task={task}
              workspaceId={workspaceId}
            />
          )}
          {!isNew && <TaskAttachmentsPanel canWrite={canWrite} taskId={task.id} workspaceId={workspaceId} />}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200" role="alert">{error}</p>}
          {!isNew && (
            <section className="grid gap-4 border-t border-slate-100 pt-4 dark:border-[#242a33]">
              <div>
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Comments</h3>
                {panelLoading && <p className="mt-2 text-sm text-slate-500" role="status">Loading comments and history…</p>}
                {panelError && <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">{panelError}</p>}
                {!panelLoading && !panelError && comments.length === 0 && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">No comments yet.</p>}
                <div className="mt-2 grid gap-3">
                  {comments.map((comment) => {
                    const canEdit = comment.author_id === currentUserId;
                    const canDelete = canEdit || ['admin', 'owner'].includes(workspaceRole);
                    const edited = new Date(comment.updated_at).getTime() > new Date(comment.created_at).getTime();
                    return <article className="rounded-lg bg-slate-50 p-3 dark:bg-[#181c22]" data-testid={`task-comment-${comment.id}`} key={comment.id}>
                      <div className="mb-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-medium">{comment.author_name}</span>
                        {edited && <span aria-label="Edited comment">(Edited)</span>}
                      </div>
                      {editingCommentId === comment.id ? (
                        <div className="grid gap-2">
                          <label className="sr-only" htmlFor={`edit-comment-${comment.id}`}>Edit comment</label>
                          <textarea className="min-h-20 rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" id={`edit-comment-${comment.id}`} maxLength={5000} onChange={(event) => setEditCommentText(event.target.value)} value={editCommentText} />
                          <div className="flex justify-end gap-2">
                            <button className="rounded px-2 py-1 text-xs" onClick={() => setEditingCommentId('')} type="button">Cancel edit</button>
                            <button className="rounded bg-[#86bc25] px-2 py-1 text-xs font-semibold text-slate-950 disabled:opacity-50" disabled={!editCommentText.trim() || commentBusy} onClick={() => saveCommentEdit(comment.id)} type="button">{commentBusy ? 'Saving…' : 'Save comment'}</button>
                          </div>
                        </div>
                      ) : <MarkdownContent>{comment.body}</MarkdownContent>}
                      {editingCommentId !== comment.id && (canEdit || canDelete) && <div className="mt-2 flex justify-end gap-2">
                        {canEdit && <button className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-[#242a33]" disabled={commentBusy} onClick={() => { setEditingCommentId(comment.id); setEditCommentText(comment.body); }} type="button">Edit comment</button>}
                        {canDelete && <button className="rounded px-2 py-1 text-xs text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30" disabled={commentBusy} onClick={() => deleteComment(comment.id)} type="button">Delete comment</button>}
                      </div>}
                    </article>;
                  })}
                </div>
                {canWrite && <div className="mt-3 grid gap-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300" htmlFor="task-comment">Add a comment</label>
                  <div className="relative">
                    <textarea className="min-h-20 w-full rounded-lg border border-slate-200 bg-transparent p-3 text-sm dark:border-[#343b47] dark:text-slate-100" id="task-comment" maxLength={5000} onChange={updateMentionQuery} ref={commentInput} value={commentText} />
                    {mentionQuery !== null && members.some((member) => member.displayName.toLocaleLowerCase().startsWith(mentionQuery.toLocaleLowerCase())) && (
                      <div aria-label="Mention suggestions" className="absolute bottom-1 left-1 z-10 grid max-h-40 w-64 overflow-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-[#343b47] dark:bg-[#14171c]" role="listbox">
                        {members.filter((member) => member.displayName.toLocaleLowerCase().startsWith(mentionQuery.toLocaleLowerCase())).map((member) => (
                          <button aria-selected="false" className="rounded px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-[#242a33]" key={member.id} onMouseDown={(event) => event.preventDefault()} onClick={() => insertMention(member)} role="option" type="button">{member.displayName}</button>
                        ))}
                      </div>
                    )}
                  </div>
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
