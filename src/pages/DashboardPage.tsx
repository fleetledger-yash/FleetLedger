import { motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Car,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  Fuel,
  IndianRupee,
  MapPin,
  ReceiptText,
  Truck,
  UsersRound,
} from 'lucide-react';
import {
  DEMO_CABS,
  DEMO_CLIENTS,
  DEMO_EXPENSES,
  DEMO_MASTER_TRIPS,
  DEMO_ROSTER_UPLOADS,
  DEMO_SETTLEMENTS,
  DEMO_SITES,
  DEMO_SUB_VENDORS,
  DEMO_VENDORS,
} from '../data/demoData';
import { useBillingData } from '../context/BillingDataContext';
import { NavPageId } from '../types/models';
import { formatDateIST, formatDateTimeIST, formatINR, formatNumberIN } from '../utils/formatters';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface DashboardPageProps {
  onNavigate: (page: NavPageId) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { invoices } = useBillingData();
  const summaryCards = [
    {
      label: 'Total Sites',
      value: formatNumberIN(DEMO_SITES.length),
      subtext: 'Active & inactive hubs',
      icon: MapPin,
      target: 'site-management' as NavPageId,
    },
    {
      label: 'Total Clients',
      value: formatNumberIN(DEMO_CLIENTS.length),
      subtext: 'Corporate accounts',
      icon: Building2,
      target: 'client-management' as NavPageId,
    },
    {
      label: 'Total Vendors',
      value: formatNumberIN(DEMO_VENDORS.length),
      subtext: 'Master fleet partners',
      icon: Truck,
      target: 'vendor-management' as NavPageId,
    },
    {
      label: 'Total Sub-Vendors',
      value: formatNumberIN(DEMO_SUB_VENDORS.length),
      subtext: 'Single & multi-cab owners',
      icon: UsersRound,
      target: 'sub-vendor-management' as NavPageId,
    },
    {
      label: 'Total Registered Cabs',
      value: formatNumberIN(DEMO_CABS.length),
      subtext: 'Fleet registry count',
      icon: Car,
      target: 'cab-management' as NavPageId,
    },
    {
      label: 'Total Trips',
      value: formatNumberIN(392),
      subtext: 'Demo monthly trips',
      icon: ClipboardList,
      target: 'master-trip-sheet' as NavPageId,
    },
    {
      label: 'Total Monthly Business',
      value: formatINR(543700),
      subtext: 'Demo client billing total',
      icon: IndianRupee,
      target: 'billing-invoices' as NavPageId,
    },
    {
      label: 'Pending Client Payments',
      value: formatINR(414200),
      subtext: 'Issued & overdue demo',
      icon: ReceiptText,
      target: 'billing-invoices' as NavPageId,
    },
    {
      label: 'Pending Vendor Payments',
      value: formatINR(257500),
      subtext: 'Awaiting settlement demo',
      icon: CreditCard,
      target: 'monthly-settlements' as NavPageId,
    },
    {
      label: 'Total Sub-Vendor Expenses',
      value: formatINR(37100),
      subtext: 'Cab-tagged claims demo',
      icon: Fuel,
      target: 'daily-cab-expenses' as NavPageId,
    },
  ];

  const siteBusinessDemo = [
    { site: 'Bengaluru Tech Park Hub', trips: 184, km: 5120, business: 245800 },
    { site: 'Hyderabad Financial District', trips: 112, km: 3410, business: 168400 },
    { site: 'Pune Hinjewadi Phase II', trips: 96, km: 2890, business: 129500 },
  ];

  const pendingPaymentsDemo = invoices.filter((i) => i.status !== 'Paid');

  return (
    <div>
      <PageHeader
        title="Operations & Billing Dashboard"
        description="Consolidated overview across operating sites, fleet activity, invoices, and cab settlements."
        demoNotice="Sample demonstration data only — displayed for UI layout preview. Connect Firebase in Command 3 for live records."
        actions={
          <button
            type="button"
            onClick={() => onNavigate('daily-roster-upload')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md shadow-xs transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Upload Daily Roster</span>
          </button>
        }
      />

      {/* 10 Summary Cards */}
      <section aria-label="Key business metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-6">
        {summaryCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.button
              key={card.label}
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: idx * 0.025, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => onNavigate(card.target)}
              className="group text-left bg-white border border-slate-200 rounded-lg p-4 hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md hover:shadow-teal-950/5 transition-all duration-200 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 group-hover:text-teal-900 transition-colors">
                  {card.label}
                </span>
                <span className="w-7 h-7 rounded-md bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white flex items-center justify-center shrink-0 transition-colors duration-200">
                  <Icon className="w-3.5 h-3.5" />
                </span>
              </div>
              <div>
                <p className="text-xl font-semibold text-slate-900 tabular-nums">{card.value}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{card.subtext}</p>
              </div>
            </motion.button>
          );
        })}
      </section>

      {/* Row 1: Site-wise Business & Cab-wise Business Summaries */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden hover:border-teal-200 transition-colors">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Site-Wise Business Summary (Demo)</h2>
              <p className="text-xs text-slate-500">Monthly volume grouped by operating site</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <span>Full Report</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Operating Site</th>
                  <th className="px-4 py-2.5 text-right">Trips</th>
                  <th className="px-4 py-2.5 text-right">Total KM</th>
                  <th className="px-4 py-2.5 text-right">Business (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {siteBusinessDemo.map((row) => (
                  <tr key={row.site} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-medium text-slate-900">{row.site}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{row.trips}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatNumberIN(row.km)} km
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                      {formatINR(row.business)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Cab-Wise Business Summary (Demo)</h2>
              <p className="text-xs text-slate-500">Per-cab gross billing, expenses, and net payable</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('monthly-settlements')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <span>Settlements</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Cab Number</th>
                  <th className="px-4 py-2.5">Sub-Vendor</th>
                  <th className="px-4 py-2.5 text-right">Gross (₹)</th>
                  <th className="px-4 py-2.5 text-right">Expenses (₹)</th>
                  <th className="px-4 py-2.5 text-right">Net (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {DEMO_SETTLEMENTS.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {row.cabNumber}
                    </td>
                    <td className="px-4 py-3 text-slate-700 truncate max-w-[160px]">{row.subVendor}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(row.grossBillingPlaceholder)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-amber-700">
                      {formatINR(row.totalExpensesPlaceholder)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                      {formatINR(row.netPayablePlaceholder)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row 2: Recent Roster Uploads & Recent Trip Records */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Recent Roster Uploads (Demo)</h2>
            <button
              type="button"
              onClick={() => onNavigate('daily-roster-upload')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 whitespace-nowrap transition-colors"
            >
              View All
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {DEMO_ROSTER_UPLOADS.map((upload) => (
              <div key={upload.id} className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-teal-50/35 transition-colors">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{upload.fileName}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {upload.siteName} · {formatDateTimeIST(upload.uploadDate)} · {upload.totalRows} rows
                  </p>
                </div>
                <StatusText status={upload.processingStatus} />
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Recent Trip Records (Demo)</h2>
            <button
              type="button"
              onClick={() => onNavigate('master-trip-sheet')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 whitespace-nowrap transition-colors"
            >
              Open Master Sheet
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Trip Ref</th>
                  <th className="px-4 py-2.5">Cab</th>
                  <th className="px-4 py-2.5">Site</th>
                  <th className="px-4 py-2.5 text-right">KM</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {DEMO_MASTER_TRIPS.map((trip) => (
                  <tr key={trip.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-900 whitespace-nowrap">
                      {trip.tripRef}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {trip.cabNumber}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 truncate max-w-[150px]">{trip.site}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                      {trip.totalKm !== null ? `${trip.totalKm} km` : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusText status={trip.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row 3: Recent Invoices, Pending Payments & Recent Expenses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Invoices (Demo)</h2>
            <button
              type="button"
              onClick={() => onNavigate('billing-invoices')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
            >
              All Invoices
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {invoices.slice(0, 5).map((inv) => (
              <div key={inv.id} className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-teal-50/35 transition-colors">
                <div className="min-w-0">
                  <p className="text-xs font-mono font-semibold text-slate-900">{inv.invoiceNumber}</p>
                  <p className="text-xs text-slate-600 truncate">{inv.clientName}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatINR(inv.amountPlaceholder)}
                  </p>
                  <StatusText status={inv.status} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Pending Payments (Demo)</h2>
            <button
              type="button"
              onClick={() => onNavigate('billing-invoices')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
            >
              Follow Up
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingPaymentsDemo.map((inv) => (
              <div key={inv.id} className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-teal-50/35 transition-colors">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{inv.clientName}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Due {formatDateIST(inv.dueDate)} · {inv.invoiceNumber}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatINR(inv.amountPlaceholder)}
                  </p>
                  <StatusText status={inv.status} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Expenses (Demo)</h2>
            <button
              type="button"
              onClick={() => onNavigate('daily-cab-expenses')}
              className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
            >
              Expense Queue
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {DEMO_EXPENSES.slice(0, 3).map((exp) => (
              <div key={exp.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    <span className="font-mono text-xs">{exp.cabNumber}</span> · {exp.expenseCategory}
                  </p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{exp.description}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatINR(exp.amount)}
                  </p>
                  <StatusText status={exp.approvalStatus} />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
