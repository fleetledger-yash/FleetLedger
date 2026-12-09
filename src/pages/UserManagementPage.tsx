import { useState } from 'react';
import { Plus } from 'lucide-react';
import { DEMO_SITES, DEMO_USERS } from '../data/demoData';
import { RecordStatus, ToastMessage, UserAccountRecord, UserRole } from '../types/models';
import { formatDateTimeIST } from '../utils/formatters';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface UserManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const ROLES: UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
];

export function UserManagementPage({ onToast }: UserManagementPageProps) {
  const [users, setUsers] = useState<UserAccountRecord[]>(DEMO_USERS);
  const [roleFilter, setRoleFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserAccountRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserAccountRecord | null>(null);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    role: 'Site Manager' as UserRole,
    assignedSites: [DEMO_SITES[0].siteName],
    linkedAccount: '',
    status: 'Active' as RecordStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      fullName: '',
      email: '',
      role: 'Site Manager',
      assignedSites: [DEMO_SITES[0].siteName],
      linkedAccount: '',
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (u: UserAccountRecord) => {
    setEditing(u);
    setForm({
      fullName: u.fullName,
      email: u.email,
      role: u.role,
      assignedSites: u.assignedSites,
      linkedAccount: u.linkedAccount,
      status: u.status,
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!form.fullName.trim() || !form.email.trim()) {
      onToast({ type: 'error', title: 'Name and email are required' });
      return;
    }
    if (editing) {
      setUsers((prev) => prev.map((u) => (u.id === editing.id ? { ...u, ...form } : u)));
      onToast({ type: 'success', title: 'User account updated (UI Preview)' });
    } else {
      const created: UserAccountRecord = {
        id: `usr-${Date.now()}`,
        ...form,
        lastActive: new Date().toISOString(),
      };
      setUsers((prev) => [created, ...prev]);
      onToast({ type: 'success', title: 'User invited (UI Preview)' });
    }
    setModalOpen(false);
  };

  const filtered = roleFilter === 'All' ? users : users.filter((u) => u.role === roleFilter);

  const columns: ColumnDef<UserAccountRecord>[] = [
    {
      key: 'fullName',
      header: 'User',
      sortable: true,
      sortValue: (r) => r.fullName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.fullName}</p>
          <p className="text-xs text-slate-500">{r.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Assigned Role',
      sortable: true,
      sortValue: (r) => r.role,
      render: (r) => <span className="font-medium text-slate-800">{r.role}</span>,
    },
    {
      key: 'assignedSites',
      header: 'Site Access',
      render: (r) => <span className="text-xs text-slate-700">{r.assignedSites.join(', ')}</span>,
    },
    {
      key: 'linkedAccount',
      header: 'Linked Entity',
      render: (r) => <span className="text-xs text-slate-600">{r.linkedAccount || '—'}</span>,
    },
    {
      key: 'lastActive',
      header: 'Last Active (IST)',
      render: (r) => <span className="tabular-nums text-xs">{formatDateTimeIST(r.lastActive)}</span>,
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
        title="User Management"
        description="Manage application users across all 6 roles with site-level and vendor/sub-vendor isolation."
        demoNotice="Firebase Authentication & Custom Claims role enforcement will be connected in Command 3."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add User</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search name, email, role, or site..."
        searchFilter={(row, q) =>
          row.fullName.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          row.role.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter users by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        }
        onEdit={openEdit}
        onDelete={(r) => setDeleteTarget(r)}
      />

      <Modal
        open={modalOpen}
        title={editing ? `Edit User — ${editing.fullName}` : 'Add Application User'}
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
              <input
                type="text"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address *</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Linked Account / Hub</label>
              <input
                type="text"
                value={form.linkedAccount}
                onChange={(e) => setForm({ ...form, linkedAccount: e.target.value })}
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
              Save User
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove User Account?"
        description={`Revoke and remove ${deleteTarget?.fullName} (${deleteTarget?.role}) from preview users?`}
        confirmLabel="Remove User"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'User removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
