import { useState } from 'react';
import { Save } from 'lucide-react';
import { FirebaseConnectionStatus } from '../components/firebase/FirebaseConnectionStatus';
import { FirestoreLiveTestPanel } from '../components/firebase/FirestoreLiveTestPanel';
import { PageHeader } from '../components/ui/PageHeader';
import { ToastMessage } from '../types/models';

interface SettingsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function SettingsPage({ onToast }: SettingsPageProps) {
  const [activeTab, setActiveTab] = useState<'config' | 'live-test'>('live-test');
  const [companyName, setCompanyName] = useState('FleetLedger Operations (Configurable)');
  const [bufferKm, setBufferKm] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [gstMode, setGstMode] = useState('Configurable — Pending Business Confirmation');
  const [preventDuplicates, setPreventDuplicates] = useState(true);
  const [lockIssuedInvoices, setLockIssuedInvoices] = useState(true);

  const handleSave = () => {
    onToast({
      type: 'success',
      title: 'Settings saved (UI Preview)',
      message: 'Configuration will persist to Firestore appSettings once connected.',
    });
  };

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Configure currency, timezone, Google Maps KM buffer, invoice numbering templates, and verify live Firestore synchronization."
        demoNotice="All financial parameters remain configurable — no fixed GST rates, tariffs, or invoice prefixes are hardcoded."
        actions={
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>Save Settings</span>
          </button>
        }
      />

      {/* Segmented Section Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg mb-6">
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
        <button
          type="button"
          onClick={() => setActiveTab('config')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'config'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-teal-800'
          }`}
        >
          Operational &amp; Billing Config
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {activeTab === 'live-test' ? (
            <FirestoreLiveTestPanel onToast={onToast} />
          ) : (
            <>
              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <h2 className="text-sm font-semibold text-slate-900 mb-4">
                  Regional &amp; Operational Defaults
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Organization / Legal Name
                    </label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Currency
                    </label>
                    <input
                      type="text"
                      readOnly
                      value="INR (₹) — Indian Rupee"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Default Timezone
                    </label>
                    <input
                      type="text"
                      readOnly
                      value="Asia/Kolkata (IST, UTC+05:30)"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Google Maps Extra Buffer KM (Configurable 8–10 KM)
                    </label>
                    <input
                      type="number"
                      placeholder="Enter configured KM (e.g. 8 to 10)"
                      value={bufferKm}
                      onChange={(e) => setBufferKm(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-lg p-5">
                <h2 className="text-sm font-semibold text-slate-900 mb-4">
                  Billing, Tax &amp; Governance Controls
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Invoice Numbering Template
                    </label>
                    <input
                      type="text"
                      placeholder="Configurable format (awaiting input)"
                      value={invoicePrefix}
                      onChange={(e) => setInvoicePrefix(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tax / GST Configuration
                    </label>
                    <input
                      type="text"
                      value={gstMode}
                      onChange={(e) => setGstMode(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preventDuplicates}
                      onChange={(e) => setPreventDuplicates(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600"
                    />
                    <span>Block duplicate daily roster uploads by file hash and site/date</span>
                  </label>
                  <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lockIssuedInvoices}
                      onChange={(e) => setLockIssuedInvoices(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600"
                    />
                    <span>Lock underlying trips automatically after invoice issuance</span>
                  </label>
                </div>
              </section>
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
