import { useState } from 'react';
import { Plus } from 'lucide-react';
import { DEMO_SITES, DEMO_SUB_VENDORS, DEMO_VENDORS } from '../data/demoData';
import { RecordStatus, SubVendorRecord, ToastMessage } from '../types/models';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface SubVendorManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function SubVendorManagementPage({ onToast }: SubVendorManagementPageProps) {
  const [subVendors, setSubVendors] = useState<SubVendorRecord[]>(DEMO_SUB_VENDORS);
  const [siteFilter, setSiteFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SubVendorRecord | null>(null);
  const [viewing, setViewing] = useState<SubVendorRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SubVendorRecord | null>(null);

  const [form, setForm] = useState({
    subVendorName: '',
    ownershipType: 'Single Cab Owner' as SubVendorRecord['ownershipType'],
    contactName: '',
    phone: '',
    email: '',
    parentVendorName: DEMO_VENDORS[0].vendorName,
    registeredCabsText: '',
    permittedSites: [DEMO_SITES[0].siteName],
    status: 'Active' as RecordStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      subVendorName: '',
      ownershipType: 'Single Cab Owner',
      contactName: '',
      phone: '',
      email: '',
      parentVendorName: DEMO_VENDORS[0].vendorName,
      registeredCabsText: '',
      permittedSites: [DEMO_SITES[0].siteName],
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (sv: SubVendorRecord) => {
    setEditing(sv);
    setForm({
      subVendorName: sv.subVendorName,
      ownershipType: sv.ownershipType,
      contactName: sv.contactName,
      phone: sv.phone,
      email: sv.email,
      parentVendorName: sv.parentVendorName,
      registeredCabsText: sv.registeredCabs.join(', '),
      permittedSites: sv.permittedSites,
      status: sv.status,
    });
    setModalOpen(true);
  };

  const togglePermittedSite = (siteName: string) => {
    setForm((prev) => ({
      ...prev,
      permittedSites: prev.permittedSites.includes(siteName)
        ? prev.permittedSites.filter((s) => s !== siteName)
        : [...prev.permittedSites, siteName],
    }));
  };

  const handleSave = () => {
    if (!form.subVendorName.trim() || !form.phone.trim()) {
      onToast({ type: 'error', title: 'Sub-vendor name and phone are required' });
      return;
    }
    if (form.permittedSites.length === 0) {
      onToast({ type: 'error', title: 'Select at least one permitted site' });
      return;
    }

    const cabs = form.registeredCabsText
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    if (editing) {
      setSubVendors((prev) =>
        prev.map((sv) =>
          sv.id === editing.id
            ? {
                ...sv,
                subVendorName: form.subVendorName,
                ownershipType: form.ownershipType,
                contactName: form.contactName,
                phone: form.phone,
                email: form.email,
                parentVendorName: form.parentVendorName,
                registeredCabs: cabs,
                permittedSites: form.permittedSites,
                status: form.status,
              }
            : sv
        )
      );
      onToast({ type: 'success', title: 'Sub-Vendor updated (UI Preview)' });
    } else {
      const created: SubVendorRecord = {
        id: `sub-${Date.now()}`,
        subVendorName: form.subVendorName,
        ownershipType: form.ownershipType,
        contactName: form.contactName || form.subVendorName,
        phone: form.phone,
        email: form.email,
        parentVendorName: form.parentVendorName,
        registeredCabs: cabs,
        permittedSites: form.permittedSites,
        status: form.status,
      };
      setSubVendors((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Sub-Vendor registered (UI Preview)' });
    }
    setModalOpen(false);
  };

  const filtered =
    siteFilter === 'All'
      ? subVendors
      : subVendors.filter((sv) => sv.permittedSites.includes(siteFilter));

  const columns: ColumnDef<SubVendorRecord>[] = [
    {
      key: 'subVendorName',
      header: 'Sub-Vendor Name',
      sortable: true,
      sortValue: (r) => r.subVendorName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.subVendorName}</p>
          <p className="text-xs text-slate-500">{r.ownershipType}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact Details',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.contactName}</p>
          <p className="text-slate-500">
            {r.phone} · {r.email}
          </p>
        </div>
      ),
    },
    {
      key: 'registeredCabs',
      header: 'Registered Cabs',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800">{r.registeredCabs.length} Cab(s)</p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.registeredCabs.join(', ') || 'None assigned'}
          </p>
        </div>
      ),
    },
    {
      key: 'permittedSites',
      header: 'Permitted Sites',
      render: (r) => (
        <span className="text-xs text-slate-700">{r.permittedSites.join(' · ')}</span>
      ),
    },
    {
      key: 'status',
      header: 'Account Status',
      render: (r) => <StatusText status={r.status} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sub-Vendor Management"
        description="Register single-cab or multi-cab owners, view all registered cabs, and select permitted operating sites via checkboxes."
        demoNotice="Each sub-vendor account enforces site permissions and isolates earnings and expenses per cab."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Register Sub-Vendor</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search sub-vendor name, cab number, phone, or email..."
        searchFilter={(row, q) =>
          row.subVendorName.toLowerCase().includes(q) ||
          row.contactName.toLowerCase().includes(q) ||
          row.phone.toLowerCase().includes(q) ||
          row.registeredCabs.some((c) => c.toLowerCase().includes(q))
        }
        filterControls={
          <select
            aria-label="Filter sub-vendors by permitted site"
            value={siteFilter}
            onChange={(e) => setSiteFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Permitted Sites</option>
            {DEMO_SITES.map((s) => (
              <option key={s.id} value={s.siteName}>
                {s.siteName}
              </option>
            ))}
          </select>
        }
        onView={(r) => setViewing(r)}
        onEdit={openEdit}
        onDelete={(r) => setDeleteTarget(r)}
      />

      {/* Sub-Vendor Profile & Registered Cabs View */}
      <Modal
        open={Boolean(viewing)}
        title={viewing?.subVendorName ?? ''}
        subtitle={`${viewing?.ownershipType ?? ''} · Parent Vendor: ${viewing?.parentVendorName ?? ''}`}
        onClose={() => setViewing(null)}
      >
        {viewing && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <dt className="text-xs text-slate-500">Primary Contact</dt>
                <dd className="font-medium">
                  {viewing.contactName} ({viewing.phone})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Account Status</dt>
                <dd>
                  <StatusText status={viewing.status} />
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Permitted Operating Sites</dt>
                <dd className="mt-1">{viewing.permittedSites.join(', ')}</dd>
              </div>
            </dl>
            <div className="pt-3 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-700 mb-2">
                All Registered Cabs ({viewing.registeredCabs.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {viewing.registeredCabs.map((cab) => (
                  <div key={cab} className="px-3.5 py-2.5 flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-slate-900">{cab}</span>
                    <span className="text-xs text-slate-500">Individual Cab Ledger Enabled</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Register / Edit Modal with Permitted Site Checkboxes */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Sub-Vendor — ${editing.subVendorName}` : 'Register New Sub-Vendor'}
        subtitle="Select the operating sites where this sub-vendor's cabs are allowed to operate"
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sub-Vendor Name *</label>
              <input
                type="text"
                value={form.subVendorName}
                onChange={(e) => setForm({ ...form, subVendorName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ownership Type</label>
              <select
                value={form.ownershipType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    ownershipType: e.target.value as SubVendorRecord['ownershipType'],
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="Single Cab Owner">Single Cab Owner</option>
                <option value="Multi-Cab Owner">Multi-Cab Owner</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Name</label>
              <input
                type="text"
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Parent Vendor</label>
              <select
                value={form.parentVendorName}
                onChange={(e) => setForm({ ...form, parentVendorName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="Direct (No Master Vendor)">Direct (No Master Vendor)</option>
                {DEMO_VENDORS.map((v) => (
                  <option key={v.id} value={v.vendorName}>
                    {v.vendorName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Registered Cab Numbers (comma-separated)
            </label>
            <input
              type="text"
              placeholder="e.g. KA-01-AB-1234, KA-01-CD-5678"
              value={form.registeredCabsText}
              onChange={(e) => setForm({ ...form, registeredCabsText: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
            />
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">
              Permitted Operating Sites (Check all allowed sites) *
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_SITES.map((s) => (
                <label
                  key={s.id}
                  className="flex items-center gap-2 text-xs text-slate-700 p-2.5 border border-slate-200 rounded-md hover:bg-teal-50/40 hover:border-teal-200 transition-colors cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.permittedSites.includes(s.siteName)}
                    onChange={() => togglePermittedSite(s.siteName)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>
                    {s.siteName} ({s.siteCode})
                  </span>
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
              {editing ? 'Save Changes' : 'Register Sub-Vendor'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Sub-Vendor?"
        description={`Are you sure you want to delete "${deleteTarget?.subVendorName}"?`}
        confirmLabel="Delete Sub-Vendor"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setSubVendors((prev) => prev.filter((sv) => sv.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Sub-Vendor removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
