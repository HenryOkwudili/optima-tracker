import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const fieldTypes = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'choice', label: 'Choice list' },
  { value: 'checkbox', label: 'Checkbox' },
];

function choicesFromText(value) {
  return value.split(/\r?\n/).map((choice) => choice.trim()).filter(Boolean);
}

export default function ProjectCustomFieldsPanel({ project, workspaceId, canManage, onChanged }) {
  const [name, setName] = useState('');
  const [fieldType, setFieldType] = useState('text');
  const [choicesText, setChoicesText] = useState('');
  const [edited, setEdited] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setEdited(Object.fromEntries((project.customFields || []).map((field) => [field.id, {
      name: field.name,
      choicesText: (field.choices || []).join('\n'),
    }])));
  }, [project.customFields]);

  const path = `/api/workspaces/${workspaceId}/projects/${project.id}/custom-fields`;

  async function createField(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest(path, {
        method: 'POST',
        body: {
          name,
          fieldType,
          choices: fieldType === 'choice' ? choicesFromText(choicesText) : [],
        },
      });
      setName('');
      setFieldType('text');
      setChoicesText('');
      await onChanged();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveField(field) {
    const values = edited[field.id];
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${path}/${field.id}`, {
        method: 'PATCH',
        body: {
          name: values.name,
          ...(field.field_type === 'choice' ? { choices: choicesFromText(values.choicesText) } : {}),
        },
      });
      await onChanged();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteField(field) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`${path}/${field.id}`, { method: 'DELETE' });
      await onChanged();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="project-custom-fields-title" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#242a33] dark:bg-[#14171c]">
      <div>
        <h3 className="text-lg font-semibold" id="project-custom-fields-title">Custom fields</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400">Add project-specific fields to tasks and control their available choices.</p>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
      {project.customFields?.length ? (
        <div className="grid gap-3">
          {project.customFields.map((field) => {
            const values = edited[field.id] || { name: field.name, choicesText: (field.choices || []).join('\n') };
            return (
              <div className="grid gap-2 rounded-lg bg-slate-50 p-3 dark:bg-[#181c22] sm:grid-cols-[minmax(120px,1fr)_140px_minmax(140px,1fr)_auto_auto]" key={field.id}>
                <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Field name
                  <input aria-label={`Name for ${field.name}`} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!canManage || busy} maxLength={80} onChange={(event) => setEdited((current) => ({ ...current, [field.id]: { ...values, name: event.target.value } }))} value={values.name} />
                </label>
                <span className="self-center text-sm text-slate-700 dark:text-slate-200">{fieldTypes.find((type) => type.value === field.field_type)?.label || field.field_type}</span>
                {field.field_type === 'choice' ? (
                  <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Choices (one per line)
                    <textarea aria-label={`Choices for ${field.name}`} className="min-h-16 rounded border border-slate-200 bg-white p-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" disabled={!canManage || busy} onChange={(event) => setEdited((current) => ({ ...current, [field.id]: { ...values, choicesText: event.target.value } }))} value={values.choicesText} />
                  </label>
                ) : <span />}
                {canManage && <>
                  <button className="self-center rounded border border-slate-200 px-3 py-2 text-sm dark:border-[#343b47]" disabled={busy || (values.name === field.name && values.choicesText === (field.choices || []).join('\n'))} onClick={() => saveField(field)} type="button">Save</button>
                  <button aria-label={`Delete ${field.name} field`} className="self-center rounded border border-red-200 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:text-red-300" disabled={busy} onClick={() => deleteField(field)} type="button">Delete</button>
                </>}
              </div>
            );
          })}
        </div>
      ) : <p className="text-sm text-slate-500 dark:text-slate-400">No custom fields defined yet.</p>}
      {canManage ? (
        <form className="grid gap-2 border-t border-slate-100 pt-3 dark:border-[#242a33] sm:grid-cols-[minmax(120px,1fr)_140px_minmax(140px,1fr)_auto]" onSubmit={createField}>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">New field name
            <input aria-label="New field name" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" maxLength={80} onChange={(event) => setName(event.target.value)} required value={name} />
          </label>
          <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Field type
            <select aria-label="Field type" className="h-9 rounded border border-slate-200 bg-white px-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setFieldType(event.target.value)} value={fieldType}>
              {fieldTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
          {fieldType === 'choice' ? (
            <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-400">Choices (one per line)
              <textarea aria-label="New field choices" className="min-h-16 rounded border border-slate-200 bg-white p-2 text-sm dark:border-[#343b47] dark:bg-[#14171c] dark:text-slate-100" onChange={(event) => setChoicesText(event.target.value)} value={choicesText} />
            </label>
          ) : <span />}
          <button className="self-end rounded bg-[#86bc25] px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={busy || !name.trim()} type="submit">{busy ? 'Saving…' : 'Add field'}</button>
        </form>
      ) : <p className="text-xs text-slate-500 dark:text-slate-400" role="status">Only workspace Admins and Owners can manage custom fields.</p>}
    </section>
  );
}
