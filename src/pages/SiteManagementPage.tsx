import { useState } from 'react';
import { Plus } from 'lucide-react';
import { DEMO_SITES } from '../data/demoData';
import { RecordStatus, SiteRecord, ToastMessage } from '../types/models';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface SiteManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function SiteManagementPage({ onToast }: SiteManagementPageProps) {
  const [sites, setSites] = useState<SiteRecord[]>(DEMO_SITES);
  const [statusFilter, setStatusFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiteRecord | null>(null);
  const [viewing, setViewing] = useState<SiteRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SiteRecord | null>(null);

  const [form, setForm] = useState({
    siteName: '',
    siteCode: '',
    address: '',
    city: '',
    bufferKmConfig: '',
    status: 'Active' as RecordStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({ siteName: '', siteCode: '', address: '', city: '', bufferKmConfig: '', status: 'Active' });
    setModalOpen(true);
  };

  const openEdit = (site: SiteRecord) => {
    setEditing(site);
    setForm({
      siteName: site.siteName,
      siteCode: site.siteCode,
      address: site.address,
      city: site.city,
      bufferKmConfig: site.bufferKmConfig,
      status: site.status,
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!form.siteName.trim() || !form.siteCode.trim()) {
      onToast({ type: 'error', title: 'Site name and code are required' });
      return;
    }
    if (editing) {
      setSites((prev) => prev.map((s) => (s.id === editing.id ? { ...s, ...form } : s)));
      onToast({ type: 'success', title: 'Site updated (UI Preview)' });
    } else {
      const created: SiteRecord = {
        id: `site-${Date.now()}`,
        ...form,
        assignedManagers: ['Unassigned'],
        bufferKmConfig: form.bufferKmConfig || 'Configurable in Settings',
      };
      setSites((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Site created (UI Preview)' });
    }
    setModalOpen(false);
  };

  const filtered = statusFilter === 'All' ? sites : sites.filter((s) => s.status === statusFilter);

  const columns: ColumnDef<SiteRecord>[] = [
    {
      key: 'siteName',
      header: 'Site Name',
      sortable: true,
      sortValue: (r) => r.siteName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.siteName}</p>
          <p className="text-xs text-slate-500">{r.city}</p>
        </div>
      ),
    },
    {
      key: 'siteCode',
      header: 'Site Code',
      sortable: true,
      sortValue: (r) => r.siteCode,
      render: (r) => <span className="font-mono text-xs font-semibold text-slate-900">{r.siteCode}</span>,
    },
    {
      key: 'address',
      header: 'Address',
      render: (r) => <span className="text-xs text-slate-600">{r.address}</span>,
    },
    {
      key: 'managers',
      header: 'Assigned Managers',
      render: (r) => <span className="text-xs text-slate-700">{r.assignedManagers.join(', ')}</span>,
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
        title="Site Management"
        description="Manage operating sites, site codes, addresses, and local site manager assignments."
        demoNotice="Sample site directory — each site supports independent rate cards and sub-vendor site permissions."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Site</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search site name, code, city, or address..."
        searchFilter={(row, q) =>
          row.siteName.toLowerCase().includes(q) ||
          row.siteCode.toLowerCase().includes(q) ||
          row.address.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter sites by status"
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

      <Modal open={Boolean(viewing)} title={viewing?.siteName ?? ''} onClose={() => setViewing(null)}>
        {viewing && (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Site Code</dt>
              <dd className="font-mono font-medium">{viewing.siteCode}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Address</dt>
              <dd>{viewing.address}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">KM Buffer Setting</dt>
              <dd>{viewing.bufferKmConfig}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd>
                <StatusText status={viewing.status} />
              </dd>
            </div>
          </dl>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Site — ${editing.siteCode}` : 'Add Operating Site'}
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Name *</label>
              <input
                type="text"
                value={form.siteName}
                onChange={(e) => setForm({ ...form, siteName: e.target.value })}
                placeholder="e.g. Bengaluru Tech Park Hub"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Site Code *</label>
              <input
                type="text"
                value={form.siteCode}
                onChange={(e) => setForm({ ...form, siteCode: e.target.value.toUpperCase() })}
                placeholder="e.g. BLR-TP01"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Full operating hub address"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as RecordStatus })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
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
              {editing ? 'Save Site' : 'Create Site'}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Operating Site?"
        description={`Are you sure you want to delete "${deleteTarget?.siteName}" (${deleteTarget?.siteCode})?`}
        confirmLabel="Delete Site"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setSites((prev) => prev.filter((s) => s.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Site removed from preview' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
