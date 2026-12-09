import { useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { DEMO_CLIENTS, DEMO_MASTER_TRIPS, DEMO_SITES, DEMO_SUB_VENDORS, DEMO_VENDORS } from '../data/demoData';
import { MasterTripRecord, ToastMessage } from '../types/models';
import { formatDateIST, formatNumberIN } from '../utils/formatters';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface MasterTripSheetPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function MasterTripSheetPage({ onToast }: MasterTripSheetPageProps) {
  const [trips, setTrips] = useState<MasterTripRecord[]>(DEMO_MASTER_TRIPS);
  const [siteFilter, setSiteFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [viewingTrip, setViewingTrip] = useState<MasterTripRecord | null>(null);
  const [editingTrip, setEditingTrip] = useState<MasterTripRecord | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MasterTripRecord | null>(null);

  const [formState, setFormState] = useState({
    tripRef: '',
    date: '2026-12-08',
    site: DEMO_SITES[0].siteName,
    cabNumber: '',
    driver: '',
    client: DEMO_CLIENTS[0].clientName,
    vendor: DEMO_VENDORS[0].vendorName,
    subVendor: DEMO_SUB_VENDORS[0].subVendorName,
    pickupLocation: '',
    dropLocation: '',
    startingKm: '',
    closingKm: '',
    status: 'Draft' as MasterTripRecord['status'],
  });

  const openAddModal = () => {
    setFormState({
      tripRef: `TRP-NEW-${Math.floor(100 + Math.random() * 900)}`,
      date: '2026-12-08',
      site: DEMO_SITES[0].siteName,
      cabNumber: '',
      driver: '',
      client: DEMO_CLIENTS[0].clientName,
      vendor: DEMO_VENDORS[0].vendorName,
      subVendor: DEMO_SUB_VENDORS[0].subVendorName,
      pickupLocation: '',
      dropLocation: '',
      startingKm: '',
      closingKm: '',
      status: 'Draft',
    });
    setEditingTrip(null);
    setIsAdding(true);
  };

  const openEditModal = (trip: MasterTripRecord) => {
    setFormState({
      tripRef: trip.tripRef,
      date: trip.date,
      site: trip.site,
      cabNumber: trip.cabNumber,
      driver: trip.driver,
      client: trip.client,
      vendor: trip.vendor,
      subVendor: trip.subVendor,
      pickupLocation: trip.pickupLocation,
      dropLocation: trip.dropLocation,
      startingKm: trip.startingKm !== null ? String(trip.startingKm) : '',
      closingKm: trip.closingKm !== null ? String(trip.closingKm) : '',
      status: trip.status,
    });
    setEditingTrip(trip);
    setIsAdding(true);
  };

  const handleSave = () => {
    if (!formState.cabNumber.trim() || !formState.driver.trim()) {
      onToast({
        type: 'error',
        title: 'Required fields missing',
        message: 'Cab number and driver name are required.',
      });
      return;
    }

    const start = formState.startingKm ? Number(formState.startingKm) : null;
    const close = formState.closingKm ? Number(formState.closingKm) : null;
    const total = start !== null && close !== null && close >= start ? close - start : null;

    if (editingTrip) {
      setTrips((prev) =>
        prev.map((t) =>
          t.id === editingTrip.id
            ? {
                ...t,
                ...formState,
                startingKm: start,
                closingKm: close,
                totalKm: total,
              }
            : t
        )
      );
      onToast({ type: 'success', title: 'Trip record updated (UI Preview)' });
    } else {
      const created: MasterTripRecord = {
        id: `trp-${Date.now()}`,
        ...formState,
        startingKm: start,
        closingKm: close,
        totalKm: total,
      };
      setTrips((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Trip record added (UI Preview)' });
    }
    setIsAdding(false);
    setEditingTrip(null);
  };

  const filteredTrips = trips.filter((t) => {
    if (siteFilter !== 'All' && t.site !== siteFilter) return false;
    if (statusFilter !== 'All' && t.status !== statusFilter) return false;
    return true;
  });

  const columns: ColumnDef<MasterTripRecord>[] = [
    {
      key: 'date',
      header: 'Date',
      sortable: true,
      sortValue: (r) => r.date,
      render: (r) => (
        <div>
          <p className="tabular-nums font-medium text-slate-900 whitespace-nowrap">
            {formatDateIST(r.date)}
          </p>
          <p className="font-mono text-[11px] text-slate-500">{r.tripRef}</p>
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
      key: 'driver',
      header: 'Driver',
      render: (r) => r.driver,
    },
    {
      key: 'client',
      header: 'Client',
      render: (r) => <span className="text-xs">{r.client}</span>,
    },
    {
      key: 'vendor',
      header: 'Vendor / Sub-Vendor',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.vendor}</p>
          <p className="text-slate-500">{r.subVendor}</p>
        </div>
      ),
    },
    {
      key: 'startingKm',
      header: 'Starting KM',
      align: 'right',
      render: (r) => <span className="tabular-nums">{formatNumberIN(r.startingKm)}</span>,
    },
    {
      key: 'closingKm',
      header: 'Closing KM',
      align: 'right',
      render: (r) => <span className="tabular-nums">{formatNumberIN(r.closingKm)}</span>,
    },
    {
      key: 'totalKm',
      header: 'Total KM',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalKm ?? -1,
      render: (r) => (
        <span className="tabular-nums font-semibold text-slate-900">
          {r.totalKm !== null ? `${formatNumberIN(r.totalKm)} km` : '—'}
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
        title="Master Trip Sheet"
        description="Operational trip sheet auto-generated from uploaded daily rosters across all sites."
        demoNotice="Sample demonstration trips only — real-time Firestore sync connects in Command 3."
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                onToast({
                  type: 'info',
                  title: 'Excel Export Placeholder',
                  message: 'Master Trip Sheet export will generate .xlsx in Command 4.',
                })
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Export Sheet</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onToast({
                  type: 'info',
                  title: 'Roster Import Shortcut',
                  message: 'Use Daily Roster Upload to batch-import trips from Excel/CSV.',
                })
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Import Roster</span>
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Trip Entry</span>
            </button>
          </>
        }
      />

      <DataTable
        data={filteredTrips}
        columns={columns}
        searchPlaceholder="Search trip ref, cab number, driver, client, or sub-vendor..."
        searchFilter={(row, q) =>
          row.tripRef.toLowerCase().includes(q) ||
          row.cabNumber.toLowerCase().includes(q) ||
          row.driver.toLowerCase().includes(q) ||
          row.client.toLowerCase().includes(q) ||
          row.subVendor.toLowerCase().includes(q)
        }
        filterControls={
          <>
            <select
              aria-label="Filter by site"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Sites</option>
              {DEMO_SITES.map((s) => (
                <option key={s.id} value={s.siteName}>
                  {s.siteName}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Pending KM">Pending KM</option>
              <option value="Verified">Verified</option>
              <option value="On Hold">On Hold</option>
            </select>
          </>
        }
        onView={(r) => setViewingTrip(r)}
        onEdit={openEditModal}
        onDelete={(r) => setDeleteTarget(r)}
        emptyTitle="No trips match the selected filters"
        emptyDescription="Clear filters or add a new trip entry to populate the Master Trip Sheet."
      />

      {/* View Modal */}
      <Modal
        open={Boolean(viewingTrip)}
        title={`Trip Details — ${viewingTrip?.tripRef ?? ''}`}
        onClose={() => setViewingTrip(null)}
      >
        {viewingTrip && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Trip Date</dt>
              <dd className="mt-0.5 font-medium">{formatDateIST(viewingTrip.date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Operating Site</dt>
              <dd className="mt-0.5 font-medium">{viewingTrip.site}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Cab & Driver</dt>
              <dd className="mt-0.5 font-mono text-xs">
                {viewingTrip.cabNumber} · {viewingTrip.driver}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Client</dt>
              <dd className="mt-0.5">{viewingTrip.client}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Pickup Location</dt>
              <dd className="mt-0.5">{viewingTrip.pickupLocation || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Drop Location</dt>
              <dd className="mt-0.5">{viewingTrip.dropLocation || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Vendor / Sub-Vendor</dt>
              <dd className="mt-0.5">
                {viewingTrip.vendor} / {viewingTrip.subVendor}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Odometer (Start → Close)</dt>
              <dd className="mt-0.5 tabular-nums">
                {formatNumberIN(viewingTrip.startingKm)} → {formatNumberIN(viewingTrip.closingKm)} (
                {viewingTrip.totalKm ?? '—'} km)
              </dd>
            </div>
          </dl>
        )}
      </Modal>

      {/* Add / Edit Modal */}
      <Modal
        open={isAdding}
        title={editingTrip ? `Edit Trip — ${editingTrip.tripRef}` : 'Add Master Trip Entry'}
        subtitle="Manual trip entry placeholder (UI Preview)"
        onClose={() => setIsAdding(false)}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Trip Date</label>
            <input
              type="date"
              value={formState.date}
              onChange={(e) => setFormState({ ...formState, date: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Operating Site</label>
            <select
              value={formState.site}
              onChange={(e) => setFormState({ ...formState, site: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            >
              {DEMO_SITES.map((s) => (
                <option key={s.id} value={s.siteName}>
                  {s.siteName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Cab Number *</label>
            <input
              type="text"
              placeholder="e.g. KA-01-AB-1234"
              value={formState.cabNumber}
              onChange={(e) => setFormState({ ...formState, cabNumber: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Driver Name *</label>
            <input
              type="text"
              placeholder="Driver full name"
              value={formState.driver}
              onChange={(e) => setFormState({ ...formState, driver: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Client</label>
            <select
              value={formState.client}
              onChange={(e) => setFormState({ ...formState, client: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            >
              {DEMO_CLIENTS.map((c) => (
                <option key={c.id} value={c.clientName}>
                  {c.clientName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Sub-Vendor</label>
            <select
              value={formState.subVendor}
              onChange={(e) => setFormState({ ...formState, subVendor: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            >
              {DEMO_SUB_VENDORS.map((sv) => (
                <option key={sv.id} value={sv.subVendorName}>
                  {sv.subVendorName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Starting KM</label>
            <input
              type="number"
              value={formState.startingKm}
              onChange={(e) => setFormState({ ...formState, startingKm: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Closing KM</label>
            <input
              type="number"
              value={formState.closingKm}
              onChange={(e) => setFormState({ ...formState, closingKm: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2.5 mt-6 pt-4 border-t border-slate-200">
          <button
            type="button"
            onClick={() => setIsAdding(false)}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
          >
            {editingTrip ? 'Save Changes' : 'Add Trip'}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Trip Record?"
        description={`Are you sure you want to delete trip ${deleteTarget?.tripRef} (${deleteTarget?.cabNumber})?`}
        confirmLabel="Delete Trip"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setTrips((prev) => prev.filter((t) => t.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Trip record deleted' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
