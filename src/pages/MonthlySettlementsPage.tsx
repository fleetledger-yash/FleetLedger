import { useState } from 'react';
import { FileDown } from 'lucide-react';
import { DEMO_SETTLEMENTS, DEMO_SITES, DEMO_SUB_VENDORS } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { MonthlySettlementRecord, ToastMessage } from '../types/models';
import { formatINR } from '../utils/formatters';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface MonthlySettlementsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function MonthlySettlementsPage({ onToast }: MonthlySettlementsPageProps) {
  const { can, canSite, filterByScope } = usePermissions();
  const [settlements, setSettlements] = useState<MonthlySettlementRecord[]>(DEMO_SETTLEMENTS);
  const [siteFilter, setSiteFilter] = useState('All');
  const [monthFilter, setMonthFilter] = useState('All');
  const [viewing, setViewing] = useState<MonthlySettlementRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MonthlySettlementRecord | null>(null);

  const scopedSettlements = filterByScope('monthly_settlements', settlements, (s) => {
    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === s.subVendor);
    return {
      siteIdOrName: s.site,
      vendorIdOrName: sub?.parentVendorName ?? null,
      subVendorIdOrName: s.subVendor,
    };
  });

  const filtered = scopedSettlements.filter((s) => {
    if (siteFilter !== 'All' && s.site !== siteFilter) return false;
    if (monthFilter !== 'All' && s.month !== monthFilter) return false;
    return true;
  });

  const columns: ColumnDef<MonthlySettlementRecord>[] = [
    {
      key: 'month',
      header: 'Month',
      sortable: true,
      sortValue: (r) => r.month,
      render: (r) => <span className="font-medium text-slate-900 whitespace-nowrap">{r.month}</span>,
    },
    {
      key: 'site',
      header: 'Site',
      sortable: true,
      sortValue: (r) => r.site,
      render: (r) => <span className="text-xs">{r.site}</span>,
    },
    {
      key: 'cabNumber',
      header: 'Cab Number',
      sortable: true,
      sortValue: (r) => r.cabNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{r.cabNumber}</p>
          <p className="text-[11px] text-slate-500">{r.subVendor}</p>
        </div>
      ),
    },
    {
      key: 'grossBillingPlaceholder',
      header: 'Gross Billing (₹)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.grossBillingPlaceholder,
      render: (r) => <span className="tabular-nums">{formatINR(r.grossBillingPlaceholder)}</span>,
    },
    {
      key: 'totalExpensesPlaceholder',
      header: 'Total Expenses (₹)',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-slate-700">{formatINR(r.totalExpensesPlaceholder)}</span>
      ),
    },
    {
      key: 'deductionsPlaceholder',
      header: 'Deductions (₹)',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-amber-700">{formatINR(r.deductionsPlaceholder)}</span>
      ),
    },
    {
      key: 'netPayablePlaceholder',
      header: 'Net Payable (₹)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.netPayablePlaceholder,
      render: (r) => (
        <span className="tabular-nums font-semibold text-slate-900">
          {formatINR(r.netPayablePlaceholder)}
        </span>
      ),
    },
    {
      key: 'settlementStatus',
      header: 'Status',
      render: (r) => <StatusText status={r.settlementStatus} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Monthly Settlements"
        description="Cab-by-cab monthly settlement ledger scoped strictly to permitted sites and partner accounts."
        demoNotice="Approved monthly expenses deduct strictly from the same cab's earnings; vendor/sub-vendor visibility stays isolated."
        actions={
          can('monthly_settlements', 'export') ? (
            <button
              type="button"
              onClick={() =>
                onToast({
                  type: 'info',
                  title: 'Settlement Export',
                  message: `Prepared CSV/Excel settlement export for ${filtered.length} authorized cab ledger(s).`,
                })
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              <span>Export Settlements</span>
            </button>
          ) : undefined
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search cab number, sub-vendor, site, or month..."
        searchFilter={(row, q) =>
          row.cabNumber.toLowerCase().includes(q) ||
          row.subVendor.toLowerCase().includes(q) ||
          row.site.toLowerCase().includes(q)
        }
        filterControls={
          <>
            <select
              aria-label="Filter settlements by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Months</option>
              <option value="Nov 2026">Nov 2026</option>
              <option value="Dec 2026">Dec 2026</option>
            </select>
            <select
              aria-label="Filter settlements by site"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Permitted Sites</option>
              {DEMO_SITES.filter((s) => canSite(s.id)).map((s) => (
                <option key={s.id} value={s.siteName}>
                  {s.siteName}
                </option>
              ))}
            </select>
          </>
        }
        onView={(r) => setViewing(r)}
        onDelete={can('monthly_settlements', 'delete') ? (r) => setDeleteTarget(r) : undefined}
      />

      <Modal
        open={Boolean(viewing)}
        title={`Cab Settlement Breakdown — ${viewing?.cabNumber ?? ''}`}
        subtitle={`${viewing?.month ?? ''} · ${viewing?.subVendor ?? ''}`}
        onClose={() => setViewing(null)}
      >
        {viewing && (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Site</span>
              <span className="font-medium text-slate-900">{viewing.site}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Completed Trips</span>
              <span className="tabular-nums font-medium">{viewing.tripCount}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Gross Cab Billing</span>
              <span className="tabular-nums font-medium">{formatINR(viewing.grossBillingPlaceholder)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Approved Cab Expenses</span>
              <span className="tabular-nums text-amber-700">
                − {formatINR(viewing.totalExpensesPlaceholder)}
              </span>
            </div>
            <div className="flex justify-between py-2 font-semibold text-base">
              <span className="text-slate-900">Net Cab Payable</span>
              <span className="tabular-nums text-slate-900">{formatINR(viewing.netPayablePlaceholder)}</span>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Settlement Preview?"
        description={`Remove settlement entry for cab ${deleteTarget?.cabNumber} (${deleteTarget?.month})?`}
        confirmLabel="Remove"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && can('monthly_settlements', 'delete')) {
            setSettlements((prev) => prev.filter((s) => s.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Settlement entry removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
