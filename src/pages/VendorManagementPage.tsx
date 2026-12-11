import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Car,
  CheckCircle2,
  CreditCard,
  Database,
  FileText,
  History,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Truck,
  UsersRound,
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
  DEMO_MASTER_TRIPS,
  DEMO_SITES,
  DEMO_SUB_VENDORS,
  DEMO_VENDORS,
} from '../data/demoData';
import {
  SyncStatus,
  VENDORS_COLLECTION,
  VendorFormDraft,
  VendorLinkedCounts,
  checkVendorLinkedRecords,
  firebaseConfigStatus,
  firestoreServiceStatus,
  formatCabOwnerTypeLabel,
  formatOwnershipLabel,
  formatTimestampValue,
  getFriendlyFirestoreError,
  getLinkedVendorSummary,
  normalizeCabRecord,
  normalizeSubVendorRecord,
  normalizeVendorRecord,
  safeDeleteVendorWithAudit,
  saveVendorWithAudit,
  seedDefaultFleetMastersToFirestore,
  subscribeEntityAuditLogs,
  subscribePermittedCabs,
  subscribePermittedSites,
  subscribePermittedSubVendors,
  subscribePermittedVendors,
  toggleVendorActiveWithAudit,
  validateVendorFormInput,
} from '../firebase';
import { resolveCanonicalSiteId } from '../security/permissions';
import { usePermissions } from '../security/usePermissions';
import {
  AuditLogRecord,
  CabRecord,
  SiteRecord,
  SubVendorRecord,
  ToastMessage,
  VendorRecord,
} from '../types/models';

interface VendorManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
  onOpenCabProfile?: (cabIdOrReg: string) => void;
}

type VendorProfileTab =
  | 'basic'
  | 'contact'
  | 'sites'
  | 'cabs'
  | 'trips'
  | 'payment'
  | 'status'
  | 'activity';

const PROFILE_TABS: { id: VendorProfileTab; label: string }[] = [
  { id: 'basic', label: 'Basic Information' },
  { id: 'contact', label: 'Contact Information' },
  { id: 'sites', label: 'Assigned Sites' },
  { id: 'cabs', label: 'Linked Cabs' },
  { id: 'trips', label: 'Related Trips' },
  { id: 'payment', label: 'Payment Information' },
  { id: 'status', label: 'Account Status' },
  { id: 'activity', label: 'Activity History' },
];

const EMPTY_VENDOR_FORM: VendorFormDraft = {
  vendorName: '',
  legalName: '',
  vendorCode: '',
  contactPerson: '',
  mobileNumber: '',
  alternateMobile: '',
  email: '',
  billingAddress: '',
  city: '',
  state: '',
  country: 'India',
  pincode: '',
  paymentTerms: '',
  permittedSiteIds: [],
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

export function VendorManagementPage({ onToast, onOpenCabProfile }: VendorManagementPageProps) {
  const { firebaseUser, userProfile } = useAuth();
  const { subVendorBills } = useBillingData();
  const { can, canSite, role, isSuperAdmin, filterByScope } = usePermissions();

  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';
  const canReadVendors = can('vendors_sub_vendors', 'read') && role !== 'Sub-Vendor';
  const canCreateVendors = can('vendors_sub_vendors', 'create');
  const canUpdateVendors = can('vendors_sub_vendors', 'update');
  const canDeleteVendors = can('vendors_sub_vendors', 'delete');
  const canReadAuditLogs = can('audit_logs', 'read');
  const canViewFinancials =
    isSuperAdmin || role === 'Accounts / Finance Team' || role === 'Vendor';

  const [sites, setSites] = useState<SiteRecord[]>(() =>
    isFirestoreLive ? [] : normalizeSiteFallback()
  );
  const [vendors, setVendors] = useState<VendorRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_VENDORS.map((v) =>
          normalizeVendorRecord(v.id, v as unknown as Record<string, unknown>)
        )
  );
  const [subVendors, setSubVendors] = useState<SubVendorRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_SUB_VENDORS.map((sv) =>
          normalizeSubVendorRecord(sv.id, sv as unknown as Record<string, unknown>)
        )
  );
  const [cabs, setCabs] = useState<CabRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_CABS.map((c) => normalizeCabRecord(c.id, c as unknown as Record<string, unknown>))
  );

  const [loading, setLoading] = useState<boolean>(isFirestoreLive && canReadVendors);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState<number>(0);
  const [saving, setSaving] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [siteFilter, setSiteFilter] = useState<string>('All');
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<VendorProfileTab>('basic');

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingVendor, setEditingVendor] = useState<VendorRecord | null>(null);
  const [form, setForm] = useState<VendorFormDraft>(EMPTY_VENDOR_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<VendorRecord | null>(null);
  const [deleteChecks, setDeleteChecks] = useState<VendorLinkedCounts | null>(null);
  const [checkingDelete, setCheckingDelete] = useState<boolean>(false);

  const [liveAuditLogs, setLiveAuditLogs] = useState<AuditLogRecord[]>([]);
  const [localAuditLogs, setLocalAuditLogs] = useState<AuditLogRecord[]>(DEMO_AUDIT_LOGS);
  const [auditError, setAuditError] = useState<string | null>(null);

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

  const vendorNamesById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const v of vendors) {
      map[v.vendorId ?? v.id] = v.vendorName;
    }
    return map;
  }, [vendors]);
  const vendorNamesByIdRef = useRef<Record<string, string>>(vendorNamesById);
  vendorNamesByIdRef.current = vendorNamesById;

  const subVendorNamesById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const sv of subVendors) {
      map[sv.subVendorId ?? sv.id] = sv.subVendorName;
    }
    return map;
  }, [subVendors]);
  const subVendorNamesByIdRef = useRef<Record<string, string>>(subVendorNamesById);
  subVendorNamesByIdRef.current = subVendorNamesById;

  const permittedSites = useMemo(() => {
    const base = sites.length > 0 || isFirestoreLive ? sites : normalizeSiteFallback();
    return base.filter((s) => isSuperAdmin || canSite(s.siteId ?? s.id) || canSite(s.siteName));
  }, [sites, isFirestoreLive, isSuperAdmin, canSite]);

  const activePermittedSites = useMemo(
    () => permittedSites.filter((s) => s.active ?? s.status === 'Active'),
    [permittedSites]
  );

  const allActiveSiteIds = useMemo(() => {
    const base = sites.length > 0 || isFirestoreLive ? sites : normalizeSiteFallback();
    return base
      .filter((s) => s.active ?? s.status === 'Active')
      .map((s) => s.siteId ?? s.id);
  }, [sites, isFirestoreLive]);

  const actorPermittedSiteIds = useMemo(() => {
    if (isSuperAdmin) return activePermittedSites.map((s) => s.siteId ?? s.id);
    return (userProfile?.siteIds ?? []).map((id) => resolveCanonicalSiteId(id) ?? id);
  }, [isSuperAdmin, activePermittedSites, userProfile]);

  const userProfileScopeKey = `${userProfile?.uid ?? ''}|${userProfile?.role ?? ''}|${String(
    userProfile?.active ?? false
  )}|${(userProfile?.siteIds ?? []).join(',')}|${userProfile?.vendorId ?? ''}`;

  // 1. Live sites listener
  useEffect(() => {
    if (!isFirestoreLive || !canReadVendors || !userProfile) return;
    const unsub = subscribePermittedSites(
      userProfile,
      (liveSites) => setSites(liveSites),
      () => setSites((prev) => (prev.length > 0 ? prev : normalizeSiteFallback()))
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadVendors, userProfileScopeKey, syncNonce]);

  // 2. Live vendors, sub-vendors & cabs listeners
  useEffect(() => {
    if (!canReadVendors) {
      setVendors([]);
      setSubVendors([]);
      setCabs([]);
      setLoading(false);
      setSyncError(null);
      return;
    }
    if (!isFirestoreLive) {
      setLoading(false);
      setSyncStatus('offline');
      return;
    }
    if (!userProfile || !firebaseUser) {
      setLoading(true);
      return;
    }

    setLoading(true);
    setSyncError(null);

    const unsubVendors = subscribePermittedVendors(
      userProfile,
      siteNamesByIdRef.current,
      (items, meta) => {
        setVendors(items);
        setLoading(false);
        setSyncError(null);
        setSyncStatus(
          meta.hasPendingWrites ? 'saving' : meta.fromCache ? 'offline' : 'synced'
        );
      },
      (errMessage) => {
        setVendors([]);
        setLoading(false);
        setSyncStatus('error');
        setSyncError(errMessage);
      }
    );

    const unsubSubVendors = subscribePermittedSubVendors(
      userProfile,
      siteNamesByIdRef.current,
      vendorNamesByIdRef.current,
      (items) => setSubVendors(items),
      () => {}
    );

    const unsubCabs = subscribePermittedCabs(
      userProfile,
      siteNamesByIdRef.current,
      vendorNamesByIdRef.current,
      subVendorNamesByIdRef.current,
      (items) => setCabs(items),
      () => {}
    );

    return () => {
      unsubVendors();
      unsubSubVendors();
      unsubCabs();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadVendors, firebaseUser?.uid, userProfileScopeKey, syncNonce]);

  const selectedVendor = useMemo(
    () =>
      vendors.find((v) => (v.vendorId ?? v.id) === selectedVendorId || v.id === selectedVendorId) ??
      null,
    [vendors, selectedVendorId]
  );

  // 3. Live audit logs for selected vendor
  useEffect(() => {
    if (!selectedVendor || !isFirestoreLive || !canReadAuditLogs) {
      setLiveAuditLogs([]);
      setAuditError(null);
      return;
    }
    const unsub = subscribeEntityAuditLogs(
      selectedVendor.vendorId ?? selectedVendor.id,
      selectedVendor.vendorCode,
      selectedVendor.vendorName,
      'Vendor Management',
      userProfile,
      (logs) => {
        setLiveAuditLogs(logs);
        setAuditError(null);
      },
      (err) => setAuditError(err)
    );
    return () => unsub();
  }, [selectedVendor, isFirestoreLive, canReadAuditLogs, userProfile]);

  const scopedVendors = useMemo(
    () =>
      filterByScope('vendors_sub_vendors', vendors, (v) => ({
        siteIdsOrNames: [...(v.permittedSiteIds ?? v.siteIds ?? []), ...(v.linkedSites ?? [])],
        vendorIdOrName: v.vendorId ?? v.id,
      })),
    [filterByScope, vendors]
  );

  const getVendorSubVendors = (vendor: VendorRecord) => {
    const vid = vendor.vendorId ?? vendor.id;
    const vNameLower = vendor.vendorName.trim().toLowerCase();
    return subVendors.filter(
      (sv) =>
        sv.linkedVendorId === vid ||
        sv.vendorId === vid ||
        sv.parentVendorName.trim().toLowerCase() === vNameLower
    );
  };

  const getVendorLinkedCabs = (vendor: VendorRecord) => {
    const vid = vendor.vendorId ?? vendor.id;
    const vNameLower = vendor.vendorName.trim().toLowerCase();
    const linkedSubIds = new Set(getVendorSubVendors(vendor).map((sv) => sv.subVendorId ?? sv.id));
    const linkedSubNames = new Set(
      getVendorSubVendors(vendor).map((sv) => sv.subVendorName.trim().toLowerCase())
    );
    return cabs.filter((c) => {
      const isDirectVendorOwned =
        (c.ownershipType === 'VENDOR_OWNED' || c.ownerType === 'Vendor') &&
        (c.vendorId === vid || c.ownerName.trim().toLowerCase() === vNameLower);
      const isLinkedSubCab =
        c.vendorId === vid ||
        (c.subVendorId && linkedSubIds.has(c.subVendorId)) ||
        linkedSubNames.has(c.ownerName.trim().toLowerCase());

      if (role === 'Vendor') {
        return isDirectVendorOwned || (isLinkedSubCab && c.vendorAccessAuthorized === true);
      }
      return isDirectVendorOwned || isLinkedSubCab;
    });
  };

  const filteredVendors = useMemo(() => {
    return scopedVendors.filter((v) => {
      const isActive = v.active ?? v.status === 'Active';
      if (statusFilter === 'Active' && !isActive) return false;
      if (statusFilter === 'Inactive' && isActive) return false;

      if (siteFilter !== 'All') {
        const ids = v.permittedSiteIds ?? v.siteIds ?? [];
        const matchedSite = siteById[siteFilter];
        const hasIdMatch = ids.includes(siteFilter);
        const hasNameMatch = matchedSite
          ? v.linkedSites.some(
              (n) => n.trim().toLowerCase() === matchedSite.siteName.trim().toLowerCase()
            )
          : false;
        if (!hasIdMatch && !hasNameMatch) return false;
      }
      return true;
    });
  }, [scopedVendors, statusFilter, siteFilter, siteById]);

  const activeVendorCount = useMemo(
    () => scopedVendors.filter((v) => v.active ?? v.status === 'Active').length,
    [scopedVendors]
  );

  const totalActiveCabsAcrossVendors = useMemo(() => {
    const seen = new Set<string>();
    for (const v of scopedVendors) {
      for (const c of getVendorLinkedCabs(v)) {
        if (c.active ?? c.status === 'Active') {
          seen.add(c.cabId ?? c.id);
        }
      }
    }
    return seen.size;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedVendors, cabs, subVendors]);

  const liveDuplicateWarning = useMemo(() => {
    if (!formOpen || !form.vendorName.trim()) return null;
    const res = validateVendorFormInput(
      form,
      vendors,
      allActiveSiteIds,
      Boolean(editingVendor),
      userProfile
    );
    return res.duplicateWarning ?? null;
  }, [formOpen, form, vendors, allActiveSiteIds, editingVendor, userProfile]);

  const openAddModal = () => {
    if (!canCreateVendors) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const defaultSiteId = activePermittedSites[0]?.siteId ?? activePermittedSites[0]?.id ?? '';
    setEditingVendor(null);
    setForm({
      ...EMPTY_VENDOR_FORM,
      permittedSiteIds: defaultSiteId ? [defaultSiteId] : [],
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (vendor: VendorRecord) => {
    if (!canUpdateVendors) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const existingSiteIds =
      vendor.permittedSiteIds && vendor.permittedSiteIds.length > 0
        ? vendor.permittedSiteIds
        : vendor.siteIds && vendor.siteIds.length > 0
          ? vendor.siteIds
          : vendor.linkedSites
              .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
              .filter((id): id is string => Boolean(id));

    setEditingVendor(vendor);
    setForm({
      vendorId: vendor.vendorId ?? vendor.id,
      vendorName: vendor.vendorName,
      legalName: vendor.legalName ?? '',
      vendorCode: vendor.vendorCode,
      contactPerson: vendor.contactPerson,
      mobileNumber: vendor.mobileNumber ?? vendor.phone ?? '',
      alternateMobile: vendor.alternateMobile ?? '',
      email: vendor.email ?? '',
      billingAddress: vendor.billingAddress ?? '',
      city: vendor.city ?? '',
      state: vendor.state ?? '',
      country: vendor.country ?? 'India',
      pincode: vendor.pincode ?? '',
      paymentTerms: vendor.paymentTerms ?? '',
      permittedSiteIds: existingSiteIds,
      active: vendor.active ?? vendor.status === 'Active',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const toggleSiteSelection = (siteId: string) => {
    const siteObj = siteById[siteId];
    const isSiteActive = siteObj ? (siteObj.active ?? siteObj.status === 'Active') : true;
    const currentlySelected = form.permittedSiteIds.includes(siteId);
    if (!currentlySelected && !isSiteActive) {
      onToast({
        type: 'warning',
        title: 'Inactive site blocked',
        message: 'Inactive sites cannot be newly assigned to vendors.',
      });
      return;
    }
    if (!isSuperAdmin && !actorPermittedSiteIds.includes(siteId)) {
      return;
    }
    setForm((prev) => ({
      ...prev,
      permittedSiteIds: currentlySelected
        ? prev.permittedSiteIds.filter((s) => s !== siteId)
        : [...prev.permittedSiteIds, siteId],
    }));
  };

  const handleSaveVendor = async () => {
    if (!userProfile || !can('vendors_sub_vendors', editingVendor ? 'update' : 'create')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    if (saving) return;

    const validation = validateVendorFormInput(
      form,
      vendors,
      allActiveSiteIds,
      Boolean(editingVendor),
      userProfile
    );
    if (!validation.valid || !validation.normalizedCode || !validation.normalizedSiteIds) {
      setFormError(validation.error ?? 'Invalid vendor information.');
      return;
    }

    setFormError(null);
    setSaving(true);
    setSyncStatus('saving');

    try {
      const cleanDraft: VendorFormDraft = {
        ...form,
        vendorCode: validation.normalizedCode,
        permittedSiteIds: validation.normalizedSiteIds,
      };

      if (isFirestoreLive) {
        const saved = await saveVendorWithAudit({
          actor: userProfile,
          draft: cleanDraft,
          isEdit: Boolean(editingVendor),
          previousVendor: editingVendor,
          siteNamesById,
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: editingVendor
            ? `Updated vendor ${saved.vendorCode}`
            : `Registered vendor ${saved.vendorCode}`,
          message: `${saved.vendorName} assigned to ${saved.linkedSites.join(', ')}.`,
        });
      } else {
        const nextId = editingVendor
          ? editingVendor.vendorId ?? editingVendor.id
          : `ven-${Date.now()}`;
        const mappedNames = validation.normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid);
        const nextRecord = normalizeVendorRecord(
          nextId,
          {
            ...cleanDraft,
            vendorId: nextId,
            siteIds: validation.normalizedSiteIds,
            linkedSites: mappedNames,
            createdBy: editingVendor?.createdBy ?? userProfile.uid,
            updatedBy: userProfile.uid,
            createdAt: editingVendor?.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          siteNamesById
        );

        setVendors((prev) =>
          editingVendor
            ? prev.map((v) => (v.id === editingVendor.id ? nextRecord : v))
            : [nextRecord, ...prev]
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-ven-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Vendor Management',
            action: editingVendor ? 'Updated Vendor Profile' : 'Created Vendor',
            targetUid: nextId,
            recordRef: `${nextRecord.vendorName} (${nextRecord.vendorCode})`,
            siteId: validation.normalizedSiteIds![0],
            site: mappedNames.join(', '),
            beforeValue: editingVendor
              ? `name="${editingVendor.vendorName}"; code=${editingVendor.vendorCode}; active=${String(
                  editingVendor.active ?? editingVendor.status === 'Active'
                )}`
              : undefined,
            afterValue: `name="${nextRecord.vendorName}"; code=${nextRecord.vendorCode}; sites=[${validation.normalizedSiteIds!.join(
              ','
            )}]; active=${String(nextRecord.active)}`,
            summary: `${editingVendor ? 'Updated' : 'Registered'} vendor ${nextRecord.vendorName} (${
              nextRecord.vendorCode
            })`,
          },
          ...prev,
        ]);
        onToast({
          type: 'success',
          title: editingVendor ? 'Vendor updated (Local preview)' : 'Vendor created (Local preview)',
        });
      }

      setFormOpen(false);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setFormError(msg);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Unable to save vendor', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVendorStatus = async (vendor: VendorRecord) => {
    if (!userProfile || !canUpdateVendors) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const currentActive = vendor.active ?? vendor.status === 'Active';
    const nextActive = !currentActive;

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await toggleVendorActiveWithAudit(userProfile, vendor, nextActive, siteNamesById);
        setSyncStatus('synced');
      } else {
        setVendors((prev) =>
          prev.map((v) =>
            v.id === vendor.id
              ? {
                  ...v,
                  active: nextActive,
                  status: nextActive ? 'Active' : 'Inactive',
                  updatedAt: new Date().toISOString(),
                }
              : v
          )
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-ven-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Vendor Management',
            action: nextActive ? 'Activated Vendor' : 'Deactivated Vendor',
            targetUid: vendor.vendorId ?? vendor.id,
            recordRef: `${vendor.vendorName} (${vendor.vendorCode})`,
            siteId: vendor.permittedSiteIds?.[0] ?? vendor.siteIds?.[0] ?? 'all',
            site: vendor.linkedSites.join(', ') || 'All Sites',
            beforeValue: `active=${String(currentActive)}`,
            afterValue: `active=${String(nextActive)}`,
            summary: `${nextActive ? 'Activated' : 'Deactivated'} vendor ${vendor.vendorName}`,
          },
          ...prev,
        ]);
      }
      onToast({
        type: nextActive ? 'success' : 'info',
        title: `${vendor.vendorCode} ${nextActive ? 'activated' : 'deactivated'}`,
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

  const openDeleteModal = async (vendor: VendorRecord) => {
    if (!canDeleteVendors) return;
    setDeleteTarget(vendor);
    setDeleteChecks(null);
    setCheckingDelete(true);
    try {
      const counts = await checkVendorLinkedRecords(vendor, subVendors, cabs);
      setDeleteChecks(counts);
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!userProfile || !deleteTarget || !deleteChecks || !canDeleteVendors) return;
    const blockers = getLinkedVendorSummary(deleteChecks);
    if (blockers.length > 0) {
      onToast({
        type: 'warning',
        title: 'Deletion blocked',
        message: `Vendor has historical records (${blockers.join(', ')}). Deactivate instead.`,
      });
      return;
    }

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await safeDeleteVendorWithAudit(userProfile, deleteTarget, deleteChecks);
        setSyncStatus('synced');
      } else {
        setVendors((prev) => prev.filter((v) => v.id !== deleteTarget.id));
      }
      if (
        selectedVendorId === deleteTarget.id ||
        selectedVendorId === deleteTarget.vendorId
      ) {
        setSelectedVendorId(null);
      }
      onToast({
        type: 'info',
        title: `Deleted unlinked vendor ${deleteTarget.vendorCode}`,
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

  const handleSeedFleetMasters = async () => {
    if (!userProfile || !isSuperAdmin || !isFirestoreLive) return;
    setSaving(true);
    setSyncStatus('saving');
    try {
      await seedDefaultFleetMastersToFirestore(
        userProfile,
        DEMO_VENDORS,
        DEMO_SUB_VENDORS,
        DEMO_CABS,
        siteIdLookupByName
      );
      setSyncStatus('synced');
      onToast({
        type: 'success',
        title: 'Starter Vendor, Sub-Vendor, and Cab records initialized in Firestore',
      });
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Initialization failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  if (!canReadVendors) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Access Restricted</h2>
            <p className="text-sm text-slate-600 mt-1">
              Master vendor directory records are restricted to Super Admin, Operations Admin,
              Site Manager, Accounts/Finance, and the Vendor&apos;s own portal account. Sub-Vendor
              accounts only have access to their own profile and cabs.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const renderVendorProfileView = () => {
    if (!selectedVendor) return null;
    const isActive = selectedVendor.active ?? selectedVendor.status === 'Active';
    const vendorSubVendors = getVendorSubVendors(selectedVendor);
    const vendorCabs = getVendorLinkedCabs(selectedVendor);
    const activeCabCount = vendorCabs.filter((c) => c.active ?? c.status === 'Active').length;

    const assignedSiteIds =
      selectedVendor.permittedSiteIds && selectedVendor.permittedSiteIds.length > 0
        ? selectedVendor.permittedSiteIds
        : selectedVendor.siteIds && selectedVendor.siteIds.length > 0
          ? selectedVendor.siteIds
          : selectedVendor.linkedSites
              .map((n) => siteIdLookupByName[n] ?? resolveCanonicalSiteId(n))
              .filter((id): id is string => Boolean(id));

    const assignedSiteObjects = assignedSiteIds.map((sid) => {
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
        bufferKmConfig: '',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        active: true,
        status: 'Active' as const,
      };
    });

    const vendorNameLower = selectedVendor.vendorName.trim().toLowerCase();
    const linkedSubNamesLower = new Set(
      vendorSubVendors.map((sv) => sv.subVendorName.trim().toLowerCase())
    );
    const relatedTrips = DEMO_MASTER_TRIPS.filter(
      (t) =>
        (t.vendor.trim().toLowerCase() === vendorNameLower ||
          linkedSubNamesLower.has(t.subVendor.trim().toLowerCase())) &&
        (isSuperAdmin || canSite(t.site))
    );

    const relatedBills = subVendorBills.filter(
      (b) =>
        (linkedSubNamesLower.has(b.subVendorName.trim().toLowerCase()) ||
          b.subVendorName.trim().toLowerCase() === vendorNameLower) &&
        (isSuperAdmin || canSite(b.siteName))
    );

    const combinedAudit = isFirestoreLive
      ? liveAuditLogs
      : localAuditLogs.filter(
          (l) =>
            l.module === 'Vendor Management' &&
            (l.targetUid === (selectedVendor.vendorId ?? selectedVendor.id) ||
              l.recordRef.toUpperCase().includes(selectedVendor.vendorCode.toUpperCase()))
        );

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedVendorId(null);
              setActiveTab('basic');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Vendor Management</span>
          </button>
          <div className="flex items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            <StatusText status={selectedVendor.status} />
          </div>
        </div>

        {/* Profile Summary Header */}
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold text-slate-900">
                  {selectedVendor.vendorName}
                </h1>
                <span className="font-mono text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  {selectedVendor.vendorCode}
                </span>
              </div>
              {selectedVendor.legalName && (
                <p className="text-xs text-slate-600 mt-1">
                  Legal Entity: {selectedVendor.legalName}
                </p>
              )}
              <p className="text-xs text-slate-500 mt-1.5 font-mono">
                Vendor ID: {selectedVendor.vendorId ?? selectedVendor.id} ·{' '}
                {selectedVendor.country || 'India'} · Created By:{' '}
                {selectedVendor.createdBy ?? 'system'} · Updated:{' '}
                {formatTimestampValue(selectedVendor.updatedAt)}
              </p>
            </div>

            {(canUpdateVendors || canDeleteVendors) && (
              <div className="flex flex-wrap items-center gap-2">
                {canUpdateVendors && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedVendor)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Vendor</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleVendorStatus(selectedVendor)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap transition-colors ${
                        isActive
                          ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                          : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                    </button>
                  </>
                )}
                {canDeleteVendors && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => openDeleteModal(selectedVendor)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Inline 4-Metric Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5">
            <div>
              <p className="text-xs text-slate-500">Assigned Operating Sites</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {assignedSiteObjects.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Linked Sub-Vendors</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {vendorSubVendors.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Active / Total Linked Cabs</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {activeCabCount} / {vendorCabs.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Related Site Trips</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {relatedTrips.length}
              </p>
            </div>
          </div>
        </section>

        {/* 8-Section Navigation Bar */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3">
            {PROFILE_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-3 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                    selected
                      ? 'border-teal-600 text-teal-800 bg-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="p-6">
            {activeTab === 'basic' && (
              <div className="space-y-6">
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Vendor System ID</dt>
                    <dd className="font-mono text-xs text-slate-900 mt-1">
                      {selectedVendor.vendorId ?? selectedVendor.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Vendor Code</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-1">
                      {selectedVendor.vendorCode}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Vendor Display Name</dt>
                    <dd className="font-medium text-slate-900 mt-1">{selectedVendor.vendorName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Legal Entity Name</dt>
                    <dd className="text-slate-900 mt-1">
                      {selectedVendor.legalName || 'Same as display name / Optional'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Created By / Updated By</dt>
                    <dd className="font-mono text-xs text-slate-700 mt-1">
                      {selectedVendor.createdBy ?? 'system'} · {selectedVendor.updatedBy ?? 'system'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Created / Last Modified</dt>
                    <dd className="font-mono text-xs text-slate-700 mt-1">
                      {formatTimestampValue(selectedVendor.createdAt)} ·{' '}
                      {formatTimestampValue(selectedVendor.updatedAt)}
                    </dd>
                  </div>
                </dl>

                <div className="pt-5 border-t border-slate-200">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                    Linked Sub-Vendor Partners ({vendorSubVendors.length})
                  </h3>
                  {vendorSubVendors.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No sub-vendors are currently linked under {selectedVendor.vendorName}.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                      {vendorSubVendors.map((sv) => (
                        <div
                          key={sv.subVendorId ?? sv.id}
                          className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-medium text-slate-900">{sv.subVendorName}</span>
                            <span className="text-slate-500 ml-2 font-mono">
                              {sv.subVendorCode ?? sv.id} · {formatOwnershipLabel(sv.ownershipType)}
                            </span>
                          </div>
                          <StatusText status={sv.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'contact' && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Primary Contact Person</dt>
                  <dd className="font-medium text-slate-900 mt-1">
                    {selectedVendor.contactPerson || 'Not provided'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Primary Mobile Number</dt>
                  <dd className="text-slate-900 mt-1 tabular-nums flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{selectedVendor.mobileNumber || selectedVendor.phone || '—'}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Alternate Mobile</dt>
                  <dd className="text-slate-900 mt-1 tabular-nums">
                    {selectedVendor.alternateMobile || 'Optional'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Email Address</dt>
                  <dd className="text-slate-900 mt-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span className="break-all">{selectedVendor.email || 'Optional'}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">City, State &amp; Pincode</dt>
                  <dd className="text-slate-900 mt-1 tabular-nums">
                    {[selectedVendor.city, selectedVendor.state, selectedVendor.pincode]
                      .filter(Boolean)
                      .join(', ') || 'Optional'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Country</dt>
                  <dd className="text-slate-900 mt-1">{selectedVendor.country || 'India'}</dd>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <dt className="text-xs text-slate-500">Billing Address</dt>
                  <dd className="text-slate-900 mt-1">
                    {selectedVendor.billingAddress || 'Not provided (Optional)'}
                  </dd>
                </div>
              </dl>
            )}

            {activeTab === 'sites' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-600">
                    Permitted operating sites where {selectedVendor.vendorName} is authorized to
                    provide transport services.
                  </p>
                  {canUpdateVendors && (
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedVendor)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md whitespace-nowrap"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Update Site Assignments</span>
                    </button>
                  )}
                </div>

                {assignedSiteObjects.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    No operating sites assigned to this vendor.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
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
                        {assignedSiteObjects.map((site) => (
                          <tr key={site.siteId ?? site.id}>
                            <td className="px-4 py-3 font-medium text-slate-900">
                              {site.siteName}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-700">
                              {site.siteCode}
                            </td>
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
              </div>
            )}

            {activeTab === 'cabs' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">
                    {role === 'Vendor'
                      ? `Shows cabs directly owned by ${selectedVendor.vendorName} and Sub-Vendor cabs authorized for Vendor access`
                      : `Shows cabs directly owned by ${selectedVendor.vendorName} and linked Sub-Vendor vehicles`}{' '}
                    ({activeCabCount} active · {vendorCabs.length - activeCabCount} inactive ·{' '}
                    {vendorCabs.length} total).
                  </p>
                  <a
                    href="#/cab-management"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline"
                  >
                    <Car className="w-3.5 h-3.5" />
                    <span>Manage Fleet in Cab Management</span>
                  </a>
                </div>
                {vendorCabs.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                    No cabs currently mapped to {selectedVendor.vendorName} in your permitted
                    sites.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="px-4 py-2.5">Registration Number</th>
                          <th className="px-4 py-2.5">Vehicle / Type</th>
                          <th className="px-4 py-2.5">Ownership</th>
                          <th className="px-4 py-2.5">Driver</th>
                          <th className="px-4 py-2.5">Permitted Sites</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Profile</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {vendorCabs.map((c) => {
                          const reg = c.registrationNumber ?? c.cabNumber;
                          const isDirect = c.ownershipType === 'VENDOR_OWNED';
                          return (
                            <tr key={c.cabId ?? c.id}>
                              <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                                {onOpenCabProfile ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCabProfile(c.cabId ?? c.id)}
                                    className="hover:text-teal-700 hover:underline text-left"
                                  >
                                    {reg}
                                  </button>
                                ) : (
                                  reg
                                )}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-700">
                                {[c.vehicleMake, c.vehicleModel].filter(Boolean).join(' ') || '—'} ·{' '}
                                {c.vehicleType ?? c.category}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-700">
                                <p className="font-medium text-slate-900">{c.ownerName}</p>
                                <p className="text-[11px] text-slate-500">
                                  {formatCabOwnerTypeLabel(c.ownershipType ?? c.ownerType)}
                                  {!isDirect &&
                                    (c.vendorAccessAuthorized
                                      ? ' · Shared with Vendor'
                                      : ' · Private to Sub-Vendor')}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {c.driverName || '—'}{' '}
                                {c.driverMobile || c.driverPhone
                                  ? `· ${c.driverMobile || c.driverPhone}`
                                  : ''}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {c.permittedSites.join(', ')}
                              </td>
                              <td className="px-4 py-3">
                                <StatusText status={c.status} />
                              </td>
                              <td className="px-4 py-3 text-right">
                                {onOpenCabProfile && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCabProfile(c.cabId ?? c.id)}
                                    className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                                  >
                                    View Cab
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'trips' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Operational trip history linked to {selectedVendor.vendorName} within your
                  assigned site permissions.
                </p>
                {relatedTrips.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                    No trip records linked to this vendor in your permitted sites.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="px-4 py-2.5">Trip Ref</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Site</th>
                          <th className="px-4 py-2.5">Cab / Sub-Vendor</th>
                          <th className="px-4 py-2.5 text-right">Total KM</th>
                          <th className="px-4 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {relatedTrips.map((trp) => (
                          <tr key={trp.id}>
                            <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                              {trp.tripRef}
                            </td>
                            <td className="px-4 py-3 text-xs tabular-nums text-slate-600">
                              {trp.date}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-700">{trp.site}</td>
                            <td className="px-4 py-3 text-xs text-slate-700">
                              <span className="font-mono font-semibold">{trp.cabNumber}</span> ·{' '}
                              {trp.subVendor}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-xs text-slate-900">
                              {trp.totalKm !== null ? `${trp.totalKm} KM` : 'Pending KM'}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-700">{trp.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'payment' && (
              <div className="space-y-5">
                {!canViewFinancials ? (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 flex items-center gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      Detailed vendor payout bills and settlement schedules are restricted to
                      Super Admin, Accounts / Finance Team, and the Vendor account itself.
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="p-4 border border-slate-200 rounded-md bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <CreditCard className="w-4 h-4 text-teal-700" />
                        <div>
                          <p className="text-xs font-medium text-slate-500">
                            Configured Payment Terms (No fixed default)
                          </p>
                          <p className="text-sm font-semibold text-slate-900 mt-0.5">
                            {selectedVendor.paymentTerms || 'Not Configured — Configurable per Vendor'}
                          </p>
                        </div>
                      </div>
                      {canUpdateVendors && (
                        <button
                          type="button"
                          onClick={() => openEditModal(selectedVendor)}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Edit Payment Terms
                        </button>
                      )}
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                        Related Vendor / Sub-Vendor Payout Bills ({relatedBills.length})
                      </h3>
                      {relatedBills.length === 0 ? (
                        <div className="p-5 text-xs text-slate-500 border border-dashed border-slate-200 rounded-md flex items-center gap-2">
                          <FileText className="w-4 h-4 text-slate-400" />
                          <span>No generated vendor bills recorded in permitted sites yet.</span>
                        </div>
                      ) : (
                        <div className="overflow-x-auto border border-slate-200 rounded-md">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                                <th className="px-4 py-2.5">Bill No.</th>
                                <th className="px-4 py-2.5">Sub-Vendor</th>
                                <th className="px-4 py-2.5">Site</th>
                                <th className="px-4 py-2.5">Period</th>
                                <th className="px-4 py-2.5 text-right">Amount</th>
                                <th className="px-4 py-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                              {relatedBills.map((b) => (
                                <tr key={b.id}>
                                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                                    {b.billNumber}
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-700">
                                    {b.subVendorName}
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-600">{b.siteName}</td>
                                  <td className="px-4 py-3 text-xs text-slate-600">
                                    {b.billingPeriod}
                                  </td>
                                  <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-900">
                                    ₹
                                    {(
                                      b.breakdown?.grandTotal ?? b.grossAmountPlaceholder
                                    ).toLocaleString('en-IN')}
                                  </td>
                                  <td className="px-4 py-3 text-xs text-slate-700">{b.status}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'status' && (
              <div className="space-y-4">
                <div className="p-4 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500">Current Vendor Lifecycle Status</p>
                    <div className="mt-1">
                      <StatusText status={selectedVendor.status} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5">
                      Deactivating preserves all historical trips, bills, and audit logs while
                      preventing new active assignments.
                    </p>
                  </div>
                  {canUpdateVendors && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleVendorStatus(selectedVendor)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border whitespace-nowrap ${
                        isActive
                          ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                          : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isActive ? 'Deactivate Vendor' : 'Activate Vendor'}</span>
                    </button>
                  )}
                </div>

                {canDeleteVendors && (
                  <div className="p-4 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">Safe Deletion Guard</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Vendors with linked sub-vendors, cabs, trips, or bills cannot be permanently
                        deleted.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => openDeleteModal(selectedVendor)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Check &amp; Delete Record</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'activity' && (
              <div>
                {!canReadAuditLogs ? (
                  <p className="text-xs text-slate-500">
                    Immutable activity logs are restricted to Super Admin and Accounts / Finance
                    Team accounts.
                  </p>
                ) : auditError ? (
                  <p className="text-xs text-red-700">{auditError}</p>
                ) : combinedAudit.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No activity entries recorded for {selectedVendor.vendorCode} yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {combinedAudit.map((entry) => (
                      <div key={entry.id} className="px-4 py-3 text-xs flex flex-col gap-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">
                            {entry.action} — <span className="text-slate-600">{entry.summary}</span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {entry.timestamp}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-4">
                          <span>
                            Actor: <strong>{entry.actorName}</strong> ({entry.actorRole})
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
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const columns: ColumnDef<VendorRecord>[] = [
    {
      key: 'vendorName',
      header: 'Vendor Name & Code',
      sortable: true,
      sortValue: (r) => r.vendorName,
      render: (r) => (
        <button
          type="button"
          onClick={() => {
            setSelectedVendorId(r.vendorId ?? r.id);
            setActiveTab('basic');
          }}
          className="text-left group"
        >
          <p className="font-medium text-slate-900 group-hover:text-teal-700 transition-colors">
            {r.vendorName}
          </p>
          <p className="font-mono text-xs text-slate-500">
            {r.vendorCode}
            {r.city ? ` · ${r.city}` : ''}
          </p>
        </button>
      ),
    },
    {
      key: 'contactPerson',
      header: 'Primary Contact',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{r.contactPerson || '—'}</p>
          <p className="text-slate-500 tabular-nums">
            {r.mobileNumber || r.phone}
            {r.email ? ` · ${r.email}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'linkedSites',
      header: 'Assigned Sites',
      render: (r) => {
        const names =
          r.permittedSiteIds && r.permittedSiteIds.length > 0
            ? r.permittedSiteIds.map((sid) => siteNamesById[sid] ?? sid)
            : r.linkedSites;
        if (names.length === 0) return <span className="text-xs text-slate-400">Unassigned</span>;
        return (
          <div className="text-xs text-slate-700">
            <span className="font-medium">{names[0]}</span>
            {names.length > 1 && <span className="text-slate-500"> +{names.length - 1} more</span>}
          </div>
        );
      },
    },
    {
      key: 'fleet',
      header: 'Sub-Vendors & Active Cabs',
      align: 'right',
      render: (r) => {
        const svCount = getVendorSubVendors(r).length;
        const cabsForVendor = getVendorLinkedCabs(r);
        const activeCabs = cabsForVendor.filter((c) => c.active ?? c.status === 'Active').length;
        return (
          <span className="tabular-nums text-xs text-slate-700">
            {svCount} SV · {activeCabs} Active / {cabsForVendor.length} Cabs
          </span>
        );
      },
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
      {selectedVendor ? (
        renderVendorProfileView()
      ) : (
        <>
          <PageHeader
            title="Vendor Management"
            description="Manage master transport vendors, site-level operating authorizations, linked sub-vendors, and fleet counts."
            demoNotice={
              isSuperAdmin
                ? 'Super Admin view: Real-time Firestore vendor synchronization active across all operating sites.'
                : `Scoped view (${role}): Showing vendors strictly within your assigned site and ownership boundaries.`
            }
            actions={
              <div className="flex flex-wrap items-center gap-3">
                <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
                {canCreateVendors && (
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Vendor</span>
                  </button>
                )}
              </div>
            }
          />

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Permitted Vendors</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {syncError ? '—' : scopedVendors.length}
                </p>
              </div>
              <Truck className="w-5 h-5 text-teal-600" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Active Vendors</p>
                <p className="text-xl font-semibold text-emerald-700 tabular-nums mt-0.5">
                  {syncError ? '—' : activeVendorCount}
                </p>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Linked Sub-Vendors / Active Cabs</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {syncError ? '—' : `${subVendors.length} SV · ${totalActiveCabsAcrossVendors} Cabs`}
                </p>
              </div>
              <UsersRound className="w-5 h-5 text-slate-500" />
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
                      Unable to Load Vendor Master Records (Firestore Access Error)
                    </h2>
                    <p className="text-xs text-red-800 mt-1">{syncError}</p>
                    <p className="text-xs text-slate-600 mt-2">
                      Counts are hidden while access is denied so an empty table is not mistaken
                      for zero vendors.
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
                    {firebaseConfigStatus.projectId ?? 'Unconfigured'} ·{' '}
                    {firestoreServiceStatus.databaseId}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Collection Path</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">{VENDORS_COLLECTION}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Authenticated UID</dt>
                  <dd className="font-mono text-slate-900 mt-0.5 truncate">
                    {firebaseUser?.uid ?? 'none'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Profile Role &amp; Active</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">
                    {userProfile?.role ?? 'missing'} · active={String(userProfile?.active ?? false)}
                  </dd>
                </div>
              </dl>
            </section>
          ) : (
            <DataTable
              data={filteredVendors}
              columns={columns}
              isLoading={loading}
              defaultPageSize={10}
              emptyTitle={
                isFirestoreLive && vendors.length === 0 && isSuperAdmin
                  ? 'No vendor master records in Firestore yet'
                  : 'No matching vendors found'
              }
              emptyDescription={
                isFirestoreLive && vendors.length === 0 && isSuperAdmin
                  ? 'Add a vendor account or initialize the starter fleet master records in Cloud Firestore.'
                  : 'Adjust your site/status filters or verify assigned site permissions.'
              }
              emptyAction={
                isFirestoreLive && vendors.length === 0 && isSuperAdmin ? (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSeedFleetMasters}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>Initialize Starter Fleet Masters</span>
                    </button>
                    <button
                      type="button"
                      onClick={openAddModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Vendor</span>
                    </button>
                  </div>
                ) : undefined
              }
              searchPlaceholder="Search vendor name, code, contact person, mobile, or city..."
              searchFilter={(row, q) =>
                row.vendorName.toLowerCase().includes(q) ||
                (row.legalName ?? '').toLowerCase().includes(q) ||
                row.vendorCode.toLowerCase().includes(q) ||
                row.contactPerson.toLowerCase().includes(q) ||
                (row.mobileNumber ?? row.phone).toLowerCase().includes(q) ||
                (row.city ?? '').toLowerCase().includes(q)
              }
              filterControls={
                <>
                  <select
                    aria-label="Filter vendors by site"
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
                    aria-label="Filter vendors by status"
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
              onView={(r) => {
                setSelectedVendorId(r.vendorId ?? r.id);
                setActiveTab('basic');
              }}
              onEdit={canUpdateVendors ? openEditModal : undefined}
              extraRowActions={
                canUpdateVendors
                  ? (r) => {
                      const isActive = r.active ?? r.status === 'Active';
                      return (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleToggleVendorStatus(r)}
                          title={isActive ? 'Deactivate vendor' : 'Activate vendor'}
                          aria-label={
                            isActive ? `Deactivate ${r.vendorName}` : `Activate ${r.vendorName}`
                          }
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
              onDelete={canDeleteVendors ? openDeleteModal : undefined}
            />
          )}
        </>
      )}

      {/* Add / Edit Vendor Modal */}
      <Modal
        open={formOpen}
        maxWidthClass="max-w-3xl"
        title={editingVendor ? `Edit Vendor — ${editingVendor.vendorCode}` : 'Add Vendor Account'}
        subtitle={
          editingVendor
            ? `Preserving Vendor ID: ${editingVendor.vendorId ?? editingVendor.id}`
            : 'Vendor Name, unique Vendor Code, Contact Person, Mobile Number, and at least one active site are required.'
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

          {liveDuplicateWarning && !formError && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{liveDuplicateWarning}</span>
            </div>
          )}

          {/* Section 1: Vendor Identity */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              1. Vendor Identity &amp; Status
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vendor Name *
                </label>
                <input
                  type="text"
                  value={form.vendorName}
                  onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
                  placeholder="e.g. Deccan Fleet Logistics"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vendor Code *
                </label>
                <input
                  type="text"
                  value={form.vendorCode}
                  onChange={(e) => setForm({ ...form, vendorCode: e.target.value.toUpperCase() })}
                  placeholder="e.g. VN-DFL01"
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
                  <span>Active Vendor Account</span>
                </label>
              </div>
            </div>
          </div>

          {/* Section 2: Contact & Address */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              2. Contact &amp; Billing Address
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Contact Person *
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
                  Mobile Number *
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
                  Alternate Mobile (Optional)
                </label>
                <input
                  type="text"
                  value={form.alternateMobile}
                  onChange={(e) => setForm({ ...form, alternateMobile: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Address (Optional)
                </label>
                <input
                  type="text"
                  value={form.billingAddress}
                  onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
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

          {/* Section 3: Permitted Operating Sites Checklist */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  3. Permitted Operating Sites (Active Sites Only) *
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Only active sites from Site Master within your authorization can be assigned.
                </p>
              </div>
              <span className="text-xs text-slate-600 tabular-nums">
                {form.permittedSiteIds.length} site(s) selected
              </span>
            </div>
            {activePermittedSites.length === 0 ? (
              <p className="text-xs text-amber-700 p-3 bg-amber-50 border border-amber-200 rounded-md">
                No active permitted sites found. Activate a site in Site Management before creating
                vendors.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                {activePermittedSites.map((s) => {
                  const sid = s.siteId ?? s.id;
                  const checked = form.permittedSiteIds.includes(sid);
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
                {form.permittedSiteIds
                  .filter((sid) => !activePermittedSites.some((a) => (a.siteId ?? a.id) === sid))
                  .map((inactiveOrExternalId) => (
                    <div
                      key={inactiveOrExternalId}
                      className="flex items-center justify-between gap-2 text-xs p-2.5 border border-amber-200 bg-amber-50 rounded-md text-amber-900"
                    >
                      <span>{siteNamesById[inactiveOrExternalId] ?? inactiveOrExternalId}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            permittedSiteIds: prev.permittedSiteIds.filter(
                              (x) => x !== inactiveOrExternalId
                            ),
                          }))
                        }
                        className="text-[11px] underline"
                      >
                        Remove Inactive/External
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Section 4: Configurable Payment Terms (NO default assumed) */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              4. Payment Configuration (Configurable — No Default Assumed)
            </h3>
            <input
              type="text"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
              placeholder="Optional configurable terms (leave blank until agreed with vendor)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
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
              onClick={handleSaveVendor}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md transition-colors"
            >
              {saving ? 'Saving...' : editingVendor ? 'Save Vendor Updates' : 'Register Vendor'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Safe Delete Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `Delete Vendor — ${deleteTarget.vendorCode}` : 'Delete Vendor'}
        subtitle="Vendors linked to sub-vendors, cabs, trips, or financial records cannot be deleted."
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="space-y-4">
            {checkingDelete ? (
              <p className="text-xs text-slate-600">
                Checking linked sub-vendors, cabs, trips, and bills...
              </p>
            ) : deleteChecks && getLinkedVendorSummary(deleteChecks).length > 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Deletion Blocked — Historical / Fleet Records Linked</span>
                </p>
                <p>
                  <strong>{deleteTarget.vendorName}</strong> has{' '}
                  {getLinkedVendorSummary(deleteChecks).join(', ')}. Permanent deletion is blocked
                  to preserve operational and settlement integrity.
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-700">
                No linked sub-vendors, cabs, trips, or bills detected for{' '}
                <strong>{deleteTarget.vendorName}</strong>. Confirm permanent deletion?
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
              {deleteChecks && getLinkedVendorSummary(deleteChecks).length > 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    if (target.active ?? target.status === 'Active') {
                      await handleToggleVendorStatus(target);
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-md"
                >
                  Deactivate Vendor Instead
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingDelete || saving}
                  onClick={handleConfirmSafeDelete}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-md"
                >
                  {saving ? 'Deleting...' : 'Delete Vendor'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
