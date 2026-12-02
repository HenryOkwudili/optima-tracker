import { useState } from 'react';
import { formatDate, isOverdue, STATUSES, taskNumber } from '../utils.js';

function StatusBadge({ status }) {
  const item = STATUSES.find((entry) => entry.value === status);
  const styles = {
    todo: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    doing: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
    done: 'bg-lime-50 text-lime-800 dark:bg-lime-950/50 dark:text-lime-300',
    merged: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
    closed: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  };
  return <span className={`inline-flex rounded-md px-2 py-1 text-[11px] font-medium ${styles[status] || styles.todo}`}>{item?.label || status}</span>;
}

export { StatusBadge };

const columns = [
  ['n', 'ID'], ['title', 'Task'], ['ws', 'Workstream'], ['owner', 'Owner'],
  ['due', 'Due'], ['priority', 'Priority'], ['status', 'Status'],
];

function QuickAdd({ onQuickAdd }) {
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const value = title.trim();
    if (!value || saving) return;
    setSaving(true);
    setError('');
    try {
      await onQuickAdd(value);
      setTitle('');
    } catch (submitError) {
      setError(submitError.message || 'Could not add this task.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-[#242a33] dark:bg-[#14171c]" onSubmit={submit}>
      <label className="sr-only" htmlFor="task-quick-add">Quick add a task</label>
      <input className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-transparent px-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-[#343b47] dark:text-slate-100" id="task-quick-add" maxLength={300} onChange={(event) => setTitle(event.target.value)} placeholder="Quick add a task…" value={title} />
      <button className="rounded-lg bg-[#86bc25] px-4 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={!title.trim() || saving} type="submit">{saving ? 'Adding…' : 'Add task'}</button>
      {error && <p className="basis-full text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
    </form>
  );
}

function CustomFieldControls({
  customFields,
  filters,
  onFilter,
  sortFieldId,
  onSort,
  sortDirection,
  onDirection,
  onClear,
}) {
  const activeFilters = Object.values(filters).filter(Boolean).length;
  return (
    <div aria-label="Custom field view controls" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-[#242a33] dark:bg-[#14171c]">
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sort by field
          <select aria-label="Sort by custom field" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => onSort(event.target.value)} value={sortFieldId}>
            <option value="">Default order</option>
            {customFields.map((field) => <option key={field.id} value={field.id}>{field.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Sort direction
          <select aria-label="Custom field sort direction" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!sortFieldId} onChange={(event) => onDirection(event.target.value)} value={sortDirection}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </label>
        {activeFilters > 0 && <button className="self-end rounded border border-slate-200 px-3 py-2 text-sm dark:border-[#343b47]" onClick={onClear} type="button">Clear field filters ({activeFilters})</button>}
      </div>
      <div className="flex flex-wrap gap-3">
        {customFields.map((field) => (
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400" key={field.id}>Filter {field.name}
            {field.field_type === 'choice' ? (
              <select aria-label={`Filter ${field.name}`} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => onFilter(field.id, event.target.value)} value={filters[field.id] || ''}>
                <option value="">All choices</option>
                {field.choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
              </select>
            ) : field.field_type === 'checkbox' ? (
              <select aria-label={`Filter ${field.name}`} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => onFilter(field.id, event.target.value)} value={filters[field.id] || ''}>
                <option value="">All values</option>
                <option value="true">Checked</option>
                <option value="false">Unchecked</option>
              </select>
            ) : (
              <input aria-label={`Filter ${field.name}`} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => onFilter(field.id, event.target.value)} placeholder="Contains…" value={filters[field.id] || ''} />
            )}
          </label>
        ))}
      </div>
    </div>
  );
}

export default function TaskTable({
  tasks,
  subtasks,
  canWrite,
  onOpen,
  onStatus,
  onCreate,
  onQuickAdd,
  onShowAllDates,
  otherDateTaskCount = 0,
  sortKey,
  sortDir,
  onSort,
  customFields = [],
  labels = [],
  members = [],
  onAssignee,
}) {
  const [fieldFilters, setFieldFilters] = useState({});
  const [groupBy, setGroupBy] = useState('');
  const [sortFieldId, setSortFieldId] = useState('');
  const [sortDirection, setSortDirection] = useState('asc');
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [visibleRowCount, setVisibleRowCount] = useState(100);
  const filteredTasks = tasks.filter((task) => customFields.every((field) => {
    const filter = fieldFilters[field.id];
    if (!filter) return true;
    const value = task.customFieldValues?.[field.id];
    if (value === undefined || value === null) return false;
    const text = String(value).toLocaleLowerCase();
    const query = filter.toLocaleLowerCase();
    return ['choice', 'checkbox'].includes(field.field_type) ? text === query : text.includes(query);
  }));
  const sortField = customFields.find((field) => field.id === sortFieldId);
  const orderedTasks = [...filteredTasks].sort((a, b) => {
    if (!sortField) return 0;
    const left = a.customFieldValues?.[sortField.id];
    const right = b.customFieldValues?.[sortField.id];
    if (left === undefined || left === null) return right === undefined || right === null ? 0 : 1;
    if (right === undefined || right === null) return -1;
    const compared = sortField.field_type === 'number'
      ? Number(left) - Number(right)
      : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: 'base' });
    return sortDirection === 'asc' ? compared : -compared;
  });
  const groupField = customFields.find((field) => field.id === groupBy);
  const groupLabel = groupField?.name || ({
    status: 'Status',
    assignee: 'Assignee',
    priority: 'Priority',
    label: 'Label',
  }[groupBy] || '');
  const taskGroups = groupBy
    ? [...orderedTasks.reduce((groups, task) => {
      let values;
      if (groupField) {
        const value = task.customFieldValues?.[groupField.id];
        values = [value === undefined || value === null ? '' : String(value)];
      } else if (groupBy === 'label') {
        const taskLabels = (task.labelIds || []).map((id) => labels.find((label) => label.id === id)?.name).filter(Boolean);
        values = taskLabels.length ? taskLabels : [''];
      } else if (groupBy === 'status') values = [STATUSES.find((status) => status.value === task.status)?.label || task.status || ''];
      else if (groupBy === 'assignee') values = [task.owner || ''];
      else values = [{ urgent: 'Urgent', high: 'High', med: 'Medium', low: 'Low', none: 'None' }[task.priority] || task.priority || ''];
      for (const value of values) {
        const key = value || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(task);
      }
      return groups;
    }, new Map())].map(([value, groupedTasks]) => ({ value, tasks: groupedTasks }))
    : [{ value: '', tasks: orderedTasks }];
  const visibleTaskIds = new Set(orderedTasks.slice(0, visibleRowCount).map((task) => task.id));
  const visibleIds = orderedTasks.slice(0, visibleRowCount).map((task) => task.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const visibleRowTotal = Math.min(visibleRowCount, orderedTasks.length);
  const fieldControls = customFields.length > 0 && (
    <CustomFieldControls
      customFields={customFields}
      filters={fieldFilters}
      onClear={() => setFieldFilters({})}
      onDirection={setSortDirection}
      onFilter={(id, value) => setFieldFilters((current) => ({ ...current, [id]: value }))}
      onSort={setSortFieldId}
      sortDirection={sortDirection}
      sortFieldId={sortFieldId}
    />
  );
  if (!tasks.length || !filteredTasks.length) {
    return (
      <div className="grid gap-3">
        {canWrite && <QuickAdd onQuickAdd={onQuickAdd} />}
        {fieldControls}
        <div className="grid min-h-64 place-items-center rounded-xl border border-dashed border-slate-300 bg-white px-6 text-center dark:border-[#343b47] dark:bg-[#14171c]">
          <div>
            <p className="font-medium text-slate-800 dark:text-slate-100">{filteredTasks.length === 0 && tasks.length ? 'No tasks match the selected custom field filters' : otherDateTaskCount ? 'No tasks scheduled for this date' : 'No tasks match these filters'}</p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {otherDateTaskCount
                ? `${otherDateTaskCount} matching ${otherDateTaskCount === 1 ? 'task is' : 'tasks are'} scheduled on other dates.`
                : 'Try another date or clear the search.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {otherDateTaskCount > 0 && <button className="rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e]" onClick={onShowAllDates} type="button">Show all dates</button>}
              {canWrite && <button className="rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e]" onClick={onCreate} type="button">Create a task</button>}
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      {canWrite && <QuickAdd onQuickAdd={onQuickAdd} />}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#242a33] dark:bg-[#14171c]">
      {fieldControls}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-[#242a33]">
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <input aria-label="Select all visible tasks" checked={allVisibleSelected} onChange={(event) => {
            const checked = event.target.checked;
            setSelectedIds((current) => {
              const next = new Set(current);
              for (const id of visibleIds) {
                if (checked) next.add(id);
                else next.delete(id);
              }
              return next;
            });
          }} type="checkbox" />
          Select visible
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          Group by
          <select aria-label="Group tasks by" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setGroupBy(event.target.value)} value={groupBy}>
            <option value="">None</option>
            <option value="status">Status</option>
            <option value="assignee">Assignee</option>
            <option value="priority">Priority</option>
            <option value="label">Label</option>
            {customFields.map((field) => <option key={field.id} value={field.id}>{field.name}</option>)}
          </select>
        </label>
        <span className="ml-auto text-xs text-slate-600 dark:text-slate-400" role="status">{selectedIds.size} selected · showing {visibleRowTotal} of {orderedTasks.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-left">
          <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-[#181c22] dark:text-slate-400">
            <tr><th className="w-10 px-3 py-3"><span className="sr-only">Select</span></th>{columns.map(([key, label]) => (
              <th aria-sort={sortKey === key ? (sortDir === 1 ? 'ascending' : 'descending') : 'none'} className="px-4 py-3" key={key}>
                <button className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white" onClick={() => onSort(key)} type="button">{label}{sortKey === key && <span aria-hidden="true">{sortDir === 1 ? '↑' : '↓'}</span>}</button>
              </th>
            ))}{customFields.map((field) => (
              <th aria-sort={sortFieldId === field.id ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'} className="px-4 py-3" key={field.id}>
                <button className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white" onClick={() => setSortFieldId((current) => current === field.id ? '' : field.id)} type="button">{field.name}{sortFieldId === field.id && <span aria-hidden="true">{sortDirection === 'asc' ? '↑' : '↓'}</span>}</button>
              </th>
            ))}</tr>
          </thead>
          {taskGroups.map((group) => (
            <tbody className="divide-y divide-slate-100 dark:divide-[#242a33]" key={group.value || 'all'}>
            {groupBy && <tr className="bg-slate-100 dark:bg-[#202630]"><th className="px-3 py-2" /><th className="px-4 py-2 text-left" colSpan={columns.length + customFields.length}><button aria-expanded={!collapsedGroups[group.value]} className="font-semibold" onClick={() => setCollapsedGroups((current) => ({ ...current, [group.value]: !current[group.value] }))} type="button">{collapsedGroups[group.value] ? '▸' : '▾'} {groupLabel}: {group.value || 'No value'} ({group.tasks.length})</button></th></tr>}
            {group.tasks.map((task) => {
              if (!visibleTaskIds.has(task.id) || collapsedGroups[group.value]) return null;
              const children = subtasks.filter((subtask) => subtask.parent === task.id);
              const completed = children.filter((subtask) => subtask.done).length;
              const overdue = isOverdue(task);
              return (
                <tr className="cursor-pointer transition hover:bg-slate-50/80 dark:hover:bg-[#181c22]" key={task.id} onClick={() => onOpen(task)}>
                  <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}><input aria-label={`Select ${task.title}`} checked={selectedIds.has(task.id)} onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedIds((current) => {
                      const next = new Set(current);
                      if (checked) next.add(task.id);
                      else next.delete(task.id);
                      return next;
                    });
                  }} type="checkbox" /></td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{taskNumber(task)}</td>
                  <td className="max-w-[360px] px-4 py-3">
                    <p className={`truncate text-sm font-medium text-slate-900 dark:text-slate-100 ${['done', 'merged', 'closed'].includes(task.status) ? 'line-through decoration-slate-300 dark:decoration-slate-600' : ''}`}>{task.title}</p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                      {task.note && <span className="max-w-56 truncate">{task.note}</span>}
                      {children.length > 0 && <span>{completed}/{children.length} subtasks</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{task.ws || '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300" onClick={(event) => event.stopPropagation()}>{canWrite && onAssignee ? <select aria-label={`Assignee for ${task.title}`} className="max-w-40 rounded-md border border-slate-200 bg-transparent px-2 py-1 text-xs dark:border-[#343b47] dark:text-slate-200" onChange={(event) => {
                    const member = members.find((item) => item.id === event.target.value);
                    onAssignee(task, member || null);
                  }} value={task.assigneeId || ''}><option value="">Unassigned</option>{members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}</select> : task.owner || <span className="text-slate-600 dark:text-slate-400">Unassigned</span>}</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-xs ${overdue ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-600 dark:text-slate-400'}`}>{task.due ? `${formatDate(task.day)} · ${task.due}` : formatDate(task.day)}</td>
                  <td className="px-4 py-3"><span className={`text-xs font-medium ${['urgent', 'high'].includes(task.priority) ? 'text-red-700 dark:text-red-400' : task.priority === 'med' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'}`}>{task.priority === 'med' ? 'Medium' : task.priority?.[0]?.toUpperCase() + task.priority?.slice(1)}</span></td>
                  <td className="px-4 py-3" onClick={(event) => event.stopPropagation()}>
                    {canWrite ? <select aria-label={`Status for ${task.title}`} className="max-w-32 rounded-md border border-slate-200 bg-transparent px-2 py-1 text-xs dark:border-[#343b47] dark:text-slate-200" onChange={(event) => onStatus(task, event.target.value)} value={task.status}>{STATUSES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select> : <StatusBadge status={task.status} />}
                  </td>
                  {customFields.map((field) => <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300" key={field.id}>{task.customFieldValues?.[field.id] === null || task.customFieldValues?.[field.id] === undefined || task.customFieldValues?.[field.id] === '' ? '—' : field.field_type === 'checkbox' ? (task.customFieldValues[field.id] ? 'Checked' : 'Unchecked') : String(task.customFieldValues[field.id])}</td>)}
                </tr>
              );
            })}
            </tbody>
          ))}
        </table>
      </div>
      {visibleRowCount < orderedTasks.length && <div className="border-t border-slate-100 p-3 text-center dark:border-[#242a33]"><button className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:border-[#343b47] dark:hover:bg-[#202630]" onClick={() => setVisibleRowCount((count) => count + 100)} type="button">Load 100 more tasks</button></div>}
      </div>
    </div>
  );
}
