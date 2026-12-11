import { useState } from 'react';
import { Map, ReceiptIndianRupee, Upload } from 'lucide-react';
import { DEMO_FINAL_TRIPS, DEMO_SITES } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { FinalTripRecord, ToastMessage } from '../types/models';
import { formatDateIST, formatINR } from '../utils/formatters';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface FinalTripSheetPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function FinalTripSheetPage({ onToast }: FinalTripSheetPageProps) {
  const { can, canSite, filterByScope } = usePermissions();
  const [finalTrips, setFinalTrips] = useState<FinalTripRecord[]>(DEMO_FINAL_TRIPS);
  const [siteFilter, setSiteFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [editingTollTrip, setEditingTollTrip] = useState<FinalTripRecord | null>(null);
  const [tollInput, setTollInput] = useState('');
  const [guardInput, setGuardInput] = useState(false);
  const [viewingTrip, setViewingTrip] = useState<FinalTripRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinalTripRecord | null>(null);

  const openTollEdit = (trip: FinalTripRecord) => {
    if (!can('toll_entries', 'update')) {
      onToast({ type: 'error', title: 'Permission denied', message: 'Your role cannot edit toll entries.' });
      return;
    }
    setEditingTollTrip(trip);
    setTollInput(trip.tollCharges !== null ? String(trip.tollCharges) : '');
    setGuardInput(trip.hasGuardRoute === true);
  };

  const handleSaveToll = () => {
    if (!editingTollTrip) return;
    if (!can('toll_entries', 'update') || !canSite(editingTollTrip.site)) {
      onToast({ type: 'error', title: 'Toll edit permission denied for this site' });
      return;
    }
    const numeric = tollInput.trim() === '' ? 0 : Number(tollInput);
    if (Number.isNaN(numeric) || numeric < 0) {
      onToast({ type: 'error', title: 'Invalid toll amount', message: 'Enter a valid non-negative INR value.' });
      return;
    }
    setFinalTrips((prev) =>
      prev.map((t) =>
        t.id === editingTollTrip.id ? { ...t, tollCharges: numeric, hasGuardRoute: guardInput } : t
      )
    );
    setEditingTollTrip(null);
    onToast({ type: 'success', title: 'Toll & Guard Route status updated' });
  };

  const scopedTrips = filterByScope('km_calculations', finalTrips, (t) => ({
    siteIdOrName: t.site,
  }));

  const filtered = scopedTrips.filter((t) => {
    if (siteFilter !== 'All' && t.site !== siteFilter) return false;
    if (statusFilter !== 'All' && t.billingStatus !== statusFilter) return false;
    return true;
  });

  const columns: ColumnDef<FinalTripRecord>[] = [
    {
      key: 'date',
      header: 'Trip Ref & Date',
      sortable: true,
      sortValue: (r) => r.date,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{r.tripRef}</p>
          <p className="text-xs text-slate-500 tabular-nums">{formatDateIST(r.date)}</p>
        </div>
      ),
    },
    {
      key: 'site',
      header: 'Site',
      sortable: true,
      sortValue: (r) => r.site,
      render: (r) => <span className="text-xs font-medium text-slate-800">{r.site}</span>,
    },
    {
      key: 'cabNumber',
      header: 'Cab Number',
      sortable: true,
      sortValue: (r) => r.cabNumber,
      render: (r) => <span className="font-mono text-xs font-semibold text-slate-900">{r.cabNumber}</span>,
    },
    {
      key: 'pickupDrop',
      header: 'Route',
      render: (r) => (
        <div>
          <span className="text-xs text-slate-600">{r.pickupDrop}</span>
          {r.hasGuardRoute && (
            <p className="text-[11px] font-medium text-teal-700 mt-0.5">Guard Route (Roster)</p>
          )}
        </div>
      ),
    },
    {
      key: 'googleMapsKm',
      header: 'Google Maps KM',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.googleMapsKm ?? 0,
      render: (r) => (
        <span className="tabular-nums">{r.googleMapsKm !== null ? `${r.googleMapsKm} km` : '—'}</span>
      ),
    },
    {
      key: 'extraKm',
      header: 'Extra KM',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-slate-600">
          {r.extraKm !== null ? `+${r.extraKm} km` : '—'}
        </span>
      ),
    },
    {
      key: 'approvedKm',
      header: 'Approved KM',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.approvedKm ?? 0,
      render: (r) => (
        <span className="tabular-nums font-semibold text-slate-900">
          {r.approvedKm !== null ? `${r.approvedKm} km` : '—'}
        </span>
      ),
    },
    {
      key: 'tollCharges',
      header: 'Toll Charges (₹)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.tollCharges ?? 0,
      render: (r) => <span className="tabular-nums font-medium">{formatINR(r.tollCharges)}</span>,
    },
    {
      key: 'billingStatus',
      header: 'Billing Status',
      render: (r) => <StatusText status={r.billingStatus} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Final Trip Sheet"
        description="Finalized trip sheet showing Google Maps route KM, extra KM buffer, manual toll charges, and site-scoped billing readiness."
        demoNotice="Records and toll/KM actions are enforced strictly by role permissions and assigned sites."
        actions={
          <>
            {can('km_calculations', 'create') && (
              <button
                type="button"
                onClick={() =>
                  onToast({
                    type: 'info',
                    title: 'Google Maps Route Lookup',
                    message: `Checking permitted route KM for ${filtered.length} site-scoped trip(s).`,
                  })
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                <Map className="w-4 h-4" />
                <span>Fetch Maps KM</span>
              </button>
            )}
            {can('km_calculations', 'update') && (
              <button
                type="button"
                onClick={() =>
                  onToast({
                    type: 'info',
                    title: 'Final Sheet Re-Upload',
                    message: 'Updated Excel reconciliation workflow is restricted to your assigned sites.',
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Upload className="w-4 h-4" />
                <span>Re-Upload Final Sheet</span>
              </button>
            )}
          </>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search trip ref, cab number, site, or route..."
        searchFilter={(row, q) =>
          row.tripRef.toLowerCase().includes(q) ||
          row.cabNumber.toLowerCase().includes(q) ||
          row.site.toLowerCase().includes(q) ||
          row.pickupDrop.toLowerCase().includes(q)
        }
        filterControls={
          <>
            <select
              aria-label="Filter by site"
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
              aria-label="Filter by billing status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Billing Statuses</option>
              <option value="Pending Review">Pending Review</option>
              <option value="Ready for Billing">Ready for Billing</option>
              <option value="Billed & Locked">Billed & Locked</option>
            </select>
          </>
        }
        extraRowActions={(row) =>
          can('toll_entries', 'update') ? (
            <button
              type="button"
              onClick={() => openTollEdit(row)}
              title="Manual Toll Entry"
              aria-label="Enter toll charge"
              className="p-1.5 text-slate-500 hover:text-teal-600 hover:bg-teal-50 rounded transition-colors"
            >
              <ReceiptIndianRupee className="w-4 h-4" />
            </button>
          ) : null
        }
        onView={(r) => setViewingTrip(r)}
        onEdit={can('toll_entries', 'update') ? openTollEdit : undefined}
        onDelete={can('km_calculations', 'delete') ? (r) => setDeleteTarget(r) : undefined}
      />

      <Modal
        open={Boolean(editingTollTrip)}
        title={`Manual Toll Entry — ${editingTollTrip?.tripRef ?? ''}`}
        subtitle={`Cab ${editingTollTrip?.cabNumber ?? ''} · ${editingTollTrip?.site ?? ''}`}
        onClose={() => setEditingTollTrip(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Toll Charge Amount (INR ₹)
            </label>
            <input
              type="number"
              min="0"
              value={tollInput}
              onChange={(e) => setTollInput(e.target.value)}
              placeholder="Enter manual toll amount"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={guardInput}
              onChange={(e) => setGuardInput(e.target.checked)}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            <span>Guard Route Flagged in Roster (adds Guard Route rate at billing)</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setEditingTollTrip(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveToll}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
            >
              Save Toll
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewingTrip)}
        title={`Final Trip Summary — ${viewingTrip?.tripRef ?? ''}`}
        onClose={() => setViewingTrip(null)}
      >
        {viewingTrip && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Site</dt>
              <dd className="font-medium mt-0.5">{viewingTrip.site}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Cab Number</dt>
              <dd className="font-mono mt-0.5">{viewingTrip.cabNumber}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Google Maps KM (Highest Valid Route)</dt>
              <dd className="tabular-nums mt-0.5">{viewingTrip.googleMapsKm ?? '—'} km</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Configured Extra Buffer KM</dt>
              <dd className="tabular-nums mt-0.5">+{viewingTrip.extraKm ?? '—'} km</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Approved KM</dt>
              <dd className="tabular-nums font-semibold mt-0.5">{viewingTrip.approvedKm ?? '—'} km</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Manual Toll Charges</dt>
              <dd className="tabular-nums font-semibold mt-0.5">{formatINR(viewingTrip.tollCharges)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Guard Route (Roster)</dt>
              <dd className="font-medium mt-0.5">
                {viewingTrip.hasGuardRoute ? 'Yes — Guard Route Charge Applicable' : 'No'}
              </dd>
            </div>
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Final Trip Entry?"
        description={`Remove ${deleteTarget?.tripRef} from this list? Locked billed trips cannot be deleted in production.`}
        confirmLabel="Remove"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && can('km_calculations', 'delete')) {
            setFinalTrips((prev) => prev.filter((t) => t.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Final trip entry removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
