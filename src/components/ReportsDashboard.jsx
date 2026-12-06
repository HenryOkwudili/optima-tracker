import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';

const EMPTY_CONFIGURATION = {
  widgets: ['summary', 'status'],
  filters: { status: 'all', priority: 'all', assigneeId: 'all', dueFrom: '', dueTo: '' },
};
const FINISHED = new Set(['done', 'merged', 'closed']);
const STATUS_LABELS = { todo: 'To do', doing: 'In progress', done: 'Done', merged: 'Merged', closed: 'Closed' };
const PRIORITY_LABELS = { none: 'No priority', low: 'Low', med: 'Medium', high: 'High', urgent: 'Urgent' };
const WIDGET_LABELS = {
  summary: 'Counts',
  status: 'By status',
  assignee: 'By assignee',
  priority: 'By priority',
  time: 'Due over time',
};
const inputClass = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100';
const panelClass = 'rounded-xl border border-slate-200 bg-white p-5 dark:border-[#242a33] dark:bg-[#14171c]';

function WidgetChart({ title, items }) {
  const maximum = Math.max(1, ...items.map((item) => item.count));
  return (
    <section aria-label={title} className={panelClass}>
      <h3 className="font-semibold">{title}</h3>
      {items.length
        ? <ul className="mt-4 grid gap-3">
          {items.map((item) => (
            <li className="grid gap-1" key={item.label}>
              <div className="flex justify-between gap-3 text-sm"><span>{item.label}</span><span className="tabular-nums">{item.count}</span></div>
              <div aria-label={`${item.label}: ${item.count}`} aria-valuemax={maximum} aria-valuemin={0} aria-valuenow={item.count} className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-[#242a33]" role="progressbar">
                <div className="h-full rounded-full bg-[#86bc25]" style={{ width: `${item.count / maximum * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
        : <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">No tasks match these filters.</p>}
    </section>
  );
}

function ReportWidget({ type, tasks, members }) {
  if (type === 'summary') {
    const completed = tasks.filter((task) => FINISHED.has(task.status)).length;
    const open = tasks.length - completed;
    return (
      <section aria-label="Task counts" className={`${panelClass} grid grid-cols-2 gap-4 sm:grid-cols-3`}>
        {[['Tasks', tasks.length], ['Open', open], ['Completed', completed]].map(([label, count]) => (
          <div key={label}><p className="text-sm text-slate-600 dark:text-slate-400">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{count}</p></div>
        ))}
      </section>
    );
  }
  if (type === 'status') {
    const counts = Object.keys(STATUS_LABELS).map((status) => ({
      label: STATUS_LABELS[status],
      count: tasks.filter((task) => task.status === status).length,
    }));
    return <WidgetChart title="Tasks by status" items={counts} />;
  }
  if (type === 'priority') {
    const counts = Object.keys(PRIORITY_LABELS).map((priority) => ({
      label: PRIORITY_LABELS[priority],
      count: tasks.filter((task) => task.priority === priority).length,
    }));
    return <WidgetChart title="Tasks by priority" items={counts} />;
  }
  if (type === 'assignee') {
    const counts = members.map((member) => ({
      label: member.displayName,
      count: tasks.filter((task) => task.assigneeIds.includes(member.id)).length,
    }));
    counts.push({
      label: 'Unassigned',
      count: tasks.filter((task) => task.assigneeIds.length === 0).length,
    });
    return <WidgetChart title="Tasks by assignee" items={counts} />;
  }
  const counts = new Map();
  for (const task of tasks) {
    if (task.day) counts.set(task.day, (counts.get(task.day) || 0) + 1);
  }
  return <WidgetChart title="Tasks due over time" items={[...counts.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([day, count]) => ({ label: day, count }))} />;
}

function DashboardEditor({ draft, members, onChange, onCancel, onSave, saving }) {
  function changeFilter(field, value) {
    onChange({ ...draft, configuration: { ...draft.configuration, filters: { ...draft.configuration.filters, [field]: value } } });
  }

  function toggleWidget(widget) {
    const current = draft.configuration.widgets;
    const widgets = current.includes(widget) ? current.filter((value) => value !== widget) : [...current, widget];
    onChange({ ...draft, configuration: { ...draft.configuration, widgets } });
  }

  return (
    <form className={`${panelClass} grid gap-4`} onSubmit={onSave}>
      <h2 className="font-semibold">{draft.id ? 'Edit dashboard' : 'Create dashboard'}</h2>
      <label className="grid gap-1 text-sm">Dashboard name
        <input aria-label="Dashboard name" className={inputClass} maxLength={60} onChange={(event) => onChange({ ...draft, name: event.target.value })} required value={draft.name} />
      </label>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Widgets</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {Object.entries(WIDGET_LABELS).map(([value, label]) => (
            <label className="inline-flex items-center gap-2 text-sm" key={value}>
              <input checked={draft.configuration.widgets.includes(value)} onChange={() => toggleWidget(value)} type="checkbox" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="text-sm font-medium">Filters</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Status
            <select aria-label="Dashboard status filter" className={inputClass} onChange={(event) => changeFilter('status', event.target.value)} value={draft.configuration.filters.status}>
              <option value="all">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Priority
            <select aria-label="Dashboard priority filter" className={inputClass} onChange={(event) => changeFilter('priority', event.target.value)} value={draft.configuration.filters.priority}>
              <option value="all">All priorities</option>
              {Object.entries(PRIORITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Assignee
            <select aria-label="Dashboard assignee filter" className={inputClass} onChange={(event) => changeFilter('assigneeId', event.target.value)} value={draft.configuration.filters.assigneeId}>
              <option value="all">All assignees</option>
              <option value="unassigned">Unassigned</option>
              {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Due from
            <input aria-label="Dashboard due from" className={inputClass} onChange={(event) => changeFilter('dueFrom', event.target.value)} type="date" value={draft.configuration.filters.dueFrom} />
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Due through
            <input aria-label="Dashboard due through" className={inputClass} onChange={(event) => changeFilter('dueTo', event.target.value)} type="date" value={draft.configuration.filters.dueTo} />
          </label>
        </div>
      </fieldset>
      <label className="inline-flex items-center gap-2 text-sm">
        <input checked={draft.isShared} onChange={(event) => onChange({ ...draft, isShared: event.target.checked })} type="checkbox" />
        Share read-only with this workspace
      </label>
      {draft.error && <p className="text-sm text-red-700 dark:text-red-200" role="alert">{draft.error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="h-10 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={saving || !draft.configuration.widgets.length} type="submit">{saving ? 'Saving…' : 'Save dashboard'}</button>
        <button className={`${inputClass} px-4`} onClick={onCancel} type="button">Cancel</button>
      </div>
    </form>
  );
}

export default function ReportsDashboard({ workspace, workspaceRole }) {
  const [data, setData] = useState(null);
  const [dashboards, setDashboards] = useState([]);
  const [selectedId, setSelectedId] = useState('home');
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [retry, setRetry] = useState(0);

  const load = useCallback(async () => {
    if (!workspace?.id) {
      setLoading(false);
      setDenied(true);
      setError('No workspace access is available for this account.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [reportData, dashboardList] = await Promise.all([
        apiRequest(`/api/workspaces/${workspace.id}/reports`),
        apiRequest(`/api/workspaces/${workspace.id}/dashboards`),
      ]);
      if (!Array.isArray(reportData.taskMetrics) || !Array.isArray(reportData.projects)
        || !Array.isArray(reportData.workload) || !Array.isArray(dashboardList.dashboards)) {
        throw new Error('Workspace reports could not be loaded.');
      }
      setData(reportData);
      setDashboards(dashboardList.dashboards);
      setDenied(false);
    } catch (requestError) {
      setError(requestError.message || 'Workspace reports could not be loaded.');
      setDenied(requestError.status === 403 || requestError.status === 404);
    } finally {
      setLoading(false);
    }
  }, [workspace?.id]);

  useEffect(() => {
    setSelectedId('home');
    setDraft(null);
    setEditing(false);
    load();
  }, [load, retry]);

  const selectedDashboard = dashboards.find((dashboard) => dashboard.id === selectedId);
  const canCreate = workspaceRole !== 'viewer';
  const metrics = data?.taskMetrics || [];
  const configuration = selectedDashboard?.configuration || EMPTY_CONFIGURATION;
  const visibleTasks = useMemo(() => metrics.filter((task) => {
    const filters = configuration.filters || EMPTY_CONFIGURATION.filters;
    if (filters.status !== 'all' && task.status !== filters.status) return false;
    if (filters.priority !== 'all' && task.priority !== filters.priority) return false;
    if (filters.assigneeId === 'unassigned' && task.assigneeIds.length) return false;
    if (filters.assigneeId !== 'all' && filters.assigneeId !== 'unassigned' && !task.assigneeIds.includes(filters.assigneeId)) return false;
    if (filters.dueFrom && (!task.day || task.day < filters.dueFrom)) return false;
    if (filters.dueTo && (!task.day || task.day > filters.dueTo)) return false;
    return true;
  }), [configuration, metrics]);

  async function saveDashboard(event) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setDraft((current) => ({ ...current, error: '' }));
    try {
      const method = draft.id ? 'PATCH' : 'POST';
      const path = `/api/workspaces/${workspace.id}/dashboards${draft.id ? `/${draft.id}` : ''}`;
      const result = await apiRequest(path, {
        method,
        body: { name: draft.name, isShared: draft.isShared, configuration: draft.configuration },
      });
      setDashboards((current) => {
        const index = current.findIndex((dashboard) => dashboard.id === result.dashboard.id);
        if (index < 0) return [...current, result.dashboard];
        return current.map((dashboard) => dashboard.id === result.dashboard.id ? result.dashboard : dashboard);
      });
      setSelectedId(result.dashboard.id);
      setDraft(null);
      setEditing(false);
    } catch (saveError) {
      setDraft((current) => ({ ...current, error: saveError.message || 'Could not save this dashboard.' }));
    } finally {
      setSaving(false);
    }
  }

  function startNewDashboard() {
    setSelectedId('draft');
    setDraft({ name: '', isShared: false, configuration: structuredClone(EMPTY_CONFIGURATION), error: '' });
    setEditing(true);
  }

  function startEditingDashboard() {
    if (!selectedDashboard?.canEdit) return;
    setDraft({
      id: selectedDashboard.id,
      name: selectedDashboard.name,
      isShared: selectedDashboard.isShared,
      configuration: structuredClone(selectedDashboard.configuration),
      error: '',
    });
    setEditing(true);
  }

  return (
    <div className="grid min-h-full content-start gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <p className="text-sm text-slate-600 dark:text-slate-400">Workspace activity and progress at a glance</p>
          <h1 className="text-2xl font-semibold">Dashboards</h1>
        </div>
        {!loading && !error && <>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Dashboard
            <select aria-label="Choose dashboard" className={inputClass} onChange={(event) => { setSelectedId(event.target.value); setEditing(false); setDraft(null); }} value={selectedId}>
              <option value="home">Home</option>
              {selectedId === 'draft' && <option value="draft">New dashboard</option>}
              {dashboards.map((dashboard) => <option key={dashboard.id} value={dashboard.id}>{dashboard.name}{dashboard.isShared ? ' · Shared' : ''}</option>)}
            </select>
          </label>
          {canCreate && <button className="h-10 rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950" onClick={startNewDashboard} type="button">Create dashboard</button>}
          {selectedDashboard?.canEdit && !editing && <button className={`${inputClass} px-4`} onClick={startEditingDashboard} type="button">Edit dashboard</button>}
        </>}
      </header>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <p>{denied ? 'You do not have permission to view reports in this workspace.' : error}</p>
        {!denied && <button className="mt-2 underline" onClick={() => setRetry((count) => count + 1)} type="button">Retry</button>}
      </div>}
      {loading
        ? <p className={`${panelClass} text-sm text-slate-600 dark:text-slate-400`} role="status">Loading dashboards…</p>
        : error
          ? null
          : <>
            {editing && draft && <DashboardEditor
              draft={draft}
              members={data.members}
              onChange={setDraft}
              onCancel={() => { setEditing(false); setDraft(null); setSelectedId('home'); }}
              onSave={saveDashboard}
              saving={saving}
            />}
            {selectedId === 'home'
              ? <div className="grid gap-5">
                <section aria-label="My work summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    ['My open', data.summary.myOpen],
                    ['Due today', data.summary.dueToday],
                    ['Overdue', data.summary.overdue],
                    ['Done this week', data.summary.doneThisWeek],
                  ].map(([label, count]) => (
                    <article className={panelClass} key={label}><h2 className="text-sm text-slate-600 dark:text-slate-400">{label}</h2><p className="mt-2 text-3xl font-semibold tabular-nums">{count}</p></article>
                  ))}
                </section>
                <section aria-label="Project progress" className={panelClass}>
                  <h2 className="font-semibold">Project progress</h2>
                  {data.projects.length
                    ? <ul className="mt-4 grid gap-4">
                      {data.projects.map((project) => (
                        <li className="grid gap-1" key={project.id}>
                          <div className="flex justify-between gap-3 text-sm"><span>{project.key} · {project.name}</span><span>{project.completed}/{project.total} · {project.percent}%</span></div>
                          <div aria-label={`${project.name}: ${project.percent}% complete`} aria-valuemax={100} aria-valuemin={0} aria-valuenow={project.percent} className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-[#242a33]" role="progressbar">
                            <div className="h-full rounded-full bg-[#86bc25]" style={{ width: `${project.percent}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                    : <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">No projects yet.</p>}
                </section>
                <div className="grid gap-5 lg:grid-cols-2">
                  <section aria-label="Team workload" className={panelClass}>
                    <h2 className="font-semibold">Team workload</h2>
                    {data.workload.length
                      ? <ul className="mt-4 grid gap-2">{data.workload.map((member) => <li className="flex justify-between gap-3 text-sm" key={member.userId}><span>{member.displayName}</span><span>{member.openTasks} open</span></li>)}</ul>
                      : <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">No team members to report.</p>}
                    <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">{data.summary.unassignedOpen} unassigned open</p>
                  </section>
                  <section aria-label="Recent activity" className={panelClass}>
                    <h2 className="font-semibold">Recent activity</h2>
                    {data.activity.length
                      ? <ol className="mt-4 grid gap-3">{data.activity.slice(0, 8).map((item) => <li className="text-sm" key={item.id}><p><span className="font-medium">{item.actor_name}</span> {item.action} {item.field} · {item.project_key}</p><a className="text-blue-700 underline dark:text-blue-300" href={`/?project=${encodeURIComponent(item.project_id)}&task=${encodeURIComponent(item.task_id)}`}>{item.task_title || 'Task'}</a></li>)}</ol>
                      : <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">No recent activity.</p>}
                  </section>
                </div>
              </div>
              : selectedDashboard
                ? <div className="grid gap-5">
                  <header className={`${panelClass} flex flex-wrap items-center justify-between gap-3`}>
                    <div><h2 className="text-xl font-semibold">{selectedDashboard.name}</h2><p className="text-sm text-slate-600 dark:text-slate-400">{selectedDashboard.isShared ? `Shared read-only · ${selectedDashboard.ownerName}` : 'Private dashboard'}</p></div>
                    <p className="text-sm">{visibleTasks.length} matching tasks</p>
                  </header>
                  {configuration.widgets.map((widget) => <ReportWidget key={widget} type={widget} tasks={visibleTasks} members={data.members} />)}
                  {!selectedDashboard.canEdit && selectedDashboard.isShared && <p className="text-sm text-slate-600 dark:text-slate-400">This dashboard is shared read-only.</p>}
                </div>
                : selectedId === 'draft'
                  ? <section className={panelClass}><h2 className="font-semibold">Configure your dashboard</h2></section>
                  : <section className={panelClass}><h2 className="font-semibold">No custom dashboards yet</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Create a dashboard with filtered widgets for this workspace.</p></section>}
            {!dashboards.length && selectedId === 'home' && <p className="text-sm text-slate-600 dark:text-slate-400">No custom dashboards yet. Create one to save a filtered workspace view.</p>}
          </>}
      {data && selectedDashboard && !dashboards.length && <p className="text-sm text-slate-600 dark:text-slate-400">This dashboard is no longer available.</p>}
    </div>
  );
}
