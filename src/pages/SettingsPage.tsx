import { useEffect, useState } from 'react';
import { History, Save, ShieldAlert } from 'lucide-react';
import { FirebaseConnectionStatus } from '../components/firebase/FirebaseConnectionStatus';
import { FirestoreLiveTestPanel } from '../components/firebase/FirestoreLiveTestPanel';
import { SyncStatusBadge } from '../components/firebase/SyncStatusBadge';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_ORGANIZATION_SETTINGS,
  SyncStatus,
  firestoreServiceStatus,
  getFriendlyFirestoreError,
  saveOrganizationSettingsWithAudit,
  subscribeOrganizationAuditLogs,
  subscribeOrganizationSettings,
} from '../firebase';
import { usePermissions } from '../security/usePermissions';
import { AuditLogRecord, OrganizationSettingsRecord, ToastMessage } from '../types/models';

interface SettingsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const CURRENCY_OPTIONS = ['INR', 'USD', 'AED', 'SGD'];
const TIMEZONE_OPTIONS = ['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore'];

export function SettingsPage({ onToast }: SettingsPageProps) {
  const { userProfile } = useAuth();
  const { can } = usePermissions();
  const canUpdateSettings = can('settings', 'update');
  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';

  const [activeTab, setActiveTab] = useState<'config' | 'live-test'>('config');
  const [loadingOrg, setLoadingOrg] = useState<boolean>(isFirestoreLive);
  const [savingOrg, setSavingOrg] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [orgDocExists, setOrgDocExists] = useState<boolean>(false);
  const [liveOrgRecord, setLiveOrgRecord] = useState<OrganizationSettingsRecord>(
    DEFAULT_ORGANIZATION_SETTINGS
  );
  const [orgAuditLogs, setOrgAuditLogs] = useState<AuditLogRecord[]>([]);

  const [organizationName, setOrganizationName] = useState(
    DEFAULT_ORGANIZATION_SETTINGS.organizationName
  );
  const [legalName, setLegalName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [bufferKm, setBufferKm] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [gstMode, setGstMode] = useState('Configurable — Pending Business Confirmation');
  const [preventDuplicates, setPreventDuplicates] = useState(true);
  const [lockIssuedInvoices, setLockIssuedInvoices] = useState(true);

  useEffect(() => {
    if (!isFirestoreLive) {
      setLoadingOrg(false);
      setSyncStatus('offline');
      return;
    }

    setLoadingOrg(true);
    setSyncError(null);

    const unsubscribe = subscribeOrganizationSettings(
      (record, meta, exists) => {
        setLiveOrgRecord(record);
        setOrgDocExists(exists);
        setOrganizationName(record.organizationName);
        setLegalName(record.legalName ?? '');
        setSupportEmail(record.supportEmail ?? '');
        setSupportPhone(record.supportPhone ?? '');
        setAddress(record.address ?? '');
        setGstin(record.gstin ?? '');
        setCurrency(record.currency || 'INR');
        setTimezone(record.timezone || 'Asia/Kolkata');
        setBufferKm(
          record.googleMapsBufferKm !== null && record.googleMapsBufferKm !== undefined
            ? String(record.googleMapsBufferKm)
            : ''
        );
        setInvoicePrefix(record.invoicePrefix ?? '');
        setGstMode(record.gstMode ?? DEFAULT_ORGANIZATION_SETTINGS.gstMode);
        setPreventDuplicates(record.preventDuplicateRosters);
        setLockIssuedInvoices(record.lockIssuedInvoices);
        setLoadingOrg(false);
        setSyncError(null);

        if (meta.hasPendingWrites) {
          setSyncStatus('saving');
        } else if (meta.fromCache) {
          setSyncStatus('offline');
        } else {
          setSyncStatus('synced');
        }
      },
      (errMessage) => {
        setLoadingOrg(false);
        setSyncStatus('error');
        setSyncError(errMessage);
      }
    );

    const unsubLogs = can('audit_logs', 'read')
      ? subscribeOrganizationAuditLogs(
          (logs) => setOrgAuditLogs(logs),
          () => {
            // Optional audit display; primary settings banner shows any main sync error
          }
        )
      : () => {};

    return () => {
      unsubscribe();
      unsubLogs();
    };
  }, [isFirestoreLive, can]);

  const handleSave = async () => {
    if (!userProfile || !canUpdateSettings) {
      onToast({
        type: 'error',
        title: 'Permission denied',
        message: 'Only authorized Super Admins can modify organization settings.',
      });
      return;
    }

    const parsedBufferKm =
      bufferKm.trim() === '' ? null : Number(bufferKm.trim());
    if (parsedBufferKm !== null && Number.isNaN(parsedBufferKm)) {
      onToast({ type: 'error', title: 'Google Maps buffer KM must be a valid number' });
      return;
    }

    setSavingOrg(true);
    setSyncStatus('saving');
    setSyncError(null);

    try {
      if (isFirestoreLive) {
        await saveOrganizationSettingsWithAudit({
          actor: userProfile,
          previousSettings: liveOrgRecord,
          documentExists: orgDocExists,
          nextSettings: {
            organizationName,
            legalName,
            supportEmail,
            supportPhone,
            address,
            gstin,
            currency,
            timezone,
            googleMapsBufferKm: parsedBufferKm,
            invoicePrefix,
            gstMode,
            preventDuplicateRosters: preventDuplicates,
            lockIssuedInvoices,
          },
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: 'Organization settings saved',
          message: `Synced to Cloud Firestore (${timezone} · ${currency}) with audit entry.`,
        });
      } else {
        onToast({
          type: 'success',
          title: 'Settings validated (Offline Preview)',
          message: 'Connect Firebase keys to persist organizations/default live.',
        });
      }
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Save failed', message: msg });
    } finally {
      setSavingOrg(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Organization Settings"
        description="Configure organization profile, INR/timezone defaults, Google Maps KM buffer, invoice numbering templates, and verify live Firestore synchronization."
        demoNotice="Organization parameters sync live via Cloud Firestore (`organizations/default`) and enforce audit trails on every update."
        actions={
          <div className="flex items-center gap-3">
            <SyncStatusBadge status={savingOrg ? 'saving' : syncStatus} errorMessage={syncError} />
            {canUpdateSettings && activeTab === 'config' && (
              <button
                type="button"
                disabled={savingOrg || loadingOrg}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md whitespace-nowrap transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{savingOrg ? 'Saving...' : 'Save Settings'}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Segmented Section Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg mb-6">
        <button
          type="button"
          onClick={() => setActiveTab('config')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'config'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-teal-800'
          }`}
        >
          Organization &amp; Billing Config
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('live-test')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'live-test'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-teal-800'
          }`}
        >
          Firestore Live Sync Test
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {activeTab === 'live-test' ? (
            <FirestoreLiveTestPanel onToast={onToast} />
          ) : loadingOrg ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="h-5 w-48 bg-slate-100 rounded animate-pulse" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-10 bg-slate-100 rounded animate-pulse" />
                <div className="h-10 bg-slate-100 rounded animate-pulse" />
                <div className="h-10 bg-slate-100 rounded animate-pulse" />
                <div className="h-10 bg-slate-100 rounded animate-pulse" />
              </div>
            </div>
          ) : (
            <>
              {syncError && (
                <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-800">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Unable to synchronize Organization Settings</p>
                    <p className="mt-0.5">{syncError}</p>
                  </div>
                </div>
              )}

              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Organization Profile &amp; Regional Defaults
                  </h2>
                  {!orgDocExists && isFirestoreLive && (
                    <span className="text-xs text-slate-500">Not yet saved — save to initialize</span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Organization Display Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Registered Legal Name (Optional)
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder="e.g. FleetLedger Mobility Pvt Ltd"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Support Email (Optional)
                    </label>
                    <input
                      type="email"
                      disabled={!canUpdateSettings}
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                      placeholder="ops-support@company.com"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Support Phone (Optional)
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      value={supportPhone}
                      onChange={(e) => setSupportPhone(e.target.value)}
                      placeholder="+91 80 0000 0000"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums disabled:bg-slate-50"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Head Office Address (Optional)
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Corporate office address"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Currency
                    </label>
                    <select
                      disabled={!canUpdateSettings}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md disabled:bg-slate-50"
                    >
                      {CURRENCY_OPTIONS.map((curr) => (
                        <option key={curr} value={curr}>
                          {curr} {curr === 'INR' ? '(₹ — Indian Rupee)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Timezone
                    </label>
                    <select
                      disabled={!canUpdateSettings}
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md disabled:bg-slate-50"
                    >
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <h2 className="text-sm font-semibold text-slate-900 mb-4">
                  Billing, KM Buffer &amp; Governance Controls
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Google Maps Extra Buffer KM (Optional, 8–10 KM)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      disabled={!canUpdateSettings}
                      placeholder="Enter configured KM (e.g. 9)"
                      value={bufferKm}
                      onChange={(e) => setBufferKm(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      GSTIN (Optional)
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      placeholder="e.g. 29AABCF0000A1Z5"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono uppercase disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Invoice Numbering Prefix (Optional)
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      placeholder="e.g. FL-INV-2026-"
                      value={invoicePrefix}
                      onChange={(e) => setInvoicePrefix(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tax / GST Configuration
                    </label>
                    <input
                      type="text"
                      disabled={!canUpdateSettings}
                      value={gstMode}
                      onChange={(e) => setGstMode(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
                    />
                  </div>
                </div>
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canUpdateSettings}
                      checked={preventDuplicates}
                      onChange={(e) => setPreventDuplicates(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600"
                    />
                    <span>Block duplicate daily roster uploads by file hash and site/date</span>
                  </label>
                  <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canUpdateSettings}
                      checked={lockIssuedInvoices}
                      onChange={(e) => setLockIssuedInvoices(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600"
                    />
                    <span>Lock underlying trips automatically after invoice issuance</span>
                  </label>
                </div>
              </section>

              {orgAuditLogs.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                    <History className="w-4 h-4 text-teal-700" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Organization Settings Change History
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {orgAuditLogs.slice(0, 8).map((log) => (
                      <div key={log.id} className="px-5 py-3 text-xs flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">
                            {log.action} — {log.summary}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">{log.timestamp}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Actor: {log.actorName} (UID: {log.actorUid})
                          {log.beforeValue || log.afterValue ? (
                            <span className="font-mono ml-2">
                              [{log.beforeValue}] -&gt; [{log.afterValue}]
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <aside className="h-fit">
          <FirebaseConnectionStatus onToast={onToast} />
        </aside>
      </div>
    </div>
  );
}
