import { useState } from 'react';
import { Plus } from 'lucide-react';
import { DEMO_CLIENTS, DEMO_SITES } from '../data/demoData';
import { ClientRecord, RecordStatus, ToastMessage } from '../types/models';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface ClientManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function ClientManagementPage({ onToast }: ClientManagementPageProps) {
  const [clients, setClients] = useState<ClientRecord[]>(DEMO_CLIENTS);
  const [statusFilter, setStatusFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClientRecord | null>(null);
  const [viewing, setViewing] = useState<ClientRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientRecord | null>(null);

  const [form, setForm] = useState({
    clientName: '',
    clientCode: '',
    contactPerson: '',
    phone: '',
    email: '',
    gstinPlaceholder: '',
    billingCycle: 'Monthly (1st – End of Month)',
    operatingSites: [DEMO_SITES[0].siteName],
    status: 'Active' as RecordStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      clientName: '',
      clientCode: '',
      contactPerson: '',
      phone: '',
      email: '',
      gstinPlaceholder: '',
      billingCycle: 'Monthly (1st – End of Month)',
      operatingSites: [DEMO_SITES[0].siteName],
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (c: ClientRecord) => {
    setEditing(c);
    setForm({
      clientName: c.clientName,
      clientCode: c.clientCode,
      contactPerson: c.contactPerson,
      phone: c.phone,
      email: c.email,
      gstinPlaceholder: c.gstinPlaceholder,
      billingCycle: c.billingCycle,
      operatingSites: c.operatingSites,
      status: c.status,
    });
    setModalOpen(true);
  };

  const toggleSite = (siteName: string) => {
    setForm((prev) => ({
      ...prev,
      operatingSites: prev.operatingSites.includes(siteName)
        ? prev.operatingSites.filter((s) => s !== siteName)
        : [...prev.operatingSites, siteName],
    }));
  };

  const handleSave = () => {
    if (!form.clientName.trim() || !form.clientCode.trim()) {
      onToast({ type: 'error', title: 'Client name and code are required' });
      return;
    }
    if (editing) {
      setClients((prev) => prev.map((c) => (c.id === editing.id ? { ...c, ...form } : c)));
      onToast({ type: 'success', title: 'Client updated (UI Preview)' });
    } else {
      const created: ClientRecord = { id: `cli-${Date.now()}`, ...form };
      setClients((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'Client created (UI Preview)' });
    }
    setModalOpen(false);
  };

  const filtered = statusFilter === 'All' ? clients : clients.filter((c) => c.status === statusFilter);

  const columns: ColumnDef<ClientRecord>[] = [
    {
      key: 'clientName',
      header: 'Client Name',
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.clientName}</p>
          <p className="font-mono text-xs text-slate-500">{r.clientCode}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact Details',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.contactPerson}</p>
          <p className="text-slate-500">{r.phone}</p>
        </div>
      ),
    },
    {
      key: 'sites',
      header: 'Operating Sites',
      render: (r) => (
        <span className="text-xs text-slate-700">{r.operatingSites.join(', ') || '—'}</span>
      ),
    },
    {
      key: 'billingCycle',
      header: 'Billing Cycle',
      render: (r) => <span className="text-xs text-slate-600">{r.billingCycle}</span>,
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
        title="Client Management"
        description="Manage corporate client accounts, billing contacts, and site linkages."
        demoNotice="Sample client directory — billing tax and GST details remain configurable."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Client</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search client name, code, or contact..."
        searchFilter={(row, q) =>
          row.clientName.toLowerCase().includes(q) ||
          row.clientCode.toLowerCase().includes(q) ||
          row.contactPerson.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter clients by status"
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

      <Modal open={Boolean(viewing)} title={viewing?.clientName ?? ''} onClose={() => setViewing(null)}>
        {viewing && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Client Code</dt>
              <dd className="font-mono">{viewing.clientCode}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">GSTIN (Configurable)</dt>
              <dd className="font-mono text-xs">{viewing.gstinPlaceholder || '—'}</dd>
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
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Operating Sites</dt>
              <dd>{viewing.operatingSites.join(', ')}</dd>
            </div>
          </dl>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Client — ${editing.clientCode}` : 'Add Client Account'}
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client Name *</label>
              <input
                type="text"
                value={form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client Code *</label>
              <input
                type="text"
                value={form.clientCode}
                onChange={(e) => setForm({ ...form, clientCode: e.target.value.toUpperCase() })}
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
              <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
              <input
                type="text"
                value={form.gstinPlaceholder}
                onChange={(e) => setForm({ ...form, gstinPlaceholder: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">Operating Sites</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_SITES.map((s) => (
                <label
                  key={s.id}
                  className="flex items-center gap-2 text-xs text-slate-700 p-2 border border-slate-200 rounded-md cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form.operatingSites.includes(s.siteName)}
                    onChange={() => toggleSite(s.siteName)}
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
              Save Client
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Client Account?"
        description={`Remove "${deleteTarget?.clientName}" (${deleteTarget?.clientCode}) from the preview directory?`}
        confirmLabel="Delete Client"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setClients((prev) => prev.filter((c) => c.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Client removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
