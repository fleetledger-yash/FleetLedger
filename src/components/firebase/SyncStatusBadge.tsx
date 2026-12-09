import { AlertCircle, CheckCircle2, Clock, Loader2, WifiOff } from 'lucide-react';
import { SyncStatus } from '../../firebase';

interface SyncStatusBadgeProps {
  status: SyncStatus;
  errorMessage?: string | null;
}

export function SyncStatusBadge({ status, errorMessage }: SyncStatusBadgeProps) {
  if (status === 'saving') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 whitespace-nowrap"
        title="Writing changes to Cloud Firestore"
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span>Saving</span>
      </span>
    );
  }

  if (status === 'synced') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap"
        title="Confirmed synchronized with Cloud Firestore server"
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Synced</span>
      </span>
    );
  }

  if (status === 'offline') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap"
        title="Offline or reading from local cache only"
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span>Offline</span>
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap"
        title={errorMessage ?? 'Firestore synchronization error'}
      >
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Error</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>Idle</span>
    </span>
  );
}
