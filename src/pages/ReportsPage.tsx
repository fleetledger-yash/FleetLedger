import { useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { DEMO_SITES } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { ToastMessage } from '../types/models';
import { formatINR, formatNumberIN } from '../utils/formatters';
import { PageHeader } from '../components/ui/PageHeader';

interface ReportsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const REPORT_CATALOG = [
  { id: 'site-monthly', title: 'Site-Wise Monthly Business', metric: 'Scoped to permitted sites' },
  { id: 'cab-monthly', title: 'Cab-Wise Monthly Business', metric: 'Scoped by fleet & site permissions' },
  { id: 'client-billing', title: 'Client-Wise Billing', metric: 'Corporate accounts' },
  { id: 'vendor-billing', title: 'Vendor-Wise Billing', metric: 'Master vendors' },
  { id: 'subvendor-billing', title: 'Sub-Vendor-Wise Billing', metric: 'Sub-vendor ledgers' },
  { id: 'cab-gross', title: 'Cab-Wise Gross Earnings', metric: 'Monthly trip earnings' },
  { id: 'cab-expenses', title: 'Cab-Wise Expenses', metric: 'Approved claims' },
  { id: 'cab-net', title: 'Cab-Wise Net Payable', metric: 'Net cab settlement' },
  { id: 'monthly-km', title: 'Total Monthly Kilometres', metric: 'Google Maps + Buffer KM' },
  { id: 'toll-charges', title: 'Total Toll Charges', metric: 'Manual tolls' },
  { id: 'outstanding-invoices', title: 'Outstanding Client Invoices', metric: 'Open receivables' },
] as const;

export function ReportsPage({ onToast }: ReportsPageProps) {
  const { can, canSite } = usePermissions();
  const permittedSites = DEMO_SITES.filter((s) => canSite(s.id));

  const [activeReportId, setActiveReportId] = useState<string>(REPORT_CATALOG[0].id);
  const [siteFilter, setSiteFilter] = useState('All');
  const [fromDate, setFromDate] = useState('2026-11-01');
  const [toDate, setToDate] = useState('2026-12-08');

  const activeReport = REPORT_CATALOG.find((r) => r.id === activeReportId) ?? REPORT_CATALOG[0];

  const previewRows = [
    {
      dimension: 'Bengaluru Tech Park Hub',
      trips: 184,
      km: 5120,
      tolls: 9850,
      amount: 245800,
    },
    {
      dimension: 'Hyderabad Financial District',
      trips: 112,
      km: 3410,
      tolls: 5200,
      amount: 168400,
    },
    {
      dimension: 'Pune Hinjewadi Phase II',
      trips: 96,
      km: 2890,
      tolls: 3400,
      amount: 129500,
    },
  ].filter((r) => canSite(r.dimension) && (siteFilter === 'All' || r.dimension === siteFilter));

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Site-wise, cab-wise, client, vendor, sub-vendor, KM, toll, and outstanding reports scoped to your permissions."
        demoNotice="Only metrics belonging to your assigned sites and permitted role are included."
        actions={
          can('dashboard_reports', 'export') ? (
            <>
              <button
                type="button"
                onClick={() =>
                  onToast({
                    type: 'info',
                    title: 'Excel Export Prepared',
                    message: `Exported "${activeReport.title}" for ${previewRows.length} permitted site(s).`,
                  })
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onToast({
                    type: 'info',
                    title: 'PDF Report Prepared',
                    message: `PDF export for "${activeReport.title}" generated for permitted scope.`,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
            </>
          ) : undefined
        }
      />

      {/* Global Date & Site Filter Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 mb-6 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Operating Site</label>
          <select
            value={siteFilter}
            onChange={(e) => setSiteFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Permitted Sites</option>
            {permittedSites.map((s) => (
              <option key={s.id} value={s.siteName}>
                {s.siteName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          />
        </div>
      </div>

      {/* Report Selector + Preview Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h2 className="text-xs font-semibold text-slate-700">Available Business Reports (11)</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {REPORT_CATALOG.map((rep) => {
              const selected = rep.id === activeReportId;
              return (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setActiveReportId(rep.id)}
                  className={`w-full text-left px-4 py-3 transition-colors flex items-start justify-between gap-2 ${
                    selected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <p
                      className={`text-sm font-medium transition-colors ${
                        selected ? 'text-teal-700' : 'text-slate-900'
                      }`}
                    >
                      {rep.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{rep.metric}</p>
                  </div>
                  <BarChart3
                    className={`w-4 h-4 shrink-0 mt-0.5 transition-colors ${
                      selected ? 'text-teal-600' : 'text-slate-400'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{activeReport.title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Filter: {siteFilter} · {fromDate} to {toDate}
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Site / Grouping</th>
                  <th className="px-4 py-3 text-right">Trips</th>
                  <th className="px-4 py-3 text-right">Total KM</th>
                  <th className="px-4 py-3 text-right">Tolls (₹)</th>
                  <th className="px-4 py-3 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {previewRows.map((r) => (
                  <tr key={r.dimension} className="hover:bg-teal-50/45 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900">{r.dimension}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{r.trips}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatNumberIN(r.km)} km</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.tolls)}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(r.amount)}
                    </td>
                  </tr>
                ))}
                {previewRows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                      No report rows are available within your assigned site permissions.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
