import { useState } from 'react';
import { Plus } from 'lucide-react';
import { DEMO_CABS, DEMO_SITES, DEMO_SUB_VENDORS } from '../data/demoData';
import { CabRecord, RecordStatus, ToastMessage } from '../types/models';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface CabManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function CabManagementPage({ onToast }: CabManagementPageProps) {
  const [cabs, setCabs] = useState<CabRecord[]>(DEMO_CABS);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CabRecord | null>(null);
  const [viewing, setViewing] = useState<CabRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CabRecord | null>(null);

  const [form, setForm] = useState({
    cabNumber: '',
    vehicleModel: '',
    category: 'Sedan' as CabRecord['category'],
    ownerType: 'Sub-Vendor' as CabRecord['ownerType'],
    ownerName: DEMO_SUB_VENDORS[0].subVendorName,
    driverName: '',
    driverPhone: '',
    permittedSites: [DEMO_SITES[0].siteName],
    status: 'Active' as RecordStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      cabNumber: '',
      vehicleModel: '',
      category: 'Sedan',
      ownerType: 'Sub-Vendor',
      ownerName: DEMO_SUB_VENDORS[0].subVendorName,
      driverName: '',
      driverPhone: '',
      permittedSites: [DEMO_SITES[0].siteName],
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (cab: CabRecord) => {
    setEditing(cab);
    setForm({
      cabNumber: cab.cabNumber,
      vehicleModel: cab.vehicleModel,
      category: cab.category,
      ownerType: cab.ownerType,
      ownerName: cab.ownerName,
      driverName: cab.driverName,
      driverPhone: cab.driverPhone,
      permittedSites: cab.permittedSites,
      status: cab.status,
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!form.cabNumber.trim()) {
      onToast({ type: 'error', title: 'Cab registration number is required' });
      return;
    }
    if (editing) {
      setCabs((prev) => prev.map((c) => (c.id === editing.id ? { ...c, ...form } : c)));
      onToast({ type: 'success', title: 'Cab updated (UI Preview)' });
    } else {
      const created: CabRecord = { id: `cab-${Date.now()}`, ...form };
      setCabs((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Cab registered (UI Preview)' });
    }
    setModalOpen(false);
  };

  const filtered =
    categoryFilter === 'All' ? cabs : cabs.filter((c) => c.category === categoryFilter);

  const columns: ColumnDef<CabRecord>[] = [
    {
      key: 'cabNumber',
      header: 'Cab Number',
      sortable: true,
      sortValue: (r) => r.cabNumber,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900">{r.cabNumber}</p>
          <p className="text-xs text-slate-500">{r.vehicleModel}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (r) => r.category,
    },
    {
      key: 'ownerName',
      header: 'Owner (Vendor / Sub-Vendor)',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{r.ownerName}</p>
          <p className="text-slate-500">{r.ownerType}</p>
        </div>
      ),
    },
    {
      key: 'driverName',
      header: 'Primary Driver',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.driverName}</p>
          <p className="text-slate-500">{r.driverPhone}</p>
        </div>
      ),
    },
    {
      key: 'permittedSites',
      header: 'Allowed Sites',
      render: (r) => <span className="text-xs text-slate-700">{r.permittedSites.join(', ')}</span>,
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
        title="Cab Management"
        description="Manage individual vehicle registrations, sub-vendor ownership, and site operating approvals."
        demoNotice="Each cab maintains an isolated monthly earnings and expense ledger."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Register Cab</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search cab number, model, owner, or driver..."
        searchFilter={(row, q) =>
          row.cabNumber.toLowerCase().includes(q) ||
          row.vehicleModel.toLowerCase().includes(q) ||
          row.ownerName.toLowerCase().includes(q) ||
          row.driverName.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter cabs by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Categories</option>
            <option value="Sedan">Sedan</option>
            <option value="SUV">SUV</option>
            <option value="Hatchback">Hatchback</option>
            <option value="Tempo Traveller">Tempo Traveller</option>
          </select>
        }
        onView={(r) => setViewing(r)}
        onEdit={openEdit}
        onDelete={(r) => setDeleteTarget(r)}
      />

      <Modal open={Boolean(viewing)} title={`Cab — ${viewing?.cabNumber ?? ''}`} onClose={() => setViewing(null)}>
        {viewing && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Model & Category</dt>
              <dd>
                {viewing.vehicleModel} ({viewing.category})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Owner</dt>
              <dd>
                {viewing.ownerName} ({viewing.ownerType})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Driver</dt>
              <dd>
                {viewing.driverName} · {viewing.driverPhone}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Allowed Sites</dt>
              <dd>{viewing.permittedSites.join(', ')}</dd>
            </div>
          </dl>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Cab — ${editing.cabNumber}` : 'Register New Cab'}
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cab Number *</label>
              <input
                type="text"
                placeholder="e.g. KA-01-AB-1234"
                value={form.cabNumber}
                onChange={(e) => setForm({ ...form, cabNumber: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Model</label>
              <input
                type="text"
                placeholder="e.g. Maruti Dzire"
                value={form.vehicleModel}
                onChange={(e) => setForm({ ...form, vehicleModel: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as CabRecord['category'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="Sedan">Sedan</option>
                <option value="SUV">SUV</option>
                <option value="Hatchback">Hatchback</option>
                <option value="Tempo Traveller">Tempo Traveller</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sub-Vendor / Owner</label>
              <select
                value={form.ownerName}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Driver Name</label>
              <input
                type="text"
                value={form.driverName}
                onChange={(e) => setForm({ ...form, driverName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Driver Phone</label>
              <input
                type="text"
                value={form.driverPhone}
                onChange={(e) => setForm({ ...form, driverPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
            >
              Save Cab
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Cab Record?"
        description={`Are you sure you want to remove cab ${deleteTarget?.cabNumber}?`}
        confirmLabel="Delete Cab"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setCabs((prev) => prev.filter((c) => c.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Cab removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
