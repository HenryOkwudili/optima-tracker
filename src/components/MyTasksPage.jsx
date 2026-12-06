import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const GROUPS = [
  ['overdue', 'Overdue'],
  ['today', 'Today'],
  ['upcoming', 'Upcoming'],
  ['no-date', 'No date'],
  ['done-this-week', 'Done this week'],
];
const FINISHED = new Set(['done', 'merged', 'closed']);

export default function MyTasksPage() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState('');

  async function loadTasks({ silent = false } = {}) {
    if (!silent) setLoading(true);
    setError('');
    setDenied(false);
    try {
      const result = await apiRequest('/api/me/tasks');
      if (!Array.isArray(result.tasks)) throw new Error('Your tasks could not be loaded.');
      setTasks(result.tasks);
    } catch (requestError) {
      setError(requestError.message || 'Your tasks could not be loaded.');
      setDenied(requestError.status === 403);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTasks();
  }, []);

  async function toggleTask(task, done) {
    const previousTasks = tasks;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: task.timezone || 'UTC' }).format(new Date());
    const nextGroup = done
      ? 'done-this-week'
      : !task.day ? 'no-date' : task.day < today ? 'overdue' : task.day === today ? 'today' : 'upcoming';
    setTasks((current) => current.map((item) => item.id === task.id && item.workspaceId === task.workspaceId
      ? { ...item, status: done ? 'done' : 'todo', group: nextGroup }
      : item));
    setUpdatingTaskId(task.id);
    setError('');
    setDenied(false);
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(task.id)}/position`, {
        method: 'PUT',
        body: { status: done ? 'done' : 'todo' },
        workspaceId: task.workspaceId,
      });
      await loadTasks({ silent: true });
    } catch (requestError) {
      setTasks(previousTasks);
      setError(requestError.message || 'Could not update this task.');
      setDenied(requestError.status === 403);
    } finally {
      setUpdatingTaskId('');
    }
  }

  return (
    <div className="grid min-h-full content-start gap-5 p-5 lg:p-8">
      <header>
        <p className="text-sm text-slate-600 dark:text-slate-400">Across your workspaces and projects</p>
        <h1 className="text-2xl font-semibold">My Tasks</h1>
      </header>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{denied ? 'Your account does not have permission to perform this action.' : error}</p>
        {!denied && <button className="mt-2 underline" onClick={loadTasks} type="button">Retry</button>}
      </div>}
      {loading
        ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-[#242a33] dark:bg-[#14171c] dark:text-slate-400" role="status">Loading your tasks…</p>
        : tasks.length === 0
          ? <section className="grid min-h-48 place-items-center rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center dark:border-[#343b47] dark:bg-[#14171c]">
            <div><h2 className="font-semibold">No assigned tasks</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Tasks assigned to you will appear here.</p></div>
          </section>
          : GROUPS.map(([key, label]) => {
            const groupTasks = tasks.filter((task) => task.group === key);
            if (!groupTasks.length) return null;
            return (
              <section aria-label={`${label} tasks`} className="grid gap-2" key={key}>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{label} <span className="font-normal">({groupTasks.length})</span></h2>
                <ul className="grid gap-2">
                  {groupTasks.map((task) => (
                    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]" key={`${task.workspaceId}:${task.id}`}>
                      <input
                        aria-label={`Mark ${task.title} complete`}
                        checked={FINISHED.has(task.status)}
                        aria-busy={updatingTaskId === task.id}
                        disabled={!task.canWrite}
                        onChange={(event) => toggleTask(task, event.target.checked)}
                        type="checkbox"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{task.number}</span>
                        <span className="ml-2 font-medium">{task.title}</span>
                        <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{task.workspaceName} · {task.projectName}{task.day ? ` · Due ${task.day}` : ''}</span>
                      </span>
                      {updatingTaskId === task.id && <span className="text-xs text-slate-600 dark:text-slate-400" role="status">Saving…</span>}
                      {!task.canWrite && <span className="text-xs text-slate-600 dark:text-slate-400">Read-only</span>}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
    </div>
  );
}
