import { useEffect, useState } from 'react';

export default function CommandPalette({ onClose, onCreateTask }) {
  const [query, setQuery] = useState('');
  const showCreate = 'new task'.includes(query.trim().toLowerCase()) || !query.trim();

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] grid place-items-start justify-center bg-slate-950/50 px-4 pt-[12vh]" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section aria-labelledby="command-palette-title" aria-modal="true" className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-[#343b47] dark:bg-[#14171c]" role="dialog">
        <h2 className="sr-only" id="command-palette-title">Command palette</h2>
        <label className="sr-only" htmlFor="command-search">Search commands</label>
        <input autoFocus className="h-14 w-full border-b border-slate-200 bg-transparent px-5 text-base text-slate-900 outline-none placeholder:text-slate-400 dark:border-[#343b47] dark:text-white" id="command-search" onChange={(event) => setQuery(event.target.value)} placeholder="Search commands…" value={query} />
        <div className="p-2">
          {showCreate
            ? <button className="w-full rounded-lg px-4 py-3 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-[#242a33]" onClick={onCreateTask} type="button">Create a new task <kbd className="float-right rounded border border-slate-200 px-1.5 text-xs text-slate-500 dark:border-[#343b47] dark:text-slate-400">N</kbd></button>
            : <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400">No matching commands.</p>}
        </div>
      </section>
    </div>
  );
}
