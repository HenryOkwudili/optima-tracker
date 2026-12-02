import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';

function sprintPath(workspaceId, projectId) {
  return `/api/workspaces/${workspaceId}/projects/${projectId}`;
}

function StoryPointsInput({ task, disabled, onSave }) {
  return (
    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
      Points
      <input
        aria-label={`Story points for ${task.title}`}
        className="h-9 w-20 rounded border border-slate-200 bg-white px-2 text-sm text-slate-900 disabled:opacity-60 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100"
        defaultValue={task.storyPoints ?? ''}
        disabled={disabled}
        max="1000"
        min="0"
        onBlur={(event) => {
          const value = event.currentTarget.value.trim();
          const next = value === '' ? null : Number(value);
          if (next !== task.storyPoints) onSave(task, next);
        }}
        step="0.1"
        type="number"
      />
    </label>
  );
}

export default function ProjectBacklog({ workspace, project, tasks, canWrite, onChanged }) {
  const [sprints, setSprints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draggingTaskId, setDraggingTaskId] = useState('');
  const [newSprint, setNewSprint] = useState({ name: '', goal: '', startDate: '', endDate: '' });
  const basePath = sprintPath(workspace.id, project.id);
  const editable = canWrite && !project.archivedAt;
  const sections = useMemo(() => [
    { id: '', title: 'Backlog', tasks: tasks.filter((task) => !task.sprintId) },
    ...sprints.map((sprint) => ({
      id: sprint.id,
      title: sprint.name,
      sprint,
      tasks: tasks.filter((task) => task.sprintId === sprint.id),
    })),
  ], [sprints, tasks]);

  async function loadSprints() {
    setLoading(true);
    setError('');
    setDenied(false);
    try {
      const result = await apiRequest(`${basePath}/sprints`, { workspaceId: workspace.id });
      if (!Array.isArray(result.sprints)) throw new Error('Project sprints could not be loaded.');
      setSprints(result.sprints);
    } catch (requestError) {
      setError(requestError.message || 'Project sprints could not be loaded.');
      setDenied(requestError.status === 403);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSprints();
  }, [workspace.id, project.id]);

  async function reportError(action) {
    setBusy(true);
    setError('');
    setDenied(false);
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message || 'The backlog could not be updated.');
      setDenied(requestError.status === 403);
    } finally {
      setBusy(false);
    }
  }

  async function createSprint(event) {
    event.preventDefault();
    await reportError(async () => {
      await apiRequest(`${basePath}/sprints`, {
        method: 'POST',
        body: newSprint,
        workspaceId: workspace.id,
      });
      setNewSprint({ name: '', goal: '', startDate: '', endDate: '' });
      await loadSprints();
    });
  }

  async function assignTask(task, sprintId) {
    await reportError(async () => {
      await apiRequest(`${basePath}/tasks/${encodeURIComponent(task.id)}/sprint`, {
        method: 'PUT',
        body: { sprintId: sprintId || null },
        workspaceId: workspace.id,
      });
      await onChanged();
    });
  }

  async function saveStoryPoints(task, storyPoints) {
    await reportError(async () => {
      await apiRequest(`${basePath}/tasks/${encodeURIComponent(task.id)}/story-points`, {
        method: 'PATCH',
        body: { storyPoints },
        workspaceId: workspace.id,
      });
      await onChanged();
    });
  }

  return (
    <section aria-label="Project backlog" className="grid gap-4">
      {!project.archivedAt && editable && (
        <form aria-label="Create sprint" className="grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22] sm:grid-cols-2" onSubmit={createSprint}>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sprint name
            <input aria-label="Sprint name" className="h-10 rounded border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" maxLength="100" onChange={(event) => setNewSprint((current) => ({ ...current, name: event.target.value }))} required value={newSprint.name} />
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Goal
            <input aria-label="Sprint goal" className="h-10 rounded border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" maxLength="2000" onChange={(event) => setNewSprint((current) => ({ ...current, goal: event.target.value }))} value={newSprint.goal} />
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Start date
            <input aria-label="Sprint start date" className="h-10 rounded border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setNewSprint((current) => ({ ...current, startDate: event.target.value }))} type="date" value={newSprint.startDate} />
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">End date
            <input aria-label="Sprint end date" className="h-10 rounded border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setNewSprint((current) => ({ ...current, endDate: event.target.value }))} type="date" value={newSprint.endDate} />
          </label>
          <button className="h-10 w-fit rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy || !newSprint.name.trim()} type="submit">{busy ? 'Saving…' : 'Create sprint'}</button>
        </form>
      )}
      {project.archivedAt && <p className="text-sm text-amber-800 dark:text-amber-200" role="status">Archived project — backlog changes are read-only.</p>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{denied ? 'You do not have permission to view or change this backlog.' : error}</p>
        {!denied && <button className="mt-2 underline" onClick={loadSprints} type="button">Retry</button>}
      </div>}
      {loading ? <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-400" role="status">Loading backlog…</p> : sections.map((section) => (
        <section
          aria-label={`${section.title} tasks`}
          className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]"
          key={section.id || 'backlog'}
          onDragOver={(event) => { if (editable) event.preventDefault(); }}
          onDrop={(event) => {
            event.preventDefault();
            const task = tasks.find((item) => item.id === draggingTaskId);
            if (task) assignTask(task, section.id);
            setDraggingTaskId('');
          }}
        >
          <header className="flex flex-wrap items-center gap-2">
            <h4 className="mr-auto font-semibold">{section.title}</h4>
            <span className="text-xs text-slate-600 dark:text-slate-400">{section.tasks.length} tasks</span>
            {section.sprint && <span className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">{section.sprint.state}</span>}
            {section.sprint?.goal && <p className="basis-full text-sm text-slate-600 dark:text-slate-400">{section.sprint.goal}</p>}
          </header>
          {section.tasks.length === 0
            ? <p className="rounded border border-dashed border-slate-300 px-3 py-5 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">{section.id ? 'No tasks in this sprint.' : 'No tasks in the backlog.'}</p>
            : <ul className="grid gap-2">
              {section.tasks.map((task) => {
                const readOnlySprint = section.sprint?.state === 'completed';
                return (
                  <li
                    className={`grid gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center dark:border-[#343b47] dark:bg-[#14171c] ${draggingTaskId === task.id ? 'opacity-50' : ''}`}
                    draggable={editable && !readOnlySprint}
                    key={task.id}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', task.id);
                      setDraggingTaskId(task.id);
                    }}
                    onDragEnd={() => setDraggingTaskId('')}
                  >
                    <span className="min-w-0">
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{task.number}</span>
                      <span className="ml-2 font-medium">{task.title}</span>
                    </span>
                    <StoryPointsInput disabled={!editable || readOnlySprint || busy} onSave={saveStoryPoints} task={task} />
                    <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sprint
                      <select
                        aria-label={`Sprint for ${task.title}`}
                        className="h-9 max-w-48 rounded border border-slate-200 bg-white px-2 text-sm text-slate-900 disabled:opacity-60 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100"
                        disabled={!editable || readOnlySprint || busy}
                        onChange={(event) => assignTask(task, event.target.value)}
                        value={task.sprintId || ''}
                      >
                        <option value="">Backlog</option>
                        {sprints.filter((sprint) => sprint.state !== 'completed').map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>}
        </section>
      ))}
    </section>
  );
}
