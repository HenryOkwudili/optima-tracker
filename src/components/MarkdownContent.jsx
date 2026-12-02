import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function ChecklistInput({ checked }) {
  const [complete, setComplete] = useState(Boolean(checked));
  useEffect(() => setComplete(Boolean(checked)), [checked]);
  return (
    <input
      checked={complete}
      aria-label="Toggle checklist item"
      className="mr-2 size-4 accent-[#86bc25]"
      onChange={(event) => setComplete(event.target.checked)}
      type="checkbox"
    />
  );
}

function safeUrl(url) {
  return /^(https?:|mailto:)/i.test(url.trim()) ? url : '';
}

export default function MarkdownContent({ children, className = '' }) {
  const markdown = String(children || '').replaceAll('<', '&lt;');
  return (
    <div className={`space-y-2 break-words text-sm text-slate-700 dark:text-slate-200 ${className}`}>
      <ReactMarkdown
        components={{
          a: ({ children: linkText, href }) => {
            const safeHref = safeUrl(href || '');
            return safeHref
              ? <a className="text-blue-700 underline dark:text-blue-300" href={safeHref} rel="noreferrer" target="_blank">{linkText}</a>
              : <>{linkText}</>;
          },
          blockquote: ({ children: quote }) => <blockquote className="border-l-2 border-slate-300 pl-3 text-slate-600 dark:border-slate-600 dark:text-slate-300">{quote}</blockquote>,
          code: ({ children: code }) => <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs dark:bg-[#242a33]">{code}</code>,
          h1: ({ children: heading }) => <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{heading}</h1>,
          h2: ({ children: heading }) => <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{heading}</h2>,
          h3: ({ children: heading }) => <h3 className="text-base font-semibold text-slate-900 dark:text-white">{heading}</h3>,
          input: ({ checked }) => <ChecklistInput checked={checked} />,
          li: ({ children: item }) => <li className="ml-5 list-disc">{item}</li>,
          ol: ({ children: list }) => <ol className="space-y-1">{list}</ol>,
          pre: ({ children: block }) => <pre className="overflow-x-auto rounded-lg bg-slate-100 p-3 dark:bg-[#242a33]">{block}</pre>,
          ul: ({ children: list }) => <ul className="space-y-1">{list}</ul>,
        }}
        remarkPlugins={[remarkGfm]}
        urlTransform={safeUrl}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
