import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Database,
  History,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { SyncStatusBadge } from '../components/firebase/SyncStatusBadge';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { useBillingData } from '../context/BillingDataContext';
import {
  DEMO_AUDIT_LOGS,
  DEMO_CABS,
  DEMO_CLIENTS,
  DEMO_EXPENSES,
  DEMO_FINAL_TRIPS,
  DEMO_MASTER_TRIPS,
  DEMO_SITES,
} from '../data/demoData';
import {
  SiteFormDraft,
  SiteLinkedCounts,
  SyncStatus,
  assignClientsToSiteWithAudit,
  checkSiteLinkedRecords,
  firestoreServiceStatus,
  formatTimestampValue,
  getFriendlyFirestoreError,
  getLinkedSiteSummary,
  safeDeleteSiteWithAudit,
  saveSiteWithAudit,
  seedDefaultSitesToFirestore,
  subscribePermittedSites,
  subscribeSiteAuditLogs,
  toggleSiteActiveWithAudit,
  validateSiteFormInput,
} from '../firebase';
import { usePermissions } from '../security/usePermissions';
import { AuditLogRecord, SiteRecord, ToastMessage } from '../types/models';

interface SiteManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const EMPTY_FORM: SiteFormDraft = {
  siteName: '',
  siteCode: '',
  address: '',
  city: '',
  contactPerson: '',
  contactNumber: '',
  email: '',
  assignedManagers: [],
  assignedClientIds: [],
  bufferKmConfig: '',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  active: true,
};

const TIMEZONE_OPTIONS = ['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore'];
const CURRENCY_OPTIONS = ['INR', 'USD', 'AED', 'SGD'];

export function SiteManagementPage({ onToast }: SiteManagementPageProps) {
  const { userProfile } = useAuth();
  const { rateSlabs, invoices, subVendorBills } = useBillingData();
  const { can, role, isSuperAdmin, filterByScope } = usePermissions();

  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';
  const isExternalPartner = role === 'Vendor' || role === 'Sub-Vendor';
  const canReadAuditLogs = can('audit_logs', 'read');

  const [sites, setSites] = useState<SiteRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_SITES.map((s) => ({
          ...s,
          siteId: s.id,
          timezone: s.timezone ?? 'Asia/Kolkata',
          currency: s.currency ?? 'INR',
          active: s.status === 'Active',
          assignedClientIds: s.assignedClientIds ?? [],
        }))
  );
  const [loadingSites, setLoadingSites] = useState<boolean>(isFirestoreLive);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [clientFilter, setClientFilter] = useState<string>('All');
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingSite, setEditingSite] = useState<SiteRecord | null>(null);
  const [form, setForm] = useState<SiteFormDraft>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [clientModalSite, setClientModalSite] = useState<SiteRecord | null>(null);
  const [clientSelection, setClientSelection] = useState<string[]>([]);

  const [deleteTarget, setDeleteTarget] = useState<SiteRecord | null>(null);
  const [deleteChecks, setDeleteChecks] = useState<SiteLinkedCounts | null>(null);
  const [checkingDelete, setCheckingDelete] = useState<boolean>(false);

  const [liveAuditLogs, setLiveAuditLogs] = useState<AuditLogRecord[]>([]);
  const [localAuditLogs, setLocalAuditLogs] = useState<AuditLogRecord[]>(DEMO_AUDIT_LOGS);
  const [auditError, setAuditError] = useState<string | null>(null);

  const clientNamesById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of DEMO_CLIENTS) {
      map[c.id] = c.clientName;
    }
    return map;
  }, []);

  // Real-time Firestore listener for permitted sites
  useEffect(() => {
    if (!isFirestoreLive) {
      setLoadingSites(false);
      setSyncStatus('offline');
      return;
    }
    setLoadingSites(true);
    setSyncError(null);

    const unsubscribe = subscribePermittedSites(
      userProfile,
      (liveSites, meta) => {
        setSites(liveSites);
        setLoadingSites(false);
        setSyncError(null);
        if (meta.hasPendingWrites) {
          setSyncStatus('saving');
        } else if (meta.fromCache) {
          setSyncStatus('offline');
        } else {
          setSyncStatus('synced');
        }
      },
      (errMessage) => {
        setLoadingSites(false);
        setSyncStatus('error');
        setSyncError(errMessage);
      }
    );

    return () => unsubscribe();
  }, [isFirestoreLive, userProfile]);

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? null,
    [sites, selectedSiteId]
  );

  // Live audit logs listener when viewing a specific site
  useEffect(() => {
    if (!selectedSite || !isFirestoreLive || !canReadAuditLogs) {
      setLiveAuditLogs([]);
      setAuditError(null);
      return;
    }

    const unsubscribe = subscribeSiteAuditLogs(
      selectedSite.siteId ?? selectedSite.id,
      (logs) => {
        setLiveAuditLogs(logs);
        setAuditError(null);
      },
      (err) => {
        setAuditError(err);
      }
    );

    return () => unsubscribe();
  }, [selectedSite, isFirestoreLive, canReadAuditLogs]);

  const scopedSites = useMemo(
    () =>
      filterByScope('organizations_sites', sites, (s) => ({
        siteIdOrName: s.siteId ?? s.id,
      })),
    [filterByScope, sites]
  );

  const filteredSites = useMemo(() => {
    return scopedSites.filter((site) => {
      if (statusFilter !== 'All' && site.status !== statusFilter) return false;
      if (!isExternalPartner && clientFilter !== 'All') {
        const assigned = site.assignedClientIds ?? [];
        const nameMatch = DEMO_CLIENTS.find((c) => c.id === clientFilter)?.operatingSites.includes(
          site.siteName
        );
        if (!assigned.includes(clientFilter) && !nameMatch) return false;
      }
      return true;
    });
  }, [scopedSites, statusFilter, clientFilter, isExternalPartner]);

  const activeCount = useMemo(
    () => scopedSites.filter((s) => s.status === 'Active').length,
    [scopedSites]
  );

  const getEffectiveClientIdsForSite = (site: SiteRecord): string[] => {
    if (Array.isArray(site.assignedClientIds) && site.assignedClientIds.length > 0) {
      return site.assignedClientIds;
    }
    // Fallback check by site name for legacy seed records without explicit IDs
    return DEMO_CLIENTS.filter((c) => c.operatingSites.includes(site.siteName)).map((c) => c.id);
  };

  const openAddModal = () => {
    if (!can('organizations_sites', 'create')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    setEditingSite(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (site: SiteRecord) => {
    if (!can('organizations_sites', 'update')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    setEditingSite(site);
    setForm({
      siteId: site.siteId ?? site.id,
      siteName: site.siteName,
      siteCode: site.siteCode,
      address: site.address ?? '',
      city: site.city ?? '',
      contactPerson: site.contactPerson ?? '',
      contactNumber: site.contactNumber ?? '',
      email: site.email ?? '',
      assignedManagers: site.assignedManagers ?? [],
      assignedClientIds: getEffectiveClientIdsForSite(site),
      bufferKmConfig: site.bufferKmConfig ?? '',
      timezone: site.timezone ?? 'Asia/Kolkata',
      currency: site.currency ?? 'INR',
      active: site.active ?? site.status === 'Active',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveSite = async () => {
    if (!userProfile || !can('organizations_sites', editingSite ? 'update' : 'create')) {
      onToast({ type: 'error', title: 'Only an active Super Admin can manage sites' });
      return;
    }

    const validation = validateSiteFormInput(form, sites, Boolean(editingSite));
    if (!validation.valid || !validation.normalizedCode) {
      setFormError(validation.error ?? 'Invalid site information.');
      return;
    }

    setFormError(null);
    setSaving(true);
    setSyncStatus('saving');

    try {
      if (isFirestoreLive) {
        const saved = await saveSiteWithAudit({
          actor: userProfile,
          draft: { ...form, siteCode: validation.normalizedCode },
          isEdit: Boolean(editingSite),
          previousSite: editingSite,
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: editingSite ? `Updated site ${saved.siteCode}` : `Created site ${saved.siteCode}`,
          message: editingSite
            ? `Site ID ${saved.siteId} preserved and audit logged.`
            : `${saved.siteName} added with ${saved.timezone} / ${saved.currency}.`,
        });
      } else {
        const nextId = editingSite ? editingSite.id : `site-${Date.now()}`;
        const nextRecord: SiteRecord = {
          id: nextId,
          siteId: nextId,
          siteName: form.siteName.trim(),
          siteCode: validation.normalizedCode,
          address: form.address.trim(),
          city: form.city.trim(),
          contactPerson: form.contactPerson.trim(),
          contactNumber: form.contactNumber.trim(),
          email: form.email.trim(),
          assignedManagers: form.assignedManagers,
          assignedClientIds: form.assignedClientIds,
          bufferKmConfig: form.bufferKmConfig.trim() || 'Organization Default',
          timezone: form.timezone || 'Asia/Kolkata',
          currency: form.currency || 'INR',
          active: form.active,
          status: form.active ? 'Active' : 'Inactive',
          createdBy: editingSite?.createdBy ?? userProfile.uid,
          createdAt: editingSite?.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setSites((prev) =>
          editingSite
            ? prev.map((s) => (s.id === editingSite.id ? nextRecord : s))
            : [nextRecord, ...prev]
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-local-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Site Management',
            action: editingSite ? 'Updated Site Details' : 'Created Site',
            recordRef: `${nextRecord.siteName} (${nextRecord.siteCode})`,
            siteId: nextId,
            site: nextRecord.siteName,
            beforeValue: editingSite
              ? `name="${editingSite.siteName}"; code=${editingSite.siteCode}; active=${String(editingSite.active)}`
              : undefined,
            afterValue: `name="${nextRecord.siteName}"; code=${nextRecord.siteCode}; active=${String(nextRecord.active)}`,
            summary: `${editingSite ? 'Updated' : 'Created'} site ${nextRecord.siteName}`,
          },
          ...prev,
        ]);
        onToast({
          type: 'success',
          title: editingSite ? 'Site updated (Local preview)' : 'Site created (Local preview)',
        });
      }
      setFormOpen(false);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setFormError(msg);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Unable to save site', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSiteStatus = async (site: SiteRecord) => {
    if (!userProfile || !can('organizations_sites', 'update')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const currentActive = site.active ?? site.status === 'Active';
    const nextActive = !currentActive;

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await toggleSiteActiveWithAudit(userProfile, site, nextActive);
        setSyncStatus('synced');
      } else {
        setSites((prev) =>
          prev.map((s) =>
            s.id === site.id
              ? {
                  ...s,
                  active: nextActive,
                  status: nextActive ? 'Active' : 'Inactive',
                  updatedAt: new Date().toISOString(),
                }
              : s
          )
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-local-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Site Management',
            action: nextActive ? 'Activated Site' : 'Deactivated Site',
            recordRef: `${site.siteName} (${site.siteCode})`,
            siteId: site.id,
            site: site.siteName,
            beforeValue: `active=${String(currentActive)}`,
            afterValue: `active=${String(nextActive)}`,
            summary: `${nextActive ? 'Activated' : 'Deactivated'} site ${site.siteName}`,
          },
          ...prev,
        ]);
      }
      onToast({
        type: nextActive ? 'success' : 'info',
        title: `${site.siteCode} ${nextActive ? 'activated' : 'deactivated'}`,
      });
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Status update failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const openClientAssignmentModal = (site: SiteRecord) => {
    if (!can('organizations_sites', 'update')) return;
    setClientModalSite(site);
    setClientSelection(getEffectiveClientIdsForSite(site));
  };

  const handleSaveClientAssignments = async () => {
    if (!userProfile || !clientModalSite || !can('organizations_sites', 'update')) return;
    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await assignClientsToSiteWithAudit(
          userProfile,
          clientModalSite,
          clientSelection,
          clientNamesById
        );
        setSyncStatus('synced');
      } else {
        const beforeIds = getEffectiveClientIdsForSite(clientModalSite);
        setSites((prev) =>
          prev.map((s) =>
            s.id === clientModalSite.id
              ? { ...s, assignedClientIds: clientSelection, updatedAt: new Date().toISOString() }
              : s
          )
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-local-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Site Management',
            action: 'Updated Site Client Assignments',
            recordRef: `${clientModalSite.siteName} (${clientModalSite.siteCode})`,
            siteId: clientModalSite.id,
            site: clientModalSite.siteName,
            beforeValue: beforeIds.map((id) => clientNamesById[id] ?? id).join(', ') || 'None',
            afterValue: clientSelection.map((id) => clientNamesById[id] ?? id).join(', ') || 'None',
            summary: `Updated client assignments (${clientSelection.length} clients)`,
          },
          ...prev,
        ]);
      }
      onToast({
        type: 'success',
        title: 'Client assignments updated',
        message: `${clientSelection.length} client(s) mapped to ${clientModalSite.siteCode}.`,
      });
      setClientModalSite(null);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Client assignment failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const openDeleteModal = async (site: SiteRecord) => {
    if (!can('organizations_sites', 'delete')) return;
    setDeleteTarget(site);
    setDeleteChecks(null);
    setCheckingDelete(true);
    try {
      const counts = await checkSiteLinkedRecords(site, { rateSlabs, invoices, subVendorBills });
      setDeleteChecks(counts);
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!userProfile || !deleteTarget || !deleteChecks || !can('organizations_sites', 'delete')) {
      return;
    }
    const blockers = getLinkedSiteSummary(deleteChecks);
    if (blockers.length > 0) {
      onToast({
        type: 'warning',
        title: 'Deletion blocked',
        message: `Site has historical records (${blockers.join(', ')}). Use Deactivate instead.`,
      });
      return;
    }

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await safeDeleteSiteWithAudit(userProfile, deleteTarget, deleteChecks);
        setSyncStatus('synced');
      } else {
        setSites((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      }
      if (selectedSiteId === deleteTarget.id) {
        setSelectedSiteId(null);
      }
      onToast({
        type: 'info',
        title: `Deleted unlinked site ${deleteTarget.siteCode}`,
      });
      setDeleteTarget(null);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      onToast({ type: 'error', title: 'Safe delete failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemoSites = async () => {
    if (!userProfile || !isSuperAdmin || !isFirestoreLive) return;
    setSaving(true);
    setSyncStatus('saving');
    try {
      const enriched = DEMO_SITES.map((s) => ({
        ...s,
        assignedClientIds: DEMO_CLIENTS.filter((c) => c.operatingSites.includes(s.siteName)).map(
          (c) => c.id
        ),
      }));
      await seedDefaultSitesToFirestore(userProfile, enriched);
      setSyncStatus('synced');
      onToast({
        type: 'success',
        title: 'Default operating sites seeded to Firestore',
      });
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Failed to seed sites', message: msg });
    } finally {
      setSaving(false);
    }
  };

  // Dedicated Site Detail Page View
  if (selectedSite) {
    const siteNameLower = selectedSite.siteName.trim().toLowerCase();
    const assignedClientIds = getEffectiveClientIdsForSite(selectedSite);
    const assignedClients = DEMO_CLIENTS.filter((c) => assignedClientIds.includes(c.id));
    const linkedCabs = DEMO_CABS.filter((c) =>
      c.permittedSites.some((s) => s.trim().toLowerCase() === siteNameLower || s === selectedSite.id)
    );
    const linkedMasterTrips = DEMO_MASTER_TRIPS.filter(
      (t) => t.site.trim().toLowerCase() === siteNameLower
    );
    const linkedFinalTrips = DEMO_FINAL_TRIPS.filter(
      (t) => t.site.trim().toLowerCase() === siteNameLower
    );
    const linkedSlabs = rateSlabs.filter(
      (r) => r.siteName.trim().toLowerCase() === siteNameLower
    );
    const linkedInvoices = invoices.filter(
      (i) => i.siteName.trim().toLowerCase() === siteNameLower
    );
    const linkedBills = subVendorBills.filter(
      (b) => b.siteName.trim().toLowerCase() === siteNameLower
    );
    const linkedExpenses = DEMO_EXPENSES.filter(
      (e) => e.siteName.trim().toLowerCase() === siteNameLower
    );

    const combinedSiteAudit = isFirestoreLive
      ? liveAuditLogs
      : localAuditLogs.filter(
          (l) =>
            l.siteId === selectedSite.id ||
            l.site.trim().toLowerCase() === siteNameLower ||
            l.site === 'All Sites'
        );

    const isActive = selectedSite.active ?? selectedSite.status === 'Active';

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedSiteId(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Site Management</span>
          </button>
          <div className="flex items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            <StatusText status={selectedSite.status} />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold text-slate-900">{selectedSite.siteName}</h1>
                <span className="font-mono text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  {selectedSite.siteCode}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1.5 font-mono">
                Site ID: {selectedSite.siteId ?? selectedSite.id} · {selectedSite.timezone ?? 'Asia/Kolkata'} ·{' '}
                {selectedSite.currency ?? 'INR'}
              </p>
            </div>

            {isSuperAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(selectedSite)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
                <button
                  type="button"
                  onClick={() => openClientAssignmentModal(selectedSite)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Assign Clients</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleToggleSiteStatus(selectedSite)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap transition-colors ${
                    isActive
                      ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                      : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{isActive ? 'Deactivate Site' : 'Activate Site'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Operational Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-5 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Permitted Cabs</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {linkedCabs.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Master Trips</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {linkedMasterTrips.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Final Trips</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {linkedFinalTrips.length}
              </p>
            </div>
            {!isExternalPartner && (
              <>
                <div>
                  <p className="text-xs text-slate-500">Assigned Clients</p>
                  <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                    {assignedClients.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Rate Slabs</p>
                  <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                    {linkedSlabs.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Invoices &amp; Bills</p>
                  <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                    {linkedInvoices.length + linkedBills.length}
                  </p>
                </div>
              </>
            )}
            {isExternalPartner && (
              <div>
                <p className="text-xs text-slate-500">Daily Expenses</p>
                <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                  {linkedExpenses.length}
                </p>
              </div>
            )}
          </div>

          {/* Site Metadata */}
          <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 pt-5 text-sm">
            <div>
              <dt className="text-xs text-slate-500">City &amp; Address</dt>
              <dd className="text-slate-900 mt-0.5">
                {selectedSite.address || selectedSite.city
                  ? `${selectedSite.address}${selectedSite.city ? `, ${selectedSite.city}` : ''}`
                  : 'Not provided (Optional)'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Site Contact Person</dt>
              <dd className="text-slate-900 mt-0.5">
                {selectedSite.contactPerson || 'Not assigned (Optional)'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Contact Phone &amp; Email</dt>
              <dd className="text-slate-900 mt-0.5 space-y-0.5">
                {selectedSite.contactNumber && (
                  <p className="flex items-center gap-1.5 text-xs tabular-nums">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{selectedSite.contactNumber}</span>
                  </p>
                )}
                {selectedSite.email && (
                  <p className="flex items-center gap-1.5 text-xs">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{selectedSite.email}</span>
                  </p>
                )}
                {!selectedSite.contactNumber && !selectedSite.email && (
                  <span className="text-slate-500 text-xs">Not provided (Optional)</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">KM Buffer Override</dt>
              <dd className="text-slate-900 mt-0.5">{selectedSite.bufferKmConfig || 'Organization Default'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Assigned Managers</dt>
              <dd className="text-slate-900 mt-0.5">
                {selectedSite.assignedManagers.length > 0
                  ? selectedSite.assignedManagers.join(', ')
                  : 'Unassigned'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Created By &amp; Updated</dt>
              <dd className="text-xs text-slate-700 mt-0.5 font-mono">
                {selectedSite.createdBy ?? 'system'} · {formatTimestampValue(selectedSite.updatedAt)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Assigned Clients (Hidden for External Vendors/Sub-Vendors) */}
        {!isExternalPartner ? (
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Site-Wise Client Assignments</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Corporate client accounts authorized for operations and billing at {selectedSite.siteCode}.
                </p>
              </div>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => openClientAssignmentModal(selectedSite)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Manage Assignments</span>
                </button>
              )}
            </div>
            {assignedClients.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No clients assigned to this operating site yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-2.5">Client Name</th>
                      <th className="px-4 py-2.5">Client Code</th>
                      <th className="px-4 py-2.5">Primary Contact</th>
                      <th className="px-4 py-2.5">Billing Cycle</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {assignedClients.map((client) => (
                      <tr key={client.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{client.clientName}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700">{client.clientCode}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {client.contactPerson} · {client.phone}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">{client.billingCycle}</td>
                        <td className="px-4 py-3">
                          <StatusText status={client.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : (
          <div className="bg-teal-50/50 border border-teal-200 rounded-lg p-4 text-xs text-teal-900">
            Partner View Scope: Showing operational hub information only for your permitted site ({selectedSite.siteCode}). Client contract schedules remain restricted to internal operations and finance personnel.
          </div>
        )}

        {/* Site Audit History */}
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">Site Audit History</h2>
            </div>
            <span className="text-xs text-slate-500">Immutable change log</span>
          </div>
          {!canReadAuditLogs ? (
            <div className="p-5 text-xs text-slate-500">
              Detailed audit logs are restricted to Super Admin and authorized Accounts / Finance roles.
            </div>
          ) : auditError ? (
            <div className="p-5 text-xs text-red-700">{auditError}</div>
          ) : combinedSiteAudit.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              No audit events recorded for {selectedSite.siteCode} yet. Edits, client assignments, and status updates appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {combinedSiteAudit.map((entry) => (
                <div key={entry.id} className="px-5 py-3.5 text-xs flex flex-col gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-slate-900">
                      {entry.action} — <span className="text-slate-600">{entry.summary}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {entry.timestamp}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Actor: <strong>{entry.actorName}</strong> ({entry.actorRole}
                      {entry.actorUid ? ` · UID: ${entry.actorUid}` : ''})
                    </span>
                    {(entry.beforeValue || entry.afterValue) && (
                      <span className="font-mono text-slate-700">
                        {entry.beforeValue ? `Before: [${entry.beforeValue}] ` : ''}
                        {entry.afterValue ? `-> After: [${entry.afterValue}]` : ''}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  const columns: ColumnDef<SiteRecord>[] = [
    {
      key: 'siteName',
      header: 'Site Name & Location',
      sortable: true,
      sortValue: (r) => r.siteName,
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelectedSiteId(r.id)}
          className="text-left group"
        >
          <p className="font-medium text-slate-900 group-hover:text-teal-700 transition-colors">
            {r.siteName}
          </p>
          <p className="text-xs text-slate-500">
            {r.city || r.address || 'Location optional'}
          </p>
        </button>
      ),
    },
    {
      key: 'siteCode',
      header: 'Site Code',
      sortable: true,
      sortValue: (r) => r.siteCode,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-slate-900">{r.siteCode}</span>
      ),
    },
    {
      key: 'contact',
      header: 'Site Contact',
      render: (r) => (
        <div className="text-xs text-slate-700">
          <p className="font-medium text-slate-800">{r.contactPerson || '—'}</p>
          <p className="text-slate-500 tabular-nums">{r.contactNumber || r.email || 'Optional'}</p>
        </div>
      ),
    },
    ...(!isExternalPartner
      ? [
          {
            key: 'clients',
            header: 'Assigned Clients',
            render: (r: SiteRecord) => {
              const clientIds = getEffectiveClientIdsForSite(r);
              if (clientIds.length === 0) {
                return <span className="text-xs text-slate-400">None assigned</span>;
              }
              const firstName = clientNamesById[clientIds[0]] ?? clientIds[0];
              return (
                <div className="text-xs text-slate-700">
                  <span className="font-medium">{firstName}</span>
                  {clientIds.length > 1 && (
                    <span className="text-slate-500"> +{clientIds.length - 1} more</span>
                  )}
                </div>
              );
            },
          },
        ]
      : []),
    {
      key: 'region',
      header: 'Timezone / Currency',
      render: (r) => (
        <span className="font-mono text-xs text-slate-600">
          {r.timezone ?? 'Asia/Kolkata'} · {r.currency ?? 'INR'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusText status={r.status} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Site Management"
        description="Manage operating hubs, unique site codes, client assignments, active status, and site-level access boundaries."
        demoNotice={
          isSuperAdmin
            ? 'Super Admin view: Real-time Firestore site synchronization active. Changes apply immediately to site-scoped RBAC permissions.'
            : `Scoped view (${role}): Showing only sites explicitly authorized on your user profile.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            {can('organizations_sites', 'create') && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Add New Site</span>
              </button>
            )}
          </div>
        }
      />

      {/* Operational & Live Status Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Permitted Sites</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              {scopedSites.length}
            </p>
          </div>
          <MapPin className="w-5 h-5 text-teal-600" />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Active Operating Sites</p>
            <p className="text-xl font-semibold text-emerald-700 tabular-nums mt-0.5">
              {activeCount}
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Access Boundary</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {isSuperAdmin ? 'All Sites (Global)' : `${scopedSites.length} Assigned Hub(s)`}
            </p>
          </div>
          <Users className="w-5 h-5 text-slate-500" />
        </div>
      </div>

      {syncError && (
        <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-800">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Firestore Site Listener Error</p>
            <p className="mt-0.5">{syncError}</p>
          </div>
        </div>
      )}

      <DataTable
        data={filteredSites}
        columns={columns}
        isLoading={loadingSites}
        emptyTitle={
          isFirestoreLive && sites.length === 0 && isSuperAdmin
            ? 'No operating sites in Firestore yet'
            : 'No matching sites found'
        }
        emptyDescription={
          isFirestoreLive && sites.length === 0 && isSuperAdmin
            ? 'Create your first operating site or initialize the 4 standard regional hubs into Cloud Firestore.'
            : 'Adjust your search/filters or contact your Super Admin for site access.'
        }
        emptyAction={
          isFirestoreLive && sites.length === 0 && isSuperAdmin ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={handleSeedDemoSites}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Initialize Default Sites</span>
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Custom Site</span>
              </button>
            </div>
          ) : undefined
        }
        searchPlaceholder="Search site name, code, city, contact person, or email..."
        searchFilter={(row, q) => {
          const clientText = getEffectiveClientIdsForSite(row)
            .map((id) => clientNamesById[id] ?? '')
            .join(' ')
            .toLowerCase();
          return (
            row.siteName.toLowerCase().includes(q) ||
            row.siteCode.toLowerCase().includes(q) ||
            row.city.toLowerCase().includes(q) ||
            row.address.toLowerCase().includes(q) ||
            (row.contactPerson ?? '').toLowerCase().includes(q) ||
            (row.email ?? '').toLowerCase().includes(q) ||
            (!isExternalPartner && clientText.includes(q))
          );
        }}
        filterControls={
          <>
            <select
              aria-label="Filter sites by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Active' | 'Inactive')}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
            {!isExternalPartner && (
              <select
                aria-label="Filter sites by assigned client"
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="All">All Clients</option>
                {DEMO_CLIENTS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.clientName}
                  </option>
                ))}
              </select>
            )}
          </>
        }
        onView={(r) => setSelectedSiteId(r.id)}
        onEdit={can('organizations_sites', 'update') ? openEditModal : undefined}
        extraRowActions={
          can('organizations_sites', 'update')
            ? (r) => {
                const isActive = r.active ?? r.status === 'Active';
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => openClientAssignmentModal(r)}
                      title="Assign clients"
                      aria-label={`Assign clients to ${r.siteName}`}
                      className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded transition-colors"
                    >
                      <Building2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleSiteStatus(r)}
                      title={isActive ? 'Deactivate site' : 'Activate site'}
                      aria-label={isActive ? `Deactivate ${r.siteName}` : `Activate ${r.siteName}`}
                      className={`p-1.5 rounded transition-colors ${
                        isActive
                          ? 'text-slate-500 hover:text-amber-700 hover:bg-amber-50'
                          : 'text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50'
                      }`}
                    >
                      <Power className="w-4 h-4" />
                    </button>
                  </>
                );
              }
            : undefined
        }
        onDelete={can('organizations_sites', 'delete') ? openDeleteModal : undefined}
      />

      {/* Add / Edit Site Modal */}
      <Modal
        open={formOpen}
        maxWidthClass="max-w-2xl"
        title={editingSite ? `Edit Operating Site — ${editingSite.siteCode}` : 'Add New Operating Site'}
        subtitle={
          editingSite
            ? `Preserving immutable Site ID: ${editingSite.siteId ?? editingSite.id}`
            : 'Site Name and Site Code are required; all contact, address, and client fields are optional.'
        }
        onClose={() => setFormOpen(false)}
      >
        <div className="space-y-4">
          {formError && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Site Name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={form.siteName}
                onChange={(e) => setForm({ ...form, siteName: e.target.value })}
                placeholder="e.g. Bengaluru Tech Park Hub"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Site Code <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={form.siteCode}
                onChange={(e) => setForm({ ...form, siteCode: e.target.value.toUpperCase() })}
                placeholder="e.g. BLR-TP01"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                City (Optional)
              </label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="e.g. Bengaluru"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                KM Buffer Override (Optional)
              </label>
              <input
                type="text"
                value={form.bufferKmConfig}
                onChange={(e) => setForm({ ...form, bufferKmConfig: e.target.value })}
                placeholder="Defaults to Organization Settings"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Address (Optional)
            </label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Hub street address, landmark, PIN code"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Person (Optional)
              </label>
              <input
                type="text"
                value={form.contactPerson}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                placeholder="Site coordinator name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Number (Optional)
              </label>
              <input
                type="text"
                value={form.contactNumber}
                onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
                placeholder="+91 98450 00000"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Site Email (Optional)
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="site-desk@company.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Timezone</label>
              <select
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
              <select
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {CURRENCY_OPTIONS.map((curr) => (
                  <option key={curr} value={curr}>
                    {curr}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                  className="rounded border-slate-300 text-teal-600"
                />
                <span>Site Active</span>
              </label>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200">
            <label className="block text-xs font-medium text-slate-700 mb-2">
              Assign Clients to Site (Optional)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_CLIENTS.map((client) => {
                const checked = form.assignedClientIds.includes(client.id);
                return (
                  <label
                    key={client.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-teal-50/70 border-teal-300 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setForm((prev) => ({
                          ...prev,
                          assignedClientIds: e.target.checked
                            ? [...prev.assignedClientIds, client.id]
                            : prev.assignedClientIds.filter((id) => id !== client.id),
                        }));
                      }}
                      className="rounded border-slate-300 text-teal-600"
                    />
                    <span className="truncate font-medium">{client.clientName}</span>
                    <span className="font-mono text-[11px] text-slate-500 ml-auto">
                      {client.clientCode}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveSite}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md transition-colors"
            >
              {saving ? 'Saving...' : editingSite ? 'Save Changes' : 'Create Site'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Client Assignment Modal */}
      <Modal
        open={Boolean(clientModalSite)}
        title={clientModalSite ? `Assign Clients — ${clientModalSite.siteCode}` : ''}
        subtitle="Select the corporate clients permitted to operate and bill at this site."
        onClose={() => setClientModalSite(null)}
      >
        {clientModalSite && (
          <div className="space-y-4">
            <div className="space-y-2">
              {DEMO_CLIENTS.map((client) => {
                const checked = clientSelection.includes(client.id);
                return (
                  <label
                    key={client.id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border text-sm cursor-pointer transition-colors ${
                      checked
                        ? 'bg-teal-50/70 border-teal-300 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setClientSelection((prev) =>
                            e.target.checked
                              ? [...prev, client.id]
                              : prev.filter((id) => id !== client.id)
                          )
                        }
                        className="rounded border-slate-300 text-teal-600"
                      />
                      <div>
                        <p className="font-medium text-slate-900">{client.clientName}</p>
                        <p className="text-xs text-slate-500">
                          {client.contactPerson} · {client.billingCycle}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-500">{client.clientCode}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setClientModalSite(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveClientAssignments}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md"
              >
                {saving ? 'Saving...' : 'Save Assignments'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Safe Delete Protection Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Remove Site — ${deleteTarget.siteCode}` : ''}
        subtitle="Historical record check prevents accidental deletion of linked operational or billing records."
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="space-y-4">
            {checkingDelete ? (
              <p className="text-sm text-slate-600">Checking linked trips, rosters, cabs, expenses, and invoices...</p>
            ) : deleteChecks && getLinkedSiteSummary(deleteChecks).length > 0 ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <p className="font-semibold">
                      Cannot delete "{deleteTarget.siteName}" because historical records exist:
                    </p>
                    <p className="mt-1 font-mono">
                      {getLinkedSiteSummary(deleteChecks).join(' · ')}
                    </p>
                    <p className="mt-1.5">
                      Use <strong>Deactivate Site</strong> instead so financial audit trails remain intact.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const target = deleteTarget;
                      setDeleteTarget(null);
                      await handleToggleSiteStatus(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-md"
                  >
                    <Power className="w-4 h-4" />
                    <span>Deactivate Site Instead</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  Zero linked trips, rosters, cabs, expenses, slabs, or billing documents were found for{' '}
                  <strong>{deleteTarget.siteName}</strong> ({deleteTarget.siteCode}). You may safely delete this unlinked site.
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleConfirmSafeDelete}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-md"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{saving ? 'Deleting...' : 'Confirm Delete'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
