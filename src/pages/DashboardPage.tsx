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
import { usePermissions } from '../security/usePermissions';
import { NavPageId } from '../types/models';
import { formatDateIST, formatDateTimeIST, formatINR, formatNumberIN } from '../utils/formatters';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface DashboardPageProps {
  onNavigate: (page: NavPageId) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { invoices } = useBillingData();
  const { can, canSite, canVisitPage, filterByScope } = usePermissions();

  const scopedSites = DEMO_SITES.filter((s) => canSite(s.id));
  const scopedClients = filterByScope('clients', DEMO_CLIENTS, (c) => ({
    siteIdsOrNames: c.operatingSites,
  }));
  const scopedVendors = filterByScope('vendors_sub_vendors', DEMO_VENDORS, (v) => ({
    siteIdsOrNames: v.linkedSites,
    vendorIdOrName: v.vendorName,
  }));
  const scopedSubVendors = filterByScope('vendors_sub_vendors', DEMO_SUB_VENDORS, (sv) => ({
    siteIdsOrNames: sv.permittedSites,
    vendorIdOrName: sv.parentVendorName,
    subVendorIdOrName: sv.subVendorName,
  }));
  const scopedCabs = filterByScope('cabs', DEMO_CABS, (c) => {
    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === c.ownerName);
    return {
      siteIdsOrNames: c.permittedSites,
      vendorIdOrName: sub?.parentVendorName ?? (c.ownerType === 'Vendor' ? c.ownerName : null),
      subVendorIdOrName: c.ownerType === 'Sub-Vendor' ? c.ownerName : null,
      ownerType: c.ownerType,
      ownerName: c.ownerName,
    };
  });
  const scopedTrips = filterByScope('master_trips', DEMO_MASTER_TRIPS, (t) => ({
    siteIdOrName: t.site,
    vendorIdOrName: t.vendor,
    subVendorIdOrName: t.subVendor,
  }));
  const scopedRosters = filterByScope('daily_rosters', DEMO_ROSTER_UPLOADS, (u) => ({
    siteIdOrName: u.siteName,
  }));
  const scopedInvoices = filterByScope('client_invoices', invoices, (inv) => ({
    siteIdOrName: inv.siteName,
  }));
  const scopedSettlements = filterByScope('monthly_settlements', DEMO_SETTLEMENTS, (s) => {
    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === s.subVendor);
    return {
      siteIdOrName: s.site,
      vendorIdOrName: sub?.parentVendorName ?? null,
      subVendorIdOrName: s.subVendor,
    };
  });
  const scopedExpenses = filterByScope('daily_expenses', DEMO_EXPENSES, (e) => {
    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === e.subVendor);
    return {
      siteIdOrName: e.siteName,
      vendorIdOrName: sub?.parentVendorName ?? null,
      subVendorIdOrName: e.subVendor,
    };
  });

  const totalPendingClientAmount = scopedInvoices
    .filter((i) => i.status !== 'Paid')
    .reduce((sum, i) => sum + i.amountPlaceholder, 0);
  const totalSettlementNet = scopedSettlements.reduce((sum, s) => sum + s.netPayablePlaceholder, 0);
  const totalExpensesAmount = scopedExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalInvoicesAmount = scopedInvoices.reduce((sum, i) => sum + i.amountPlaceholder, 0);

  const summaryCards = [
    {
      visible: can('organizations_sites', 'read'),
      label: 'Permitted Sites',
      value: formatNumberIN(scopedSites.length),
      subtext: 'Assigned operating hubs',
      icon: MapPin,
      target: 'site-management' as NavPageId,
    },
    {
      visible: can('clients', 'read'),
      label: 'Total Clients',
      value: formatNumberIN(scopedClients.length),
      subtext: 'Site-scoped corporate accounts',
      icon: Building2,
      target: 'client-management' as NavPageId,
    },
    {
      visible: can('vendors_sub_vendors', 'read'),
      label: 'Vendors',
      value: formatNumberIN(scopedVendors.length),
      subtext: 'Permitted master partners',
      icon: Truck,
      target: 'vendor-management' as NavPageId,
    },
    {
      visible: can('vendors_sub_vendors', 'read'),
      label: 'Sub-Vendors',
      value: formatNumberIN(scopedSubVendors.length),
      subtext: 'Authorized cab owners',
      icon: UsersRound,
      target: 'sub-vendor-management' as NavPageId,
    },
    {
      visible: can('cabs', 'read'),
      label: 'Registered Cabs',
      value: formatNumberIN(scopedCabs.length),
      subtext: 'In your permitted scope',
      icon: Car,
      target: 'cab-management' as NavPageId,
    },
    {
      visible: can('master_trips', 'read'),
      label: 'Visible Trips',
      value: formatNumberIN(scopedTrips.length),
      subtext: 'Scoped operational trips',
      icon: ClipboardList,
      target: 'master-trip-sheet' as NavPageId,
    },
    {
      visible: can('client_invoices', 'read'),
      label: 'Scoped Billing Total',
      value: formatINR(totalInvoicesAmount),
      subtext: 'Assigned site invoices',
      icon: IndianRupee,
      target: 'billing-invoices' as NavPageId,
    },
    {
      visible: can('client_invoices', 'read'),
      label: 'Pending Client Payments',
      value: formatINR(totalPendingClientAmount),
      subtext: 'Open site invoices',
      icon: ReceiptText,
      target: 'billing-invoices' as NavPageId,
    },
    {
      visible: can('monthly_settlements', 'read'),
      label: 'Cab Net Settlements',
      value: formatINR(totalSettlementNet),
      subtext: 'Permitted monthly settlements',
      icon: CreditCard,
      target: 'monthly-settlements' as NavPageId,
    },
    {
      visible: can('daily_expenses', 'read'),
      label: 'Cab Expense Claims',
      value: formatINR(totalExpensesAmount),
      subtext: 'Scoped cab-tagged claims',
      icon: Fuel,
      target: 'daily-cab-expenses' as NavPageId,
    },
  ].filter((c) => c.visible);

  const siteBusinessDemo = [
    { site: 'Bengaluru Tech Park Hub', trips: 184, km: 5120, business: 245800 },
    { site: 'Hyderabad Financial District', trips: 112, km: 3410, business: 168400 },
    { site: 'Pune Hinjewadi Phase II', trips: 96, km: 2890, business: 129500 },
  ].filter((row) => canSite(row.site));

  const pendingPaymentsDemo = scopedInvoices.filter((i) => i.status !== 'Paid');

  return (
    <div>
      <PageHeader
        title="Operations & Billing Dashboard"
        description="Consolidated overview filtered strictly by your active role, assigned operating sites, and linked partner account."
        actions={
          can('daily_rosters', 'create') ? (
            <button
              type="button"
              onClick={() => onNavigate('daily-roster-upload')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md shadow-xs transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Upload Daily Roster</span>
            </button>
          ) : undefined
        }
      />

      {/* Role & Site Scoped Summary Cards */}
      <section aria-label="Key business metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-6">
        {summaryCards.map((card, idx) => {
          const Icon = card.icon;
          const clickable = canVisitPage(card.target);
          return (
            <motion.button
              key={card.label}
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: idx * 0.025, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => clickable && onNavigate(card.target)}
              className={`group text-left bg-white border border-slate-200 rounded-lg p-4 transition-all duration-200 flex flex-col justify-between gap-3 ${
                clickable
                  ? 'hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md hover:shadow-teal-950/5 cursor-pointer'
                  : 'cursor-default'
              }`}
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

      {/* Row 1: Site-wise Business & Cab-wise Settlement Summaries */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
        {can('organizations_sites', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden hover:border-teal-200 transition-colors">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Site-Wise Business Summary</h2>
                <p className="text-xs text-slate-500">Monthly volume for your assigned sites</p>
              </div>
              {canVisitPage('reports') && (
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <span>Full Report</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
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
                  {siteBusinessDemo.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-xs text-slate-500">
                        No assigned site metrics available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {can('monthly_settlements', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Cab-Wise Settlement Summary</h2>
                <p className="text-xs text-slate-500">Per-cab gross billing, expenses, and net payable</p>
              </div>
              {canVisitPage('monthly-settlements') && (
                <button
                  type="button"
                  onClick={() => onNavigate('monthly-settlements')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <span>Settlements</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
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
                  {scopedSettlements.map((row) => (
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
                  {scopedSettlements.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                        No settlement records in your scope.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* Row 2: Recent Roster Uploads & Recent Trip Records */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mb-6">
        {can('daily_rosters', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Recent Roster Uploads</h2>
              {canVisitPage('daily-roster-upload') && (
                <button
                  type="button"
                  onClick={() => onNavigate('daily-roster-upload')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 whitespace-nowrap transition-colors"
                >
                  View All
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {scopedRosters.map((upload) => (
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
              {scopedRosters.length === 0 && (
                <p className="px-5 py-6 text-xs text-slate-500 text-center">No roster uploads for assigned sites.</p>
              )}
            </div>
          </section>
        )}

        {can('master_trips', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Recent Trip Records</h2>
              {canVisitPage('master-trip-sheet') && (
                <button
                  type="button"
                  onClick={() => onNavigate('master-trip-sheet')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 whitespace-nowrap transition-colors"
                >
                  Open Master Sheet
                </button>
              )}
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
                  {scopedTrips.map((trip) => (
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
                  {scopedTrips.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                        No trip records in your authorized scope.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* Row 3: Recent Invoices, Pending Payments & Recent Expenses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {can('client_invoices', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent Invoices</h2>
              {canVisitPage('billing-invoices') && (
                <button
                  type="button"
                  onClick={() => onNavigate('billing-invoices')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
                >
                  All Invoices
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {scopedInvoices.slice(0, 5).map((inv) => (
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
              {scopedInvoices.length === 0 && (
                <p className="px-5 py-6 text-xs text-slate-500 text-center">No invoices for assigned sites.</p>
              )}
            </div>
          </section>
        )}

        {can('client_invoices', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Pending Payments</h2>
              {canVisitPage('billing-invoices') && (
                <button
                  type="button"
                  onClick={() => onNavigate('billing-invoices')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
                >
                  Follow Up
                </button>
              )}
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
              {pendingPaymentsDemo.length === 0 && (
                <p className="px-5 py-6 text-xs text-slate-500 text-center">No pending client payments.</p>
              )}
            </div>
          </section>
        )}

        {can('daily_expenses', 'read') && (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent Expenses</h2>
              {canVisitPage('daily-cab-expenses') && (
                <button
                  type="button"
                  onClick={() => onNavigate('daily-cab-expenses')}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
                >
                  Expense Queue
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {scopedExpenses.slice(0, 3).map((exp) => (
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
              {scopedExpenses.length === 0 && (
                <p className="px-5 py-6 text-xs text-slate-500 text-center">No cab expenses in scope.</p>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
