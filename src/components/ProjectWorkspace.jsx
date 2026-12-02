import { Fragment, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { isFinished, shiftDate, toDateInput } from '../utils.js';
import AccountSecurity from './AccountSecurity.jsx';
import ProjectBacklog from './ProjectBacklog.jsx';
import ProjectCustomFieldsPanel from './ProjectCustomFieldsPanel.jsx';
import ProjectImportExport from './ProjectImportExport.jsx';
import WorkspaceAutomations from './WorkspaceAutomations.jsx';
import WorkspaceAuditLog from './WorkspaceAuditLog.jsx';
import WorkspaceIntegrations from './WorkspaceIntegrations.jsx';
import WorkspaceManagement from './WorkspaceManagement.jsx';
import TaskRelationshipsPanel from './TaskRelationshipsPanel.jsx';
import {
  LabelRow,
  ProjectForm,
  projectButton as button,
  projectField as field,
  projectPanel as panel,
  projectPrimaryButton as primary,
  StatusRow,
  statusCategories as CATEGORIES,
} from './ProjectEditorComponents.jsx';

function projectPath(workspaceId, projectId) {
  return `/api/workspaces/${workspaceId}/projects/${projectId}`;
}

function formatFieldValue(field, value) {
  if (value === undefined || value === null || value === '') return '—';
  return field.field_type === 'checkbox' ? (value ? 'Checked' : 'Unchecked') : String(value);
}

const defaultTaskFilters = {
  status: 'all',
  assignee: 'all',
  priority: 'all',
  label: 'all',
  due: 'all',
  sprint: 'all',
  hideDone: false,
  showSubtasks: false,
};

function readTaskViewPreferences(workspaceId, projectId) {
  const defaults = { projectId, groupBy: 'none', sortBy: 'key', sortDirection: 'asc' };
  try {
    const saved = JSON.parse(localStorage.getItem(`cortex-project-view-${workspaceId}-${projectId}`) || '{}');
    return {
      ...defaults,
      groupBy: ['none', 'status', 'assignee', 'priority', 'label'].includes(saved.groupBy) ? saved.groupBy : defaults.groupBy,
      sortBy: ['key', 'title', 'priority', 'due', 'status', 'created', 'updated'].includes(saved.sortBy) ? saved.sortBy : defaults.sortBy,
      sortDirection: saved.sortDirection === 'desc' ? 'desc' : 'asc',
    };
  } catch {
    return defaults;
  }
}

export default function ProjectWorkspace({
  workspace,
  userId,
  workspaces = [],
  deletedWorkspaces = [],
  onSwitchWorkspace,
  onRefreshWorkspaces,
}) {
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const [projectId, setProjectId] = useState(() => new URLSearchParams(window.location.search).get('project') || '');
  const [project, setProject] = useState(null);
  const [projectView, setProjectView] = useState('tasks');
  const [tasks, setTasks] = useState([]);
  const [sprints, setSprints] = useState([]);
  const [sprintError, setSprintError] = useState('');
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [taskRefreshError, setTaskRefreshError] = useState('');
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
  const [newTaskSprintId, setNewTaskSprintId] = useState('');
  const [relationsTaskId, setRelationsTaskId] = useState('');
  const [taskSearch, setTaskSearch] = useState('');
  const [searchTaskIds, setSearchTaskIds] = useState(null);
  const [taskSearchLoading, setTaskSearchLoading] = useState(false);
  const [taskSearchError, setTaskSearchError] = useState('');
  const [taskFilters, setTaskFilters] = useState(defaultTaskFilters);
  const [taskViewPreferences, setTaskViewPreferences] = useState({
    projectId: '',
    groupBy: 'none',
    sortBy: 'key',
    sortDirection: 'asc',
  });
  const [customFieldFilters, setCustomFieldFilters] = useState({});
  const [groupFieldId, setGroupFieldId] = useState('');
  const [sortFieldId, setSortFieldId] = useState('');
  const [sortDirection, setSortDirection] = useState('asc');
  const [savedFieldViews, setSavedFieldViews] = useState([]);
  const [savedFieldViewId, setSavedFieldViewId] = useState('');
  const [savedFieldViewName, setSavedFieldViewName] = useState('');
  const canCreate = ['member', 'admin', 'owner'].includes(workspace?.role);
  const canAdmin = ['admin', 'owner'].includes(workspace?.role);
  const basePath = workspace ? `/api/workspaces/${workspace.id}/projects` : '';
  const selectedProjectPath = workspace && projectId ? projectPath(workspace.id, projectId) : '';
  const relationsTask = tasks.find((task) => task.id === relationsTaskId);
  const customFields = project?.customFields || [];
  const searchableTasks = tasks
    .filter((task) => searchTaskIds === null || searchTaskIds.has(task.id))
    .flatMap((task) => [
      task,
      ...(taskFilters.showSubtasks ? (task.subtasks || []).map((subtask, index) => ({
        ...subtask,
        id: `subtask:${subtask.id}`,
        number: `${task.number}.${index + 1}`,
        labels: task.labels || [],
        sprintId: task.sprintId,
        priority: task.priority,
        day: task.day,
        due: task.due,
        customFieldValues: task.customFieldValues,
        parentTask: task,
        isSubtask: true,
      })) : []),
    ]);
  const today = toDateInput();
  const nextWeek = shiftDate(today, 7);
  const filteredTasks = searchableTasks.filter((task) => {
    const selectedStatus = project?.statuses.find((status) => status.id === taskFilters.status);
    if (taskFilters.status !== 'all' && task.statusId !== taskFilters.status
      && task.status !== selectedStatus?.category && task.statusName !== selectedStatus?.name) return false;
    if (taskFilters.assignee === '__none' && (task.assigneeId || task.owner)) return false;
    if (taskFilters.assignee === '__me' && task.assigneeId !== userId
      && task.owner !== members.find((member) => member.id === userId)?.displayName) return false;
    if (taskFilters.assignee !== 'all' && !['__none', '__me'].includes(taskFilters.assignee)
      && task.assigneeId !== taskFilters.assignee
      && task.owner !== members.find((member) => member.id === taskFilters.assignee)?.displayName) return false;
    if (taskFilters.priority !== 'all' && task.priority !== taskFilters.priority) return false;
    if (taskFilters.label !== 'all' && !(task.labels || []).some((label) => label.id === taskFilters.label)) return false;
    if (taskFilters.sprint === '__backlog' && task.sprintId) return false;
    if (taskFilters.sprint !== 'all' && taskFilters.sprint !== '__backlog' && task.sprintId !== taskFilters.sprint) return false;
    if (taskFilters.hideDone && (task.statusCategory === 'done' || isFinished(task.status))) return false;
    if (taskFilters.due === 'none' && task.day) return false;
    if (taskFilters.due === 'overdue' && (!task.day || task.day >= today || task.statusCategory === 'done' || isFinished(task.status))) return false;
    if (taskFilters.due === 'today' && task.day !== today) return false;
    if (taskFilters.due === 'next-7' && (!task.day || task.day <= today || task.day > nextWeek)) return false;
    return customFields.every((field) => {
    const filter = customFieldFilters[field.id];
    if (!filter) return true;
    const value = task.customFieldValues?.[field.id];
    if (value === undefined || value === null) return false;
    const text = String(value).toLocaleLowerCase();
    const query = filter.toLocaleLowerCase();
    return ['choice', 'checkbox'].includes(field.field_type) ? text === query : text.includes(query);
    });
  });
  const sortField = customFields.find((field) => field.id === sortFieldId);
  const taskPriority = { urgent: 0, high: 1, med: 2, low: 3, none: 4 };
  const compareTaskView = (a, b) => {
    if (sortField) {
      const left = a.customFieldValues?.[sortField.id];
      const right = b.customFieldValues?.[sortField.id];
      if (left === undefined || left === null) {
        if (right !== undefined && right !== null) return 1;
      } else if (right === undefined || right === null) {
        return -1;
      } else {
        const compared = sortField.field_type === 'number'
          ? Number(left) - Number(right)
          : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' });
        if (compared) return sortDirection === 'asc' ? compared : -compared;
      }
    }
    let comparison = 0;
    if (taskViewPreferences.sortBy === 'key') {
      comparison = String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true, sensitivity: 'base' });
    } else if (taskViewPreferences.sortBy === 'title') {
      comparison = String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric: true, sensitivity: 'base' });
    } else if (taskViewPreferences.sortBy === 'priority') {
      comparison = (taskPriority[a.priority] ?? 4) - (taskPriority[b.priority] ?? 4);
    } else if (taskViewPreferences.sortBy === 'due') {
      comparison = String(a.day || '9999-12-31').localeCompare(String(b.day || '9999-12-31'));
    } else if (taskViewPreferences.sortBy === 'status') {
      comparison = String(a.statusName || a.status || '').localeCompare(String(b.statusName || b.status || ''), undefined, { numeric: true, sensitivity: 'base' });
    } else {
      const field = taskViewPreferences.sortBy === 'created' ? 'createdAt' : 'updatedAt';
      comparison = String(a[field] || '9999').localeCompare(String(b[field] || '9999'));
    }
    if (comparison) return taskViewPreferences.sortDirection === 'asc' ? comparison : -comparison;
    return 0;
  };
  const orderedTasks = [...filteredTasks].sort(compareTaskView);
  const groupField = customFields.find((field) => field.id === groupFieldId);
  const groupBy = taskViewPreferences.groupBy;
  const groupLabel = groupField?.name || ({ status: 'Status', assignee: 'Assignee', priority: 'Priority', label: 'Label' }[groupBy] || '');
  const taskGroups = groupBy !== 'none'
    ? [...orderedTasks.reduce((groups, task) => {
      let values;
      if (groupBy === 'status') values = [task.statusName || task.status || ''];
      else if (groupBy === 'assignee') values = [task.owner || members.find((member) => member.id === task.assigneeId)?.displayName || 'Unassigned'];
      else if (groupBy === 'priority') values = [task.priority || ''];
      else values = (task.labels || []).map((label) => label.name);
      if (!values.length) values = [''];
      for (const value of values) {
        const key = value || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(task);
      }
      return groups;
    }, new Map())].map(([value, groupedTasks]) => ({ value, tasks: groupedTasks }))
    : groupField
    ? [...orderedTasks.reduce((groups, task) => {
      const value = task.customFieldValues?.[groupField.id];
      const key = value === undefined || value === null ? '' : String(value);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(task);
      return groups;
    }, new Map())].map(([value, groupedTasks]) => ({ value, tasks: groupedTasks }))
    : [{ value: '', tasks: orderedTasks }];
  const activeFieldFilters = Object.values(customFieldFilters).filter(Boolean).length;
  const activeTaskFilterCount = [
    taskSearch.trim(),
    taskFilters.status !== 'all',
    taskFilters.assignee !== 'all',
    taskFilters.priority !== 'all',
    taskFilters.label !== 'all',
    taskFilters.due !== 'all',
    taskFilters.sprint !== 'all',
    taskFilters.hideDone,
    taskFilters.showSubtasks,
  ].filter(Boolean).length + activeFieldFilters;
  const projectTaskRowCount = tasks.length + (taskFilters.showSubtasks
    ? tasks.reduce((count, task) => count + (task.subtasks || []).length, 0)
    : 0);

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
      const [detailResult, taskResult, viewResult] = await Promise.all([
        apiRequest(path),
        apiRequest(`${path}/tasks`),
        apiRequest(`${path}/field-views`),
      ]);
      setProject(detailResult.project);
      setTasks(taskResult.tasks);
      setTaskRefreshError('');
      setSavedFieldViews(viewResult.views);
      try {
        const sprintResult = await apiRequest(`${path}/sprints`);
        setSprints(sprintResult.sprints);
        setSprintError('');
      } catch (requestError) {
        setSprints([]);
        setSprintError(requestError.message || 'Project sprints could not be loaded.');
      }
      setNewTaskStatus(detailResult.project.statuses.find((item) => item.category === 'todo')?.id || '');
    } catch (requestError) {
      setProject(null);
      setTasks([]);
      setSprints([]);
      setSprintError('');
      setProjectView('tasks');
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
    setSprints([]);
    setRelationsTaskId('');
    setTaskSearch('');
    setSearchTaskIds(null);
    setTaskSearchError('');
    setTaskFilters(defaultTaskFilters);
    setCustomFieldFilters({});
    setGroupFieldId('');
    setSortFieldId('');
    setSavedFieldViews([]);
    setSavedFieldViewId('');
    if (projectId) loadProjectDetails(projectId);
  }, [projectId, workspace?.id]);

  useEffect(() => {
    if (!projectId || !workspace?.id) return;
    setTaskViewPreferences(readTaskViewPreferences(workspace.id, projectId));
  }, [projectId, workspace?.id]);

  useEffect(() => {
    if (!selectedProjectPath || detailLoading || projectView !== 'tasks') return undefined;
    let active = true;
    let inFlight = false;
    const refreshTasks = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const result = await apiRequest(`${selectedProjectPath}/tasks`);
        if (!Array.isArray(result.tasks)) throw new Error('Project tasks could not be refreshed.');
        if (active) {
          setTasks(result.tasks);
          setTaskRefreshError('');
        }
      } catch (requestError) {
        if (active) setTaskRefreshError(requestError.message || 'Project tasks could not be refreshed.');
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(refreshTasks, 4000);
    document.addEventListener('visibilitychange', refreshTasks);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshTasks);
    };
  }, [detailLoading, projectView, selectedProjectPath]);

  useEffect(() => {
    const linkedTaskId = new URLSearchParams(window.location.search).get('task');
    if (!linkedTaskId || !tasks.some((task) => task.id === linkedTaskId)) return;
    const row = document.getElementById(`project-task-${linkedTaskId}`);
    row?.scrollIntoView({ block: 'center' });
    row?.focus();
  }, [projectId, tasks]);

  useEffect(() => {
    if (!projectId || taskViewPreferences.projectId !== projectId || !workspace?.id) return;
    try {
      localStorage.setItem(`cortex-project-view-${workspace.id}-${projectId}`, JSON.stringify({
        groupBy: taskViewPreferences.groupBy,
        sortBy: taskViewPreferences.sortBy,
        sortDirection: taskViewPreferences.sortDirection,
      }));
    } catch {
      // Browser storage is optional; the current view remains usable without it.
    }
  }, [projectId, taskViewPreferences, workspace?.id]);

  useEffect(() => {
    const query = taskSearch.trim();
    if (!selectedProjectPath || !query || projectView !== 'tasks') {
      if (!query) setSearchTaskIds(null);
      setTaskSearchLoading(false);
      setTaskSearchError('');
      return undefined;
    }
    const controller = new AbortController();
    setTaskSearchLoading(true);
    setTaskSearchError('');
    apiRequest(`${selectedProjectPath}/tasks?q=${encodeURIComponent(query)}`, { signal: controller.signal })
      .then((result) => setSearchTaskIds(new Set(result.tasks.map((task) => task.id))))
      .catch((requestError) => {
        if (requestError.name === 'AbortError') return;
        setSearchTaskIds(new Set());
        setTaskSearchError(requestError.message || 'Project task search failed.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setTaskSearchLoading(false);
      });
    return () => controller.abort();
  }, [projectView, selectedProjectPath, taskSearch]);

  async function refreshProject() {
    await loadProjectDetails(projectId);
    await loadProjects();
  }

  async function refreshProjectTasks() {
    try {
      const result = await apiRequest(`${selectedProjectPath}/tasks`);
      setTasks(result.tasks);
      setTaskRefreshError('');
    } catch (requestError) {
      setTaskRefreshError(requestError.message || 'Project tasks could not be refreshed.');
    }
  }

  function updateTaskViewPreference(key, value) {
    setTaskViewPreferences((current) => ({ ...current, projectId, [key]: value }));
  }

  function clearTaskFilters() {
    setTaskSearch('');
    setSearchTaskIds(null);
    setTaskSearchError('');
    setTaskFilters(defaultTaskFilters);
    setCustomFieldFilters({});
    setSavedFieldViewId('');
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
          sprintId: newTaskSprintId || null,
        },
      });
      setNewTaskTitle('');
      setNewTaskLabels([]);
      setNewTaskSprintId('');
      await loadProjectDetails();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function saveFieldView(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const fieldFilters = Object.fromEntries(Object.entries(customFieldFilters).filter(([, value]) => value));
      const result = await apiRequest(`${selectedProjectPath}/field-views`, {
        method: 'POST',
        body: { name: savedFieldViewName, fieldFilters },
      });
      setSavedFieldViewName('');
      setSavedFieldViewId(result.view.id);
      await refreshProject();
    } catch (requestError) {
      showError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function removeFieldView(view) {
    if (!view) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${selectedProjectPath}/field-views/${view.id}`, { method: 'DELETE' });
      setSavedFieldViewId('');
      await refreshProject();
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
    return <div className="p-8 text-sm text-slate-600 dark:text-slate-300" role="status">Loading projects…</div>;
  }
  if (listFailed && !denied) {
    return (
      <div className="grid min-h-[50vh] place-items-center p-8">
        <section aria-labelledby="projects-error-title" className={`${panel} max-w-lg text-center`}>
          <h1 className="text-xl font-semibold" id="projects-error-title">Projects could not be loaded</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400" role="alert">{error}</p>
          <button className={`${button} mt-4`} onClick={loadProjects} type="button">Try again</button>
        </section>
      </div>
    );
  }
  if (!workspace || denied) {
    return (
      <div className="grid min-h-[50vh] place-items-center p-8">
        <section aria-labelledby="project-access-title" className={`${panel} max-w-lg text-center`}>
          <h1 className="text-xl font-semibold" id="project-access-title">Project access unavailable</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400" role="alert">{error || 'You do not have permission to view these projects.'}</p>
          <button className={`${button} mt-4`} onClick={loadProjects} type="button">Try again</button>
        </section>
      </div>
    );
  }

  return (
    <div className="grid gap-5 p-5 lg:p-8" data-testid="project-workspace">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <p className="text-sm text-slate-600 dark:text-slate-400">{workspace.name}</p>
          <h1 className="text-2xl font-semibold">Projects</h1>
        </div>
        {canCreate && <button className={primary} onClick={() => setShowCreate(true)} type="button">New project</button>}
      </header>

      <WorkspaceManagement
        deletedWorkspaces={deletedWorkspaces}
        members={members}
        onRefreshMembers={loadProjects}
        onRefreshWorkspaces={onRefreshWorkspaces}
        onSwitchWorkspace={onSwitchWorkspace}
        userId={userId}
        workspace={workspace}
        workspaces={workspaces}
      />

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

          <WorkspaceIntegrations project={project} workspace={workspace} />
          <WorkspaceAutomations project={project} tasks={tasks} workspace={workspace} />
          <WorkspaceAuditLog canAdmin={canAdmin} workspace={workspace} />
          <AccountSecurity />

          <section aria-labelledby="project-tasks-title" className={`grid gap-4 ${panel}`}>
            {taskRefreshError && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">{taskRefreshError} <button className="underline" onClick={() => loadProjectDetails(projectId)} type="button">Retry</button></p>}
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-lg font-semibold" id="project-tasks-title">Tasks</h3>
              <span className="text-sm text-slate-600 dark:text-slate-400">{tasks.length} total</span>
            </div>
            <ProjectImportExport
              canWrite={canCreate && !project.archivedAt}
              members={members}
              onImported={refreshProjectTasks}
              project={project}
              sprints={sprints}
              tasks={tasks}
              userId={userId}
              workspace={workspace}
            />
            <div aria-label="Project task views" className="flex gap-2 border-b border-slate-200 dark:border-[#343b47]" role="tablist">
              {[
                ['tasks', 'Tasks'],
                ['backlog', 'Backlog'],
              ].map(([value, label]) => (
                <button
                  aria-selected={projectView === value}
                  className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${projectView === value ? 'border-[#86bc25] text-slate-950 dark:text-white' : 'border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'}`}
                  key={value}
                  onClick={() => setProjectView(value)}
                  role="tab"
                  type="button"
                >{label}</button>
              ))}
            </div>
            {projectView === 'backlog'
              ? <ProjectBacklog canWrite={canCreate} onChanged={refreshProject} project={project} tasks={tasks} workspace={workspace} />
              : <>
            <div aria-label="Project task search and filters" className="grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22]">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400 sm:col-span-2">Search project tasks by title or key
                  <input aria-label="Search project tasks by title or key" className={field} onChange={(event) => {
                    setTaskSearch(event.target.value);
                    setSearchTaskIds(event.target.value.trim() ? new Set() : null);
                    setTaskSearchError('');
                  }} placeholder="Search title or key…" value={taskSearch} />
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Filter by status
                  <select aria-label="Filter project tasks by status" className={field} onChange={(event) => setTaskFilters((current) => ({ ...current, status: event.target.value }))} value={taskFilters.status}>
                    <option value="all">All statuses</option>
                    {project.statuses.map((status) => <option key={status.id} value={status.id}>{status.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Filter by assignee
                  <select aria-label="Filter project tasks by assignee" className={field} onChange={(event) => setTaskFilters((current) => ({ ...current, assignee: event.target.value }))} value={taskFilters.assignee}>
                    <option value="all">All assignees</option>
                    <option value="__me">Me</option>
                    <option value="__none">Unassigned</option>
                    {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Filter by priority
                  <select aria-label="Filter project tasks by priority" className={field} onChange={(event) => setTaskFilters((current) => ({ ...current, priority: event.target.value }))} value={taskFilters.priority}>
                    <option value="all">All priorities</option>
                    {['urgent', 'high', 'med', 'low', 'none'].map((priority) => <option key={priority} value={priority}>{priority === 'med' ? 'Medium' : priority[0].toUpperCase() + priority.slice(1)}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Filter by label
                  <select aria-label="Filter project tasks by label" className={field} onChange={(event) => setTaskFilters((current) => ({ ...current, label: event.target.value }))} value={taskFilters.label}>
                    <option value="all">All labels</option>
                    {project.labels.map((label) => <option key={label.id} value={label.id}>{label.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Filter by due date
                  <select aria-label="Filter project tasks by due date" className={field} onChange={(event) => setTaskFilters((current) => ({ ...current, due: event.target.value }))} value={taskFilters.due}>
                    <option value="all">Any due date</option>
                    <option value="overdue">Overdue</option>
                    <option value="today">Today</option>
                    <option value="next-7">Next 7 days</option>
                    <option value="none">No due date</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Filter by sprint
                  <select aria-label="Filter project tasks by sprint" className={field} onChange={(event) => setTaskFilters((current) => ({ ...current, sprint: event.target.value }))} value={taskFilters.sprint}>
                    <option value="all">All sprints</option>
                    <option value="__backlog">Backlog</option>
                    {sprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
                  </select>
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input checked={taskFilters.hideDone} onChange={(event) => setTaskFilters((current) => ({ ...current, hideDone: event.target.checked }))} type="checkbox" />
                  Hide done
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input checked={taskFilters.showSubtasks} onChange={(event) => setTaskFilters((current) => ({ ...current, showSubtasks: event.target.checked }))} type="checkbox" />
                  Show subtasks
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 dark:border-[#343b47]">
                <span className="text-sm text-slate-600 dark:text-slate-300" role="status">{activeTaskFilterCount} active filters · {filteredTasks.length} of {projectTaskRowCount} tasks</span>
                <button className={button} disabled={!activeTaskFilterCount} onClick={clearTaskFilters} type="button">Clear filters</button>
                {taskSearchLoading && <span className="text-sm text-slate-600 dark:text-slate-400" role="status">Searching project tasks…</span>}
                {taskSearchError && <p className="basis-full text-sm text-red-700 dark:text-red-300" role="alert">{taskSearchError}</p>}
              </div>
            </div>
            <div aria-label="Project task grouping and sorting" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]">
              <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Group tasks by
                <select aria-label="Group project tasks by" className={field} onChange={(event) => updateTaskViewPreference('groupBy', event.target.value)} value={taskViewPreferences.groupBy}>
                  <option value="none">None</option>
                  <option value="status">Status</option>
                  <option value="assignee">Assignee</option>
                  <option value="priority">Priority</option>
                  <option value="label">Label</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sort project tasks by
                <select aria-label="Sort project tasks by" className={field} onChange={(event) => updateTaskViewPreference('sortBy', event.target.value)} value={taskViewPreferences.sortBy}>
                  <option value="key">Key</option>
                  <option value="title">Title</option>
                  <option value="priority">Priority</option>
                  <option value="due">Due</option>
                  <option value="status">Status</option>
                  <option value="created">Created</option>
                  <option value="updated">Updated</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sort direction
                <select aria-label="Project task sort direction" className={field} onChange={(event) => updateTaskViewPreference('sortDirection', event.target.value)} value={taskViewPreferences.sortDirection}>
                  <option value="asc">Ascending</option>
                  <option value="desc">Descending</option>
                </select>
              </label>
            </div>
            {customFields.length > 0 && (
              <div aria-label="Custom field view controls" className="grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22]">
                <div className="flex flex-wrap gap-3">
                  <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Group by field
                    <select aria-label="Group by custom field" className={field} onChange={(event) => setGroupFieldId(event.target.value)} value={groupFieldId}>
                      <option value="">No grouping</option>
                      {customFields.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sort by field
                    <select aria-label="Sort by custom field" className={field} onChange={(event) => setSortFieldId(event.target.value)} value={sortFieldId}>
                      <option value="">Default order</option>
                      {customFields.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sort direction
                    <select aria-label="Custom field sort direction" className={field} disabled={!sortFieldId} onChange={(event) => setSortDirection(event.target.value)} value={sortDirection}>
                      <option value="asc">Ascending</option>
                      <option value="desc">Descending</option>
                    </select>
                  </label>
                  {activeFieldFilters > 0 && <button className={`${button} self-end`} onClick={() => setCustomFieldFilters({})} type="button">Clear field filters ({activeFieldFilters})</button>}
                </div>
                <div className="flex flex-wrap gap-3">
                  {customFields.map((item) => (
                    <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400" key={item.id}>Filter {item.name}
                      {item.field_type === 'choice' ? (
                        <select aria-label={`Filter ${item.name}`} className={field} onChange={(event) => setCustomFieldFilters((current) => ({ ...current, [item.id]: event.target.value }))} value={customFieldFilters[item.id] || ''}>
                          <option value="">All choices</option>
                          {item.choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                        </select>
                      ) : item.field_type === 'checkbox' ? (
                        <select aria-label={`Filter ${item.name}`} className={field} onChange={(event) => setCustomFieldFilters((current) => ({ ...current, [item.id]: event.target.value }))} value={customFieldFilters[item.id] || ''}>
                          <option value="">All values</option>
                          <option value="true">Checked</option>
                          <option value="false">Unchecked</option>
                        </select>
                      ) : (
                        <input aria-label={`Filter ${item.name}`} className={field} onChange={(event) => setCustomFieldFilters((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Contains…" value={customFieldFilters[item.id] || ''} />
                      )}
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-3 dark:border-[#343b47]">
                  <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Saved custom-field view
                    <select aria-label="Saved custom-field view" className={field} onChange={(event) => {
                      const view = savedFieldViews.find((item) => item.id === event.target.value);
                      setSavedFieldViewId(view?.id || '');
                      setCustomFieldFilters(view?.fieldFilters || {});
                    }} value={savedFieldViewId}>
                      <option value="">Choose saved view</option>
                      {savedFieldViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
                    </select>
                  </label>
                  {savedFieldViewId && canCreate && !project.archivedAt && <button className={button} disabled={busy} onClick={() => removeFieldView(savedFieldViews.find((view) => view.id === savedFieldViewId))} type="button">Delete saved view</button>}
                  {canCreate && !project.archivedAt && <form className="flex flex-wrap items-end gap-2" onSubmit={saveFieldView}>
                    <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Save current filters as
                      <input aria-label="Saved field view name" className={field} maxLength={60} onChange={(event) => setSavedFieldViewName(event.target.value)} required value={savedFieldViewName} />
                    </label>
                    <button className={button} disabled={busy || !savedFieldViewName.trim()} type="submit">{busy ? 'Saving…' : 'Save view'}</button>
                  </form>}
                </div>
              </div>
            )}
            {!project.archivedAt && canCreate && (
              <>
              {sprintError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{sprintError}</p>}
              <form className="grid gap-2 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22] sm:grid-cols-[minmax(180px,1fr)_180px_180px_auto]" onSubmit={createTask}>
                <label className="sr-only" htmlFor="project-task-title">Task title</label>
                <input className={field} id="project-task-title" maxLength={300} onChange={(event) => setNewTaskTitle(event.target.value)} placeholder="New task title" required value={newTaskTitle} />
                <label className="sr-only" htmlFor="project-task-status">Task status</label>
                <select className={field} id="project-task-status" onChange={(event) => setNewTaskStatus(event.target.value)} required value={newTaskStatus}>
                  {project.statuses.map((status) => <option key={status.id} value={status.id}>{status.name}</option>)}
                </select>
                <label className="sr-only" htmlFor="project-task-sprint">Task sprint</label>
                <select className={field} id="project-task-sprint" onChange={(event) => setNewTaskSprintId(event.target.value)} value={newTaskSprintId}>
                  <option value="">Backlog</option>
                  {sprints.filter((sprint) => sprint.state !== 'completed').map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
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
              </>
            )}
            {tasks.length === 0
              ? <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-400">{project.archivedAt ? 'This archived project has no tasks.' : 'No tasks yet. Add the first task above.'}</p>
              : filteredTasks.length === 0
                ? <div className="grid gap-3 py-6 text-center text-sm text-slate-600 dark:text-slate-400" role="status">
                  <p>{taskSearchLoading ? 'Searching project tasks…' : 'No tasks match the selected filters.'}</p>
                  {activeTaskFilterCount > 0 && <button className={`${button} justify-self-center`} onClick={clearTaskFilters} type="button">Clear filters ({activeTaskFilterCount})</button>}
                </div>
              : <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-600 dark:border-[#343b47] dark:text-slate-300"><th className="px-2 py-2">Key</th><th className="px-2 py-2">Task</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Labels</th>{customFields.map((item) => <th className="px-2 py-2" key={item.id}>{item.name}</th>)}<th className="px-2 py-2">Details</th></tr></thead>
                  {taskGroups.map((group) => (
                    <tbody key={group.value || 'all'}>
                      {(groupBy !== 'none' || groupField) && <tr className="bg-slate-100 dark:bg-[#202630]"><th className="px-2 py-2 text-left" colSpan={5 + customFields.length}>{groupLabel}: {group.value || 'No value'} ({group.tasks.length})</th></tr>}
                      {group.tasks.map((task) => (
                        <tr className={`border-b border-slate-100 last:border-0 dark:border-[#242a33] ${task.isSubtask ? 'bg-slate-50 dark:bg-[#181c22]' : ''}`} id={task.isSubtask ? undefined : `project-task-${task.id}`} key={task.id} tabIndex={task.isSubtask ? undefined : -1}>
                          <td className="px-2 py-3 font-mono text-xs">{task.number}</td>
                          <td className="px-2 py-3">{task.isSubtask && <span aria-hidden="true" className="mr-1 text-slate-500">↳</span>}{task.title}</td>
                          <td className="px-2 py-3">{task.statusName || task.status}</td>
                          <td className="px-2 py-3">{task.labels.map((label) => label.name).join(', ') || '—'}</td>
                          {customFields.map((item) => <td className="px-2 py-3" key={item.id}>{formatFieldValue(item, task.customFieldValues?.[item.id])}</td>)}
                          <td className="px-2 py-3">
                            {!task.isSubtask && <button aria-pressed={relationsTaskId === task.id} className={button} onClick={() => setRelationsTaskId((current) => current === task.id ? '' : task.id)} type="button">
                              {relationsTaskId === task.id ? 'Hide details' : 'Relations and subtasks'}
                            </button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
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
              </>}
          </section>

          <ProjectCustomFieldsPanel
            canManage={canAdmin && !project.archivedAt}
            onChanged={refreshProject}
            project={project}
            workspaceId={workspace.id}
          />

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
    </div>
  );
}
