import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from './api.js';
import DashboardHeader from './components/DashboardHeader.jsx';
import Icon from './components/Icon.jsx';
import KanbanBoard from './components/KanbanBoard.jsx';
import ManageOptionsDialog from './components/ManageOptionsDialog.jsx';
import Notifications from './components/Notifications.jsx';
import Overview from './components/Overview.jsx';
import ActivityPage from './components/ActivityPage.jsx';
import ProjectWorkspace from './components/ProjectWorkspace.jsx';
import InvitationAcceptance from './components/InvitationAcceptance.jsx';
import Sidebar from './components/Sidebar.jsx';
import WorkspaceManagement from './components/WorkspaceManagement.jsx';
import TaskDialog from './components/TaskDialog.jsx';
import TaskTable from './components/TaskTable.jsx';
import InboxPage from './components/InboxPage.jsx';
import MyTasksPage from './components/MyTasksPage.jsx';
import ReportsDashboard from './components/ReportsDashboard.jsx';
import AuthGate from './components/AuthGate.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import useTrackerData from './hooks/useTrackerData.js';
import useNotifications from './hooks/useNotifications.js';
import { isFinished, isOverdue, toDateInput } from './utils.js';

const STATUS_OPTIONS = [['all', 'All statuses'], ['open', 'Not done'], ['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done'], ['merged', 'Merged'], ['closed', 'Closed']];

function storedValue(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    const legacyKey = key.replace(/^cortex-/, 'optima-');
    const legacyValue = localStorage.getItem(legacyKey);
    if (value === null || value === '') {
      if (legacyValue !== null) {
        localStorage.setItem(key, legacyValue);
        localStorage.removeItem(legacyKey);
        return legacyValue || fallback;
      }
      return fallback;
    }
    if (legacyValue !== null) localStorage.removeItem(legacyKey);
    return value;
  } catch {
    return fallback;
  }
}

function initialTheme() {
  const saved = storedValue('cortex-theme', '');
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState(null);
  const [authWorkspace, setAuthWorkspace] = useState(null);
  const [authWorkspaces, setAuthWorkspaces] = useState([]);
  const [deletedWorkspaces, setDeletedWorkspaces] = useState([]);
  const [setupRequired, setSetupRequired] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authAttempt, setAuthAttempt] = useState(0);
  const [theme, setTheme] = useState(initialTheme);
  const [date, setDate] = useState(() => storedValue('cortex-day', toDateInput()));
  const [allDays, setAllDays] = useState(false);
  const [workstream, setWorkstream] = useState('all');
  const [owner, setOwner] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortKey, setSortKey] = useState('default');
  const [sortDir, setSortDir] = useState(1);
  const [search, setSearch] = useState('');
  const [view, setView] = useState(() => storedValue('cortex-view', 'list') === 'board' ? 'board' : 'list');
  const [selectedTask, setSelectedTask] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [manageOptionsOpen, setManageOptionsOpen] = useState(false);
  const [manageOptionKind, setManageOptionKind] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [page, setPage] = useState(() => new URLSearchParams(window.location.search).has('project') ? 'projects' : 'tracker');
  const [collapsed, setCollapsed] = useState(() => storedValue('cortex-sidebar', '') === 'collapsed');
  const {
    addOption,
    customFields,
    deleteTask: removeTask,
    labels,
    members,
    moveTask: moveTaskData,
    notice,
    optionsLoading,
    owners,
    refresh,
    removeOption: removeOptionData,
    saveTask: saveTaskData,
    setNotice,
    setWatching,
    subtasks,
    syncStatus,
    tasks,
    updateTask: updateTaskData,
    workstreams,
  } = useTrackerData(authWorkspace?.id);
  const notificationState = useNotifications(Boolean(authUser));
  const invitationToken = new URLSearchParams(window.location.search).get('invite');

  async function reloadWorkspaces(preferredId) {
    const workspaceData = await apiRequest('/api/workspaces');
    setAuthWorkspaces(workspaceData.workspaces);
    setDeletedWorkspaces(workspaceData.deletedWorkspaces || []);
    const selected = workspaceData.workspaces.find((item) => item.id === preferredId)
      || workspaceData.workspaces.find((item) => item.id === authWorkspace?.id)
      || workspaceData.workspaces[0]
      || null;
    setAuthWorkspace(selected);
    return selected;
  }

  useEffect(() => {
    let active = true;
    async function loadAuth() {
      setAuthLoading(true);
      setAuthError('');
      try {
        const status = await apiRequest('/api/auth/status');
        if (active) setSetupRequired(status.setupRequired);
        if (!status.setupRequired) {
          try {
            const me = await apiRequest('/api/auth/me');
            if (active) setAuthUser(me.user);
          } catch (error) {
            if (error.status !== 401) throw error;
            if (active) setAuthUser(null);
            return;
          }
          const workspaceData = await apiRequest('/api/workspaces');
          if (active) {
            setAuthWorkspaces(workspaceData.workspaces);
            setDeletedWorkspaces(workspaceData.deletedWorkspaces || []);
            setAuthWorkspace(workspaceData.workspaces[0] || null);
          }
        }
      } catch (error) {
        if (active) {
          setAuthUser(null);
          setAuthError(error.message);
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    }
    loadAuth();
    return () => { active = false; };
  }, [authAttempt]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem('cortex-theme', theme); } catch { /* storage is optional */ }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('cortex-day', date);
      localStorage.setItem('cortex-view', view);
      localStorage.setItem('cortex-sidebar', collapsed ? 'collapsed' : 'open');
    } catch { /* storage is optional */ }
  }, [date, view, collapsed]);

  const canWrite = ['member', 'admin', 'owner'].includes(authWorkspace?.role);
  const overdue = useMemo(() => tasks.filter((task) => isOverdue(task)), [tasks]);
  const matchingTasks = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (workstream !== 'all' && task.ws !== workstream) return false;
      if (owner === '__none' ? Boolean(task.owner) : owner !== 'all' && task.owner !== owner) return false;
      if (statusFilter === 'open' && isFinished(task.status)) return false;
      if (statusFilter !== 'all' && statusFilter !== 'open' && task.status !== statusFilter) return false;
      if (needle && ![task.title, task.owner, task.watcher, task.note, task.ws, String(task.n)].some((value) => String(value || '').toLowerCase().includes(needle))) return false;
      return true;
    }).sort((a, b) => {
      if (sortKey !== 'default') {
        const priority = { urgent: 0, high: 1, med: 2, low: 3, none: 4 };
        const status = { doing: 0, todo: 1, done: 2, merged: 3, closed: 4 };
        let comparison = 0;
        if (sortKey === 'n') comparison = (a.n || 0) - (b.n || 0);
        else if (sortKey === 'priority') comparison = (priority[a.priority] ?? 1) - (priority[b.priority] ?? 1);
        else if (sortKey === 'status') comparison = (status[a.status] ?? 0) - (status[b.status] ?? 0);
        else if (sortKey === 'due') comparison = (a.due || '99:99').localeCompare(b.due || '99:99');
        else comparison = String(a[sortKey] || '').localeCompare(String(b[sortKey] || ''));
        return (comparison || (a.n || 0) - (b.n || 0)) * sortDir;
      }
      const unfinished = Number(isFinished(a.status)) - Number(isFinished(b.status));
      const priority = { urgent: 0, high: 1, med: 2, low: 3, none: 4 };
      return unfinished || (priority[a.priority] ?? 1) - (priority[b.priority] ?? 1) || (a.n || 0) - (b.n || 0);
    });
  }, [tasks, workstream, owner, statusFilter, search, sortKey, sortDir]);
  const visibleTasks = useMemo(
    () => allDays ? matchingTasks : matchingTasks.filter((task) => task.day === date),
    [allDays, date, matchingTasks],
  );
  const otherDateTaskCount = allDays ? 0 : matchingTasks.filter((task) => task.day !== date).length;

  async function saveTask(values) {
    if (!canWrite) return;
    setSaving(true);
    try {
      await saveTaskData(selectedTask, values);
      closeTask();
      setNotice('');
    } finally {
      setSaving(false);
    }
  }

  async function deleteTask() {
    if (!selectedTask?.id || !window.confirm('Delete this task and all its subtasks?')) return;
    try {
      await removeTask(selectedTask.id);
      setSelectedTask(null);
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function removeOption(kind, name) {
    await removeOptionData(kind, name);
    if (kind === 'workstreams' && workstream === name) setWorkstream('all');
    if (kind === 'owners' && owner === name) setOwner('all');
  }

  async function changeStatus(task, status) {
    if (view === 'board') {
      try {
        await moveTaskData(task.id, status);
      } catch (error) {
        setNotice(error.message);
      }
      return;
    }
    await patchTask(task, { status });
  }

  async function moveBoardTask(taskId, status, beforeTaskId) {
    try {
      await moveTaskData(taskId, status, beforeTaskId);
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function patchTask(task, changes) {
    if (!canWrite) return;
    try {
      await updateTaskData(task, changes);
    } catch (error) {
      setNotice(error.message);
    }
  }

  const createTask = useCallback((status = 'todo') => {
    setSelectedTask({
      status,
      ws: workstream === 'all' ? '' : workstream,
      owner: owner === 'all' || owner === '__none' ? '' : owner,
      day: date,
    });
  }, [date, owner, workstream]);

  function openTask(task) {
    setSelectedTask(task);
    if (task?.id) {
      const url = new URL(window.location.href);
      url.searchParams.set('task', task.id);
      window.history.pushState({ taskId: task.id }, '', url);
    }
  }

  function closeTask() {
    setSelectedTask(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('task');
    window.history.pushState({}, '', url);
  }

  async function quickAddTask(title) {
    const now = Date.now();
    await saveTaskData(null, {
      title,
      ws: workstream === 'all' ? '' : workstream,
      owner: owner === 'all' || owner === '__none' ? '' : owner,
      watcher: '',
      priority: 'med',
      status: 'todo',
      day: date,
      due: '',
      note: '',
      createdAt: now,
      doneAt: null,
      labelIds: [],
    });
  }

  useEffect(() => {
    const taskId = new URLSearchParams(window.location.search).get('task');
    if (!taskId) return;
    const task = tasks.find((item) => item.id === taskId);
    if (task) setSelectedTask(task);
  }, [tasks]);

  function sortTasks(key) {
    if (sortKey === key) setSortDir((direction) => direction * -1);
    else {
      setSortKey(key);
      setSortDir(1);
    }
  }

  async function exportWorkbook() {
    if (!window.XLSX) {
      setNotice('The spreadsheet export library did not load. Reload the page and try again.');
      return;
    }
    const xlsx = window.XLSX;
    const workbook = xlsx.utils.book_new();
    const taskRows = tasks.map(({ id, ...task }) => ({
      ID: `T-${String(task.n || 0).padStart(3, '0')}`,
      Title: task.title,
      Workstream: task.ws,
      Owner: task.owner,
      Watcher: task.watcher,
      Date: task.day,
      Time: task.due,
      Priority: task.priority,
      Status: task.status,
      Notes: task.note,
    }));
    const summaryRows = [
      { Metric: 'Total tasks', Value: tasks.length },
      { Metric: 'To do', Value: tasks.filter((task) => task.status === 'todo').length },
      { Metric: 'In progress', Value: tasks.filter((task) => task.status === 'doing').length },
      { Metric: 'Done', Value: tasks.filter((task) => task.status === 'done').length },
      { Metric: 'Merged', Value: tasks.filter((task) => task.status === 'merged').length },
      { Metric: 'Closed', Value: tasks.filter((task) => task.status === 'closed').length },
      { Metric: 'Completed', Value: tasks.filter((task) => isFinished(task.status)).length },
      { Metric: 'Overdue', Value: overdue.length },
    ];
    const subtaskRows = subtasks.map((subtask) => ({
      Task: tasks.find((task) => task.id === subtask.parent)?.title || subtask.parent,
      Subtask: subtask.title,
      Owner: subtask.owner,
      Done: subtask.done ? 'Yes' : 'No',
    }));
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet(taskRows), 'Tasks');
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet(summaryRows), 'Summary');
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet(subtaskRows), 'Subtasks');
    xlsx.writeFile(workbook, 'cortex-tracker-export.xlsx');
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (event.defaultPrevented) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((open) => !open);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (event.key.toLowerCase() === 'n' && canWrite) {
        event.preventDefault();
        createTask();
      } else if (event.key === '/') {
        event.preventDefault();
        document.querySelector('input[aria-label="Search tasks"]')?.focus();
      } else if (event.key === '[') {
        if (window.matchMedia?.('(min-width: 1024px)').matches) setCollapsed((value) => !value);
        else setMobileMenuOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canWrite, createTask]);

  useEffect(() => {
    function onPopState() {
      const taskId = new URLSearchParams(window.location.search).get('task');
      setSelectedTask(taskId ? tasks.find((task) => task.id === taskId) || null : null);
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [tasks]);

  const renderSidebar = (isCollapsed, onCollapse) => (
    <Sidebar
      collapsed={isCollapsed}
      onCollapse={onCollapse}
      onPageChange={(value) => { setPage(value); setMobileMenuOpen(false); }}
      onNotifications={() => setNotificationsOpen((value) => !value)}
      page={page}
      onAddOwner={() => { setManageOptionKind('owners'); setManageOptionsOpen(true); setMobileMenuOpen(false); }}
      onAddWorkstream={() => { setManageOptionKind('workstreams'); setManageOptionsOpen(true); setMobileMenuOpen(false); }}
      onManageOptions={() => { setManageOptionKind(null); setManageOptionsOpen(true); setMobileMenuOpen(false); }}
      onOwner={(value) => { setOwner(value); setMobileMenuOpen(false); }}
      onTheme={setTheme}
      onWorkstream={(value) => {
        setWorkstream(value);
        if (value !== 'all') setAllDays(true);
        setMobileMenuOpen(false);
      }}
      owner={owner}
      owners={owners}
      tasks={tasks}
      theme={theme}
      notificationsOpen={notificationsOpen}
      unreadCount={notificationState.unreadCount}
      workstream={workstream}
      workstreams={workstreams}
    />
  );
  const dayCount = new Set(tasks.map((task) => task.day).filter(Boolean)).size;

  if (invitationToken) return <InvitationAcceptance token={invitationToken} />;
  if (authLoading) {
    return <main className="grid min-h-screen place-items-center bg-[#f4f5f7] text-sm text-slate-500 dark:bg-[#0c0e11] dark:text-slate-300" role="status">Loading Cortex Tracker…</main>;
  }
  if (authError) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f4f5f7] px-4 dark:bg-[#0c0e11]">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#343b47] dark:bg-[#14171c]" aria-labelledby="auth-error-title">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lime-700 dark:text-lime-400">Cortex Tracker</p>
          <h1 className="mt-2 text-2xl font-semibold text-slate-950 dark:text-white" id="auth-error-title">Could not connect</h1>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300" role="alert">{authError}</p>
          <button className="mt-5 h-11 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e]" onClick={() => setAuthAttempt((attempt) => attempt + 1)} type="button">Try again</button>
        </section>
      </main>
    );
  }
  if (setupRequired || !authUser) {
    return (
      <AuthGate
        setupRequired={setupRequired}
        onAuthenticated={async () => {
          const me = await apiRequest('/api/auth/me');
          setAuthUser(me.user);
          setSetupRequired(false);
          await reloadWorkspaces();
        }}
      />
    );
  }
  if (!authWorkspace) {
    return (
      <WorkspaceManagement
        deletedWorkspaces={deletedWorkspaces}
        onRefreshWorkspaces={reloadWorkspaces}
        userId={authUser.id}
        workspaces={authWorkspaces}
      />
    );
  }

  return (
    <div className={`min-h-screen bg-[#f4f5f7] text-slate-900 dark:bg-[#0c0e11] dark:text-slate-100 lg:grid ${collapsed ? 'lg:grid-cols-[72px_minmax(0,1fr)]' : 'lg:grid-cols-[330px_minmax(0,1fr)]'}`}>
      <div className="hidden h-screen lg:sticky lg:top-0 lg:block">{renderSidebar(collapsed, () => setCollapsed((value) => !value))}</div>
      {mobileMenuOpen && <div className="fixed inset-0 z-40 lg:hidden"><button aria-label="Close navigation" className="absolute inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} type="button" /><div className="relative h-full w-[300px]">{renderSidebar(false)}</div></div>}
      <main className="min-w-0">
        {page === 'projects' ? <ProjectWorkspace
          deletedWorkspaces={deletedWorkspaces}
          onRefreshWorkspaces={reloadWorkspaces}
          onSwitchWorkspace={(id) => setAuthWorkspace(authWorkspaces.find((item) => item.id === id) || null)}
          userId={authUser.id}
          workspace={authWorkspace}
          workspaces={authWorkspaces}
        />
          : page === 'reports' ? <ReportsDashboard workspace={authWorkspace} workspaceRole={authWorkspace?.role} />
          : page === 'activity' ? <ActivityPage workspace={authWorkspace} />
          : page === 'my-tasks' ? <MyTasksPage />
            : page === 'inbox' ? <InboxPage
              notifications={notificationState.notifications}
              unreadCount={notificationState.unreadCount}
              notificationLoading={notificationState.loading}
              notificationError={notificationState.error}
              onMarkRead={notificationState.markRead}
              onMarkAllRead={notificationState.markAllRead}
              onRetryNotifications={notificationState.refresh}
            />
              : <>
        <DashboardHeader
          allDays={allDays}
          canWrite={canWrite}
          day={date}
          onAllDays={() => setAllDays((current) => !current)}
          onCreate={() => createTask()}
          onDayChange={(value) => { setDate(value); setAllDays(false); }}
          onExport={exportWorkbook}
          onMenu={() => setMobileMenuOpen(true)}
          onNotifications={() => setNotificationsOpen((open) => !open)}
          onToday={() => { setDate(toDateInput()); setAllDays(false); }}
          overdue={overdue}
          unreadCount={notificationState.unreadCount}
          showNotifications={notificationsOpen}
        />
        <div className="grid gap-5 px-5 py-6 lg:px-8">
          {notice && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-100" role="status"><Icon className="mt-0.5 size-4 shrink-0" name="warning" /><span className="flex-1">{notice}</span><button aria-label="Dismiss message" className="text-amber-700 dark:text-amber-300" onClick={() => setNotice('')} type="button"><Icon className="size-4" name="close" /></button></div>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-slate-200 dark:border-[#242a33]">
            <div className="flex" role="tablist" aria-label="View">
              {[['list', 'List', 'list'], ['board', 'Board', 'board']].map(([key, label, icon]) => (
                <button aria-selected={view === key} className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-3 text-base font-medium ${view === key ? 'border-[#86bc25] text-slate-950 dark:text-white' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`} key={key} onClick={() => setView(key)} role="tab" type="button"><Icon className="size-4" name={icon} />{label}</button>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-3 pb-2">
              <label className="relative">
                <Icon className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" name="search" />
                <input aria-label="Search tasks" className="h-10 w-64 rounded-lg border border-slate-200 bg-white pl-10 pr-9 text-sm text-slate-800 placeholder:text-slate-400 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100 sm:w-80" onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks, owners, notes" value={search} />
                <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-slate-200 px-1.5 text-xs text-slate-400 dark:border-[#343b47]">/</kbd>
              </label>
              <select aria-label="Filter by status" className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-200" onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
                {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <span className="whitespace-nowrap text-sm text-slate-600 dark:text-slate-400">{visibleTasks.length} of {tasks.length} shown</span>
            </div>
          </div>
          {(workstream !== 'all' || owner !== 'all') && (
            <div className="flex flex-wrap gap-2">
              {workstream !== 'all' && <button aria-label={`Clear workstream filter ${workstream}`} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-500 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-400" onClick={() => setWorkstream('all')} type="button">Workstream: <b className="font-semibold text-slate-900 dark:text-slate-100">{workstream}</b> <span aria-hidden="true">×</span></button>}
              {owner !== 'all' && <button aria-label="Clear owner filter" className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-500 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-400" onClick={() => setOwner('all')} type="button">Owner: <b className="font-semibold text-slate-900 dark:text-slate-100">{owner === '__none' ? 'Unassigned' : owner}</b> <span aria-hidden="true">×</span></button>}
            </div>
          )}
          <Overview tasks={visibleTasks} />
          {view === 'list'
            ? <TaskTable canWrite={canWrite} customFields={customFields} labels={labels} members={members} onAssignee={(task, member) => patchTask(task, { assigneeId: member?.id || null, owner: member?.displayName || '' })} onCreate={() => createTask()} onQuickAdd={quickAddTask} onOpen={openTask} onShowAllDates={() => setAllDays(true)} onSort={sortTasks} onStatus={changeStatus} otherDateTaskCount={otherDateTaskCount} sortDir={sortDir} sortKey={sortKey} subtasks={subtasks} tasks={visibleTasks} />
            : <KanbanBoard canWrite={canWrite} onCreate={createTask} onMove={moveBoardTask} onOpen={openTask} onStatus={(taskOrId, status) => {
              const task = typeof taskOrId === 'string' ? tasks.find((item) => item.id === taskOrId) : taskOrId;
              if (task) changeStatus(task, status);
            }} subtasks={subtasks} tasks={visibleTasks} />}
          <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-2"><span className={`size-2 rounded-full ${syncStatus === 'Live' ? 'bg-[#86bc25]' : syncStatus === 'Disconnected' ? 'bg-red-500' : 'bg-amber-400'}`} />{syncStatus}</span>
            <span>Export covers all {tasks.length} tasks across {dayCount} {dayCount === 1 ? 'day' : 'days'}.</span>
            <span>Shortcuts: <b className="text-slate-700 dark:text-slate-200">N</b> new task, <b className="text-slate-700 dark:text-slate-200">/</b> search, <b className="text-slate-700 dark:text-slate-200">[</b> sidebar</span>
          </footer>
        </div>
              </>}
      </main>
      {page === 'tracker' && <>
      {selectedTask && <TaskDialog
        canWrite={canWrite}
        currentUserId={authUser.id}
        defaultDay={allDays ? toDateInput() : date}
        labels={labels}
        members={members}
        onClose={closeTask}
        onDelete={deleteTask}
        onDataChanged={refresh}
        onToggleWatch={(watching) => setWatching(selectedTask.id, watching)}
        optionsLoading={optionsLoading}
        onSave={saveTask}
        owners={owners}
        saving={saving}
        workspaceRole={authWorkspace?.role}
        workspaceId={authWorkspace.id}
        task={selectedTask}
        workstreams={workstreams}
      />}
      {commandOpen && <CommandPalette onClose={() => setCommandOpen(false)} onCreateTask={() => {
        setCommandOpen(false);
        createTask();
      }} />}
      {manageOptionsOpen && <ManageOptionsDialog
        initialAddKind={manageOptionKind}
        onAdd={addOption}
        onClose={() => { setManageOptionsOpen(false); setManageOptionKind(null); }}
        onRemove={removeOption}
        owners={owners}
        workstreams={workstreams}
      />}
      </>}
      {notificationsOpen && <div className="fixed right-5 top-[62px] z-30 lg:right-8"><Notifications
        canWrite={canWrite}
        labels={labels}
        members={members}
        notifications={notificationState.notifications}
        notificationError={notificationState.error}
        notificationLoading={notificationState.loading}
        onClose={() => setNotificationsOpen(false)}
        onMarkAllRead={notificationState.markAllRead}
        onMarkRead={notificationState.markRead}
        onOpen={(task) => { openTask(task); setNotificationsOpen(false); }}
        onPatch={patchTask}
        tasks={overdue}
        unreadCount={notificationState.unreadCount}
        workspaceId={authWorkspace.id}
      /></div>}
    </div>
  );
}
