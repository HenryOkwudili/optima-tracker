import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function TaskAttachmentsPanel({ taskId, workspaceId, canWrite }) {
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  const loadAttachments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/attachments`, { workspaceId });
      if (!Array.isArray(result.attachments)) throw new Error('Task attachments could not be loaded.');
      setAttachments(result.attachments);
    } catch (loadError) {
      setError(loadError.message || 'Task attachments could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [taskId, workspaceId]);

  useEffect(() => {
    loadAttachments();
  }, [loadAttachments]);

  async function uploadFiles(fileList) {
    const files = [...fileList];
    if (!files.length || busy) return;
    const oversized = files.find((file) => file.size > MAX_FILE_SIZE);
    if (oversized) {
      setError(`${oversized.name} is larger than the 10 MB per-file limit.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      for (const file of files) {
        const body = new FormData();
        body.append('file', file, file.name);
        await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/attachments`, {
          method: 'POST',
          body,
          workspaceId,
        });
      }
      await loadAttachments();
    } catch (uploadError) {
      setError(uploadError.message || 'The attachment could not be uploaded.');
    } finally {
      setBusy(false);
    }
  }

  function onDrop(event) {
    event.preventDefault();
    setDragging(false);
    uploadFiles(event.dataTransfer.files);
  }

  return (
    <section aria-labelledby="task-attachments-heading" className="grid gap-3 border-t border-slate-100 pt-4 dark:border-[#242a33]">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100" id="task-attachments-heading">Attachments</h3>
        <span className="text-xs text-slate-600 dark:text-slate-400">{attachments.length}/25 files</span>
      </div>
      {canWrite && <div
        className={`grid gap-2 rounded-lg border border-dashed p-4 text-center text-sm ${dragging ? 'border-lime-600 bg-lime-50 dark:bg-lime-950/30' : 'border-slate-300 dark:border-[#343b47]'}`}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={(event) => { event.preventDefault(); setDragging(false); }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        <p>Drop files here or choose files. Maximum 10 MB each.</p>
        <label className="mx-auto w-fit cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-[#343b47] dark:text-slate-200 dark:hover:bg-[#242a33]" htmlFor={`attachment-picker-${taskId}`}>
          {busy ? 'Uploading…' : 'Choose files'}
        </label>
        <input
          accept="*/*"
          className="sr-only"
          disabled={busy}
          id={`attachment-picker-${taskId}`}
          multiple
          onChange={(event) => {
            uploadFiles(event.target.files);
            event.target.value = '';
          }}
          type="file"
        />
      </div>}
      {error && <div className="flex items-center justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200" role="alert">
        <span>{error}</span>
        {!loading && <button className="shrink-0 underline" onClick={loadAttachments} type="button">Retry</button>}
      </div>}
      {loading
        ? <p className="text-sm text-slate-600 dark:text-slate-400" role="status">Loading attachments…</p>
        : attachments.length
          ? <ul aria-label="Task attachments" className="grid gap-2">
            {attachments.map((attachment) => {
              const href = `/api/attachments/${encodeURIComponent(attachment.id)}?workspaceId=${encodeURIComponent(workspaceId)}`;
              return <li className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-[#343b47]" key={attachment.id}>
                <span className="min-w-0 flex-1">
                  <a className="break-all font-medium text-blue-700 underline dark:text-blue-300" href={href}>{attachment.filename}</a>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">
                    {formatBytes(attachment.size_bytes)} · {attachment.uploaded_by_name || 'Former member'} · {new Date(attachment.created_at).toLocaleString()}
                  </span>
                </span>
                {INLINE_TYPES.has(attachment.content_type) && <a
                  className="shrink-0 rounded px-2 py-1 text-sm font-medium text-blue-700 underline dark:text-blue-300"
                  href={`${href}&inline=1`}
                  rel="noreferrer"
                  target="_blank"
                >Preview</a>}
              </li>;
            })}
          </ul>
          : <p className="text-sm text-slate-600 dark:text-slate-400">No files attached.</p>}
    </section>
  );
}
