import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function InboxPage() {
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);

  async function loadInbox() {
    setLoading(true);
    setError('');
    setDenied(false);
    try {
      const result = await apiRequest('/api/me/inbox');
      if (!Array.isArray(result.reminders)) throw new Error('Inbox reminders could not be loaded.');
      setReminders(result.reminders);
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
        <p className="text-sm text-slate-600 dark:text-slate-400">Due dates, checked when you open this page</p>
        <h1 className="text-2xl font-semibold">Inbox</h1>
      </header>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{denied ? 'You do not have permission to view this inbox.' : error}</p>
        {!denied && <button className="mt-2 underline" onClick={loadInbox} type="button">Retry</button>}
      </div>}
      {loading
        ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-[#242a33] dark:bg-[#14171c] dark:text-slate-400" role="status">Loading inbox…</p>
        : reminders.length === 0
          ? <section className="grid min-h-48 place-items-center rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center dark:border-[#343b47] dark:bg-[#14171c]">
            <div><h2 className="font-semibold">You are all caught up</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Overdue and due-today tasks assigned to you will appear here.</p></div>
          </section>
          : <ul aria-label="Due task reminders" className="grid gap-2">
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
          </ul>}
    </div>
  );
}
