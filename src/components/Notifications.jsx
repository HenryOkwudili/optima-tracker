import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import Icon from './Icon.jsx';
import { formatDate, isOverdue, taskNumber } from '../utils.js';

export default function Notifications({
  tasks, canWrite, members, labels, workspaceId, onPatch, onOpen, onClose,
  notifications = [], notificationError = '', notificationLoading = false,
  unreadCount = 0, onMarkRead, onMarkAllRead,
}) {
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
        <div><h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Notifications</h2><p className="text-xs text-slate-600 dark:text-slate-400">{unreadCount} unread · {overdue.length} overdue tasks</p></div>
        <button aria-label="Close notifications" className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-[#242a33]" onClick={onClose} type="button"><Icon className="size-4" name="close" /></button>
      </div>
      <section aria-label="In-app notifications" className="border-b border-slate-100 p-2 dark:border-[#242a33]">
        <div className="flex items-center justify-between px-3 py-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent notifications</h3>
          <button className="text-xs font-medium text-blue-700 underline disabled:text-slate-400 dark:text-blue-300" disabled={!unreadCount} onClick={onMarkAllRead} type="button">Mark all read</button>
        </div>
        {notificationLoading && <p className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300" role="status">Loading notifications…</p>}
        {notificationError && <p className="px-3 py-2 text-sm text-red-700 dark:text-red-300" role="alert">{notificationError}</p>}
        {!notificationLoading && !notificationError && notifications.length === 0 && <p className="px-3 py-2 text-sm text-slate-600 dark:text-slate-300">No notifications yet.</p>}
        <ul className="grid gap-1">
          {notifications.slice(0, 10).map((item) => {
            const eventText = ({
              assignment: 'assigned you to',
              comment: 'commented on a task you watch',
              invitation: 'accepted your workspace invitation',
              mention: 'mentioned you on',
              status: 'changed status on a task you watch',
            })[item.notification_type] || 'updated';
            const taskLabel = `${item.project_key || ''}${item.project_number ? `-${item.project_number}` : ''} · ${item.task_title || 'Task'}`;
            return (
              <li className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${item.read_at ? 'text-slate-600 dark:text-slate-300' : 'bg-blue-50 text-slate-900 dark:bg-blue-950/30 dark:text-slate-100'}`} key={item.id}>
                <div className="min-w-0 flex-1">
                  <p><span className="font-semibold">{item.actor_name || 'A teammate'}</span> {item.notification_type === 'invitation' ? `${eventText} to ${item.workspace_name}.` : `${eventText}:`}</p>
                  {item.task_id && <a className="mt-1 inline-block font-medium text-blue-700 underline dark:text-blue-300" href={`/?project=${encodeURIComponent(item.project_id)}&task=${encodeURIComponent(item.task_id)}`}>{taskLabel}</a>}
                  <time className="mt-1 block text-slate-600 dark:text-slate-400">{new Date(item.created_at).toLocaleString()}</time>
                </div>
                {!item.read_at && <button aria-label="Mark notification read" className="shrink-0 rounded px-2 py-1 font-medium text-blue-700 underline dark:text-blue-300" onClick={() => onMarkRead(item.id)} type="button">Read</button>}
              </li>
            );
          })}
        </ul>
      </section>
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
          {!activityLoading && !activityError && activity.map((item) => (
              <article className="rounded-lg px-3 py-2 text-xs text-slate-700 dark:text-slate-200" key={item.id}>
                <p><span className="font-semibold">{item.actor_name}</span> {item.action} <span className="font-medium">{fieldName(item.field)}</span> in {item.project_key}</p>
                {item.before_value !== null && <p className="mt-1 break-words text-slate-600 dark:text-slate-300">{displayValue(item.field, item.before_value)} → {displayValue(item.field, item.after_value)}</p>}
                {item.before_value === null && item.after_value !== null && <p className="mt-1 break-words text-slate-600 dark:text-slate-300">{displayValue(item.field, item.after_value)}</p>}
                <a className="mt-1 block font-medium text-blue-700 underline dark:text-blue-300" href={`/?project=${encodeURIComponent(item.project_id)}&task=${encodeURIComponent(item.task_id)}`}>{item.project_key}-{item.project_number} · {item.task_title || 'Task'}</a>
                <time className="ml-2 text-slate-600 dark:text-slate-400">{new Date(item.created_at).toLocaleString()}</time>
              </article>
          ))}
        </div>
      </section>
    </div>
  );
}
