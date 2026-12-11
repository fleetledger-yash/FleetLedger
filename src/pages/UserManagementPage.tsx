import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  KeyRound,
  Plus,
  Power,
  PowerOff,
  Shield,
  Users,
} from 'lucide-react';
import { DEMO_USERS } from '../data/demoData';
import { firestoreServiceStatus } from '../firebase/firestore';
import {
  saveUserProfileWithAudit,
  subscribeAllUserProfiles,
  toggleUserActiveWithAudit,
} from '../firebase/userProfileService';
import {
  ALL_PERMISSION_ACTIONS,
  ALL_USER_ROLES,
  ENTITY_SUB_VENDOR_CATALOG,
  ENTITY_VENDOR_CATALOG,
  PERMISSION_MATRIX,
  PERMISSION_MODULES,
  ROLE_DISPLAY_LABELS,
  SITE_CATALOG,
  resolveCanonicalSiteId,
  resolveSiteDisplayName,
  validateUserAssignment,
} from '../security/permissions';
import { usePermissions } from '../security/usePermissions';
import { FirestoreUserProfile, ToastMessage, UserRole } from '../types/models';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface UserManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

interface UserTableRow extends FirestoreUserProfile {
  id: string;
}

function buildPreviewProfiles(currentActor: FirestoreUserProfile | null): FirestoreUserProfile[] {
  const converted: FirestoreUserProfile[] = DEMO_USERS.map((u) => {
    const matchedVendor = ENTITY_VENDOR_CATALOG.find(
      (v) => v.name.toLowerCase() === u.linkedAccount.toLowerCase()
    );
    const matchedSubVendor = ENTITY_SUB_VENDOR_CATALOG.find(
      (sv) => sv.name.toLowerCase() === u.linkedAccount.toLowerCase()
    );
    const siteIds = u.assignedSites
      .map((s) => resolveCanonicalSiteId(s))
      .filter((id): id is string => Boolean(id));

    return {
      uid: u.id,
      fullName: u.fullName,
      email: u.email,
      role: u.role,
      siteIds,
      vendorId: matchedVendor?.id ?? null,
      subVendorId: matchedSubVendor?.id ?? null,
      active: u.status === 'Active',
      createdAt: u.lastActive,
      updatedAt: u.lastActive,
    };
  });

  if (
    currentActor &&
    !converted.some(
      (p) =>
        p.uid === currentActor.uid ||
        p.email.toLowerCase() === currentActor.email.toLowerCase()
    )
  ) {
    return [currentActor, ...converted];
  }
  return converted;
}

export function UserManagementPage({ onToast }: UserManagementPageProps) {
  const { userProfile: actorProfile, can, isSuperAdmin } = usePermissions();

  const [activeView, setActiveView] = useState<'users' | 'matrix'>('users');
  const [liveProfiles, setLiveProfiles] = useState<FirestoreUserProfile[] | null>(null);
  const [localFallbackProfiles, setLocalFallbackProfiles] = useState<FirestoreUserProfile[]>(() =>
    buildPreviewProfiles(actorProfile)
  );
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState<string>('All');
  const [siteFilter, setSiteFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FirestoreUserProfile | null>(null);
  const [viewing, setViewing] = useState<FirestoreUserProfile | null>(null);
  const [statusToggleTarget, setStatusToggleTarget] = useState<FirestoreUserProfile | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState<{
    uid: string;
    fullName: string;
    email: string;
    role: UserRole;
    siteIds: string[];
    vendorId: string;
    subVendorId: string;
    active: boolean;
  }>({
    uid: '',
    fullName: '',
    email: '',
    role: 'Site Manager',
    siteIds: ['site-1'],
    vendorId: '',
    subVendorId: '',
    active: true,
  });

  const canCreate = can('user_management', 'create');
  const canUpdate = can('user_management', 'update');
  const canDeleteOrToggle = can('user_management', 'delete');

  useEffect(() => {
    if (!isSuperAdmin || firestoreServiceStatus.state !== 'configured_initialized') {
      return;
    }

    const unsubscribe = subscribeAllUserProfiles(
      (profiles) => {
        setLiveProfiles(profiles);
        setFirestoreError(null);
      },
      (err) => {
        setFirestoreError(err);
      }
    );
    return () => unsubscribe();
  }, [isSuperAdmin]);

  const users: FirestoreUserProfile[] = useMemo(() => {
    if (liveProfiles && liveProfiles.length > 0) {
      return liveProfiles;
    }
    return localFallbackProfiles;
  }, [liveProfiles, localFallbackProfiles]);

  const isLiveFirestoreMode = Boolean(
    liveProfiles && liveProfiles.length > 0 && firestoreServiceStatus.state === 'configured_initialized'
  );

  const openAdd = () => {
    if (!canCreate) {
      onToast({ type: 'error', title: 'Only an active Super Admin can add users.' });
      return;
    }
    setEditing(null);
    setFormError(null);
    setForm({
      uid: '',
      fullName: '',
      email: '',
      role: 'Site Manager',
      siteIds: ['site-1'],
      vendorId: '',
      subVendorId: '',
      active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (profile: FirestoreUserProfile) => {
    if (!canUpdate) {
      onToast({ type: 'error', title: 'Only an active Super Admin can edit user roles.' });
      return;
    }
    setEditing(profile);
    setFormError(null);
    setForm({
      uid: profile.uid,
      fullName: profile.fullName,
      email: profile.email,
      role: profile.role,
      siteIds: profile.siteIds ?? [],
      vendorId: profile.vendorId ?? '',
      subVendorId: profile.subVendorId ?? '',
      active: profile.active,
    });
    setModalOpen(true);
  };

  const toggleSiteInForm = (siteId: string) => {
    setForm((prev) => {
      const exists = prev.siteIds.includes(siteId);
      return {
        ...prev,
        siteIds: exists ? prev.siteIds.filter((s) => s !== siteId) : [...prev.siteIds, siteId],
      };
    });
  };

  const handleRoleChange = (nextRole: UserRole) => {
    setForm((prev) => ({
      ...prev,
      role: nextRole,
      siteIds: nextRole === 'Super Admin' ? [] : prev.siteIds.length > 0 ? prev.siteIds : ['site-1'],
      vendorId: nextRole === 'Vendor' ? prev.vendorId : '',
      subVendorId: nextRole === 'Sub-Vendor' ? prev.subVendorId : '',
    }));
  };

  const handleSave = async () => {
    setFormError(null);
    const normalizedSites =
      form.role === 'Super Admin' ? [] : Array.from(new Set(form.siteIds));

    const draft = {
      uid: form.uid.trim(),
      fullName: form.fullName.trim(),
      email: form.email.trim().toLowerCase(),
      role: form.role,
      siteIds: normalizedSites,
      vendorId: form.role === 'Vendor' ? form.vendorId.trim() || null : null,
      subVendorId: form.role === 'Sub-Vendor' ? form.subVendorId.trim() || null : null,
      active: form.active,
    };

    const validation = validateUserAssignment(actorProfile, draft, users, Boolean(editing));
    if (!validation.valid) {
      setFormError(validation.error ?? 'Invalid user permission configuration.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (actorProfile && firestoreServiceStatus.state === 'configured_initialized' && isLiveFirestoreMode) {
        await saveUserProfileWithAudit({
          actor: actorProfile,
          target: draft,
          isEdit: Boolean(editing),
          previousProfile: editing,
        });
        onToast({
          type: 'success',
          title: editing ? 'User permissions updated' : 'User profile provisioned',
          message: `${draft.fullName} (${ROLE_DISPLAY_LABELS[draft.role]}) synced to Cloud Firestore with audit log.`,
        });
      } else {
        const nowIso = new Date().toISOString();
        setLocalFallbackProfiles((prev) => {
          if (editing) {
            return prev.map((u) =>
              u.uid === editing.uid
                ? {
                    ...u,
                    fullName: draft.fullName,
                    role: draft.role,
                    siteIds: draft.siteIds,
                    vendorId: draft.vendorId,
                    subVendorId: draft.subVendorId,
                    active: draft.active,
                    updatedAt: nowIso,
                  }
                : u
            );
          }
          return [
            {
              ...draft,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
            ...prev,
          ];
        });
        onToast({
          type: 'success',
          title: editing ? 'User updated (Preview)' : 'User provisioned (Preview)',
          message:
            'Connect Firebase & deploy firestore.rules to persist RBAC changes directly to Firestore.',
        });
      }
      setModalOpen(false);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to save user permissions to Firestore.';
      setFormError(msg);
      onToast({
        type: 'error',
        title: 'Save failed',
        message: msg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmStatusToggle = async () => {
    const target = statusToggleTarget;
    if (!target) return;
    if (!canDeleteOrToggle) {
      onToast({ type: 'error', title: 'Only an active Super Admin can change user status.' });
      setStatusToggleTarget(null);
      return;
    }
    if (actorProfile && target.uid === actorProfile.uid) {
      onToast({
        type: 'error',
        title: 'Protected Super Admin account',
        message: 'You cannot deactivate your own active Super Admin account.',
      });
      setStatusToggleTarget(null);
      return;
    }

    const nextActive = !target.active;
    try {
      if (actorProfile && firestoreServiceStatus.state === 'configured_initialized' && isLiveFirestoreMode) {
        await toggleUserActiveWithAudit(actorProfile, target, nextActive);
        onToast({
          type: nextActive ? 'success' : 'warning',
          title: nextActive ? 'User access restored' : 'User deactivated immediately',
          message: `${target.email} access updated and recorded in audit logs.`,
        });
      } else {
        setLocalFallbackProfiles((prev) =>
          prev.map((u) => (u.uid === target.uid ? { ...u, active: nextActive } : u))
        );
        onToast({
          type: nextActive ? 'success' : 'warning',
          title: nextActive ? 'User activated' : 'User deactivated',
        });
      }
    } catch (error) {
      onToast({
        type: 'error',
        title: 'Status update failed',
        message: error instanceof Error ? error.message : 'Failed to update user active state.',
      });
    } finally {
      setStatusToggleTarget(null);
    }
  };

  const filteredUsers: UserTableRow[] = useMemo(() => {
    return users
      .filter((u) => {
        if (roleFilter !== 'All' && u.role !== roleFilter) return false;
        if (statusFilter === 'Active' && !u.active) return false;
        if (statusFilter === 'Inactive' && u.active) return false;
        if (siteFilter !== 'All') {
          if (u.role === 'Super Admin') return true;
          if (!(u.siteIds ?? []).includes(siteFilter)) return false;
        }
        return true;
      })
      .map((u) => ({ ...u, id: u.uid }));
  }, [users, roleFilter, statusFilter, siteFilter]);

  const resolveLinkedEntityLabel = (u: FirestoreUserProfile): string => {
    if (u.role === 'Vendor' && u.vendorId) {
      const v = ENTITY_VENDOR_CATALOG.find((item) => item.id === u.vendorId);
      return v ? `${v.name} (${v.id})` : u.vendorId;
    }
    if (u.role === 'Sub-Vendor' && u.subVendorId) {
      const sv = ENTITY_SUB_VENDOR_CATALOG.find((item) => item.id === u.subVendorId);
      return sv ? `${sv.name} (${sv.id})` : u.subVendorId;
    }
    if (u.role === 'Super Admin') return 'All Organizations & Sites';
    return '—';
  };

  const columns: ColumnDef<UserTableRow>[] = [
    {
      key: 'fullName',
      header: 'User & UID',
      sortable: true,
      sortValue: (r) => r.fullName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">
            {r.fullName}
            {actorProfile?.uid === r.uid && (
              <span className="ml-2 text-[11px] font-medium text-teal-700">(Current Session)</span>
            )}
          </p>
          <p className="text-xs text-slate-500">{r.email}</p>
          <p className="text-[11px] font-mono text-slate-400 mt-0.5">{r.uid}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Assigned Role',
      sortable: true,
      sortValue: (r) => r.role,
      render: (r) => (
        <span className="font-medium text-slate-800">{ROLE_DISPLAY_LABELS[r.role]}</span>
      ),
    },
    {
      key: 'siteIds',
      header: 'Site Access',
      render: (r) => {
        if (r.role === 'Super Admin') {
          return <span className="text-xs font-medium text-teal-700">All Sites (Global)</span>;
        }
        const names = (r.siteIds ?? []).map((id) => resolveSiteDisplayName(id));
        return (
          <span className="text-xs text-slate-700">
            {names.length > 0 ? names.join(', ') : 'No sites assigned'}
          </span>
        );
      },
    },
    {
      key: 'linkedEntity',
      header: 'Linked Account',
      render: (r) => <span className="text-xs text-slate-600">{resolveLinkedEntityLabel(r)}</span>,
    },
    {
      key: 'active',
      header: 'Status',
      render: (r) => <StatusText status={r.active ? 'Active' : 'Inactive'} />,
    },
  ];

  if (!can('user_management', 'read')) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">403 — Access Denied</h2>
        <p className="text-sm text-slate-600 mt-2">
          User Management and permission configuration require an active Super Admin role.
        </p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="User Management & RBAC"
        description="Provision verified Gmail accounts by Firebase UID, assign least-privilege roles, restrict sites, and isolate Vendor/Sub-Vendor records."
        demoNotice={
          isLiveFirestoreMode
            ? `Connected to live Firestore users collection (${users.length} profiles). Changes write atomic audit logs.`
            : firestoreError
              ? `Showing preview accounts (Firestore listener: ${firestoreError}).`
              : 'Super Admin changes are written directly to Cloud Firestore with immutable audit logs.'
        }
        actions={
          canCreate ? (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add User</span>
            </button>
          ) : undefined
        }
      />

      {/* View Switcher */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg mb-5">
        <button
          type="button"
          onClick={() => setActiveView('users')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeView === 'users'
              ? 'bg-white text-teal-800 shadow-xs'
              : 'text-slate-600 hover:text-teal-800'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Users &amp; Site Assignments ({users.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('matrix')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeView === 'matrix'
              ? 'bg-white text-teal-800 shadow-xs'
              : 'text-slate-600 hover:text-teal-800'
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
          <span>Central Permission Matrix</span>
        </button>
      </div>

      {activeView === 'users' ? (
        <DataTable
          data={filteredUsers}
          columns={columns}
          defaultPageSize={10}
          searchPlaceholder="Search name, Gmail, Firebase UID, role, or site..."
          searchFilter={(row, q) =>
            row.fullName.toLowerCase().includes(q) ||
            row.email.toLowerCase().includes(q) ||
            row.uid.toLowerCase().includes(q) ||
            row.role.toLowerCase().includes(q) ||
            (row.siteIds ?? []).some((id) => resolveSiteDisplayName(id).toLowerCase().includes(q))
          }
          filterControls={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter users by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="All">All Roles</option>
                {ALL_USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_DISPLAY_LABELS[r]}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter users by site"
                value={siteFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="All">All Sites</option>
                {SITE_CATALOG.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.siteName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter users by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Active' | 'Inactive')}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          }
          onView={(r) => setViewing(r)}
          onEdit={canUpdate ? (r) => openEdit(r) : undefined}
          extraRowActions={
            canDeleteOrToggle
              ? (r) => (
                  <button
                    type="button"
                    disabled={actorProfile?.uid === r.uid}
                    onClick={() => setStatusToggleTarget(r)}
                    title={
                      actorProfile?.uid === r.uid
                        ? 'Current Super Admin session cannot be deactivated'
                        : r.active
                          ? 'Deactivate User'
                          : 'Activate User'
                    }
                    className={`p-1.5 rounded transition-colors ${
                      actorProfile?.uid === r.uid
                        ? 'text-slate-300 cursor-not-allowed'
                        : r.active
                          ? 'text-amber-600 hover:bg-amber-50'
                          : 'text-teal-700 hover:bg-teal-50'
                    }`}
                  >
                    {r.active ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                  </button>
                )
              : undefined
          }
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
            <h2 className="text-sm font-semibold text-slate-900">
              Least-Privilege Permission Matrix (6 Roles × 17 Modules)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Actions enforced identically across React guards, Express APIs, Cloud Functions, and Firestore Security Rules.
              Abbreviations: R = Read, C = Create, U = Update, D = Delete/Deactivate, A = Approve, I = Issue, E = Export.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                  <th className="py-2.5 px-4 font-semibold min-w-[220px]">Module</th>
                  {ALL_USER_ROLES.map((r) => (
                    <th key={r} className="py-2.5 px-3 font-semibold whitespace-nowrap">
                      {ROLE_DISPLAY_LABELS[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PERMISSION_MODULES.map((mod) => (
                  <tr key={mod.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{mod.label}</p>
                      <p className="text-[11px] text-slate-500">{mod.scopeDescription}</p>
                    </td>
                    {ALL_USER_ROLES.map((r) => {
                      const actions = PERMISSION_MATRIX[r][mod.id];
                      const code = actions
                        .map((a) => a.charAt(0).toUpperCase())
                        .join(' ');
                      return (
                        <td key={r} className="py-2.5 px-3 font-mono whitespace-nowrap">
                          {actions.length > 0 ? (
                            <span className="text-teal-800 font-semibold">{code}</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Permissions — ${editing.fullName}` : 'Add Application User'}
        subtitle="Keyed strictly by Firebase Authentication UID. Existing Command 5 Super Admin accounts are preserved."
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Firebase Auth UID *
              </label>
              <div className="relative">
                <input
                  type="text"
                  disabled={Boolean(editing)}
                  placeholder="Exact UID from Firebase Auth Console"
                  value={form.uid}
                  onChange={(e) => setForm({ ...form, uid: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Document ID in <code className="font-mono">users/{'{uid}'}</code>. Immutable after creation.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Verified Gmail / Email Address *
              </label>
              <input
                type="email"
                disabled={Boolean(editing)}
                placeholder="user@gmail.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
              <input
                type="text"
                placeholder="e.g. Arjun Mehta"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Assigned RBAC Role *
              </label>
              <select
                value={form.role}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                {ALL_USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_DISPLAY_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Conditional Entity Link */}
          {form.role === 'Vendor' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Linked Vendor Account *
              </label>
              <select
                value={form.vendorId}
                onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="">Select linked master vendor...</option>
                {ENTITY_VENDOR_CATALOG.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.id})
                  </option>
                ))}
              </select>
            </div>
          )}

          {form.role === 'Sub-Vendor' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Linked Sub-Vendor Account *
              </label>
              <select
                value={form.subVendorId}
                onChange={(e) => setForm({ ...form, subVendorId: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="">Select linked sub-vendor...</option>
                {ENTITY_SUB_VENDOR_CATALOG.map((sv) => (
                  <option key={sv.id} value={sv.id}>
                    {sv.name} ({sv.id}) — Parent: {sv.parentVendorName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Site Assignment */}
          <div className="pt-2 border-t border-slate-200">
            <label className="block text-xs font-medium text-slate-700 mb-2">
              Permitted Sites {form.role === 'Super Admin' ? '(Global Access)' : '*'}
            </label>
            {form.role === 'Super Admin' ? (
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">
                Super Admin has unrestricted access to all organizations and sites automatically.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SITE_CATALOG.map((site) => {
                  const checked = form.siteIds.includes(site.id);
                  return (
                    <label
                      key={site.id}
                      className={`flex items-center gap-2.5 px-3 py-2 border rounded-md text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-teal-50/70 border-teal-500 text-teal-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSiteInForm(site.id)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                      />
                      <span className="font-medium">{site.siteName}</span>
                      <span className="ml-auto font-mono text-[11px] text-slate-500">
                        {site.siteCode}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Account Status Toggle */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.active}
                disabled={Boolean(actorProfile && form.uid === actorProfile.uid)}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              <span>Account Active (Deactivating revokes Firestore &amp; Portal access immediately)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>{isSubmitting ? 'Saving...' : editing ? 'Save Permissions' : 'Provision User'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* View User Details & Role Permissions */}
      <Modal
        open={Boolean(viewing)}
        title={viewing ? `User Details — ${viewing.fullName}` : ''}
        onClose={() => setViewing(null)}
        maxWidthClass="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-md p-4">
              <div>
                <dt className="text-slate-500">Firebase Auth UID</dt>
                <dd className="font-mono font-medium text-slate-900 mt-0.5">{viewing.uid}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Email</dt>
                <dd className="font-medium text-slate-900 mt-0.5">{viewing.email}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Role</dt>
                <dd className="font-semibold text-teal-800 mt-0.5">
                  {ROLE_DISPLAY_LABELS[viewing.role]}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Account Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={viewing.active ? 'Active' : 'Inactive'} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Permitted Sites</dt>
                <dd className="text-slate-800 mt-0.5">
                  {viewing.role === 'Super Admin'
                    ? 'All Sites (Unrestricted)'
                    : (viewing.siteIds ?? []).map((id) => resolveSiteDisplayName(id)).join(', ') ||
                      'None'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Linked Vendor / Sub-Vendor</dt>
                <dd className="text-slate-800 mt-0.5">{resolveLinkedEntityLabel(viewing)}</dd>
              </div>
            </dl>

            <div>
              <h3 className="text-xs font-semibold text-slate-800 mb-2 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                <span>Effective Module Permissions ({ROLE_DISPLAY_LABELS[viewing.role]})</span>
              </h3>
              <div className="border border-slate-200 rounded-md max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
                {PERMISSION_MODULES.map((mod) => {
                  const actions = PERMISSION_MATRIX[viewing.role][mod.id];
                  return (
                    <div
                      key={mod.id}
                      className="flex items-center justify-between gap-4 px-3.5 py-2"
                    >
                      <span className="text-slate-800 font-medium">{mod.label}</span>
                      <span className="font-mono text-right">
                        {actions.length > 0 ? (
                          <span className="text-teal-800">
                            {ALL_PERMISSION_ACTIONS.filter((a) => actions.includes(a)).join(', ')}
                          </span>
                        ) : (
                          <span className="text-slate-400">No access</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Activate / Deactivate Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(statusToggleTarget)}
        title={statusToggleTarget?.active ? 'Deactivate User Access?' : 'Restore User Access?'}
        description={
          statusToggleTarget?.active
            ? `Deactivating ${statusToggleTarget.fullName} (${statusToggleTarget.email}) will revoke Firestore & portal access immediately.`
            : `Re-activate ${statusToggleTarget?.fullName} (${statusToggleTarget?.email}) with role ${statusToggleTarget ? ROLE_DISPLAY_LABELS[statusToggleTarget.role] : ''}?`
        }
        confirmLabel={statusToggleTarget?.active ? 'Deactivate Account' : 'Activate Account'}
        onCancel={() => setStatusToggleTarget(null)}
        onConfirm={handleConfirmStatusToggle}
      />
    </div>
  );
}
