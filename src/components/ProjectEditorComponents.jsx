import { useEffect, useState } from 'react';

export const projectButton = 'rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#343b47] dark:text-slate-200 dark:hover:bg-[#1b2028]';
export const projectPrimaryButton = 'rounded-lg bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-[#97cf2e] disabled:cursor-not-allowed disabled:opacity-50';
export const projectField = 'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100';
export const projectPanel = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]';

export const statusCategories = [
  { value: 'todo', label: 'To do' },
  { value: 'active', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

export function ProjectForm({ members, onCancel, onCreate }) {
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
      <form aria-labelledby="create-project-title" aria-modal="true" className={`grid w-full max-w-xl gap-4 ${projectPanel}`} onSubmit={submit} role="dialog">
        <div>
          <h2 className="text-lg font-semibold" id="create-project-title">Create project</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">A project starts with To do, In progress, and Done statuses.</p>
        </div>
        <label className="grid gap-1 text-sm">Project name
          <input autoFocus className={projectField} maxLength={80} onChange={(event) => setValues({ ...values, name: event.target.value })} required value={values.name} />
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="grid gap-1 text-sm">Project key
            <input className={projectField} maxLength={8} onChange={(event) => setValues({ ...values, key: event.target.value.toUpperCase() })} pattern="[A-Z][A-Z0-9]{1,7}" placeholder="e.g. OPS" required value={values.key} />
            <span className="text-xs text-slate-600 dark:text-slate-300">2–8 characters, beginning with a letter.</span>
          </label>
          <label className="grid gap-1 text-sm">Colour
            <input aria-label="Project colour" className="h-10 w-16 rounded border border-slate-300 p-1 dark:border-slate-600" onChange={(event) => setValues({ ...values, colour: event.target.value })} type="color" value={values.colour} />
          </label>
        </div>
        <label className="grid gap-1 text-sm">Description
          <textarea className="min-h-20 rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-[#343b47] dark:bg-[#14171c]" maxLength={2000} onChange={(event) => setValues({ ...values, description: event.target.value })} value={values.description} />
        </label>
        <label className="grid gap-1 text-sm">Project lead
          <select className={projectField} onChange={(event) => setValues({ ...values, leadId: event.target.value })} value={values.leadId}>
            <option value="">No project lead</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
          </select>
        </label>
        {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className={projectButton} onClick={onCancel} type="button">Cancel</button>
          <button className={projectPrimaryButton} disabled={saving} type="submit">{saving ? 'Creating…' : 'Create project'}</button>
        </div>
      </form>
    </div>
  );
}

export function StatusRow({ status, statuses, taskCount, disabled, onDelete, onMove, onSave }) {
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
        <input aria-label={`Name for ${status.name}`} className={projectField} maxLength={40} onChange={(event) => setName(event.target.value)} value={name} />
      </label>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Category
        <select aria-label={`Category for ${status.name}`} className={projectField} onChange={(event) => setCategory(event.target.value)} value={category}>
          {statusCategories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Colour
        <input aria-label={`Colour for ${status.name}`} className="h-10 w-14 rounded border border-slate-300 p-1 dark:border-slate-600" onChange={(event) => setColour(event.target.value)} type="color" value={colour} />
      </label>
      <div className="flex flex-wrap items-end gap-1">
        <button aria-label={`Move ${status.name} up`} className={projectButton} disabled={disabled || status.position === 0} onClick={() => onMove(status.id, -1)} type="button">↑</button>
        <button aria-label={`Move ${status.name} down`} className={projectButton} disabled={disabled || status.position === statuses.length - 1} onClick={() => onMove(status.id, 1)} type="button">↓</button>
        <button className={projectButton} disabled={disabled || (name === status.name && category === status.category && colour === status.colour)} onClick={() => onSave(status.id, { name, category, colour })} type="button">Save</button>
        <select aria-label={`Replacement status for ${status.name}`} className={`${projectField} min-w-32`} disabled={disabled || taskCount === 0} onChange={(event) => setReplacementStatusId(event.target.value)} value={replacementStatusId}>
          <option value="">Replacement status…</option>
          {statuses.filter((item) => item.id !== status.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900 dark:text-red-300" disabled={disabled || !canDelete || (taskCount > 0 && !replacementStatusId)} onClick={() => onDelete(status.id, replacementStatusId || null)} type="button">Delete ({taskCount})</button>
      </div>
    </div>
  );
}

export function LabelRow({ label, canManage, disabled, onDelete, onSave }) {
  const [name, setName] = useState(label.name);
  const [colour, setColour] = useState(label.colour);

  useEffect(() => {
    setName(label.name);
    setColour(label.colour);
  }, [label]);

  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 py-3 dark:border-[#242a33]">
      <label className="grid min-w-32 flex-1 gap-1 text-xs text-slate-600 dark:text-slate-400">Label name
        <input aria-label={`Name for label ${label.name}`} className={projectField} disabled={!canManage || disabled} maxLength={40} onChange={(event) => setName(event.target.value)} value={name} />
      </label>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Colour
        <input aria-label={`Colour for label ${label.name}`} className="h-10 w-14 rounded border border-slate-300 p-1 dark:border-slate-600" disabled={!canManage || disabled} onChange={(event) => setColour(event.target.value)} type="color" value={colour} />
      </label>
      {canManage && <>
        <button className={projectButton} disabled={disabled || (name === label.name && colour === label.colour)} onClick={() => onSave(label.id, { name, colour })} type="button">Save</button>
        <button className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300" disabled={disabled} onClick={() => onDelete(label.id)} type="button">Delete</button>
      </>}
    </div>
  );
}
