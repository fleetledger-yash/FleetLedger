import { AlertTriangle, CheckCircle2, Clock, Lock, XCircle } from 'lucide-react';

interface StatusTextProps {
  status: string;
}

export function StatusText({ status }: StatusTextProps) {
  const normalized = status.toLowerCase();

  if (
    normalized.includes('active') && !normalized.includes('inactive') ||
    normalized.includes('verified') ||
    normalized.includes('approved') ||
    normalized.includes('paid') && !normalized.includes('partially') ||
    normalized.includes('synced') ||
    normalized.includes('ready for billing')
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }

  if (normalized.includes('locked') || normalized.includes('settled')) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 whitespace-nowrap">
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }

  if (
    normalized.includes('pending') ||
    normalized.includes('draft') ||
    normalized.includes('queued') ||
    normalized.includes('preview') ||
    normalized.includes('partially') ||
    normalized.includes('hold')
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }

  if (
    normalized.includes('rejected') ||
    normalized.includes('overdue') ||
    normalized.includes('blocked') ||
    normalized.includes('suspended') ||
    normalized.includes('expired')
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{status}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
}
