import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function InboxPage({
  notifications = [],
  unreadCount = 0,
  notificationLoading = false,
  notificationError = '',
  onMarkRead,
  onMarkAllRead,
  onRetryNotifications,
}) {
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);

  async function loadInbox() {
    setLoading(true);
    setError('');
    setDenied(false);
    try {
      const inboxResult = await apiRequest('/api/me/inbox');
      if (!Array.isArray(inboxResult.reminders)) {
        throw new Error('Your inbox could not be loaded.');
      }
      setReminders(inboxResult.reminders);
    } catch (requestError) {
      setError(requestError.message || 'Inbox reminders could not be loaded.');
      setDenied(requestError.status === 403);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInbox();
  }, []);

  return (
    <div className="grid min-h-full content-start gap-5 p-5 lg:p-8">
      <header>
        <p className="text-sm text-slate-600 dark:text-slate-400">Mentions and due-date reminders</p>
        <h1 className="text-2xl font-semibold">Inbox</h1>
      </header>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{denied ? 'You do not have permission to view this inbox.' : error}</p>
        {!denied && <button className="mt-2 underline" onClick={loadInbox} type="button">Retry</button>}
      </div>}
      {loading
        ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-[#242a33] dark:bg-[#14171c] dark:text-slate-400" role="status">Loading inbox…</p>
        : <div className="grid gap-5">
          <section aria-labelledby="mention-notifications-title" className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold" id="mention-notifications-title">Notifications</h2>
              <button className="text-sm font-medium text-blue-700 underline disabled:text-slate-400 dark:text-blue-300" disabled={!unreadCount} onClick={onMarkAllRead} type="button">Mark all read</button>
            </div>
            {notificationLoading
              ? <p className="text-sm text-slate-600 dark:text-slate-400" role="status">Loading notifications…</p>
              : notificationError
                ? <div className="text-sm text-red-700 dark:text-red-300" role="alert">{notificationError} <button className="underline" onClick={() => onRetryNotifications?.()} type="button">Retry</button></div>
                : notifications.length
              ? <ul aria-label="Mention notifications" className="grid gap-2">
                {notifications.map((item) => (
                  <li className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]" key={item.id}>
                    <span className="min-w-0 flex-1">
                      {item.notification_type === 'invitation'
                        ? <span className="font-medium">{item.actor_name || 'A teammate'} accepted your invitation to {item.workspace_name}.</span>
                        : <a className="font-medium text-blue-700 underline dark:text-blue-300" href={`/?project=${encodeURIComponent(item.project_id)}&task=${encodeURIComponent(item.task_id)}`}>
                          {item.actor_name || 'A teammate'} {item.notification_type === 'mention' ? 'mentioned you on' : item.notification_type === 'assignment' ? 'assigned you to' : item.notification_type === 'status' ? 'changed status on a task you watch:' : 'commented on a task you watch:'} {item.project_key}-{item.project_number} · {item.task_title}
                        </a>}
                    <time className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{new Date(item.created_at).toLocaleString()}</time>
                    </span>
                    {!item.read_at && <button aria-label="Mark notification read" className="shrink-0 rounded px-2 py-1 text-sm font-medium text-blue-700 underline dark:text-blue-300" onClick={() => onMarkRead?.(item.id)} type="button">Read</button>}
                  </li>
                ))}
              </ul>
              : reminders.length
                ? <p className="text-sm text-slate-600 dark:text-slate-400">No new mentions.</p>
                : <div><h3 className="font-semibold">You are all caught up</h3><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">No mentions or due-today reminders.</p></div>}
          </section>
          {reminders.length > 0 && <section aria-labelledby="due-reminders-title" className="grid gap-2">
            <h2 className="text-lg font-semibold" id="due-reminders-title">Due task reminders</h2>
            <ul aria-label="Due task reminders" className="grid gap-2">
            {reminders.map((task) => (
              <li className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]" key={`${task.workspaceId}:${task.id}`}>
                <span aria-hidden="true" className={`size-2 rounded-full ${task.reminder === 'overdue' ? 'bg-red-500' : 'bg-amber-500'}`} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{task.title}</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{task.projectKey} · {task.projectName} · {task.workspaceName} · {task.day}</span>
                </span>
                <span className={`text-xs font-semibold ${task.reminder === 'overdue' ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-200'}`}>
                  {task.reminder === 'overdue' ? 'Overdue' : 'Due today'}
                </span>
              </li>
            ))}
            </ul>
          </section>}
        </div>}
    </div>
  );
}
