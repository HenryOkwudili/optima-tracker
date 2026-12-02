import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import Icon from './Icon.jsx';
import { formatDate, isOverdue, taskNumber } from '../utils.js';

export default function Notifications({ tasks, canWrite, members, labels, workspaceId, onPatch, onOpen, onClose }) {
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState('');
  const overdue = tasks.filter((task) => isOverdue(task)).sort((a, b) => `${a.day} ${a.due}`.localeCompare(`${b.day} ${b.due}`));

  useEffect(() => {
    let active = true;
    setActivityLoading(true);
    setActivityError('');
    apiRequest('/api/tasks/activity', { workspaceId })
      .then((result) => {
        if (!Array.isArray(result.activity)) throw new Error('Task activity could not be loaded.');
        if (active) setActivity(result.activity);
      })
      .catch((error) => {
        if (active) setActivityError(error.message);
      })
      .finally(() => {
        if (active) setActivityLoading(false);
      });
    return () => { active = false; };
  }, [workspaceId]);

  function displayValue(field, value) {
    if (value === null || value === undefined) return '—';
    const memberName = (id) => members.find((member) => member.id === id)?.displayName || 'Former member';
    const labelName = (id) => labels.find((label) => label.id === id)?.name || 'Removed label';
    if (field === 'assigneeId' || field === 'reporterId') return memberName(value);
    if (field === 'assignees') return Array.isArray(value) ? value.map(memberName).join(', ') || 'Unassigned' : String(value);
    if (field === 'labels' || field === 'labelIds') return Array.isArray(value) ? value.map(labelName).join(', ') || 'No labels' : String(value);
    if (field === 'comment' && typeof value === 'object') return value.body || 'Comment';
    if (field === 'task' && typeof value === 'object') return value.title || 'Task';
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  function fieldName(field) {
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
    <div className="absolute right-0 top-12 z-30 w-[min(360px,calc(100vw-32px))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-[#343b47] dark:bg-[#14171c]" role="region" aria-label="Overdue notifications">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-[#242a33]">
        <div><h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Overdue tasks</h2><p className="text-xs text-slate-600 dark:text-slate-400">{overdue.length} need attention</p></div>
        <button aria-label="Close notifications" className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-[#242a33]" onClick={onClose} type="button"><Icon className="size-4" name="close" /></button>
      </div>
      <div className="max-h-[55vh] overflow-y-auto p-2">
        {overdue.map((task) => (
          <div className="rounded-lg p-3 hover:bg-slate-50 dark:hover:bg-[#181c22]" key={task.id}>
            <button className="block w-full text-left" onClick={() => onOpen(task)} type="button">
              <span className="font-mono text-[10px] text-slate-600 dark:text-slate-400">{taskNumber(task)}</span>
              <span className="ml-2 text-sm font-medium text-slate-800 dark:text-slate-100">{task.title}</span>
              <span className="mt-1 block text-xs text-red-600 dark:text-red-400">Due {task.due} · {formatDate(task.day)} · {task.owner || 'Unassigned'}</span>
              {task.escalatedAt && <span className="mt-1 block text-[11px] text-slate-400">Escalated to {task.escalatedTo || task.watcher}</span>}
            </button>
            <div className="mt-2 flex gap-2">
              {canWrite && <button className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 dark:border-[#343b47] dark:text-slate-300" onClick={() => onPatch(task, task.escalatedAt ? { escalatedAt: null, escalatedTo: null } : { escalatedAt: Date.now(), escalatedTo: task.watcher || '' })} type="button">{task.escalatedAt ? 'Undo escalation' : 'Mark escalated'}</button>}
              <button className="rounded-md px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#242a33]" onClick={() => onOpen(task)} type="button">View task</button>
            </div>
          </div>
        ))}
        {!overdue.length && <div className="px-4 py-8 text-center"><Icon className="mx-auto size-5 text-lime-600" name="check" /><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">You’re all caught up.</p></div>}
      </div>
      <section aria-labelledby="task-activity-heading" className="border-t border-slate-100 dark:border-[#242a33]">
        <div className="px-4 py-3"><h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100" id="task-activity-heading">Recent task activity</h3></div>
        <div className="max-h-56 overflow-y-auto px-2 pb-2">
          {activityLoading && <p className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300" role="status">Loading activity…</p>}
          {activityError && <p className="px-3 py-2 text-sm text-red-700 dark:text-red-300" role="alert">{activityError}</p>}
          {!activityLoading && !activityError && activity.length === 0 && <p className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">No recent task activity.</p>}
          {!activityLoading && !activityError && activity.map((item) => {
            const task = tasks.find((current) => current.id === item.task_id);
            return (
              <article className="rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-200" key={item.id}>
                <p><span className="font-semibold">{item.actor_name}</span> {item.action} <span className="font-medium">{fieldName(item.field)}</span></p>
                {item.before_value !== null && <p className="mt-1 break-words text-slate-600 dark:text-slate-300">{displayValue(item.field, item.before_value)} → {displayValue(item.field, item.after_value)}</p>}
                {item.before_value === null && item.after_value !== null && <p className="mt-1 break-words text-slate-600 dark:text-slate-300">{displayValue(item.field, item.after_value)}</p>}
                <button className="mt-1 text-left font-medium text-blue-700 underline dark:text-blue-300 disabled:no-underline disabled:opacity-70" disabled={!task} onClick={() => task && onOpen(task)} type="button">{item.task_title || 'Task'}</button>
                <time className="ml-2 text-slate-600 dark:text-slate-400">{new Date(item.created_at).toLocaleString()}</time>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
