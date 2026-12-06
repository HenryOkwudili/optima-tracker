import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const inputClass = 'h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#343b47] dark:hover:bg-[#1b2028]';
const triggers = [
  ['task.created', 'Task created'],
  ['task.updated', 'Task field changed'],
  ['comment.created', 'Comment added'],
];
const fields = [
  ['status', 'Status'],
  ['priority', 'Priority'],
  ['due', 'Due date'],
  ['assigneeId', 'Assignee'],
  ['title', 'Title'],
  ['event.field', 'Changed field'],
];
const actions = [
  ['set_status', 'Set status', ['todo', 'doing', 'done']],
  ['set_priority', 'Set priority', ['low', 'med', 'high', 'urgent']],
  ['set_due_date', 'Set due date (YYYY-MM-DD or blank)', ['']],
];

export default function WorkspaceAutomations({ workspace, project, tasks = [] }) {
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [triggerEvent, setTriggerEvent] = useState('task.created');
  const [field, setField] = useState('status');
  const [operator, setOperator] = useState('equals');
  const [conditionValue, setConditionValue] = useState('todo');
  const [actionType, setActionType] = useState('set_status');
  const [actionValue, setActionValue] = useState('done');
  const [taskId, setTaskId] = useState(tasks[0]?.id || '');
  const [testResult, setTestResult] = useState('');
  const canManage = ['admin', 'owner'].includes(workspace.role);
  const root = `/api/workspaces/${workspace.id}/projects/${project.id}/automation-rules`;

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(root, { workspaceId: workspace.id });
      setRules(result.rules);
    } catch (requestError) {
      setError(requestError.message || 'Automation rules could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [root]);

  useEffect(() => {
    if (!tasks.some((task) => task.id === taskId)) setTaskId(tasks[0]?.id || '');
  }, [tasks, taskId]);

  function definition() {
    return {
      name,
      triggerEvent,
      conditions: [{
        field,
        operator,
        ...(operator === 'empty' || operator === 'not_empty' ? {} : { value: conditionValue }),
      }],
      action: { type: actionType, value: actionValue },
    };
  }

  async function testRule() {
    setBusy(true);
    setError('');
    setTestResult('');
    try {
      const result = await apiRequest(`${root}/test`, {
        method: 'POST',
        body: { ...definition(), taskId },
        workspaceId: workspace.id,
      });
      setTestResult(result.matched
        ? `Conditions match. Would ${result.wouldDo.field} to ${result.wouldDo.value || '(blank)'}.`
        : 'Conditions do not match this task; no changes were made.');
    } catch (requestError) {
      setError(requestError.message || 'Could not test this rule.');
    } finally {
      setBusy(false);
    }
  }

  async function createRule(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(root, {
        method: 'POST',
        body: definition(),
        workspaceId: workspace.id,
      });
      setName('');
      setNotice('Automation rule created.');
      await load();
    } catch (requestError) {
      setError(requestError.message || 'Could not create this rule.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRule(rule) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${root}/${rule.id}`, {
        method: 'PATCH',
        body: { enabled: !rule.enabled },
        workspaceId: workspace.id,
      });
      await load();
    } catch (requestError) {
      setError(requestError.message || 'Could not update this rule.');
    } finally {
      setBusy(false);
    }
  }

  const actionValues = actions.find(([type]) => type === actionType)?.[2] || [];

  return (
    <section aria-labelledby="automation-title" className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#252b35] dark:bg-[#111419]">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto">
          <h3 className="text-lg font-semibold" id="automation-title">Automation rules</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Run task rules when supported project events occur.</p>
        </div>
        {!canManage && <p className="text-sm text-amber-800 dark:text-amber-200" role="status">Automation rule changes are limited to workspace Admins and Owners.</p>}
      </div>

      {error && <p className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200" role="alert">{error}</p>}
      {notice && <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300" role="status">{notice}</p>}
      {loading ? <p className="mt-4 text-sm" role="status">Loading automation rules…</p> : error ? (
        <button className={`${buttonClass} mt-3`} onClick={load} type="button">Retry</button>
      ) : (
        <div className="mt-4 grid gap-4">
          {rules.length === 0
            ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-[#171b22] dark:text-slate-400">No automation rules yet.</p>
            : <ul className="grid gap-3">
              {rules.map((rule) => (
                <li className="rounded-lg border border-slate-200 p-3 dark:border-[#343b47]" key={rule.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="mr-auto">{rule.name}</strong>
                    <span className="text-sm text-slate-600 dark:text-slate-400">{triggers.find(([value]) => value === rule.trigger_event)?.[1] || rule.trigger_event}</span>
                    <span className="text-sm">{rule.enabled ? 'Enabled' : 'Disabled'}</span>
                    {canManage && <button className={buttonClass} disabled={busy} onClick={() => toggleRule(rule)} type="button">{rule.enabled ? 'Disable' : 'Enable'}</button>}
                  </div>
                  {rule.runs.length === 0
                    ? <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">No runs yet.</p>
                    : <ul aria-label={`${rule.name} execution log`} className="mt-2 grid gap-1">
                      {rule.runs.map((run) => (
                        <li className="text-sm" key={run.id}>
                          {run.status}{run.reason ? `: ${run.reason}` : ''}{run.actionsTaken?.length ? ` · ${run.actionsTaken[0].field} updated` : ''}
                        </li>
                      ))}
                    </ul>}
                </li>
              ))}
            </ul>}

          {canManage && (
            <form className="grid gap-3 border-t border-slate-200 pt-4 dark:border-[#343b47]" onSubmit={createRule}>
              <h4 className="font-semibold">Create a rule</h4>
              <label className="grid gap-1 text-sm">Rule name
                <input className={inputClass} maxLength="120" onChange={(event) => setName(event.target.value)} required value={name} />
              </label>
              <label className="grid gap-1 text-sm">Trigger
                <select className={inputClass} onChange={(event) => setTriggerEvent(event.target.value)} value={triggerEvent}>
                  {triggers.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Condition</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="grid gap-1 text-sm">Field
                    <select className={inputClass} onChange={(event) => setField(event.target.value)} value={field}>
                      {fields.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">Operator
                    <select className={inputClass} onChange={(event) => setOperator(event.target.value)} value={operator}>
                      <option value="equals">Equals</option>
                      <option value="not_equals">Does not equal</option>
                      <option value="contains">Contains</option>
                      <option value="empty">Is empty</option>
                      <option value="not_empty">Is not empty</option>
                    </select>
                  </label>
                  {!['empty', 'not_empty'].includes(operator) && <label className="grid gap-1 text-sm">Value
                    <input className={inputClass} maxLength="200" onChange={(event) => setConditionValue(event.target.value)} value={conditionValue} />
                  </label>}
                </div>
              </fieldset>
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Action</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm">Action
                    <select className={inputClass} onChange={(event) => {
                      const next = event.target.value;
                      setActionType(next);
                      setActionValue(actions.find(([type]) => type === next)?.[2][0] || '');
                    }} value={actionType}>
                      {actions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  {actionType === 'set_due_date'
                    ? <label className="grid gap-1 text-sm">Due date
                      <input className={inputClass} onChange={(event) => setActionValue(event.target.value)} placeholder="YYYY-MM-DD; blank clears" value={actionValue} />
                    </label>
                    : <label className="grid gap-1 text-sm">Value
                      <select className={inputClass} onChange={(event) => setActionValue(event.target.value)} value={actionValue}>
                        {actionValues.filter((value) => value !== '').map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </label>}
                </div>
              </fieldset>
              <label className="grid gap-1 text-sm">Test against task
                <select className={inputClass} onChange={(event) => setTaskId(event.target.value)} value={taskId}>
                  <option value="">Choose a task</option>
                  {tasks.map((task) => <option key={task.id} value={task.id}>{task.number || task.id} · {task.data?.title || task.title}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button className={buttonClass} disabled={busy || !taskId} onClick={testRule} type="button">Test rule</button>
                <button className={`${buttonClass} bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900`} disabled={busy || !name.trim()} type="submit">Save rule</button>
              </div>
              {testResult && <p className="text-sm" role="status">{testResult}</p>}
            </form>
          )}
        </div>
      )}
    </section>
  );
}
