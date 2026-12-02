import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';

const columns = [
  ['title', 'Task title'],
  ['status', 'Status'],
  ['priority', 'Priority'],
  ['day', 'Date'],
  ['due', 'Due time'],
  ['note', 'Notes'],
  ['owner', 'Owner name'],
  ['assigneeEmail', 'Assignee email'],
  ['labels', 'Labels'],
  ['sprint', 'Sprint'],
  ['storyPoints', 'Story points'],
  ['repeatRule', 'Repeat rule'],
  ['subtasks', 'Subtasks JSON'],
  ['customFieldValues', 'Custom fields JSON'],
  ['externalKey', 'External task key'],
];

function escapeCsv(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[\s]*[=+\-@]/.test(text) ? `\t${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function downloadCsv(filename, rows) {
  const content = rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportTaskRows({ tasks, members, sprints, customFields }) {
  const headers = [
    'Task Key', 'Title', 'Status', 'Priority', 'Date', 'Due', 'Notes', 'Owner',
    'Assignee Email', 'Labels', 'Sprint', 'Story Points', 'Repeat Rule', 'Subtasks', 'Custom Fields',
  ];
  const rows = tasks.map((task) => {
    const member = members.find((item) => item.id === task.assigneeId);
    const sprint = sprints.find((item) => item.id === task.sprintId);
    const customValues = Object.fromEntries(customFields
      .filter((field) => task.customFieldValues?.[field.id] !== undefined)
      .map((field) => [field.id, task.customFieldValues[field.id]]));
    const subtasks = (task.subtasks || []).map((subtask) => ({
      title: subtask.title,
      status: subtask.status || (subtask.done ? 'done' : 'todo'),
      done: Boolean(subtask.done || subtask.status === 'done'),
      owner: subtask.owner || '',
    }));
    return [
      task.externalKey || task.number || '',
      task.title || '',
      task.statusName || task.status || '',
      task.priority || 'med',
      task.day || '',
      task.due || '',
      task.note || '',
      task.owner || '',
      member?.email || '',
      JSON.stringify((task.labels || []).map((label) => label.name)),
      sprint?.name || '',
      task.storyPoints ?? '',
      task.repeatRule || '',
      JSON.stringify(subtasks),
      JSON.stringify(customValues),
    ];
  });
  return { headers, rows };
}

function statusLabel(state) {
  return ({ queued: 'Queued', running: 'In progress', completed: 'Completed', failed: 'Failed', undone: 'Undone' })[state] || state;
}

export default function ProjectImportExport({
  workspace,
  project,
  tasks,
  members,
  sprints,
  canWrite,
  userId,
  onImported,
}) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({ columns: {}, statusMap: {} });
  const [dryRun, setDryRun] = useState(null);
  const [imports, setImports] = useState([]);
  const [activeImport, setActiveImport] = useState(null);
  const [editedTasks, setEditedTasks] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const customFields = project.customFields || [];
  const importPath = `/api/workspaces/${workspace.id}/projects/${project.id}/imports`;
  const canUndo = (item) => item.createdBy === userId || ['admin', 'owner'].includes(workspace.role);
  const statusHeader = useMemo(
    () => Object.keys(mapping.columns).find((header) => mapping.columns[header] === 'status'),
    [mapping.columns],
  );
  const statusValues = statusHeader ? (preview?.values?.[statusHeader] || []) : [];

  async function loadImports() {
    try {
      const result = await apiRequest(importPath, { workspaceId: workspace.id });
      setImports(result.imports);
    } catch (requestError) {
      setError(requestError.message || 'Import history could not be loaded.');
    }
  }

  useEffect(() => {
    loadImports();
  }, [importPath]);

  useEffect(() => {
    if (!activeImport || !['queued', 'running'].includes(activeImport.state)) return undefined;
    let active = true;
    let timer;
    const poll = async () => {
      try {
        const result = await apiRequest(`${importPath}/${activeImport.id}`, { workspaceId: workspace.id });
        if (!active) return;
        setActiveImport(result.import);
        if (['completed', 'failed'].includes(result.import.state)) {
          setNotice(result.import.state === 'completed'
            ? `${result.import.createdCount} tasks imported.`
            : result.import.error || 'The import failed.');
          await loadImports();
          if (result.import.state === 'completed') onImported();
        } else {
          timer = window.setTimeout(poll, 1000);
        }
      } catch (requestError) {
        if (active) setError(requestError.message || 'Import progress could not be loaded.');
      }
    };
    timer = window.setTimeout(poll, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeImport?.id, activeImport?.state, importPath, workspace.id]);

  function resetImport() {
    setFile(null);
    setPreview(null);
    setDryRun(null);
    setMapping({ columns: {}, statusMap: {} });
    setEditedTasks([]);
    setError('');
    setNotice('');
  }

  function formData() {
    const data = new FormData();
    data.append('file', file);
    data.append('mapping', JSON.stringify(mapping));
    return data;
  }

  async function previewCsv() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`${importPath}/preview`, {
        method: 'POST',
        body: formData(),
        workspaceId: workspace.id,
      });
      setPreview(result);
      setMapping(result.mapping);
      setDryRun(null);
    } catch (requestError) {
      setError(requestError.message || 'CSV preview could not be loaded.');
    } finally {
      setBusy(false);
    }
  }

  async function runDryRun() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(`${importPath}/dry-run`, {
        method: 'POST',
        body: formData(),
        workspaceId: workspace.id,
      });
      setDryRun(result);
    } catch (requestError) {
      setError(requestError.message || 'The import dry run failed.');
    } finally {
      setBusy(false);
    }
  }

  async function startImport() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(importPath, {
        method: 'POST',
        body: formData(),
        workspaceId: workspace.id,
      });
      setActiveImport(result.import);
      setNotice('Import queued.');
      await loadImports();
    } catch (requestError) {
      setError(requestError.message || 'The import could not be started.');
    } finally {
      setBusy(false);
    }
  }

  async function undoImport(importId, confirmEdited = false) {
    setBusy(true);
    setError('');
    setNotice('');
    setEditedTasks([]);
    try {
      const result = await apiRequest(`${importPath}/${importId}/undo`, {
        method: 'POST',
        body: { confirmEdited },
        workspaceId: workspace.id,
      });
      setNotice(`${result.deletedCount} imported records removed.`);
      await loadImports();
      onImported();
    } catch (requestError) {
      if (requestError.status === 409 && requestError.details?.editedTasks) {
        setEditedTasks(requestError.details.editedTasks.map((task) => ({ ...task, importId })));
      } else {
        setError(requestError.message || 'The import could not be undone.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function recordExport(format) {
    await apiRequest(`/api/workspaces/${workspace.id}/projects/${project.id}/exports`, {
      method: 'POST',
      body: { format },
      workspaceId: workspace.id,
    });
  }

  async function downloadCsvFile() {
    setExporting(true);
    setError('');
    try {
      await recordExport('csv');
      const { headers, rows } = exportTaskRows({ tasks, members, sprints, customFields });
      downloadCsv(`cortex-${project.key}-export.csv`, [headers, ...rows]);
    } catch (requestError) {
      setError(requestError.message || 'The CSV export could not be completed.');
    } finally {
      setExporting(false);
    }
  }

  async function downloadWorkbook() {
    if (!window.XLSX) {
      setError('The spreadsheet export library did not load. Reload the page and try again.');
      return;
    }
    setExporting(true);
    setError('');
    try {
      await recordExport('xlsx');
    } catch (requestError) {
      setError(requestError.message || 'The Excel export could not be completed.');
      setExporting(false);
      return;
    }
    try {
      const { headers, rows } = exportTaskRows({ tasks, members, sprints, customFields });
      const xlsx = window.XLSX;
      const workbook = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([headers, ...rows]), 'Tasks');
      xlsx.utils.book_append_sheet(workbook, xlsx.utils.json_to_sheet([
        { Metric: 'Total tasks', Value: tasks.length },
        { Metric: 'Completed tasks', Value: tasks.filter((task) => task.statusCategory === 'done').length },
        { Metric: 'Subtasks', Value: tasks.reduce((count, task) => count + (task.subtasks || []).length, 0) },
        { Metric: 'Story points', Value: tasks.reduce((count, task) => count + (Number(task.storyPoints) || 0), 0) },
      ]), 'Summary');
      xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([
        ['Task Key', 'Subtask', 'Owner', 'Status'],
        ...tasks.flatMap((task) => (task.subtasks || []).map((subtask) => [
          task.number || '', subtask.title || '', subtask.owner || '', subtask.status || (subtask.done ? 'done' : 'todo'),
        ])),
      ]), 'Subtasks');
      xlsx.writeFile(workbook, `cortex-${project.key}-export.xlsx`);
    } catch (requestError) {
      setError(requestError.message || 'The Excel export could not be completed.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <section aria-labelledby="project-import-export-title" className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-semibold" id="project-import-export-title">Import and export</h4>
        <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]" disabled={exporting} onClick={downloadCsvFile} type="button">{exporting ? 'Exporting…' : 'Export CSV'}</button>
        <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]" disabled={exporting} onClick={downloadWorkbook} type="button">{exporting ? 'Exporting…' : 'Export Excel'}</button>
      </div>
      {canWrite && (
        <div className="grid gap-3 border-t border-slate-200 pt-3 dark:border-[#343b47]">
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">CSV file (up to 20 MB and 50,000 rows)
              <input accept=".csv,text/csv" className="max-w-full text-sm" onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                setPreview(null);
                setDryRun(null);
                setMapping({ columns: {}, statusMap: {} });
                setError('');
              }} type="file" />
            </label>
            <button className="rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={!file || busy} onClick={previewCsv} type="button">
              {busy && !preview ? 'Reading…' : 'Preview CSV'}
            </button>
            {preview && <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-[#343b47]" disabled={busy} onClick={runDryRun} type="button">Run dry run</button>}
          </div>
          {preview && (
            <div className="grid gap-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">{preview.rowCount} rows detected. Choose how each source column maps to this project.</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {preview.headers.map((header) => (
                  <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400" key={header}>
                    {header} maps to
                    <select className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => {
                      setMapping((current) => ({ ...current, columns: { ...current.columns, [header]: event.target.value } }));
                      setDryRun(null);
                    }} value={mapping.columns[header] || ''}>
                      <option value="">Ignore this column</option>
                      {columns.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      {customFields.map((field) => <option key={field.id} value={`customField:${field.id}`}>Custom field: {field.name}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {statusHeader && statusValues.length > 0 && (
                <fieldset className="grid gap-2 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22]">
                  <legend className="text-sm font-medium">Map source statuses</legend>
                  {statusValues.map((value) => (
                    <label className="grid gap-1 text-xs sm:grid-cols-[minmax(120px,1fr)_minmax(160px,1fr)] sm:items-center" key={value}>
                      <span>{value || '(blank status)'}</span>
                      <select className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c]" onChange={(event) => {
                        setMapping((current) => ({
                          ...current,
                          statusMap: { ...current.statusMap, [value]: event.target.value },
                        }));
                        setDryRun(null);
                      }} value={mapping.statusMap[value] || ''}>
                        <option value="">Match by status name</option>
                        {project.statuses.map((status) => <option key={status.id} value={status.id}>{status.name}</option>)}
                      </select>
                    </label>
                  ))}
                </fieldset>
              )}
              {preview.rows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <caption className="pb-2 text-left">First 10 source rows</caption>
                    <thead><tr>{preview.headers.map((header) => <th className="border-b border-slate-200 px-2 py-1 dark:border-[#343b47]" key={header}>{header}</th>)}</tr></thead>
                    <tbody>{preview.rows.slice(0, 5).map((row, index) => (
                      <tr key={index}>{preview.headers.map((header) => <td className="max-w-56 truncate border-b border-slate-100 px-2 py-1 dark:border-[#252b34]" key={header}>{row[header]}</td>)}</tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {dryRun && (
            <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-[#181c22]" aria-live="polite">
              <p><strong>Dry run:</strong> {dryRun.created} tasks will be created, {dryRun.failed} failed, {dryRun.skipped} blank rows skipped.</p>
              {dryRun.errors.length > 0 && <ul className="list-inside list-disc text-red-700 dark:text-red-300">{dryRun.errors.map((item) => <li key={`${item.row}-${item.message}`}>Row {item.row}: {item.message}</li>)}</ul>}
              <button className="w-fit rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy || dryRun.created === 0 || !canWrite} onClick={startImport} type="button">
                {busy ? 'Starting…' : `Import ${dryRun.created} tasks`}
              </button>
            </div>
          )}
        </div>
      )}
      {project.archivedAt && <p className="text-sm text-amber-800 dark:text-amber-200" role="status">This archived project is read-only. Export remains available.</p>}
      {!project.archivedAt && !['member', 'admin', 'owner'].includes(workspace.role) && <p className="text-sm text-amber-800 dark:text-amber-200" role="status">Importing CSV files is not permitted for your workspace role. Export remains available.</p>}
      {activeImport && ['queued', 'running'].includes(activeImport.state) && (
        <div aria-live="polite" className="grid gap-1 text-sm">
          <p>{statusLabel(activeImport.state)}: {activeImport.processedRows} of {activeImport.totalRows} rows processed</p>
          <div aria-label="Import progress" aria-valuemax="100" aria-valuemin="0" aria-valuenow={activeImport.progress} className="h-2 overflow-hidden rounded bg-slate-200 dark:bg-slate-700" role="progressbar">
            <span className="block h-full bg-[#86bc25]" style={{ width: `${activeImport.progress}%` }} />
          </div>
        </div>
      )}
      {imports.length > 0 && (
        <div className="grid gap-2 border-t border-slate-200 pt-3 dark:border-[#343b47]">
          <h5 className="text-sm font-medium">Recent imports</h5>
          {imports.map((item) => (
            <div className="flex flex-wrap items-center gap-2 text-sm" key={item.id}>
              <span className="mr-auto">{item.sourceName} · {statusLabel(item.state)} · {item.createdCount} created, {item.failedCount} failed</span>
              {canWrite && canUndo(item) && ['completed', 'failed'].includes(item.state) && (
                <button className="rounded border border-red-300 px-2 py-1 text-xs text-red-700 dark:border-red-900 dark:text-red-300" disabled={busy} onClick={() => undoImport(item.id)} type="button">Undo import</button>
              )}
            </div>
          ))}
        </div>
      )}
      {editedTasks.length > 0 && (
        <div className="grid gap-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" role="alert">
          <p>These imported records changed after import. Confirm to remove them too:</p>
          <ul className="list-inside list-disc">{editedTasks.map((task) => <li key={task.id}>{task.number || task.id}: {task.title}</li>)}</ul>
          <button className="w-fit rounded border border-amber-700 px-3 py-2" disabled={busy} onClick={() => undoImport(editedTasks[0].importId, true)} type="button">Confirm undo including edited records</button>
        </div>
      )}
      {notice && <p className="text-sm text-green-800 dark:text-green-200" role="status">{notice}</p>}
      {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
    </section>
  );
}
