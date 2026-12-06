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
  const [editingSprint, setEditingSprint] = useState(null);
  const [deletingSprint, setDeletingSprint] = useState(null);
  const [completingSprintId, setCompletingSprintId] = useState('');
  const [destinationSprintId, setDestinationSprintId] = useState('');
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const basePath = sprintPath(workspace.id, project.id);
  const editable = canWrite && !project.archivedAt;
  const availableSprints = sprints.filter((sprint) => sprint.state !== 'completed');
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
      setSprints([]);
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
      await onChanged();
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

  async function editSprint(event) {
    event.preventDefault();
    if (!editingSprint) return;
    await reportError(async () => {
      await apiRequest(`${basePath}/sprints/${encodeURIComponent(editingSprint.id)}`, {
        method: 'PATCH',
        body: {
          name: editingSprint.name,
          goal: editingSprint.goal,
          startDate: editingSprint.startDate || null,
          endDate: editingSprint.endDate || null,
        },
        workspaceId: workspace.id,
      });
      setEditingSprint(null);
      await loadSprints();
      await onChanged();
    });
  }

  async function startSprint(sprint) {
    await reportError(async () => {
      await apiRequest(`${basePath}/sprints/${encodeURIComponent(sprint.id)}/start`, {
        method: 'POST',
        workspaceId: workspace.id,
      });
      await loadSprints();
      await onChanged();
    });
  }

  async function deleteSprint() {
    if (!deletingSprint) return;
    await reportError(async () => {
      await apiRequest(`${basePath}/sprints/${encodeURIComponent(deletingSprint.id)}`, {
        method: 'DELETE',
        workspaceId: workspace.id,
      });
      setDeletingSprint(null);
      await loadSprints();
      await onChanged();
    });
  }

  async function completeSprint(sprint) {
    await reportError(async () => {
      await apiRequest(`${basePath}/sprints/${encodeURIComponent(sprint.id)}/complete`, {
        method: 'POST',
        body: { destinationSprintId: destinationSprintId || null },
        workspaceId: workspace.id,
      });
      setCompletingSprintId('');
      setDestinationSprintId('');
      await loadSprints();
      await onChanged();
    });
  }

  async function bulkAssignTasks(event) {
    const sprintId = event.target.value || null;
    if (!sprintId && sprintId !== null) return;
    await reportError(async () => {
      await apiRequest(`${basePath}/tasks/sprint`, {
        method: 'PUT',
        body: { taskIds: selectedTaskIds, sprintId },
        workspaceId: workspace.id,
      });
      setSelectedTaskIds([]);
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
      {editable && selectedTaskIds.length > 0 && <label className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm dark:bg-[#181c22]">
        <span>{selectedTaskIds.length} selected</span>
        <span>Move selected tasks</span>
        <select aria-label="Move selected tasks to sprint" className="h-9 rounded border border-slate-200 bg-white px-2 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={busy} onChange={bulkAssignTasks} value="choose">
          <option value="choose" disabled>Choose destination</option>
          <option value="">Backlog</option>
          {availableSprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
        </select>
      </label>}
      {loading ? <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-400" role="status">Loading backlog…</p> : denied ? null : sections.map((section) => (
        <section
          aria-label={`${section.title} tasks`}
          className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]"
          key={section.id || 'backlog'}
          onDragOver={(event) => { if (editable) event.preventDefault(); }}
          onDrop={(event) => {
            event.preventDefault();
            const taskId = event.dataTransfer.getData('text/plain') || draggingTaskId;
            const task = tasks.find((item) => item.id === taskId);
            if (editable && section.sprint?.state !== 'completed' && task) assignTask(task, section.id);
            setDraggingTaskId('');
          }}
        >
          <header className="flex flex-wrap items-center gap-2">
            <h4 className="mr-auto font-semibold">{section.title}</h4>
            <span className="text-xs text-slate-600 dark:text-slate-400">
              {section.tasks.length} tasks · {section.tasks.filter((task) => ['done', 'merged', 'closed'].includes(task.status)).length} done
              {' · '}{section.tasks.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0)} points
              {' · '}{section.tasks.reduce((sum, task) => sum + (['done', 'merged', 'closed'].includes(task.status) ? Number(task.storyPoints) || 0 : 0), 0)} done points
            </span>
            {section.sprint && <span className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">{section.sprint.state}</span>}
            {section.sprint?.goal && <p className="basis-full text-sm text-slate-600 dark:text-slate-400">{section.sprint.goal}</p>}
            {section.sprint?.startDate && <span className="text-xs text-slate-600 dark:text-slate-400">{section.sprint.startDate} – {section.sprint.endDate || 'No end date'}</span>}
            {editable && section.sprint?.state === 'planned' && <>
              <button className="rounded border border-slate-200 px-3 py-1.5 text-xs dark:border-[#343b47]" disabled={busy} onClick={() => startSprint(section.sprint)} type="button">Start sprint</button>
              <button className="rounded border border-slate-200 px-3 py-1.5 text-xs dark:border-[#343b47]" disabled={busy} onClick={() => setEditingSprint({ ...section.sprint, startDate: section.sprint.startDate || '', endDate: section.sprint.endDate || '' })} type="button">Edit sprint</button>
              <button className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-700 dark:border-red-900 dark:text-red-300" disabled={busy} onClick={() => setDeletingSprint(section.sprint)} type="button">Delete sprint</button>
            </>}
            {editable && section.sprint?.state === 'active' && <button className="rounded border border-slate-200 px-3 py-1.5 text-xs dark:border-[#343b47]" disabled={busy} onClick={() => { setCompletingSprintId(section.sprint.id); setDestinationSprintId(''); }} type="button">Complete sprint</button>}
          </header>
          {section.sprint && editingSprint?.id === section.sprint.id && <form aria-label={`Edit ${section.sprint.name}`} className="grid gap-2 rounded bg-slate-50 p-3 sm:grid-cols-2 dark:bg-[#181c22]" onSubmit={editSprint}>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sprint name
              <input aria-label="Edit sprint name" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" maxLength="100" onChange={(event) => setEditingSprint((current) => ({ ...current, name: event.target.value }))} required value={editingSprint.name} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Goal
              <input aria-label="Edit sprint goal" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" maxLength="2000" onChange={(event) => setEditingSprint((current) => ({ ...current, goal: event.target.value }))} value={editingSprint.goal} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Start date
              <input aria-label="Edit sprint start date" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setEditingSprint((current) => ({ ...current, startDate: event.target.value }))} type="date" value={editingSprint.startDate} />
            </label>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">End date
              <input aria-label="Edit sprint end date" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setEditingSprint((current) => ({ ...current, endDate: event.target.value }))} type="date" value={editingSprint.endDate} />
            </label>
            <div className="flex gap-2">
              <button className="rounded bg-[#86bc25] px-3 py-2 text-xs font-semibold text-slate-950" disabled={busy} type="submit">Save sprint</button>
              <button className="rounded border border-slate-200 px-3 py-2 text-xs dark:border-[#343b47]" onClick={() => setEditingSprint(null)} type="button">Cancel</button>
            </div>
          </form>}
          {section.sprint && completingSprintId === section.sprint.id && <form aria-label={`Complete ${section.sprint.name}`} className="flex flex-wrap items-end gap-3 rounded bg-slate-50 p-3 dark:bg-[#181c22]" onSubmit={(event) => { event.preventDefault(); completeSprint(section.sprint); }}>
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Move unfinished tasks to
              <select aria-label="Unfinished task destination" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setDestinationSprintId(event.target.value)} value={destinationSprintId}>
                <option value="">Backlog</option>
                {sprints.filter((sprint) => sprint.state === 'planned' && sprint.id !== section.sprint.id).map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
              </select>
            </label>
            <button className="rounded bg-[#86bc25] px-3 py-2 text-xs font-semibold text-slate-950" disabled={busy} type="submit">Confirm completion</button>
            <button className="rounded border border-slate-200 px-3 py-2 text-xs dark:border-[#343b47]" onClick={() => setCompletingSprintId('')} type="button">Cancel</button>
          </form>}
          {section.tasks.length === 0
            ? <p className="rounded border border-dashed border-slate-300 px-3 py-5 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">{section.id ? 'No tasks in this sprint.' : 'No tasks in the backlog.'}</p>
            : <ul className="grid gap-2">
              {section.tasks.map((task) => {
                const readOnlySprint = section.sprint?.state === 'completed';
                return (
                  <li
                    className={`grid gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:items-center dark:border-[#343b47] dark:bg-[#14171c] ${draggingTaskId === task.id ? 'opacity-50' : ''}`}
                    draggable={editable && !readOnlySprint}
                    key={task.id}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', task.id);
                      setDraggingTaskId(task.id);
                    }}
                    onDragEnd={() => setDraggingTaskId('')}
                  >
                    {editable && !readOnlySprint && <input
                      aria-label={`Select ${task.title} for bulk sprint action`}
                      checked={selectedTaskIds.includes(task.id)}
                      disabled={!selectedTaskIds.includes(task.id) && selectedTaskIds.length >= 100}
                      onChange={(event) => setSelectedTaskIds((current) => event.target.checked
                        ? [...current, task.id]
                        : current.filter((id) => id !== task.id))}
                      type="checkbox"
                    />}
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
                        {availableSprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>}
          {section.sprint?.state === 'completed' && section.sprint.snapshot && <details className="rounded border border-slate-200 p-3 text-sm dark:border-[#343b47]">
            <summary className="cursor-pointer font-medium">
              Completion snapshot: {section.sprint.snapshot.totals?.tasks || 0} tasks, {section.sprint.snapshot.totals?.done || 0} done,
              {' '}{section.sprint.snapshot.totals?.storyPoints || 0} points
            </summary>
            <ul className="mt-3 grid gap-2">
              {section.sprint.snapshot.tasks.map((task) => <li key={task.id}>
                <span className="font-mono text-xs">{task.number}</span> {task.title} — {task.status}
                {task.storyPoints !== null && ` · ${task.storyPoints} points`}
              </li>)}
            </ul>
          </details>}
        </section>
      ))}
      {deletingSprint && <div aria-labelledby="delete-sprint-title" aria-modal="true" className="grid gap-3 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/30" role="alertdialog">
        <h4 className="font-semibold" id="delete-sprint-title">Delete {deletingSprint.name}?</h4>
        <p className="text-sm">Its tasks will return to the backlog; their story points will be kept.</p>
        <div className="flex gap-2">
          <button className="rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white" disabled={busy} onClick={deleteSprint} type="button">Confirm delete sprint</button>
          <button className="rounded border border-slate-200 px-3 py-2 text-sm dark:border-[#343b47]" onClick={() => setDeletingSprint(null)} type="button">Cancel</button>
        </div>
      </div>}
    </section>
  );
}
