import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { toDateInput } from '../utils.js';
import TaskRelationshipsPanel from './TaskRelationshipsPanel.jsx';

const button = 'rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#343b47] dark:text-slate-200 dark:hover:bg-[#1b2028]';
const primary = 'rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e] disabled:cursor-not-allowed disabled:opacity-50';
const field = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100';
const panel = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]';
const CATEGORIES = [
  { value: 'todo', label: 'To do' },
  { value: 'active', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

function projectPath(workspaceId, projectId) {
  return `/api/workspaces/${workspaceId}/projects/${projectId}`;
}

function ProjectForm({ members, onCancel, onCreate }) {
  const [values, setValues] = useState({ name: '', key: '', colour: '#86BC25', description: '', leadId: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onCreate({ ...values, leadId: values.leadId || null });
    } catch (createError) {
      setError(createError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4">
      <form aria-labelledby="create-project-title" aria-modal="true" className={`grid w-full max-w-xl gap-4 ${panel}`} onSubmit={submit} role="dialog">
        <div>
          <h2 className="text-lg font-semibold" id="create-project-title">Create project</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">A project starts with To do, In progress, and Done statuses.</p>
        </div>
        <label className="grid gap-1 text-sm">Project name
          <input autoFocus className={field} maxLength={80} onChange={(event) => setValues({ ...values, name: event.target.value })} required value={values.name} />
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="grid gap-1 text-sm">Project key
            <input className={field} maxLength={8} onChange={(event) => setValues({ ...values, key: event.target.value.toUpperCase() })} pattern="[A-Z][A-Z0-9]{1,7}" placeholder="e.g. OPS" required value={values.key} />
            <span className="text-xs text-slate-500">2–8 characters, beginning with a letter.</span>
          </label>
          <label className="grid gap-1 text-sm">Colour
            <input aria-label="Project colour" className="h-10 w-16 rounded border border-slate-300 p-1 dark:border-slate-600" onChange={(event) => setValues({ ...values, colour: event.target.value })} type="color" value={values.colour} />
          </label>
        </div>
        <label className="grid gap-1 text-sm">Description
          <textarea className="min-h-20 rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-[#343b47] dark:bg-[#14171c]" maxLength={2000} onChange={(event) => setValues({ ...values, description: event.target.value })} value={values.description} />
        </label>
        <label className="grid gap-1 text-sm">Project lead
          <select className={field} onChange={(event) => setValues({ ...values, leadId: event.target.value })} value={values.leadId}>
            <option value="">No project lead</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
          </select>
        </label>
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className={button} onClick={onCancel} type="button">Cancel</button>
          <button className={primary} disabled={saving} type="submit">{saving ? 'Creating…' : 'Create project'}</button>
        </div>
      </form>
    </div>
  );
}

function StatusRow({ status, statuses, taskCount, disabled, onDelete, onMove, onSave }) {
  const [name, setName] = useState(status.name);
  const [category, setCategory] = useState(status.category);
  const [colour, setColour] = useState(status.colour);
  const [replacementStatusId, setReplacementStatusId] = useState('');
  const canDelete = statuses.length > 2;

  useEffect(() => {
    setName(status.name);
    setCategory(status.category);
    setColour(status.colour);
  }, [status]);

  return (
    <div className="grid gap-2 border-t border-slate-100 py-3 dark:border-[#242a33] sm:grid-cols-[minmax(120px,1fr)_150px_58px_auto]">
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Status name
        <input aria-label={`Name for ${status.name}`} className={field} maxLength={40} onChange={(event) => setName(event.target.value)} value={name} />
      </label>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Category
        <select aria-label={`Category for ${status.name}`} className={field} onChange={(event) => setCategory(event.target.value)} value={category}>
          {CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Colour
        <input aria-label={`Colour for ${status.name}`} className="h-10 w-14 rounded border border-slate-300 p-1 dark:border-slate-600" onChange={(event) => setColour(event.target.value)} type="color" value={colour} />
      </label>
      <div className="flex flex-wrap items-end gap-1">
        <button aria-label={`Move ${status.name} up`} className={button} disabled={disabled || status.position === 0} onClick={() => onMove(status.id, -1)} type="button">↑</button>
        <button aria-label={`Move ${status.name} down`} className={button} disabled={disabled || status.position === statuses.length - 1} onClick={() => onMove(status.id, 1)} type="button">↓</button>
        <button className={button} disabled={disabled || (name === status.name && category === status.category && colour === status.colour)} onClick={() => onSave(status.id, { name, category, colour })} type="button">Save</button>
        <select aria-label={`Replacement status for ${status.name}`} className={`${field} min-w-32`} disabled={disabled || taskCount === 0} onChange={(event) => setReplacementStatusId(event.target.value)} value={replacementStatusId}>
          <option value="">Replacement status…</option>
          {statuses.filter((item) => item.id !== status.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900 dark:text-red-300" disabled={disabled || !canDelete || (taskCount > 0 && !replacementStatusId)} onClick={() => onDelete(status.id, replacementStatusId || null)} type="button">Delete ({taskCount})</button>
      </div>
    </div>
  );
}

function LabelRow({ label, canManage, disabled, onDelete, onSave }) {
  const [name, setName] = useState(label.name);
  const [colour, setColour] = useState(label.colour);

  useEffect(() => {
    setName(label.name);
    setColour(label.colour);
  }, [label]);

  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 py-3 dark:border-[#242a33]">
      <label className="grid min-w-32 flex-1 gap-1 text-xs text-slate-600 dark:text-slate-400">Label name
        <input aria-label={`Name for label ${label.name}`} className={field} disabled={!canManage || disabled} maxLength={40} onChange={(event) => setName(event.target.value)} value={name} />
      </label>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Colour
        <input aria-label={`Colour for label ${label.name}`} className="h-10 w-14 rounded border border-slate-300 p-1 dark:border-slate-600" disabled={!canManage || disabled} onChange={(event) => setColour(event.target.value)} type="color" value={colour} />
      </label>
      {canManage && <>
        <button className={button} disabled={disabled || (name === label.name && colour === label.colour)} onClick={() => onSave(label.id, { name, colour })} type="button">Save</button>
        <button className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300" disabled={disabled} onClick={() => onDelete(label.id)} type="button">Delete</button>
      </>}
    </div>
  );
}

export default function ProjectWorkspace({ workspace }) {
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [project, setProject] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [newStatus, setNewStatus] = useState({ name: '', category: 'todo', colour: '#64748B' });
  const [newLabel, setNewLabel] = useState({ name: '', colour: '#64748B' });
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskStatus, setNewTaskStatus] = useState('');
  const [newTaskLabels, setNewTaskLabels] = useState([]);
  const [relationsTaskId, setRelationsTaskId] = useState('');
  const canCreate = ['member', 'admin', 'owner'].includes(workspace?.role);
  const canAdmin = ['admin', 'owner'].includes(workspace?.role);
  const basePath = workspace ? `/api/workspaces/${workspace.id}/projects` : '';
  const selectedProjectPath = workspace && projectId ? projectPath(workspace.id, projectId) : '';
  const relationsTask = tasks.find((task) => task.id === relationsTaskId);

  function showError(requestError) {
    setDenied(requestError.status === 403);
    setError(requestError.message || 'The request could not be completed.');
  }

  async function loadProjects() {
    if (!workspace) {
      setLoading(false);
      setDenied(true);
      setError('No workspace access is available for this account.');
      return;
    }
    setLoading(true);
    setListFailed(false);
    setError('');
    setDenied(false);
    try {
      const [projectResult, memberResult] = await Promise.all([
        apiRequest(basePath),
        apiRequest(`/api/workspaces/${workspace.id}/members`),
      ]);
      setProjects(projectResult.projects);
      setMembers(memberResult.members);
      setProjectId((current) => projectResult.projects.some((item) => item.id === current)
        ? current
        : projectResult.projects[0]?.id || '');
    } catch (requestError) {
      setListFailed(true);
      showError(requestError);
    } finally {
      setLoading(false);
    }
  }

  async function loadProjectDetails(id = projectId) {
    if (!selectedProjectPath || !id) return;
    const path = projectPath(workspace.id, id);
    setDetailLoading(true);
    setError('');
    setDenied(false);
    try {
      const [detailResult, taskResult] = await Promise.all([
        apiRequest(path),
        apiRequest(`${path}/tasks`),
      ]);
      setProject(detailResult.project);
      setTasks(taskResult.tasks);
      setNewTaskStatus(detailResult.project.statuses.find((item) => item.category === 'todo')?.id || '');
    } catch (requestError) {
      setProject(null);
      setTasks([]);
      showError(requestError);
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    loadProjects();
  }, [workspace?.id]);

  useEffect(() => {
    setProject(null);
    setTasks([]);
    setRelationsTaskId('');
    if (projectId) loadProjectDetails(projectId);
  }, [projectId, workspace?.id]);

  async function refreshProject() {
    await loadProjectDetails(projectId);
    await loadProjects();
  }

  async function createProject(values) {
    const result = await apiRequest(basePath, { method: 'POST', body: values });
    setShowCreate(false);
    await loadProjects();
    setProjectId(result.project.id);
  }

  async function createTask(event) {
    event.preventDefault();
    if (!project || !newTaskTitle.trim()) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${selectedProjectPath}/tasks`, {
        method: 'POST',
        body: {
          data: {
            title: newTaskTitle.trim(),
            ws: project.name,
            owner: '',
            watcher: '',
            priority: 'med',
            status: 'todo',
            day: toDateInput(),
            due: '',
            note: '',
            createdAt: Date.now(),
          },
          statusId: newTaskStatus,
          labelIds: newTaskLabels,
        },
      });
      setNewTaskTitle('');
      setNewTaskLabels([]);
      await loadProjectDetails();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function saveStatus(id, values) {
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/statuses/${id}`, { method: 'PATCH', body: values });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function addStatus(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/statuses`, { method: 'POST', body: newStatus });
      setNewStatus({ name: '', category: 'todo', colour: '#64748B' });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function moveStatus(id, direction) {
    const ordered = [...project.statuses].sort((a, b) => a.position - b.position);
    const index = ordered.findIndex((item) => item.id === id);
    const next = index + direction;
    if (next < 0 || next >= ordered.length) return;
    [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/statuses/reorder`, {
        method: 'POST',
        body: { statusIds: ordered.map((item) => item.id) },
      });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function deleteStatus(id, replacementStatusId) {
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/statuses/${id}`, {
        method: 'DELETE',
        body: replacementStatusId ? { replacementStatusId } : {},
      });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function addLabel(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/labels`, { method: 'POST', body: newLabel });
      setNewLabel({ name: '', colour: '#64748B' });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function saveLabel(id, values) {
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/labels/${id}`, { method: 'PATCH', body: values });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function deleteLabel(id) {
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/labels/${id}`, { method: 'DELETE', body: {} });
      setNewTaskLabels((selected) => selected.filter((labelId) => labelId !== id));
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function archiveProject() {
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/archive`, { method: 'POST', body: {} });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function restoreProject() {
    setBusy(true);
    try {
      await apiRequest(`${selectedProjectPath}/restore`, { method: 'POST', body: {} });
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function deleteProject(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiRequest(selectedProjectPath, { method: 'DELETE', body: { name: confirmName } });
      setShowDelete(false);
      setConfirmName('');
      setProjectId('');
      setProject(null);
      await loadProjects();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <main className="p-8 text-sm text-slate-600 dark:text-slate-300" role="status">Loading projects…</main>;
  }
  if (listFailed && !denied) {
    return (
      <main className="grid min-h-[50vh] place-items-center p-8">
        <section aria-labelledby="projects-error-title" className={`${panel} max-w-lg text-center`}>
          <h1 className="text-xl font-semibold" id="projects-error-title">Projects could not be loaded</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400" role="alert">{error}</p>
          <button className={`${button} mt-4`} onClick={loadProjects} type="button">Try again</button>
        </section>
      </main>
    );
  }
  if (!workspace || denied) {
    return (
      <main className="grid min-h-[50vh] place-items-center p-8">
        <section aria-labelledby="project-access-title" className={`${panel} max-w-lg text-center`}>
          <h1 className="text-xl font-semibold" id="project-access-title">Project access unavailable</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400" role="alert">{error || 'You do not have permission to view these projects.'}</p>
          <button className={`${button} mt-4`} onClick={loadProjects} type="button">Try again</button>
        </section>
      </main>
    );
  }

  return (
    <main className="grid gap-5 p-5 lg:p-8" data-testid="project-workspace">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <p className="text-sm text-slate-600 dark:text-slate-400">{workspace.name}</p>
          <h1 className="text-2xl font-semibold">Projects</h1>
        </div>
        {canCreate && <button className={primary} onClick={() => setShowCreate(true)} type="button">New project</button>}
      </header>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">{error}</p>}

      <section aria-label="Projects" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {projects.map((item) => (
          <button
            aria-pressed={projectId === item.id}
            className={`rounded-xl border p-4 text-left transition ${projectId === item.id ? 'border-[#86bc25] bg-lime-50 dark:bg-lime-950/20' : 'border-slate-200 bg-white hover:border-slate-400 dark:border-[#242a33] dark:bg-[#14171c] dark:hover:border-slate-500'}`}
            key={item.id}
            onClick={() => setProjectId(item.id)}
            type="button"
          >
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: item.colour }} />
              <span className="font-semibold">{item.key}</span>
              {item.archivedAt && <span className="rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">Archived</span>}
            </span>
            <span className="mt-2 block font-medium">{item.name}</span>
            <span className="mt-1 block line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{item.description || 'No description'}</span>
          </button>
        ))}
      </section>

      {projects.length === 0 && (
        <section className={`${panel} grid min-h-48 place-items-center text-center`}>
          <div>
            <h2 className="text-lg font-semibold">No projects yet</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{canCreate ? 'Create a project to start organizing work.' : 'Ask a workspace Admin or Owner to create a project.'}</p>
            {!canCreate && <p className="mt-3 text-xs text-amber-800 dark:text-amber-200" role="status">Project creation is not permitted for your workspace role.</p>}
          </div>
        </section>
      )}

      {projectId && detailLoading && <p className={`${panel} text-sm`} role="status">Loading project details…</p>}
      {project && !detailLoading && (
        <section aria-labelledby="project-title" className="grid gap-5">
          <div className={`${panel} flex flex-wrap items-start gap-4`}>
            <div className="mr-auto">
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">{project.key} · {project.tasks?.length || tasks.length} tasks</p>
              <h2 className="mt-1 text-xl font-semibold" id="project-title">{project.name}</h2>
              {project.description && <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-400">{project.description}</p>}
              {project.archivedAt && <p className="mt-2 text-sm font-medium text-amber-800 dark:text-amber-200">Archived project — all project content is read-only.</p>}
            </div>
            {canAdmin && (project.archivedAt
              ? <button className={primary} disabled={busy} onClick={restoreProject} type="button">Restore project</button>
              : <>
                <button className={button} disabled={busy} onClick={archiveProject} type="button">Archive</button>
                <button className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300" onClick={() => setShowDelete(true)} type="button">Delete project</button>
              </>)}
          </div>

          <section aria-labelledby="project-tasks-title" className={`grid gap-4 ${panel}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-lg font-semibold" id="project-tasks-title">Tasks</h3>
              <span className="text-sm text-slate-600 dark:text-slate-400">{tasks.length} total</span>
            </div>
            {!project.archivedAt && canCreate && (
              <form className="grid gap-2 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22] sm:grid-cols-[minmax(180px,1fr)_180px_auto]" onSubmit={createTask}>
                <label className="sr-only" htmlFor="project-task-title">Task title</label>
                <input className={field} id="project-task-title" maxLength={300} onChange={(event) => setNewTaskTitle(event.target.value)} placeholder="New task title" required value={newTaskTitle} />
                <label className="sr-only" htmlFor="project-task-status">Task status</label>
                <select className={field} id="project-task-status" onChange={(event) => setNewTaskStatus(event.target.value)} required value={newTaskStatus}>
                  {project.statuses.map((status) => <option key={status.id} value={status.id}>{status.name}</option>)}
                </select>
                <button className={primary} disabled={busy || !newTaskTitle.trim()} type="submit">{busy ? 'Adding…' : 'Add task'}</button>
                {project.labels.length > 0 && (
                  <fieldset className="flex flex-wrap gap-3 text-sm sm:col-span-3">
                    <legend className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">Labels</legend>
                    {project.labels.map((label) => (
                      <label className="inline-flex items-center gap-1.5" key={label.id}>
                        <input checked={newTaskLabels.includes(label.id)} onChange={(event) => setNewTaskLabels((selected) => event.target.checked ? [...selected, label.id] : selected.filter((id) => id !== label.id))} type="checkbox" />
                        <span>{label.name}</span>
                      </label>
                    ))}
                  </fieldset>
                )}
              </form>
            )}
            {tasks.length === 0
              ? <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-400">{project.archivedAt ? 'This archived project has no tasks.' : 'No tasks yet. Add the first task above.'}</p>
              : <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-600 dark:border-[#343b47] dark:text-slate-300"><th className="px-2 py-2">Key</th><th className="px-2 py-2">Task</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Labels</th><th className="px-2 py-2">Details</th></tr></thead>
                  <tbody>{tasks.map((task) => (
                    <tr className="border-b border-slate-100 last:border-0 dark:border-[#242a33]" key={task.id}>
                      <td className="px-2 py-3 font-mono text-xs">{task.number}</td>
                      <td className="px-2 py-3">{task.title}</td>
                      <td className="px-2 py-3">{task.statusName || task.status}</td>
                      <td className="px-2 py-3">{task.labels.map((label) => label.name).join(', ') || '—'}</td>
                      <td className="px-2 py-3">
                        <button aria-pressed={relationsTaskId === task.id} className={button} onClick={() => setRelationsTaskId((current) => current === task.id ? '' : task.id)} type="button">
                          {relationsTaskId === task.id ? 'Hide details' : 'Relations and subtasks'}
                        </button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>}
            {relationsTask && (
              <TaskRelationshipsPanel
                canWrite={canCreate && !project.archivedAt}
                members={members}
                onChanged={refreshProject}
                task={relationsTask}
                workspaceId={workspace.id}
              />
            )}
          </section>

          <section aria-labelledby="project-statuses-title" className={`grid gap-3 ${panel}`}>
            <div>
              <h3 className="text-lg font-semibold" id="project-statuses-title">Statuses</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">Projects always keep at least one open and one done status.</p>
            </div>
            {project.statuses.map((status) => (
              <StatusRow
                disabled={!canAdmin || Boolean(project.archivedAt) || busy}
                key={status.id}
                onDelete={deleteStatus}
                onMove={moveStatus}
                onSave={saveStatus}
                status={status}
                statuses={project.statuses}
                taskCount={tasks.filter((task) => task.statusId === status.id).length}
              />
            ))}
            {canAdmin && !project.archivedAt && (
              <form className="grid gap-2 border-t border-slate-100 pt-3 dark:border-[#242a33] sm:grid-cols-[minmax(120px,1fr)_150px_58px_auto]" onSubmit={addStatus}>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">New status
                  <input className={field} maxLength={40} onChange={(event) => setNewStatus({ ...newStatus, name: event.target.value })} required value={newStatus.name} />
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Category
                  <select className={field} onChange={(event) => setNewStatus({ ...newStatus, category: event.target.value })} value={newStatus.category}>
                    {CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Colour
                  <input className="h-10 w-14 rounded border border-slate-300 p-1 dark:border-slate-600" onChange={(event) => setNewStatus({ ...newStatus, colour: event.target.value })} type="color" value={newStatus.colour} />
                </label>
                <button className={`${primary} self-end`} disabled={busy} type="submit">Add status</button>
              </form>
            )}
          </section>

          <section aria-labelledby="project-labels-title" className={`grid gap-3 ${panel}`}>
            <div>
              <h3 className="text-lg font-semibold" id="project-labels-title">Labels</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">{canAdmin ? 'Members create labels; Admins and Owners can rename, recolour, and delete them.' : 'Workspace members can create labels.'}</p>
            </div>
            {project.labels.map((label) => (
              <LabelRow
                canManage={canAdmin}
                disabled={Boolean(project.archivedAt) || busy}
                key={label.id}
                label={label}
                onDelete={deleteLabel}
                onSave={saveLabel}
              />
            ))}
            {!project.archivedAt && canCreate && (
              <form className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 dark:border-[#242a33]" onSubmit={addLabel}>
                <label className="grid min-w-32 flex-1 gap-1 text-xs text-slate-600 dark:text-slate-400">New label
                  <input className={field} maxLength={40} onChange={(event) => setNewLabel({ ...newLabel, name: event.target.value })} required value={newLabel.name} />
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Colour
                  <input aria-label="New label colour" className="h-10 w-14 rounded border border-slate-300 p-1 dark:border-slate-600" onChange={(event) => setNewLabel({ ...newLabel, colour: event.target.value })} type="color" value={newLabel.colour} />
                </label>
                <button className={primary} disabled={busy} type="submit">Add label</button>
              </form>
            )}
          </section>
        </section>
      )}

      {showCreate && <ProjectForm members={members} onCancel={() => setShowCreate(false)} onCreate={createProject} />}
      {showDelete && project && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4">
          <form aria-labelledby="delete-project-title" aria-modal="true" className={`grid w-full max-w-md gap-4 ${panel}`} onSubmit={deleteProject} role="dialog">
            <div>
              <h2 className="text-lg font-semibold" id="delete-project-title">Delete {project.name}?</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">This permanently deletes the project, its tasks, statuses, and labels. Type the project name to confirm.</p>
            </div>
            <label className="grid gap-1 text-sm">Project name
              <input autoFocus className={field} onChange={(event) => setConfirmName(event.target.value)} required value={confirmName} />
            </label>
            {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className={button} onClick={() => { setShowDelete(false); setConfirmName(''); }} type="button">Cancel</button>
              <button className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50" disabled={busy || confirmName !== project.name} type="submit">Delete project</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
