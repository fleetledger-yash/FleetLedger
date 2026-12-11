import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Database,
  FileText,
  History,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  ReceiptIndianRupee,
  RefreshCw,
  ShieldAlert,
  Trash2,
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
  DEMO_CLIENTS,
  DEMO_MASTER_TRIPS,
  DEMO_SITES,
} from '../data/demoData';
import {
  CLIENTS_COLLECTION,
  ClientFormDraft,
  ClientLinkedCounts,
  INVOICE_GROUPING_OPTIONS,
  SyncStatus,
  checkClientLinkedRecords,
  firebaseConfigStatus,
  firestoreServiceStatus,
  formatTimestampValue,
  getFriendlyFirestoreError,
  getLinkedClientSummary,
  normalizeClientRecord,
  safeDeleteClientWithAudit,
  saveClientWithAudit,
  seedDefaultClientsToFirestore,
  subscribeClientAuditLogs,
  subscribePermittedClients,
  subscribePermittedSites,
  toggleClientActiveWithAudit,
  validateClientFormInput,
} from '../firebase';
import { resolveCanonicalSiteId } from '../security/permissions';
import { usePermissions } from '../security/usePermissions';
import { AuditLogRecord, ClientRecord, SiteRecord, ToastMessage } from '../types/models';

interface ClientManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const EMPTY_CLIENT_FORM: ClientFormDraft = {
  clientName: '',
  legalName: '',
  clientCode: '',
  contactPerson: '',
  mobileNumber: '',
  email: '',
  billingEmail: '',
  billingAddress: '',
  city: '',
  state: '',
  country: 'India',
  pincode: '',
  gstNumber: '',
  paymentTerms: '',
  siteIds: [],
  invoiceGroupingPreference: INVOICE_GROUPING_OPTIONS[0],
  groupBySite: false,
  groupByBillingPeriod: false,
  billingContactName: '',
  taxGstConfig: '',
  invoiceNotes: '',
  active: true,
};

function normalizeSiteFallback(): SiteRecord[] {
  return DEMO_SITES.map((s) => ({
    ...s,
    siteId: s.id,
    timezone: s.timezone ?? 'Asia/Kolkata',
    currency: s.currency ?? 'INR',
    active: s.status === 'Active',
    assignedClientIds: s.assignedClientIds ?? [],
  }));
}

export function ClientManagementPage({ onToast }: ClientManagementPageProps) {
  const { firebaseUser, userProfile } = useAuth();
  const { invoices } = useBillingData();
  const { can, canSite, role, isSuperAdmin, filterByScope } = usePermissions();

  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';
  const isExternalPartner = role === 'Vendor' || role === 'Sub-Vendor';
  const canReadClients = can('clients', 'read') && !isExternalPartner;
  const canCreateClients = can('clients', 'create');
  const canUpdateClients = can('clients', 'update');
  const canDeleteClients = can('clients', 'delete');
  const canReadAuditLogs = can('audit_logs', 'read');

  const [sites, setSites] = useState<SiteRecord[]>(() =>
    isFirestoreLive ? [] : normalizeSiteFallback()
  );
  const [clients, setClients] = useState<ClientRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_CLIENTS.map((c) => normalizeClientRecord(c.id, c as unknown as Record<string, unknown>))
  );

  const [loadingClients, setLoadingClients] = useState<boolean>(isFirestoreLive && canReadClients);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState<number>(0);
  const [saving, setSaving] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [siteFilter, setSiteFilter] = useState<string>('All');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [form, setForm] = useState<ClientFormDraft>(EMPTY_CLIENT_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ClientRecord | null>(null);
  const [deleteChecks, setDeleteChecks] = useState<ClientLinkedCounts | null>(null);
  const [checkingDelete, setCheckingDelete] = useState<boolean>(false);

  const [liveAuditLogs, setLiveAuditLogs] = useState<AuditLogRecord[]>([]);
  const [localAuditLogs, setLocalAuditLogs] = useState<AuditLogRecord[]>(DEMO_AUDIT_LOGS);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Lookup maps from live sites (plus fallback catalog for legacy IDs)
  const siteById = useMemo(() => {
    const map: Record<string, SiteRecord> = {};
    for (const s of normalizeSiteFallback()) {
      map[s.id] = s;
    }
    for (const s of sites) {
      map[s.siteId ?? s.id] = s;
      map[s.id] = s;
    }
    return map;
  }, [sites]);

  const siteNamesById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [id, site] of Object.entries(siteById)) {
      map[id] = site.siteName;
    }
    return map;
  }, [siteById]);

  const siteNamesByIdRef = useRef<Record<string, string>>(siteNamesById);
  siteNamesByIdRef.current = siteNamesById;

  const siteIdLookupByName = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of Object.values(siteById)) {
      map[s.siteName] = s.siteId ?? s.id;
    }
    return map;
  }, [siteById]);

  const permittedSites = useMemo(() => {
    const base = sites.length > 0 || isFirestoreLive ? sites : normalizeSiteFallback();
    return base.filter((s) => isSuperAdmin || canSite(s.siteId ?? s.id) || canSite(s.siteName));
  }, [sites, isFirestoreLive, isSuperAdmin, canSite]);

  const userProfileScopeKey = `${userProfile?.uid ?? ''}|${userProfile?.role ?? ''}|${String(
    userProfile?.active ?? false
  )}|${(userProfile?.siteIds ?? []).join(',')}`;

  // 1. Live listener for Command 07 operating sites (for multi-select site checklist & filter)
  useEffect(() => {
    if (!isFirestoreLive || !canReadClients || !userProfile) return;
    const unsubscribe = subscribePermittedSites(
      userProfile,
      (liveSites) => {
        setSites(liveSites);
      },
      () => {
        // Fallback to site catalog names so site checklist remains usable if sites listener lacks permissions
        setSites((prev) => (prev.length > 0 ? prev : normalizeSiteFallback()));
      }
    );
    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadClients, userProfileScopeKey, syncNonce]);

  // 2. Live listener for Command 08 client master records
  useEffect(() => {
    if (!canReadClients) {
      setClients([]);
      setLoadingClients(false);
      setSyncError(null);
      return;
    }
    if (!isFirestoreLive) {
      setLoadingClients(false);
      setSyncStatus('offline');
      return;
    }
    if (!userProfile || !firebaseUser) {
      setLoadingClients(true);
      return;
    }

    setLoadingClients(true);
    setSyncError(null);

    const unsubscribe = subscribePermittedClients(
      userProfile,
      siteNamesByIdRef.current,
      (liveClients, meta) => {
        setClients(liveClients);
        setLoadingClients(false);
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
        setClients([]);
        setLoadingClients(false);
        setSyncStatus('error');
        setSyncError(errMessage);
      }
    );

    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadClients, firebaseUser?.uid, userProfileScopeKey, syncNonce]);

  const selectedClient = useMemo(
    () => clients.find((c) => (c.clientId ?? c.id) === selectedClientId || c.id === selectedClientId) ?? null,
    [clients, selectedClientId]
  );

  // 3. Live audit log subscription for selected client detail page
  useEffect(() => {
    if (!selectedClient || !isFirestoreLive || !canReadAuditLogs) {
      setLiveAuditLogs([]);
      setAuditError(null);
      return;
    }

    const unsubscribe = subscribeClientAuditLogs(
      selectedClient,
      userProfile,
      (logs) => {
        setLiveAuditLogs(logs);
        setAuditError(null);
      },
      (err) => {
        setAuditError(err);
      }
    );

    return () => unsubscribe();
  }, [selectedClient, isFirestoreLive, canReadAuditLogs, userProfile]);

  const scopedClients = useMemo(
    () =>
      filterByScope('clients', clients, (c) => ({
        siteIdsOrNames: [...(c.siteIds ?? []), ...(c.operatingSites ?? [])],
      })),
    [filterByScope, clients]
  );

  const filteredClients = useMemo(() => {
    return scopedClients.filter((client) => {
      const isActive = client.active ?? client.status === 'Active';
      if (statusFilter === 'Active' && !isActive) return false;
      if (statusFilter === 'Inactive' && isActive) return false;

      if (siteFilter !== 'All') {
        const clientSiteIds = client.siteIds ?? [];
        const matchedSite = siteById[siteFilter];
        const hasIdMatch = clientSiteIds.includes(siteFilter);
        const hasNameMatch = matchedSite
          ? client.operatingSites.some(
              (n) => n.trim().toLowerCase() === matchedSite.siteName.trim().toLowerCase()
            )
          : false;
        if (!hasIdMatch && !hasNameMatch) return false;
      }

      return true;
    });
  }, [scopedClients, statusFilter, siteFilter, siteById]);

  const activeClientCount = useMemo(
    () => scopedClients.filter((c) => c.active ?? c.status === 'Active').length,
    [scopedClients]
  );

  const multiSiteClientCount = useMemo(
    () => scopedClients.filter((c) => (c.siteIds?.length ?? c.operatingSites.length) > 1).length,
    [scopedClients]
  );

  const liveDuplicateCheck = useMemo(() => {
    if (!formOpen || !form.clientName.trim()) return null;
    const res = validateClientFormInput(form, clients, Boolean(editingClient), userProfile);
    return res.duplicateWarning ?? null;
  }, [formOpen, form, clients, editingClient, userProfile]);

  const actorPermittedSiteIds = useMemo(() => {
    if (isSuperAdmin) return permittedSites.map((s) => s.siteId ?? s.id);
    return (userProfile?.siteIds ?? []).map((id) => resolveCanonicalSiteId(id) ?? id);
  }, [isSuperAdmin, permittedSites, userProfile]);

  const openAddModal = () => {
    if (!canCreateClients) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const defaultSiteId = permittedSites[0]?.siteId ?? permittedSites[0]?.id ?? '';
    setEditingClient(null);
    setForm({
      ...EMPTY_CLIENT_FORM,
      siteIds: defaultSiteId ? [defaultSiteId] : [],
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (client: ClientRecord) => {
    if (!canUpdateClients) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const existingSiteIds =
      client.siteIds && client.siteIds.length > 0
        ? client.siteIds
        : client.operatingSites
            .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
            .filter((id): id is string => Boolean(id));

    setEditingClient(client);
    setForm({
      clientId: client.clientId ?? client.id,
      clientName: client.clientName,
      legalName: client.legalName ?? '',
      clientCode: client.clientCode,
      contactPerson: client.contactPerson ?? '',
      mobileNumber: client.mobileNumber ?? client.phone ?? '',
      email: client.email ?? '',
      billingEmail: client.billingEmail ?? '',
      billingAddress: client.billingAddress ?? '',
      city: client.city ?? '',
      state: client.state ?? '',
      country: client.country ?? 'India',
      pincode: client.pincode ?? '',
      gstNumber: client.gstNumber ?? client.gstinPlaceholder ?? '',
      paymentTerms: client.paymentTerms ?? client.billingCycle ?? '',
      siteIds: existingSiteIds,
      invoiceGroupingPreference:
        client.invoiceGroupingPreference ?? INVOICE_GROUPING_OPTIONS[0],
      groupBySite: Boolean(client.groupBySite),
      groupByBillingPeriod: Boolean(client.groupByBillingPeriod),
      billingContactName: client.billingContactName ?? '',
      taxGstConfig: client.taxGstConfig ?? '',
      invoiceNotes: client.invoiceNotes ?? '',
      active: client.active ?? client.status === 'Active',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const toggleSiteSelection = (siteId: string) => {
    if (!isSuperAdmin && !actorPermittedSiteIds.includes(siteId)) {
      return;
    }
    setForm((prev) => {
      const exists = prev.siteIds.includes(siteId);
      const nextSiteIds = exists
        ? prev.siteIds.filter((s) => s !== siteId)
        : [...prev.siteIds, siteId];
      return {
        ...prev,
        siteIds: nextSiteIds,
      };
    });
  };

  const handleGroupingPreferenceChange = (nextPreference: string) => {
    setForm((prev) => ({
      ...prev,
      invoiceGroupingPreference: nextPreference,
      groupBySite:
        nextPreference === 'Group by Site' || nextPreference === 'Group by Site & Billing Period',
      groupByBillingPeriod:
        nextPreference === 'Group by Billing Period' ||
        nextPreference === 'Group by Site & Billing Period',
    }));
  };

  const handleSaveClient = async () => {
    if (!userProfile || !can('clients', editingClient ? 'update' : 'create')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    if (saving) return;

    const validation = validateClientFormInput(form, clients, Boolean(editingClient), userProfile);
    if (!validation.valid || !validation.normalizedCode || !validation.normalizedSiteIds) {
      setFormError(validation.error ?? 'Invalid client information.');
      return;
    }

    setFormError(null);
    setSaving(true);
    setSyncStatus('saving');

    try {
      const cleanDraft: ClientFormDraft = {
        ...form,
        clientCode: validation.normalizedCode,
        siteIds: validation.normalizedSiteIds,
      };

      if (isFirestoreLive) {
        const saved = await saveClientWithAudit({
          actor: userProfile,
          draft: cleanDraft,
          isEdit: Boolean(editingClient),
          previousClient: editingClient,
          siteNamesById,
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: editingClient
            ? `Updated client ${saved.clientCode}`
            : `Registered client ${saved.clientCode}`,
          message: editingClient
            ? `Client ID ${saved.clientId} preserved across ${saved.siteIds?.length ?? 1} site(s).`
            : `${saved.clientName} linked to ${saved.operatingSites.join(', ')}.`,
        });
      } else {
        const nextId = editingClient ? editingClient.clientId ?? editingClient.id : `cli-${Date.now()}`;
        const mappedNames = validation.normalizedSiteIds.map(
          (sid) => siteNamesById[sid] ?? sid
        );
        const nextRecord = normalizeClientRecord(
          nextId,
          {
            ...cleanDraft,
            clientId: nextId,
            siteId: validation.normalizedSiteIds[0],
            operatingSites: mappedNames,
            createdBy: editingClient?.createdBy ?? userProfile.uid,
            createdAt: editingClient?.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          siteNamesById
        );

        setClients((prev) =>
          editingClient
            ? prev.map((c) => (c.id === editingClient.id ? nextRecord : c))
            : [nextRecord, ...prev]
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-cli-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Client Management',
            action: editingClient ? 'Updated Client Profile' : 'Created Client',
            targetUid: nextId,
            recordRef: `${nextRecord.clientName} (${nextRecord.clientCode})`,
            siteId: validation.normalizedSiteIds![0],
            site: mappedNames.join(', '),
            beforeValue: editingClient
              ? `name="${editingClient.clientName}"; code=${editingClient.clientCode}; active=${String(
                  editingClient.active ?? editingClient.status === 'Active'
                )}`
              : undefined,
            afterValue: `name="${nextRecord.clientName}"; code=${nextRecord.clientCode}; sites=[${validation.normalizedSiteIds!.join(
              ','
            )}]; active=${String(nextRecord.active)}`,
            summary: `${editingClient ? 'Updated' : 'Registered'} client ${nextRecord.clientName} (${
              nextRecord.clientCode
            })`,
          },
          ...prev,
        ]);
        onToast({
          type: 'success',
          title: editingClient ? 'Client updated (Local preview)' : 'Client registered (Local preview)',
        });
      }

      setFormOpen(false);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setFormError(msg);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Unable to save client', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleClientStatus = async (client: ClientRecord) => {
    if (!userProfile || !canUpdateClients) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const currentActive = client.active ?? client.status === 'Active';
    const nextActive = !currentActive;

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await toggleClientActiveWithAudit(userProfile, client, nextActive, siteNamesById);
        setSyncStatus('synced');
      } else {
        setClients((prev) =>
          prev.map((c) =>
            c.id === client.id
              ? {
                  ...c,
                  active: nextActive,
                  status: nextActive ? 'Active' : 'Inactive',
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-cli-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Client Management',
            action: nextActive ? 'Activated Client' : 'Deactivated Client',
            targetUid: client.clientId ?? client.id,
            recordRef: `${client.clientName} (${client.clientCode})`,
            siteId: client.siteId ?? client.siteIds?.[0] ?? 'all',
            site: client.operatingSites.join(', ') || 'All Sites',
            beforeValue: `active=${String(currentActive)}`,
            afterValue: `active=${String(nextActive)}`,
            summary: `${nextActive ? 'Activated' : 'Deactivated'} client ${client.clientName} (${
              client.clientCode
            })`,
          },
          ...prev,
        ]);
      }
      onToast({
        type: nextActive ? 'success' : 'info',
        title: `${client.clientCode} ${nextActive ? 'activated' : 'deactivated'}`,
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

  const openDeleteModal = async (client: ClientRecord) => {
    if (!canDeleteClients) return;
    setDeleteTarget(client);
    setDeleteChecks(null);
    setCheckingDelete(true);
    try {
      const counts = await checkClientLinkedRecords(client, invoices);
      setDeleteChecks(counts);
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!userProfile || !deleteTarget || !deleteChecks || !canDeleteClients) return;
    const blockers = getLinkedClientSummary(deleteChecks);
    if (blockers.length > 0) {
      onToast({
        type: 'warning',
        title: 'Deletion blocked',
        message: `Client has historical records (${blockers.join(', ')}). Deactivate instead.`,
      });
      return;
    }

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await safeDeleteClientWithAudit(userProfile, deleteTarget, deleteChecks);
        setSyncStatus('synced');
      } else {
        setClients((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      }
      if (selectedClientId === deleteTarget.id || selectedClientId === deleteTarget.clientId) {
        setSelectedClientId(null);
      }
      onToast({
        type: 'info',
        title: `Deleted unlinked client ${deleteTarget.clientCode}`,
      });
      setDeleteTarget(null);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      onToast({ type: 'error', title: 'Delete failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDefaultClients = async () => {
    if (!userProfile || !isSuperAdmin || !isFirestoreLive) return;
    setSaving(true);
    setSyncStatus('saving');
    try {
      await seedDefaultClientsToFirestore(userProfile, DEMO_CLIENTS, siteIdLookupByName);
      setSyncStatus('synced');
      onToast({
        type: 'success',
        title: 'Default client master records initialized in Firestore',
      });
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Failed to seed clients', message: msg });
    } finally {
      setSaving(false);
    }
  };

  // Explicit guard if an unauthorized external user hits the component
  if (!canReadClients) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Access Restricted</h2>
            <p className="text-sm text-slate-600 mt-1">
              Client master records are restricted to authorized internal operations, site
              management, and finance accounts. External Vendor and Sub-Vendor accounts cannot view
              corporate client profiles.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated Client Details Page View
  const renderClientDetailsView = () => {
    if (!selectedClient) return null;
    const isActive = selectedClient.active ?? selectedClient.status === 'Active';
    const clientNameLower = selectedClient.clientName.trim().toLowerCase();

    const linkedSiteIds =
      selectedClient.siteIds && selectedClient.siteIds.length > 0
        ? selectedClient.siteIds
        : selectedClient.operatingSites
            .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
            .filter((id): id is string => Boolean(id));

    const linkedSiteObjects = linkedSiteIds.map((sid) => {
      const found = siteById[sid];
      if (found) return found;
      return {
        id: sid,
        siteId: sid,
        siteName: siteNamesById[sid] ?? sid,
        siteCode: sid.toUpperCase(),
        address: '',
        city: '',
        assignedManagers: [],
        bufferKmConfig: 'Organization Default',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        active: true,
        status: 'Active' as const,
      };
    });

    const clientTrips = DEMO_MASTER_TRIPS.filter(
      (t) =>
        t.client.trim().toLowerCase() === clientNameLower &&
        (isSuperAdmin || canSite(t.site))
    );

    const clientInvoices = invoices.filter(
      (inv) =>
        inv.clientName.trim().toLowerCase() === clientNameLower &&
        (isSuperAdmin || canSite(inv.siteName))
    );

    const combinedAudit = isFirestoreLive
      ? liveAuditLogs
      : localAuditLogs.filter(
          (l) =>
            l.module === 'Client Management' &&
            (l.targetUid === (selectedClient.clientId ?? selectedClient.id) ||
              l.recordRef.toUpperCase().includes(selectedClient.clientCode.toUpperCase()))
        );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedClientId(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Client Management</span>
          </button>
          <div className="flex items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            <StatusText status={selectedClient.status} />
          </div>
        </div>

        {/* Client Profile Header Card */}
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold text-slate-900">{selectedClient.clientName}</h1>
                <span className="font-mono text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  {selectedClient.clientCode}
                </span>
              </div>
              {selectedClient.legalName && (
                <p className="text-xs text-slate-600 mt-1">
                  Legal Entity: {selectedClient.legalName}
                </p>
              )}
              <p className="text-xs text-slate-500 mt-1.5 font-mono">
                Client ID: {selectedClient.clientId ?? selectedClient.id} ·{' '}
                {selectedClient.country || 'India'} · Created By:{' '}
                {selectedClient.createdBy ?? 'system'} · Updated:{' '}
                {formatTimestampValue(selectedClient.updatedAt)}
              </p>
            </div>

            {(canUpdateClients || canDeleteClients) && (
              <div className="flex flex-wrap items-center gap-2">
                {canUpdateClients && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedClient)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Client</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleClientStatus(selectedClient)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap transition-colors ${
                        isActive
                          ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                          : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isActive ? 'Deactivate Client' : 'Activate Client'}</span>
                    </button>
                  </>
                )}
                {canDeleteClients && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => openDeleteModal(selectedClient)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Linked Operating Sites</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {linkedSiteObjects.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Recorded Client Trips</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {clientTrips.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Billing History Invoices</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {clientInvoices.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">GST Registration</p>
              <p className="text-sm font-mono font-semibold text-slate-900 mt-1">
                {selectedClient.gstNumber || selectedClient.gstinPlaceholder || 'Not Configured'}
              </p>
            </div>
          </div>

          {/* Primary Contact & Registered Address */}
          <div className="pt-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                Primary Contact &amp; Registered Address
              </h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Primary Contact Person</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {selectedClient.contactPerson || 'Not provided (Optional)'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Mobile Number</dt>
                  <dd className="text-slate-900 mt-0.5 tabular-nums flex items-center gap-1.5">
                    {selectedClient.mobileNumber || selectedClient.phone ? (
                      <>
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span>{selectedClient.mobileNumber || selectedClient.phone}</span>
                      </>
                    ) : (
                      <span className="text-slate-500 text-xs">Optional</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Primary Email</dt>
                  <dd className="text-slate-900 mt-0.5 flex items-center gap-1.5">
                    {selectedClient.email ? (
                      <>
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        <span className="break-all">{selectedClient.email}</span>
                      </>
                    ) : (
                      <span className="text-slate-500 text-xs">Optional</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">City, State &amp; Pincode</dt>
                  <dd className="text-slate-900 mt-0.5 tabular-nums">
                    {[selectedClient.city, selectedClient.state, selectedClient.pincode]
                      .filter(Boolean)
                      .join(', ') || 'Optional'}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Billing Address</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {selectedClient.billingAddress || 'Not provided (Optional)'}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Client Billing Configuration Section */}
            <div className="border-t lg:border-t-0 lg:border-l border-slate-200 pt-5 lg:pt-0 lg:pl-6">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Client Billing Configuration
                </h2>
                <span className="text-[11px] text-slate-500">
                  Configurable profile (no fixed policies)
                </span>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Billing Contact</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {selectedClient.billingContactName || selectedClient.contactPerson || 'Optional'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Billing Email</dt>
                  <dd className="text-slate-900 mt-0.5 break-all">
                    {selectedClient.billingEmail || selectedClient.email || 'Optional'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Payment Terms</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {selectedClient.paymentTerms || 'Configurable — Not specified'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Invoice Grouping Preference</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {selectedClient.invoiceGroupingPreference || 'Configurable — Pending Policy'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Grouping Flags</dt>
                  <dd className="text-xs text-slate-700 mt-1">
                    Group by Site:{' '}
                    <strong>{selectedClient.groupBySite ? 'Enabled' : 'Disabled'}</strong> · By
                    Period:{' '}
                    <strong>{selectedClient.groupByBillingPeriod ? 'Enabled' : 'Disabled'}</strong>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Tax / GST Configuration</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {selectedClient.taxGstConfig || 'Configurable — Pending Policy'}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Invoice Notes / Special Instructions</dt>
                  <dd className="text-xs text-slate-700 mt-0.5">
                    {selectedClient.invoiceNotes || 'No special invoicing notes configured.'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* Linked Operating Sites (Integrated with Command 07) */}
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Linked Operating Sites</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Operating hubs authorized for {selectedClient.clientName} trips and billing.
              </p>
            </div>
            {canUpdateClients && (
              <button
                type="button"
                onClick={() => openEditModal(selectedClient)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md whitespace-nowrap"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Update Site Assignments</span>
              </button>
            )}
          </div>
          {linkedSiteObjects.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No operating sites assigned to this client.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-2.5">Site Name</th>
                    <th className="px-4 py-2.5">Site Code</th>
                    <th className="px-4 py-2.5">City</th>
                    <th className="px-4 py-2.5">Timezone / Currency</th>
                    <th className="px-4 py-2.5">Site Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {linkedSiteObjects.map((site) => (
                    <tr key={site.siteId ?? site.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{site.siteName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{site.siteCode}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{site.city || '—'}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {site.timezone ?? 'Asia/Kolkata'} · {site.currency ?? 'INR'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={site.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Client Billing History & Linked Trip Activity */}
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ReceiptIndianRupee className="w-4 h-4 text-teal-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Client Billing History &amp; Linked Trips
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Displays generated client invoices when available alongside site-scoped trip logs.
                </p>
              </div>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {clientInvoices.length} invoice(s) · {clientTrips.length} trip(s)
            </span>
          </div>

          {clientInvoices.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                No finalized client invoices recorded for {selectedClient.clientName} in your
                permitted sites yet. Billing history will populate automatically when invoices are
                prepared.
              </span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-2.5">Invoice No.</th>
                    <th className="px-4 py-2.5">Site</th>
                    <th className="px-4 py-2.5">Period</th>
                    <th className="px-4 py-2.5 text-right">Trips</th>
                    <th className="px-4 py-2.5 text-right">Grand Total</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {clientInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                        {inv.invoiceNumber}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{inv.siteName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{inv.billingPeriod}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-xs text-slate-700">
                        {inv.tripCount}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                        ₹{(inv.breakdown?.grandTotal ?? inv.amountPlaceholder).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{inv.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Client Audit History */}
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">Client Audit History</h2>
            </div>
            <span className="text-xs text-slate-500">Immutable change log</span>
          </div>
          {!canReadAuditLogs ? (
            <div className="p-5 text-xs text-slate-500">
              Detailed audit history is restricted to Super Admin and authorized Accounts / Finance
              users.
            </div>
          ) : auditError ? (
            <div className="p-5 text-xs text-red-700">{auditError}</div>
          ) : combinedAudit.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              No audit entries logged for {selectedClient.clientCode} yet. Client edits, site
              changes, and status updates appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {combinedAudit.map((entry) => (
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
  };

  const columns: ColumnDef<ClientRecord>[] = [
    {
      key: 'clientName',
      header: 'Client Name & Code',
      sortable: true,
      sortValue: (r) => r.clientName,
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelectedClientId(r.clientId ?? r.id)}
          className="text-left group"
        >
          <p className="font-medium text-slate-900 group-hover:text-teal-700 transition-colors">
            {r.clientName}
          </p>
          <p className="font-mono text-xs text-slate-500">
            {r.clientCode}
            {r.city ? ` · ${r.city}` : ''}
          </p>
        </button>
      ),
    },
    {
      key: 'contact',
      header: 'Primary & Billing Contact',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{r.contactPerson || '—'}</p>
          <p className="text-slate-500 tabular-nums">
            {r.mobileNumber || r.phone || r.billingEmail || r.email || 'Optional'}
          </p>
        </div>
      ),
    },
    {
      key: 'sites',
      header: 'Linked Sites',
      render: (r) => {
        const names =
          r.siteIds && r.siteIds.length > 0
            ? r.siteIds.map((sid) => siteNamesById[sid] ?? sid)
            : r.operatingSites;
        if (names.length === 0) {
          return <span className="text-xs text-slate-400">Unassigned</span>;
        }
        return (
          <div className="text-xs text-slate-700">
            <span className="font-medium">{names[0]}</span>
            {names.length > 1 && (
              <span className="text-slate-500"> +{names.length - 1} more</span>
            )}
          </div>
        );
      },
    },
    {
      key: 'billingConfig',
      header: 'Billing Configuration',
      render: (r) => (
        <div className="text-xs text-slate-600">
          <p className="text-slate-800">
            {r.paymentTerms || 'Terms configurable'}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.invoiceGroupingPreference || 'Configurable — Pending Policy'}
          </p>
        </div>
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
      {selectedClient ? (
        renderClientDetailsView()
      ) : (
        <>
      <PageHeader
        title="Client Management"
        description="Manage corporate client master records, linked operating sites, and configurable client billing profiles."
        demoNotice={
          isSuperAdmin
            ? 'Super Admin view: Real-time Firestore client master synchronization active across all operating hubs.'
            : `Scoped view (${role}): Showing corporate clients linked to your assigned operating sites.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            {canCreateClients && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Add Client</span>
              </button>
            )}
          </div>
        }
      />

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Permitted Clients</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              {syncError ? '—' : scopedClients.length}
            </p>
          </div>
          <Building2 className="w-5 h-5 text-teal-600" />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Active Client Accounts</p>
            <p className="text-xl font-semibold text-emerald-700 tabular-nums mt-0.5">
              {syncError ? '—' : activeClientCount}
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Multi-Site Clients</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
              {syncError ? '—' : multiSiteClientCount}
            </p>
          </div>
          <MapPin className="w-5 h-5 text-slate-500" />
        </div>
      </div>

      {syncError ? (
        <section className="bg-white border border-red-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-md bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-red-900">
                  Unable to Load Client Master Records (Firestore Access Error)
                </h2>
                <p className="text-xs text-red-800 mt-1">{syncError}</p>
                <p className="text-xs text-slate-600 mt-2">
                  Client counts and records are hidden while Firestore access is denied so an
                  empty table is never mistaken for zero registered clients.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSyncNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Listener</span>
            </button>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-200 text-xs">
            <div>
              <dt className="text-slate-500">Firebase Project / DB</dt>
              <dd className="font-mono text-slate-900 mt-0.5">
                {firebaseConfigStatus.projectId ?? 'Unconfigured'} · {firestoreServiceStatus.databaseId}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Listener Collection Path</dt>
              <dd className="font-mono text-slate-900 mt-0.5">{CLIENTS_COLLECTION}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Authenticated UID &amp; Verified</dt>
              <dd className="font-mono text-slate-900 mt-0.5 truncate">
                {firebaseUser?.uid ?? 'none'} · verified={String(firebaseUser?.emailVerified ?? false)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Profile Role &amp; Active</dt>
              <dd className="font-mono text-slate-900 mt-0.5">
                {userProfile?.role ?? 'missing'} · active={String(userProfile?.active ?? false)}
              </dd>
            </div>
          </dl>

          <p className="text-xs text-slate-600">
            Verify that the updated <code className="font-mono">firestore.rules</code> file is
            deployed to project <strong className="font-mono">{firebaseConfigStatus.projectId ?? 'your project'}</strong> and
            that <code className="font-mono">users/{firebaseUser?.uid ?? '<UID>'}</code> has{' '}
            <code className="font-mono">active: true</code> and a valid role.
          </p>
        </section>
      ) : (
      <DataTable
        data={filteredClients}
        columns={columns}
        isLoading={loadingClients}
        emptyTitle={
          isFirestoreLive && clients.length === 0 && isSuperAdmin
            ? 'No client master records in Firestore yet'
            : 'No matching clients found'
        }
        emptyDescription={
          isFirestoreLive && clients.length === 0 && isSuperAdmin
            ? 'Add a corporate client account or initialize the starter client accounts in Cloud Firestore.'
            : 'Adjust your search/site filters or verify your assigned site permissions.'
        }
        emptyAction={
          isFirestoreLive && clients.length === 0 && isSuperAdmin ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={handleSeedDefaultClients}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Initialize Default Clients</span>
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Client</span>
              </button>
            </div>
          ) : undefined
        }
        searchPlaceholder="Search client name, code, contact, email, or GST..."
        searchFilter={(row, q) =>
          row.clientName.toLowerCase().includes(q) ||
          (row.legalName ?? '').toLowerCase().includes(q) ||
          row.clientCode.toLowerCase().includes(q) ||
          row.contactPerson.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          (row.billingEmail ?? '').toLowerCase().includes(q) ||
          (row.gstNumber ?? row.gstinPlaceholder ?? '').toLowerCase().includes(q)
        }
        filterControls={
          <>
            <select
              aria-label="Filter clients by site"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Permitted Sites</option>
              {permittedSites.map((s) => {
                const sid = s.siteId ?? s.id;
                return (
                  <option key={sid} value={sid}>
                    {s.siteName} ({s.siteCode})
                  </option>
                );
              })}
            </select>
            <select
              aria-label="Filter clients by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Active' | 'Inactive')}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </>
        }
        onView={(r) => setSelectedClientId(r.clientId ?? r.id)}
        onEdit={canUpdateClients ? openEditModal : undefined}
        extraRowActions={
          canUpdateClients
            ? (r) => {
                const isActive = r.active ?? r.status === 'Active';
                return (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleToggleClientStatus(r)}
                    title={isActive ? 'Deactivate client' : 'Activate client'}
                    aria-label={isActive ? `Deactivate ${r.clientName}` : `Activate ${r.clientName}`}
                    className={`p-1.5 rounded transition-colors ${
                      isActive
                        ? 'text-slate-500 hover:text-amber-700 hover:bg-amber-50'
                        : 'text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50'
                    }`}
                  >
                    <Power className="w-4 h-4" />
                  </button>
                );
              }
            : undefined
        }
        onDelete={canDeleteClients ? openDeleteModal : undefined}
      />
      )}
        </>
      )}

      {/* Add / Edit Client Modal */}
      <Modal
        open={formOpen}
        maxWidthClass="max-w-3xl"
        title={
          editingClient
            ? `Edit Client — ${editingClient.clientCode}`
            : 'Add Client Master Record'
        }
        subtitle={
          editingClient
            ? `Preserving immutable Client ID: ${editingClient.clientId ?? editingClient.id}`
            : 'Client Name, unique Client Code, and at least one Operating Site are required. All billing and contact fields are configurable.'
        }
        onClose={() => setFormOpen(false)}
      >
        <div className="space-y-5">
          {formError && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {liveDuplicateCheck && !formError && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{liveDuplicateCheck}</span>
            </div>
          )}

          {/* Section 1: Identity & Status */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              1. Client Identity &amp; Status
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Client Name *
                </label>
                <input
                  type="text"
                  value={form.clientName}
                  onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                  placeholder="e.g. Apex Global IT Services"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Client Code *
                </label>
                <input
                  type="text"
                  value={form.clientCode}
                  onChange={(e) => setForm({ ...form, clientCode: e.target.value.toUpperCase() })}
                  placeholder="e.g. APEX-IT"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Legal Name (Optional)
                </label>
                <input
                  type="text"
                  value={form.legalName}
                  onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                  placeholder="Registered entity name if different"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Active Client Account</span>
                </label>
              </div>
            </div>
          </div>

          {/* Section 2: Primary Contact & Address */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              2. Contact &amp; Registered Address (Optional)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Contact Person
                </label>
                <input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mobile Number
                </label>
                <input
                  type="text"
                  value={form.mobileNumber}
                  onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Address
                </label>
                <input
                  type="text"
                  value={form.billingAddress}
                  onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
                  placeholder="Street, tower, corporate campus"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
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
                <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pincode</label>
                  <input
                    type="text"
                    value={form.pincode}
                    onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Operating Sites Checklist (Integrated with Command 07) */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  3. Linked Operating Sites *
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select one or multiple sites where this client operates.
                </p>
              </div>
              <span className="text-xs text-slate-600 tabular-nums">
                {form.siteIds.length} site(s) selected
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
              {permittedSites.map((s) => {
                const sid = s.siteId ?? s.id;
                const checked = form.siteIds.includes(sid);
                return (
                  <label
                    key={sid}
                    className={`flex items-center justify-between gap-2 text-xs p-2.5 border rounded-md cursor-pointer transition-colors ${
                      checked
                        ? 'border-teal-400 bg-teal-50/60 text-slate-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSiteSelection(sid)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                      />
                      <span className="truncate font-medium">{s.siteName}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {s.siteCode}
                    </span>
                  </label>
                );
              })}
              {/* Show preserved external sites read-only when an Ops Admin edits a multi-site client */}
              {!isSuperAdmin &&
                form.siteIds
                  .filter((sid) => !actorPermittedSiteIds.includes(sid))
                  .map((externalId) => (
                    <div
                      key={externalId}
                      className="flex items-center justify-between gap-2 text-xs p-2.5 border border-slate-200 bg-slate-50 rounded-md text-slate-600"
                    >
                      <span>{siteNamesById[externalId] ?? externalId}</span>
                      <span className="text-[11px] font-mono">Preserved (External Site)</span>
                    </div>
                  ))}
            </div>
          </div>

          {/* Section 4: Configurable Billing Configuration (Preparation for Future Invoicing) */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
              4. Client Billing Configuration (Configurable for Future Invoicing)
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              Configure client-specific preferences without locking invoice calculations or fixed tax rates.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Contact Name (Optional)
                </label>
                <input
                  type="text"
                  value={form.billingContactName}
                  onChange={(e) => setForm({ ...form, billingContactName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Email (Optional)
                </label>
                <input
                  type="email"
                  value={form.billingEmail}
                  onChange={(e) => setForm({ ...form, billingEmail: e.target.value })}
                  placeholder="ap@client.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  GST Number (Optional)
                </label>
                <input
                  type="text"
                  value={form.gstNumber}
                  onChange={(e) => setForm({ ...form, gstNumber: e.target.value.toUpperCase() })}
                  placeholder="Optional 15-character GSTIN"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Payment Terms (Configurable, Optional)
                </label>
                <input
                  type="text"
                  value={form.paymentTerms}
                  onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                  placeholder="e.g. Net 30 / Bi-weekly / Client PO Cycle"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Invoice Grouping Preference
                </label>
                <select
                  aria-label="Invoice grouping preference"
                  value={form.invoiceGroupingPreference}
                  onChange={(e) => handleGroupingPreferenceChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  {INVOICE_GROUPING_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tax / GST Policy Note (Configurable, Optional)
                </label>
                <input
                  type="text"
                  value={form.taxGstConfig}
                  onChange={(e) => setForm({ ...form, taxGstConfig: e.target.value })}
                  placeholder="e.g. RCM / Standard SAC / Pending Client Policy"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.groupBySite}
                    onChange={(e) => setForm({ ...form, groupBySite: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Group Invoices by Operating Site</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.groupByBillingPeriod}
                    onChange={(e) => setForm({ ...form, groupByBillingPeriod: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Group Invoices by Billing Period</span>
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Invoice Notes / Special Instructions (Optional)
                </label>
                <textarea
                  rows={2}
                  value={form.invoiceNotes}
                  onChange={(e) => setForm({ ...form, invoiceNotes: e.target.value })}
                  placeholder="PO reference requirements, cost-center split notes, or billing desk instructions..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              disabled={saving}
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveClient}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md transition-colors"
            >
              {saving ? 'Saving...' : editingClient ? 'Save Client Updates' : 'Register Client'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Safe Delete / Historical Linked-Record Protection Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Delete Client — ${deleteTarget.clientCode}` : 'Delete Client'}
        subtitle="Clients linked to historical trips or invoices cannot be deleted; deactivate instead to protect audit and billing integrity."
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="space-y-4">
            {checkingDelete ? (
              <p className="text-xs text-slate-600">Checking linked trips and invoices...</p>
            ) : deleteChecks && getLinkedClientSummary(deleteChecks).length > 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Deletion Blocked — Historical Records Linked</span>
                </p>
                <p>
                  <strong>{deleteTarget.clientName}</strong> has{' '}
                  {getLinkedClientSummary(deleteChecks).join(', ')}. Permanent deletion is blocked
                  to prevent orphaned billing history.
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-700">
                No linked trips or invoices detected for{' '}
                <strong>{deleteTarget.clientName}</strong>. Confirm permanent deletion of this
                unlinked client master record?
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              {deleteChecks && getLinkedClientSummary(deleteChecks).length > 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    if (target.active ?? target.status === 'Active') {
                      await handleToggleClientStatus(target);
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-md"
                >
                  Deactivate Client Instead
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingDelete || saving}
                  onClick={handleConfirmSafeDelete}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-md"
                >
                  {saving ? 'Deleting...' : 'Delete Client'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
