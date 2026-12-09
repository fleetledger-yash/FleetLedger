import { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description: string;
  actions?: ReactNode;
  demoNotice?: string;
}

export function PageHeader({ title, description, actions, demoNotice }: PageHeaderProps) {
  return (
    <div className="mb-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-slate-600 mt-1">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
      {demoNotice && (
        <div className="mt-3 px-3.5 py-2 bg-teal-50/55 border border-teal-200/80 rounded-md text-xs text-teal-900/80 flex items-center justify-between gap-2">
          <span>{demoNotice}</span>
          <span className="font-mono text-teal-700/80 whitespace-nowrap hidden sm:inline">
            INR (₹) · Asia/Kolkata
          </span>
        </div>
      )}
    </div>
  );
}
