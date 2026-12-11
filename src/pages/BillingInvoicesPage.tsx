import { useState } from 'react';
import { FileDown, Plus } from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { DEMO_SITES } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { ClientInvoiceRecord, ToastMessage } from '../types/models';
import { formatDateIST, formatINR } from '../utils/formatters';
import { getDocumentTypeLabel, getRateTierLabel } from '../utils/rateCalculations';
import { PrepareInvoiceModal } from '../components/billing/PrepareInvoiceModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface BillingInvoicesPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

function downloadCsvFile(filename: string, rows: string[][]) {
  const csv = rows
    .map((cols) =>
      cols.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
    )
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function BillingInvoicesPage({ onToast }: BillingInvoicesPageProps) {
  const { invoices, setInvoices } = useBillingData();
  const { can, canSite, filterByScope } = usePermissions();
  const [siteFilter, setSiteFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [rateTierFilter, setRateTierFilter] = useState('All');
  const [prepareOpen, setPrepareOpen] = useState(false);
  const [viewing, setViewing] = useState<ClientInvoiceRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientInvoiceRecord | null>(null);

  const scopedInvoices = filterByScope('client_invoices', invoices, (inv) => ({
    siteIdOrName: inv.siteName,
  }));

  const filtered = scopedInvoices.filter((inv) => {
    const tier = inv.rateTier ?? 'client';
    if (rateTierFilter !== 'All' && tier !== rateTierFilter) return false;
    if (siteFilter !== 'All' && inv.siteName !== siteFilter) return false;
    if (statusFilter !== 'All' && inv.status !== statusFilter) return false;
    return true;
  });

  const handleExportRegister = () => {
    if (!can('client_invoices', 'export')) {
      onToast({ type: 'error', title: 'Export permission denied' });
      return;
    }
    const header = [
      'Invoice/Bill Ref',
      'Document Type',
      'Rate Tier',
      'Party',
      'Operating Site',
      'Billing Period',
      'Trips',
      'Total INR',
      'Due Date',
      'Status',
    ];
    const body = filtered.map((inv) => {
      const tier = inv.rateTier ?? 'client';
      return [
        inv.invoiceNumber,
        inv.documentTypeLabel ?? getDocumentTypeLabel(tier),
        getRateTierLabel(tier),
        inv.clientName,
        inv.siteName,
        inv.billingPeriod,
        String(inv.tripCount),
        String(inv.amountPlaceholder),
        inv.dueDate,
        inv.status,
      ];
    });
    downloadCsvFile('fleetledger_billing_register.csv', [header, ...body]);
    onToast({
      type: 'success',
      title: 'Register exported',
      message: `Downloaded ${filtered.length} billing record(s) to CSV.`,
    });
  };

  const handleExportSingleInvoice = (inv: ClientInvoiceRecord) => {
    if (!can('client_invoices', 'export')) {
      onToast({ type: 'error', title: 'Export permission denied' });
      return;
    }
    const tier = inv.rateTier ?? 'client';
    const b = inv.breakdown;
    const rows: string[][] = [
      ['Document Ref', inv.invoiceNumber],
      ['Document Type', inv.documentTypeLabel ?? getDocumentTypeLabel(tier)],
      ['Rate Tier Applied', getRateTierLabel(tier)],
      ['Party', inv.clientName],
      ['Operating Site', inv.siteName],
      ['Billing Period', inv.billingPeriod],
      ['Due Date', inv.dueDate],
      ['Trips', String(inv.tripCount)],
    ];
    if (b) {
      rows.push(
        ['Rate Slab', b.slabName],
        ['Cab Type', b.cabCategory],
        ['Fixed Package Rate (INR)', String(b.appliedFixedAmount)],
        ['Extra KM Rate (INR/km)', String(b.appliedExtraKmRate)],
        ['Base Package Charge (INR)', String(b.baseCharge)],
        ['Billable Extra KM', String(b.billableExtraKm)],
        ['Extra KM Charge (INR)', String(b.extraKmCharge)],
        ['Guard Route Trips', String(b.guardRouteCount ?? 0)],
        ['Guard Route Rate (INR/trip)', String(b.appliedGuardRouteAmount ?? 0)],
        ['Guard Route Charge (INR)', String(b.guardRouteCharge ?? 0)],
        ['Toll Charges (INR)', String(b.tollCharges)],
        ['Subtotal (INR)', String(b.subtotal)],
        [`GST (${b.gstPercent}%)`, String(b.gstAmount)],
        ['Grand Total (INR)', String(b.grandTotal)]
      );
    } else {
      rows.push(['Total Amount (INR)', String(inv.amountPlaceholder)]);
    }
    downloadCsvFile(`${inv.invoiceNumber}_statement.csv`, rows);
    onToast({ type: 'success', title: `Downloaded ${inv.invoiceNumber} statement` });
  };

  const columns: ColumnDef<ClientInvoiceRecord>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice / Bill Ref',
      sortable: true,
      sortValue: (r) => r.invoiceNumber,
      render: (r) => {
        const tier = r.rateTier ?? 'client';
        return (
          <div>
            <p className="font-mono text-xs font-semibold text-slate-900">{r.invoiceNumber}</p>
            <p className="text-xs text-slate-500">
              {r.documentTypeLabel ?? getDocumentTypeLabel(tier)} · {r.billingPeriod}
            </p>
          </div>
        );
      },
    },
    {
      key: 'clientName',
      header: 'Billed / Settled Party',
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => {
        const tier = r.rateTier ?? 'client';
        return (
          <div>
            <p className="font-medium text-slate-900">{r.clientName}</p>
            <p className="text-xs text-teal-700">
              {getRateTierLabel(tier)}
              {r.breakdown?.cabCategory ? ` · ${r.breakdown.cabCategory}` : ''}
            </p>
          </div>
        );
      },
    },
    {
      key: 'siteName',
      header: 'Operating Site',
      render: (r) => <span className="text-xs">{r.siteName}</span>,
    },
    {
      key: 'tripCount',
      header: 'Trips',
      align: 'right',
      render: (r) => <span className="tabular-nums">{r.tripCount}</span>,
    },
    {
      key: 'amountPlaceholder',
      header: 'Amount (₹)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.amountPlaceholder,
      render: (r) => (
        <span className="tabular-nums font-semibold text-slate-900">
          {formatINR(r.amountPlaceholder)}
        </span>
      ),
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      sortable: true,
      sortValue: (r) => r.dueDate,
      render: (r) => <span className="tabular-nums text-xs">{formatDateIST(r.dueDate)}</span>,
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
        title="Billing & Invoices"
        description="Prepare Client Invoices, Vendor Bills, and Sub-Vendor Bills within your assigned operating sites."
        demoNotice="Choose Client Rates, Vendor Rates, or Sub-Vendor Rates inside Prepare Billing Batch to calculate bills from your configured Rate Slabs."
        actions={
          <>
            {can('client_invoices', 'export') && (
              <button
                type="button"
                onClick={handleExportRegister}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" />
                <span>Export Register</span>
              </button>
            )}
            {can('client_invoices', 'create') && (
              <button
                type="button"
                onClick={() => setPrepareOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Prepare Billing Batch</span>
              </button>
            )}
          </>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search invoice/bill ref, party name, or site..."
        searchFilter={(row, q) =>
          row.invoiceNumber.toLowerCase().includes(q) ||
          row.clientName.toLowerCase().includes(q) ||
          row.siteName.toLowerCase().includes(q)
        }
        filterControls={
          <>
            <select
              aria-label="Filter invoices by rate tier"
              value={rateTierFilter}
              onChange={(e) => setRateTierFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Rate Tiers</option>
              <option value="client">Client Rates</option>
              <option value="vendor">Vendor Rates</option>
              <option value="subVendor">Sub-Vendor Rates</option>
            </select>
            <select
              aria-label="Filter invoices by site"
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
            <select
              aria-label="Filter invoices by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Issued (Locked)">Issued (Locked)</option>
              <option value="Paid">Paid</option>
              <option value="Overdue">Overdue</option>
            </select>
          </>
        }
        onView={(r) => setViewing(r)}
        onDelete={can('client_invoices', 'delete') ? (r) => setDeleteTarget(r) : undefined}
      />

      <PrepareInvoiceModal
        open={prepareOpen}
        onClose={() => setPrepareOpen(false)}
        onToast={onToast}
        onGenerated={(created) => setViewing(created)}
      />

      <Modal
        open={Boolean(viewing)}
        title={`${viewing?.documentTypeLabel ?? getDocumentTypeLabel(viewing?.rateTier ?? 'client')} — ${viewing?.invoiceNumber ?? ''}`}
        subtitle={
          viewing
            ? `Calculated with ${getRateTierLabel(viewing.rateTier ?? 'client')}`
            : undefined
        }
        onClose={() => setViewing(null)}
        maxWidthClass="max-w-xl"
      >
        {viewing && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs text-slate-500">Party</dt>
                <dd className="font-medium mt-0.5">{viewing.clientName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Operating Site</dt>
                <dd className="mt-0.5">{viewing.siteName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Billing Period & Due Date</dt>
                <dd className="tabular-nums mt-0.5">
                  {viewing.billingPeriod} · Due {formatDateIST(viewing.dueDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={viewing.status} />
                </dd>
              </div>
            </dl>

            {viewing.breakdown ? (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Slab: <strong className="text-slate-900">{viewing.breakdown.slabName}</strong> ·{' '}
                    <strong className="text-teal-800">{viewing.breakdown.cabCategory}</strong>
                  </span>
                  <span className="tabular-nums">
                    {formatINR(viewing.breakdown.appliedFixedAmount)} fixed +{' '}
                    {formatINR(viewing.breakdown.appliedExtraKmRate)}/km
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  <div className="px-4 py-2.5 flex justify-between">
                    <span className="text-slate-600">
                      Base Charge ({viewing.tripCount} trips ×{' '}
                      {formatINR(viewing.breakdown.appliedFixedAmount)})
                    </span>
                    <span className="tabular-nums font-medium text-slate-900">
                      {formatINR(viewing.breakdown.baseCharge)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between">
                    <span className="text-slate-600">
                      Extra KM Charge ({viewing.breakdown.billableExtraKm} km ×{' '}
                      {formatINR(viewing.breakdown.appliedExtraKmRate)}/km)
                    </span>
                    <span className="tabular-nums font-medium text-slate-900">
                      {formatINR(viewing.breakdown.extraKmCharge)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between">
                    <span className="text-slate-600">
                      Guard Route ({viewing.breakdown.guardRouteCount ?? 0} trips ×{' '}
                      {formatINR(viewing.breakdown.appliedGuardRouteAmount ?? 0)})
                    </span>
                    <span className="tabular-nums font-medium text-slate-900">
                      {formatINR(viewing.breakdown.guardRouteCharge ?? 0)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between">
                    <span className="text-slate-600">Toll Pass-Through</span>
                    <span className="tabular-nums font-medium text-slate-900">
                      {formatINR(viewing.breakdown.tollCharges)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between">
                    <span className="text-slate-600">
                      GST ({viewing.breakdown.gstPercent}%)
                    </span>
                    <span className="tabular-nums font-medium text-slate-900">
                      {formatINR(viewing.breakdown.gstAmount)}
                    </span>
                  </div>
                  <div className="px-4 py-3 flex justify-between bg-teal-50/60">
                    <span className="font-semibold text-teal-900">Grand Total</span>
                    <span className="text-sm font-semibold tabular-nums text-teal-900">
                      {formatINR(viewing.breakdown.grandTotal)}
                    </span>
                  </div>
                </div>
                {viewing.breakdown.selectedTripRefs &&
                  viewing.breakdown.selectedTripRefs.length > 0 && (
                    <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
                      Included Trips: {viewing.breakdown.selectedTripRefs.join(', ')}
                    </div>
                  )}
              </div>
            ) : (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-xs text-slate-600">
                <span>Sample preview total ({viewing.tripCount} trips)</span>
                <span className="text-sm font-semibold tabular-nums text-slate-900">
                  {formatINR(viewing.amountPlaceholder)}
                </span>
              </div>
            )}

            {can('client_invoices', 'export') && (
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleExportSingleInvoice(viewing)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
                >
                  <FileDown className="w-4 h-4" />
                  <span>Download CSV Statement</span>
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Invoice / Bill Draft?"
        description={`Remove ${deleteTarget?.invoiceNumber}? Note: Issued documents are locked in production.`}
        confirmLabel="Remove"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setInvoices((prev) => prev.filter((i) => i.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Billing record removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
