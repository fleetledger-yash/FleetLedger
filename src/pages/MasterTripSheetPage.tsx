import { useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { DEMO_CLIENTS, DEMO_MASTER_TRIPS, DEMO_SITES, DEMO_SUB_VENDORS, DEMO_VENDORS } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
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
  const { can, canSite, filterByScope } = usePermissions();
  const permittedSites = DEMO_SITES.filter((s) => canSite(s.id));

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
    site: permittedSites[0]?.siteName ?? DEMO_SITES[0].siteName,
    cabNumber: '',
    driver: '',
    client: DEMO_CLIENTS[0].clientName,
    vendor: DEMO_VENDORS[0].vendorName,
    subVendor: DEMO_SUB_VENDORS[0].subVendorName,
    pickupLocation: '',
    dropLocation: '',
    startingKm: '',
    closingKm: '',
    hasGuardRoute: false,
    status: 'Draft' as MasterTripRecord['status'],
  });

  const openAddModal = () => {
    setFormState({
      tripRef: `TRP-NEW-${Math.floor(100 + Math.random() * 900)}`,
      date: '2026-12-08',
      site: permittedSites[0]?.siteName ?? DEMO_SITES[0].siteName,
      cabNumber: '',
      driver: '',
      client: DEMO_CLIENTS[0].clientName,
      vendor: DEMO_VENDORS[0].vendorName,
      subVendor: DEMO_SUB_VENDORS[0].subVendorName,
      pickupLocation: '',
      dropLocation: '',
      startingKm: '',
      closingKm: '',
      hasGuardRoute: false,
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
      hasGuardRoute: trip.hasGuardRoute === true,
      status: trip.status,
    });
    setEditingTrip(trip);
    setIsAdding(true);
  };

  const handleSave = () => {
    if (!can('master_trips', editingTrip ? 'update' : 'create')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    if (!canSite(formState.site)) {
      onToast({
        type: 'error',
        title: 'Site access denied',
        message: `You are not assigned to site "${formState.site}".`,
      });
      return;
    }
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
      onToast({ type: 'success', title: 'Trip record updated' });
    } else {
      const created: MasterTripRecord = {
        id: `trp-${Date.now()}`,
        ...formState,
        startingKm: start,
        closingKm: close,
        totalKm: total,
      };
      setTrips((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Trip record added' });
    }
    setIsAdding(false);
    setEditingTrip(null);
  };

  const scopedTrips = filterByScope('master_trips', trips, (t) => ({
    siteIdOrName: t.site,
    vendorIdOrName: t.vendor,
    subVendorIdOrName: t.subVendor,
  }));

  const filteredTrips = scopedTrips.filter((t) => {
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
      render: (r) => (
        <div>
          <StatusText status={r.status} />
          {r.hasGuardRoute && (
            <p className="text-[11px] font-medium text-teal-700 mt-0.5">Guard Route</p>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Master Trip Sheet"
        description="Operational trip sheet scoped strictly to your authorized sites and linked fleet accounts."
        demoNotice="Records displayed are filtered server- and client-side by role, siteIds, vendorId, and subVendorId."
        actions={
          <>
            {can('master_trips', 'export') && (
              <button
                type="button"
                onClick={() =>
                  onToast({
                    type: 'info',
                    title: 'Excel Export',
                    message: `Prepared Master Trip Sheet export for ${filteredTrips.length} authorized trip(s).`,
                  })
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Export Sheet</span>
              </button>
            )}
            {can('daily_rosters', 'create') && (
              <button
                type="button"
                onClick={() =>
                  onToast({
                    type: 'info',
                    title: 'Roster Import',
                    message: 'Use Daily Roster Upload to batch-import trips for your assigned sites.',
                  })
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                <span>Import Roster</span>
              </button>
            )}
            {can('master_trips', 'create') && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Add Trip Entry</span>
              </button>
            )}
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
              <option value="All">All Permitted Sites</option>
              {permittedSites.map((s) => (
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
        onEdit={can('master_trips', 'update') ? openEditModal : undefined}
        onDelete={can('master_trips', 'delete') ? (r) => setDeleteTarget(r) : undefined}
        emptyTitle="No trips match the selected filters"
        emptyDescription="Clear filters or check your assigned site permissions."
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
        subtitle="Restricted to your assigned operating sites"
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
              {permittedSites.map((s) => (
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
          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={formState.hasGuardRoute}
                onChange={(e) => setFormState({ ...formState, hasGuardRoute: e.target.checked })}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              <span>Guard Route (Roster Flag — adds configured Guard Route charge at billing)</span>
            </label>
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
          if (deleteTarget && can('master_trips', 'delete')) {
            setTrips((prev) => prev.filter((t) => t.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Trip record deleted' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
