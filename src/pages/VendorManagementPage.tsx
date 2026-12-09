import { useState } from 'react';
import { Plus } from 'lucide-react';
import { DEMO_SITES, DEMO_VENDORS } from '../data/demoData';
import { RecordStatus, ToastMessage, VendorRecord } from '../types/models';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface VendorManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function VendorManagementPage({ onToast }: VendorManagementPageProps) {
  const [vendors, setVendors] = useState<VendorRecord[]>(DEMO_VENDORS);
  const [statusFilter, setStatusFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VendorRecord | null>(null);
  const [viewing, setViewing] = useState<VendorRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VendorRecord | null>(null);

  const [form, setForm] = useState({
    vendorName: '',
    vendorCode: '',
    contactPerson: '',
    phone: '',
    email: '',
    linkedSites: [DEMO_SITES[0].siteName],
    status: 'Active' as RecordStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      vendorName: '',
      vendorCode: '',
      contactPerson: '',
      phone: '',
      email: '',
      linkedSites: [DEMO_SITES[0].siteName],
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (v: VendorRecord) => {
    setEditing(v);
    setForm({
      vendorName: v.vendorName,
      vendorCode: v.vendorCode,
      contactPerson: v.contactPerson,
      phone: v.phone,
      email: v.email,
      linkedSites: v.linkedSites,
      status: v.status,
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!form.vendorName.trim() || !form.vendorCode.trim()) {
      onToast({ type: 'error', title: 'Vendor name and code are required' });
      return;
    }
    if (editing) {
      setVendors((prev) => prev.map((v) => (v.id === editing.id ? { ...v, ...form } : v)));
      onToast({ type: 'success', title: 'Vendor updated (UI Preview)' });
    } else {
      const created: VendorRecord = {
        id: `ven-${Date.now()}`,
        ...form,
        totalSubVendors: 0,
        totalCabs: 0,
      };
      setVendors((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Vendor created (UI Preview)' });
    }
    setModalOpen(false);
  };

  const filtered = statusFilter === 'All' ? vendors : vendors.filter((v) => v.status === statusFilter);

  const columns: ColumnDef<VendorRecord>[] = [
    {
      key: 'vendorName',
      header: 'Vendor Name',
      sortable: true,
      sortValue: (r) => r.vendorName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.vendorName}</p>
          <p className="font-mono text-xs text-slate-500">{r.vendorCode}</p>
        </div>
      ),
    },
    {
      key: 'contactPerson',
      header: 'Contact Details',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.contactPerson}</p>
          <p className="text-slate-500">{r.phone}</p>
        </div>
      ),
    },
    {
      key: 'linkedSites',
      header: 'Linked Sites',
      render: (r) => <span className="text-xs text-slate-700">{r.linkedSites.join(', ')}</span>,
    },
    {
      key: 'fleet',
      header: 'Sub-Vendors / Cabs',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-xs">
          {r.totalSubVendors} SV · {r.totalCabs} Cabs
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
        title="Vendor Management"
        description="Manage master fleet vendor accounts, linked operating sites, and fleet counts."
        demoNotice="Sample vendor directory — ready for Firestore integration in Command 3."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Vendor</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search vendor name, code, or contact..."
        searchFilter={(row, q) =>
          row.vendorName.toLowerCase().includes(q) ||
          row.vendorCode.toLowerCase().includes(q) ||
          row.contactPerson.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter vendors by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>
        }
        onView={(r) => setViewing(r)}
        onEdit={openEdit}
        onDelete={(r) => setDeleteTarget(r)}
      />

      <Modal open={Boolean(viewing)} title={viewing?.vendorName ?? ''} onClose={() => setViewing(null)}>
        {viewing && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Vendor Code</dt>
              <dd className="font-mono">{viewing.vendorCode}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Contact</dt>
              <dd>
                {viewing.contactPerson} · {viewing.phone}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Email</dt>
              <dd>{viewing.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Linked Sites</dt>
              <dd>{viewing.linkedSites.join(', ')}</dd>
            </div>
          </dl>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Vendor — ${editing.vendorCode}` : 'Add Vendor Account'}
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Name *</label>
              <input
                type="text"
                value={form.vendorName}
                onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Code *</label>
              <input
                type="text"
                value={form.vendorCode}
                onChange={(e) => setForm({ ...form, vendorCode: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Person</label>
              <input
                type="text"
                value={form.contactPerson}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">Linked Operating Sites</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_SITES.map((s) => (
                <label
                  key={s.id}
                  className="flex items-center gap-2 text-xs text-slate-700 p-2 border border-slate-200 rounded-md cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.linkedSites.includes(s.siteName)}
                    onChange={() =>
                      setForm((prev) => ({
                        ...prev,
                        linkedSites: prev.linkedSites.includes(s.siteName)
                          ? prev.linkedSites.filter((x) => x !== s.siteName)
                          : [...prev.linkedSites, s.siteName],
                      }))
                    }
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>{s.siteName}</span>
                </label>
              ))}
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
              Save Vendor
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Vendor?"
        description={`Are you sure you want to delete "${deleteTarget?.vendorName}"?`}
        confirmLabel="Delete Vendor"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setVendors((prev) => prev.filter((v) => v.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Vendor removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
