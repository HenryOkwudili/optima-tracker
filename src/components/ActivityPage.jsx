import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

function activityPath(projectId) {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return `/api/tasks/activity${query}`;
}

export default function ActivityPage({ workspace }) {
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [projectError, setProjectError] = useState('');
  const [projectDenied, setProjectDenied] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    if (!workspace?.id) {
      setLoading(false);
      setProjectDenied(true);
      setProjectError('No workspace access is available for this account.');
      return () => { active = false; };
    }
    setProjectError('');
    setProjectDenied(false);
    apiRequest(`/api/workspaces/${workspace.id}/projects`)
      .then((result) => {
        if (active) setProjects(result.projects);
      })
      .catch((requestError) => {
        if (active) {
          setProjectDenied(requestError.status === 403);
          setProjectError(requestError.message || 'Projects could not be loaded.');
        }
      });
    return () => { active = false; };
  }, [retryCount, workspace?.id]);

  useEffect(() => {
    if (!workspace?.id) return undefined;
    let active = true;
    let inFlight = false;
    const load = async (initial = false) => {
      if (inFlight) return;
      inFlight = true;
      if (initial) setLoading(true);
      try {
        const result = await apiRequest(activityPath(projectId), { workspaceId: workspace.id });
        if (!Array.isArray(result.activity)) throw new Error('Activity could not be loaded.');
        if (active) {
          setActivity(result.activity);
          setError('');
          setDenied(false);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.message || 'Activity could not be loaded.');
          setDenied(requestError.status === 403);
        }
      } finally {
        inFlight = false;
        if (active && initial) setLoading(false);
      }
    };
    load(true);
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, 4000);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [projectId, retryCount, workspace?.id]);

  return (
    <div className="grid min-h-full content-start gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <p className="text-sm text-slate-600 dark:text-slate-400">Changes across your workspace, refreshed every few seconds</p>
          <h1 className="text-2xl font-semibold">Activity</h1>
        </div>
        <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Activity scope
          <select aria-label="Activity scope" className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setProjectId(event.target.value)} value={projectId}>
            <option value="">Entire workspace</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.project_key || project.key} · {project.name}</option>)}
          </select>
        </label>
      </header>
      {projectError && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{projectDenied ? 'You do not have permission to view project filters.' : projectError}</p>
        {!projectDenied && <button className="mt-2 underline" onClick={() => setRetryCount((count) => count + 1)} type="button">Retry</button>}
      </div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{denied ? 'You do not have permission to view this activity.' : error}</p>
        {!denied && <button className="mt-2 underline" onClick={() => setRetryCount((count) => count + 1)} type="button">Retry</button>}
      </div>}
      {loading
        ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-[#242a33] dark:bg-[#14171c] dark:text-slate-400" role="status">Loading activity…</p>
        : error
          ? null
          : activity.length === 0
          ? <section className="grid min-h-48 place-items-center rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center dark:border-[#343b47] dark:bg-[#14171c]">
            <div><h2 className="font-semibold">No recent activity</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Task changes and comments will appear here.</p></div>
          </section>
          : <ol aria-label="Workspace activity" className="grid gap-2">
            {activity.map((item) => (
              <li className="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]" key={item.id}>
                <p className="text-sm"><span className="font-semibold">{item.actor_name}</span> {item.action} <span className="font-medium">{item.field}</span> in {item.project_key} · {item.project_name}</p>
                {(item.before_value !== null || item.after_value !== null) && <p className="break-words text-sm text-slate-600 dark:text-slate-300">
                  {item.before_value !== null && <span>{typeof item.before_value === 'string' ? item.before_value : JSON.stringify(item.before_value)} → </span>}
                  {item.after_value !== null && (typeof item.after_value === 'string' ? item.after_value : JSON.stringify(item.after_value))}
                </p>}
                <div className="flex items-center justify-between gap-3">
                  <a className="font-medium text-blue-700 underline dark:text-blue-300" href={`/?project=${encodeURIComponent(item.project_id)}&task=${encodeURIComponent(item.task_id)}`}>
                    {item.project_key}-{item.project_number} · {item.task_title || 'Task'}
                  </a>
                  <time className="shrink-0 text-xs text-slate-600 dark:text-slate-400">{new Date(item.created_at).toLocaleString()}</time>
                </div>
              </li>
            ))}
          </ol>}
    </div>
  );
}
