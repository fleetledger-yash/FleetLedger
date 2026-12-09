import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  ConnectionTestResult,
  ServiceInitState,
  authServiceStatus,
  firebaseConfigStatus,
  firestoreServiceStatus,
  functionsServiceStatus,
  storageServiceStatus,
  verifyFirestoreConnection,
} from '../../firebase';
import { ToastMessage } from '../../types/models';
import { formatDateTimeIST } from '../../utils/formatters';

interface FirebaseConnectionStatusProps {
  onToast?: (toast: Omit<ToastMessage, 'id'>) => void;
}

function InitStateLabel({ state }: { state: ServiceInitState }) {
  if (state === 'configured_initialized') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Configured &amp; Initialized</span>
      </span>
    );
  }
  if (state === 'initialization_error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Initialization Error</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      <span>Not Configured</span>
    </span>
  );
}

export function FirebaseConnectionStatus({ onToast }: FirebaseConnectionStatusProps) {
  const [testing, setTesting] = useState(false);
  const [liveTestResult, setLiveTestResult] = useState<ConnectionTestResult | null>(null);

  const handleRunLiveTest = async () => {
    setTesting(true);
    try {
      const result = await verifyFirestoreConnection();
      setLiveTestResult(result);
      onToast?.({
        type: result.verified ? 'success' : 'error',
        title: result.verified ? 'Firestore connection verified' : 'Connection check failed',
        message: result.message,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected connection test error.';
      setLiveTestResult({
        verified: false,
        message,
        checkedAt: new Date().toISOString(),
      });
      onToast?.({ type: 'error', title: 'Connection check error', message });
    } finally {
      setTesting(false);
    }
  };

  const serviceRows: { name: string; detail: string; state: ServiceInitState }[] = [
    {
      name: 'Firebase App Configuration',
      detail: firebaseConfigStatus.projectId
        ? `Project: ${firebaseConfigStatus.projectId}`
        : 'Environment variables required',
      state: firebaseConfigStatus.state,
    },
    {
      name: 'Firebase Authentication',
      detail: 'Email/Password & Google Sign-In SDK',
      state: authServiceStatus.state,
    },
    {
      name: 'Cloud Firestore',
      detail: `Database: ${firestoreServiceStatus.databaseId}`,
      state: firestoreServiceStatus.state,
    },
    {
      name: 'Firebase Storage',
      detail: 'Roster & document uploads',
      state: storageServiceStatus.state,
    },
    {
      name: 'Firebase Cloud Functions',
      detail: `Region: ${functionsServiceStatus.region}`,
      state: functionsServiceStatus.state,
    },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Firebase Connection Status</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live initialization diagnostics from environment configuration
          </p>
        </div>
      </div>

      {/* Missing configuration warning */}
      {!firebaseConfigStatus.isConfigured && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 space-y-1.5">
          <p className="font-semibold">Configuration Missing</p>
          <p>
            Add your Firebase Web App credentials to <code className="font-mono">.env</code> (see{' '}
            <code className="font-mono">.env.example</code>) and restart the server.
          </p>
          <p className="font-mono text-[11px] text-amber-800 break-words">
            Missing: {firebaseConfigStatus.missingEnvVars.join(', ')}
          </p>
        </div>
      )}

      {/* Initialization Error Alert */}
      {firebaseConfigStatus.isConfigured && firebaseConfigStatus.initError && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
          <p className="font-semibold">Initialization Error</p>
          <p className="mt-0.5">{firebaseConfigStatus.initError}</p>
        </div>
      )}

      {/* 5 Service Status Rows */}
      <div className="divide-y divide-slate-100">
        {serviceRows.map((row) => (
          <div key={row.name} className="py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-900">{row.name}</p>
              <p className="text-[11px] text-slate-500 truncate">{row.detail}</p>
            </div>
            <InitStateLabel state={row.state} />
          </div>
        ))}
      </div>

      {/* Live Connection Test Section */}
      <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-700">Live Server Verification</span>
          {liveTestResult === null ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <Clock className="w-3.5 h-3.5" />
              <span>Not Yet Tested</span>
            </span>
          ) : liveTestResult.verified ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Verified</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Connection Error</span>
            </span>
          )}
        </div>

        {liveTestResult && (
          <div
            className={`p-2.5 rounded-md border text-xs ${
              liveTestResult.verified
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <p>{liveTestResult.message}</p>
            <p className="text-[11px] opacity-80 mt-1 tabular-nums">
              Checked: {formatDateTimeIST(liveTestResult.checkedAt)}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={handleRunLiveTest}
          disabled={testing || !firebaseConfigStatus.isConfigured}
          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-500 rounded-md transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
          <span>{testing ? 'Testing Connection...' : 'Test Live Connection'}</span>
        </button>
      </div>
    </section>
  );
}
