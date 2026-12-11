import { useState } from 'react';
import { FileDown, Plus } from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { DEMO_SITES, DEMO_SUB_VENDORS } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { SubVendorBillRecord, ToastMessage } from '../types/models';
import { formatINR } from '../utils/formatters';
import { PrepareInvoiceModal } from '../components/billing/PrepareInvoiceModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface SubVendorBillsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function SubVendorBillsPage({ onToast }: SubVendorBillsPageProps) {
  const { subVendorBills: bills, setSubVendorBills: setBills } = useBillingData();
  const { can, canSite, filterByScope } = usePermissions();
  const [siteFilter, setSiteFilter] = useState('All');
  const [prepareOpen, setPrepareOpen] = useState(false);
  const [viewing, setViewing] = useState<SubVendorBillRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SubVendorBillRecord | null>(null);

  const scopedBills = filterByScope('vendor_bills', bills, (b) => {
    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === b.subVendorName);
    return {
      siteIdOrName: b.siteName,
      vendorIdOrName: sub?.parentVendorName ?? null,
      subVendorIdOrName: b.subVendorName,
    };
  });

  const filtered =
    siteFilter === 'All' ? scopedBills : scopedBills.filter((b) => b.siteName === siteFilter);

  const handleExportStatements = () => {
    if (!can('vendor_bills', 'export')) {
      onToast({ type: 'error', title: 'Export permission denied' });
      return;
    }
    const header = [
      'Bill Ref',
      'Sub-Vendor',
      'Primary Site',
      'Billing Period',
      'Cabs',
      'Trips',
      'Gross Amount INR',
      'Status',
    ];
    const rows = filtered.map((b) => [
      b.billNumber,
      b.subVendorName,
      b.siteName,
      b.billingPeriod,
      String(b.cabCount),
      String(b.tripCount),
      String(b.grossAmountPlaceholder),
      b.status,
    ]);
    const csv = [header, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sub_vendor_bills.csv';
    a.click();
    URL.revokeObjectURL(url);
    onToast({
      type: 'success',
      title: 'Sub-Vendor statements exported',
      message: `Downloaded ${filtered.length} statement(s) to CSV.`,
    });
  };

  const columns: ColumnDef<SubVendorBillRecord>[] = [
    {
      key: 'billNumber',
      header: 'Bill Reference',
      sortable: true,
      sortValue: (r) => r.billNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{r.billNumber}</p>
          <p className="text-xs text-slate-500">{r.billingPeriod}</p>
        </div>
      ),
    },
    {
      key: 'subVendorName',
      header: 'Sub-Vendor',
      sortable: true,
      sortValue: (r) => r.subVendorName,
      render: (r) => <span className="font-medium text-slate-900">{r.subVendorName}</span>,
    },
    {
      key: 'siteName',
      header: 'Primary Site',
      render: (r) => <span className="text-xs">{r.siteName}</span>,
    },
    {
      key: 'counts',
      header: 'Cabs / Trips',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-xs">
          {r.cabCount} Cabs · {r.tripCount} Trips
        </span>
      ),
    },
    {
      key: 'grossAmountPlaceholder',
      header: 'Gross Earnings (₹)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.grossAmountPlaceholder,
      render: (r) => (
        <span className="tabular-nums font-semibold text-slate-900">
          {formatINR(r.grossAmountPlaceholder)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusText status={r.status} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sub-Vendor Bills"
        description="Track and view vendor/sub-vendor gross trip earnings scoped strictly by site and partner account."
        demoNotice="Vendor and Sub-Vendor users view only statements linked to their own account and permitted sites."
        actions={
          <>
            {can('vendor_bills', 'export') && (
              <button
                type="button"
                onClick={handleExportStatements}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap transition-colors"
              >
                <FileDown className="w-4 h-4" />
                <span>Export Statements</span>
              </button>
            )}
            {can('vendor_bills', 'create') && (
              <button
                type="button"
                onClick={() => setPrepareOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap transition-colors shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Generate Sub-Vendor Bill</span>
              </button>
            )}
          </>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search bill reference or sub-vendor..."
        searchFilter={(row, q) =>
          row.billNumber.toLowerCase().includes(q) || row.subVendorName.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter sub-vendor bills by site"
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
        }
        onView={(r) => setViewing(r)}
        onDelete={can('vendor_bills', 'delete') ? (r) => setDeleteTarget(r) : undefined}
      />

      <PrepareInvoiceModal
        open={prepareOpen}
        defaultRateTier="subVendor"
        onClose={() => setPrepareOpen(false)}
        onToast={onToast}
      />

      <Modal
        open={Boolean(viewing)}
        title={`Sub-Vendor Statement — ${viewing?.billNumber ?? ''}`}
        onClose={() => setViewing(null)}
        maxWidthClass="max-w-lg"
      >
        {viewing && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs text-slate-500">Sub-Vendor</dt>
                <dd className="font-medium mt-0.5">{viewing.subVendorName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Period</dt>
                <dd className="mt-0.5">{viewing.billingPeriod}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Registered Cabs Included</dt>
                <dd className="tabular-nums mt-0.5">{viewing.cabCount}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Gross Earnings</dt>
                <dd className="font-semibold tabular-nums mt-0.5">
                  {formatINR(viewing.grossAmountPlaceholder)}
                </dd>
              </div>
            </dl>

            {viewing.breakdown && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                <div className="px-3.5 py-2 bg-slate-50 flex justify-between text-slate-600">
                  <span>
                    Slab: {viewing.breakdown.slabName} ({viewing.breakdown.cabCategory})
                  </span>
                  <span className="tabular-nums">
                    {formatINR(viewing.breakdown.appliedFixedAmount)} +{' '}
                    {formatINR(viewing.breakdown.appliedExtraKmRate)}/km
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-600">Base Charge ({viewing.tripCount} trips)</span>
                  <span className="tabular-nums font-medium">
                    {formatINR(viewing.breakdown.baseCharge)}
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-600">
                    Extra KM ({viewing.breakdown.billableExtraKm} km)
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatINR(viewing.breakdown.extraKmCharge)}
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-600">
                    Guard Route ({viewing.breakdown.guardRouteCount ?? 0} trips ×{' '}
                    {formatINR(viewing.breakdown.appliedGuardRouteAmount ?? 0)})
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatINR(viewing.breakdown.guardRouteCharge ?? 0)}
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-slate-600">Toll Charges</span>
                  <span className="tabular-nums font-medium">
                    {formatINR(viewing.breakdown.tollCharges)}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between bg-teal-50/60 font-semibold text-teal-900">
                  <span>Total Payable</span>
                  <span className="tabular-nums">
                    {formatINR(viewing.breakdown.grandTotal)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Sub-Vendor Bill Draft?"
        description={`Remove ${deleteTarget?.billNumber} for ${deleteTarget?.subVendorName}?`}
        confirmLabel="Remove"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && can('vendor_bills', 'delete')) {
            setBills((prev) => prev.filter((b) => b.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Sub-Vendor bill entry removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
