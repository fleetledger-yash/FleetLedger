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
  CabFormDraft,
  DEFAULT_VEHICLE_TYPES,
  SUB_VENDORS_COLLECTION,
  SubVendorFormDraft,
  SubVendorLinkedCounts,
  SyncStatus,
  checkSubVendorLinkedRecords,
  firebaseConfigStatus,
  firestoreServiceStatus,
  formatOwnershipLabel,
  formatTimestampValue,
  getFriendlyFirestoreError,
  getLinkedSubVendorSummary,
  normalizeCabRecord,
  normalizeOwnershipEnum,
  normalizeSubVendorRecord,
  normalizeVendorRecord,
  safeDeleteSubVendorWithAudit,
  saveCabWithAudit,
  saveSubVendorWithAudit,
  seedDefaultFleetMastersToFirestore,
  subscribeEntityAuditLogs,
  subscribePermittedCabs,
  subscribePermittedSites,
  subscribePermittedSubVendors,
  subscribePermittedVendors,
  toggleSubVendorActiveWithAudit,
  validateCabFormInput,
  validateSubVendorFormInput,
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

interface SubVendorManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
  onOpenCabProfile?: (cabIdOrReg: string) => void;
}

type SubVendorProfileTab =
  | 'basic'
  | 'contact'
  | 'sites'
  | 'cabs'
  | 'trips'
  | 'payment'
  | 'status'
  | 'activity';

const PROFILE_TABS: { id: SubVendorProfileTab; label: string }[] = [
  { id: 'basic', label: 'Basic Information' },
  { id: 'contact', label: 'Contact Information' },
  { id: 'sites', label: 'Assigned Sites' },
  { id: 'cabs', label: 'Linked Cabs' },
  { id: 'trips', label: 'Related Trips' },
  { id: 'payment', label: 'Payment Information' },
  { id: 'status', label: 'Account Status' },
  { id: 'activity', label: 'Activity History' },
];

const EMPTY_SUB_VENDOR_FORM: SubVendorFormDraft = {
  subVendorName: '',
  subVendorCode: '',
  ownershipType: 'SINGLE_CAB_OWNER',
  linkedVendorId: '',
  contactPerson: '',
  mobileNumber: '',
  alternateMobile: '',
  email: '',
  address: '',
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

export function SubVendorManagementPage({
  onToast,
  onOpenCabProfile,
}: SubVendorManagementPageProps) {
  const { firebaseUser, userProfile } = useAuth();
  const { subVendorBills } = useBillingData();
  const { can, canSite, role, isSuperAdmin, filterByScope } = usePermissions();

  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';
  const canReadSubVendors = can('vendors_sub_vendors', 'read');
  const canCreateSubVendors = can('vendors_sub_vendors', 'create');
  const canUpdateSubVendors = can('vendors_sub_vendors', 'update');
  const canDeleteSubVendors = can('vendors_sub_vendors', 'delete');
  const canCreateOwnCab = can('cabs', 'create');
  const canReadAuditLogs = can('audit_logs', 'read');
  const canViewFinancials =
    isSuperAdmin ||
    role === 'Accounts / Finance Team' ||
    role === 'Vendor' ||
    role === 'Sub-Vendor';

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

  const [loading, setLoading] = useState<boolean>(isFirestoreLive && canReadSubVendors);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState<number>(0);
  const [saving, setSaving] = useState<boolean>(false);

  const [siteFilter, setSiteFilter] = useState<string>('All');
  const [ownershipFilter, setOwnershipFilter] = useState<
    'All' | 'SINGLE_CAB_OWNER' | 'MULTI_CAB_OWNER'
  >('All');
  const [parentVendorFilter, setParentVendorFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');

  const [selectedSubVendorId, setSelectedSubVendorId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SubVendorProfileTab>('basic');

  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingSubVendor, setEditingSubVendor] = useState<SubVendorRecord | null>(null);
  const [form, setForm] = useState<SubVendorFormDraft>(EMPTY_SUB_VENDOR_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [quickCabOpen, setQuickCabOpen] = useState<boolean>(false);
  const [quickCabForm, setQuickCabForm] = useState<CabFormDraft>({
    registrationNumber: '',
    vehicleMake: '',
    vehicleModel: '',
    vehicleType: 'Sedan',
    vehicleCategory: '',
    seatingCapacity: '',
    ownershipType: 'SUBVENDOR_OWNED',
    vendorId: '',
    subVendorId: '',
    vendorAccessAuthorized: false,
    ownerName: '',
    driverName: '',
    driverMobile: '',
    insuranceExpiryDate: '',
    permitExpiryDate: '',
    fitnessExpiryDate: '',
    permittedSiteIds: [],
    active: true,
    remarks: '',
  });
  const [quickCabError, setQuickCabError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<SubVendorRecord | null>(null);
  const [deleteChecks, setDeleteChecks] = useState<SubVendorLinkedCounts | null>(null);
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

  const activeVendors = useMemo(
    () => vendors.filter((v) => v.active ?? v.status === 'Active'),
    [vendors]
  );

  const userProfileScopeKey = `${userProfile?.uid ?? ''}|${userProfile?.role ?? ''}|${String(
    userProfile?.active ?? false
  )}|${(userProfile?.siteIds ?? []).join(',')}|${userProfile?.vendorId ?? ''}|${
    userProfile?.subVendorId ?? ''
  }`;

  // 1. Live sites listener
  useEffect(() => {
    if (!isFirestoreLive || !canReadSubVendors || !userProfile) return;
    const unsub = subscribePermittedSites(
      userProfile,
      (liveSites) => setSites(liveSites),
      () => setSites((prev) => (prev.length > 0 ? prev : normalizeSiteFallback()))
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadSubVendors, userProfileScopeKey, syncNonce]);

  // 2. Live sub-vendors, vendors & cabs listeners
  useEffect(() => {
    if (!canReadSubVendors) {
      setSubVendors([]);
      setVendors([]);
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

    const unsubSubVendors = subscribePermittedSubVendors(
      userProfile,
      siteNamesByIdRef.current,
      vendorNamesByIdRef.current,
      (items, meta) => {
        setSubVendors(items);
        setLoading(false);
        setSyncError(null);
        setSyncStatus(
          meta.hasPendingWrites ? 'saving' : meta.fromCache ? 'offline' : 'synced'
        );
      },
      (errMessage) => {
        setSubVendors([]);
        setLoading(false);
        setSyncStatus('error');
        setSyncError(errMessage);
      }
    );

    const unsubVendors =
      role !== 'Sub-Vendor'
        ? subscribePermittedVendors(
            userProfile,
            siteNamesByIdRef.current,
            (items) => setVendors(items),
            () => {}
          )
        : () => {};

    const unsubCabs = subscribePermittedCabs(
      userProfile,
      siteNamesByIdRef.current,
      vendorNamesByIdRef.current,
      subVendorNamesByIdRef.current,
      (items) => setCabs(items),
      () => {}
    );

    return () => {
      unsubSubVendors();
      unsubVendors();
      unsubCabs();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadSubVendors, firebaseUser?.uid, userProfileScopeKey, role, syncNonce]);

  const selectedSubVendor = useMemo(
    () =>
      subVendors.find(
        (sv) => (sv.subVendorId ?? sv.id) === selectedSubVendorId || sv.id === selectedSubVendorId
      ) ?? null,
    [subVendors, selectedSubVendorId]
  );

  // 3. Live audit logs for selected sub-vendor
  useEffect(() => {
    if (!selectedSubVendor || !isFirestoreLive || !canReadAuditLogs) {
      setLiveAuditLogs([]);
      setAuditError(null);
      return;
    }
    const unsub = subscribeEntityAuditLogs(
      selectedSubVendor.subVendorId ?? selectedSubVendor.id,
      selectedSubVendor.subVendorCode ?? selectedSubVendor.id,
      selectedSubVendor.subVendorName,
      'Sub-Vendor Management',
      userProfile,
      (logs) => {
        setLiveAuditLogs(logs);
        setAuditError(null);
      },
      (err) => setAuditError(err)
    );
    return () => unsub();
  }, [selectedSubVendor, isFirestoreLive, canReadAuditLogs, userProfile]);

  const scopedSubVendors = useMemo(
    () =>
      filterByScope('vendors_sub_vendors', subVendors, (sv) => ({
        siteIdsOrNames: [...(sv.permittedSiteIds ?? sv.siteIds ?? []), ...(sv.permittedSites ?? [])],
        vendorIdOrName: sv.linkedVendorId ?? sv.vendorId ?? sv.parentVendorName,
        subVendorIdOrName: sv.subVendorId ?? sv.id,
      })),
    [filterByScope, subVendors]
  );

  const getCabsForSubVendor = (sv: SubVendorRecord): CabRecord[] => {
    const svId = sv.subVendorId ?? sv.id;
    const svNameLower = sv.subVendorName.trim().toLowerCase();
    return cabs.filter(
      (c) =>
        c.subVendorId === svId ||
        ((c.ownerType === 'OWNED_BY_SUBVENDOR' || c.ownerType === 'Sub-Vendor') &&
          c.ownerName.trim().toLowerCase() === svNameLower)
    );
  };

  const filteredSubVendors = useMemo(() => {
    return scopedSubVendors.filter((sv) => {
      const isActive = sv.active ?? sv.status === 'Active';
      if (statusFilter === 'Active' && !isActive) return false;
      if (statusFilter === 'Inactive' && isActive) return false;

      if (ownershipFilter !== 'All') {
        if (normalizeOwnershipEnum(sv.ownershipType) !== ownershipFilter) return false;
      }

      if (parentVendorFilter === 'INDEPENDENT') {
        if (sv.linkedVendorId || sv.vendorId) return false;
      } else if (parentVendorFilter !== 'All') {
        if (sv.linkedVendorId !== parentVendorFilter && sv.vendorId !== parentVendorFilter) {
          return false;
        }
      }

      if (siteFilter !== 'All') {
        const ids = sv.permittedSiteIds ?? sv.siteIds ?? [];
        const matchedSite = siteById[siteFilter];
        const hasIdMatch = ids.includes(siteFilter);
        const hasNameMatch = matchedSite
          ? sv.permittedSites.some(
              (n) => n.trim().toLowerCase() === matchedSite.siteName.trim().toLowerCase()
            )
          : false;
        if (!hasIdMatch && !hasNameMatch) return false;
      }
      return true;
    });
  }, [scopedSubVendors, statusFilter, ownershipFilter, parentVendorFilter, siteFilter, siteById]);

  const singleCabOwnerCount = useMemo(
    () =>
      scopedSubVendors.filter(
        (sv) => normalizeOwnershipEnum(sv.ownershipType) === 'SINGLE_CAB_OWNER'
      ).length,
    [scopedSubVendors]
  );

  const independentCount = useMemo(
    () => scopedSubVendors.filter((sv) => !sv.linkedVendorId && !sv.vendorId).length,
    [scopedSubVendors]
  );

  const liveDuplicateWarning = useMemo(() => {
    if (!formOpen || !form.subVendorName.trim()) return null;
    const res = validateSubVendorFormInput(
      form,
      subVendors,
      allActiveSiteIds,
      Boolean(editingSubVendor),
      userProfile
    );
    return res.duplicateWarning ?? null;
  }, [formOpen, form, subVendors, allActiveSiteIds, editingSubVendor, userProfile]);

  const openAddModal = () => {
    if (!canCreateSubVendors) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const defaultSiteId = activePermittedSites[0]?.siteId ?? activePermittedSites[0]?.id ?? '';
    setEditingSubVendor(null);
    setForm({
      ...EMPTY_SUB_VENDOR_FORM,
      permittedSiteIds: defaultSiteId ? [defaultSiteId] : [],
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (sv: SubVendorRecord) => {
    if (!canUpdateSubVendors) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const existingSiteIds =
      sv.permittedSiteIds && sv.permittedSiteIds.length > 0
        ? sv.permittedSiteIds
        : sv.siteIds && sv.siteIds.length > 0
          ? sv.siteIds
          : sv.permittedSites
              .map((n) => siteIdLookupByName[n] ?? resolveCanonicalSiteId(n))
              .filter((id): id is string => Boolean(id));

    setEditingSubVendor(sv);
    setForm({
      subVendorId: sv.subVendorId ?? sv.id,
      subVendorName: sv.subVendorName,
      subVendorCode: sv.subVendorCode ?? (sv.subVendorId ?? sv.id).toUpperCase(),
      ownershipType: normalizeOwnershipEnum(sv.ownershipType),
      linkedVendorId: sv.linkedVendorId ?? sv.vendorId ?? '',
      contactPerson: sv.contactPerson ?? sv.contactName ?? '',
      mobileNumber: sv.mobileNumber ?? sv.phone ?? '',
      alternateMobile: sv.alternateMobile ?? '',
      email: sv.email ?? '',
      address: sv.address ?? '',
      city: sv.city ?? '',
      state: sv.state ?? '',
      country: sv.country ?? 'India',
      pincode: sv.pincode ?? '',
      paymentTerms: sv.paymentTerms ?? '',
      permittedSiteIds: existingSiteIds,
      active: sv.active ?? sv.status === 'Active',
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
        message: 'Inactive sites cannot be newly assigned to sub-vendors.',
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

  const handleSaveSubVendor = async () => {
    if (!userProfile || !can('vendors_sub_vendors', editingSubVendor ? 'update' : 'create')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    if (saving) return;

    const validation = validateSubVendorFormInput(
      form,
      subVendors,
      allActiveSiteIds,
      Boolean(editingSubVendor),
      userProfile
    );
    if (!validation.valid || !validation.normalizedCode || !validation.normalizedSiteIds) {
      setFormError(validation.error ?? 'Invalid sub-vendor information.');
      return;
    }

    // Warn / enforce if downgrading a MULTI_CAB_OWNER who already has >1 active cab
    if (editingSubVendor && form.ownershipType === 'SINGLE_CAB_OWNER') {
      const activeCabCount = getCabsForSubVendor(editingSubVendor).filter(
        (c) => c.active ?? c.status === 'Active'
      ).length;
      if (activeCabCount > 1) {
        setFormError(
          `Cannot set to Single Cab Owner while ${activeCabCount} active cabs remain linked. Deactivate extra cabs or keep Multi-Cab Owner.`
        );
        return;
      }
    }

    setFormError(null);
    setSaving(true);
    setSyncStatus('saving');

    try {
      const cleanDraft: SubVendorFormDraft = {
        ...form,
        subVendorCode: validation.normalizedCode,
        permittedSiteIds: validation.normalizedSiteIds,
      };

      if (isFirestoreLive) {
        const saved = await saveSubVendorWithAudit({
          actor: userProfile,
          draft: cleanDraft,
          isEdit: Boolean(editingSubVendor),
          previousSubVendor: editingSubVendor,
          siteNamesById,
          vendorNamesById,
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: editingSubVendor
            ? `Updated sub-vendor ${saved.subVendorCode}`
            : `Registered sub-vendor ${saved.subVendorCode}`,
          message: `${saved.subVendorName} (${formatOwnershipLabel(saved.ownershipType)})`,
        });
      } else {
        const nextId = editingSubVendor
          ? editingSubVendor.subVendorId ?? editingSubVendor.id
          : `sub-${Date.now()}`;
        const mappedNames = validation.normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid);
        const linkedVendorId = cleanDraft.linkedVendorId.trim() || null;
        const nextRecord = normalizeSubVendorRecord(
          nextId,
          {
            ...cleanDraft,
            subVendorId: nextId,
            linkedVendorId,
            vendorId: linkedVendorId,
            siteIds: validation.normalizedSiteIds,
            permittedSites: mappedNames,
            createdBy: editingSubVendor?.createdBy ?? userProfile.uid,
            updatedBy: userProfile.uid,
            createdAt: editingSubVendor?.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          siteNamesById,
          vendorNamesById
        );

        setSubVendors((prev) =>
          editingSubVendor
            ? prev.map((sv) => (sv.id === editingSubVendor.id ? nextRecord : sv))
            : [nextRecord, ...prev]
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-sub-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Sub-Vendor Management',
            action: editingSubVendor ? 'Updated Sub-Vendor Profile' : 'Created Sub-Vendor',
            targetUid: nextId,
            recordRef: `${nextRecord.subVendorName} (${nextRecord.subVendorCode ?? nextId})`,
            siteId: validation.normalizedSiteIds![0],
            site: mappedNames.join(', '),
            beforeValue: editingSubVendor
              ? `name="${editingSubVendor.subVendorName}"; type=${normalizeOwnershipEnum(
                  editingSubVendor.ownershipType
                )}`
              : undefined,
            afterValue: `name="${nextRecord.subVendorName}"; type=${nextRecord.ownershipType}; parent=${
              linkedVendorId ?? 'Independent'
            }`,
            summary: `${editingSubVendor ? 'Updated' : 'Registered'} sub-vendor ${
              nextRecord.subVendorName
            }`,
          },
          ...prev,
        ]);
        onToast({
          type: 'success',
          title: editingSubVendor
            ? 'Sub-Vendor updated (Local preview)'
            : 'Sub-Vendor registered (Local preview)',
        });
      }

      setFormOpen(false);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setFormError(msg);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Unable to save sub-vendor', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const openQuickRegisterCab = (sv: SubVendorRecord) => {
    const svId = sv.subVendorId ?? sv.id;
    const svSites =
      sv.permittedSiteIds && sv.permittedSiteIds.length > 0
        ? sv.permittedSiteIds.filter((id) => allActiveSiteIds.includes(id))
        : activePermittedSites.slice(0, 1).map((s) => s.siteId ?? s.id);

    setQuickCabForm({
      registrationNumber: '',
      vehicleMake: '',
      vehicleModel: '',
      vehicleType: 'Sedan',
      vehicleCategory: '',
      seatingCapacity: '',
      ownershipType: 'SUBVENDOR_OWNED',
      vendorId: '',
      subVendorId: svId,
      vendorAccessAuthorized: false,
      ownerName: sv.subVendorName,
      driverName: sv.contactPerson ?? sv.contactName ?? '',
      driverMobile: sv.mobileNumber ?? sv.phone ?? '',
      insuranceExpiryDate: '',
      permitExpiryDate: '',
      fitnessExpiryDate: '',
      permittedSiteIds: svSites,
      active: true,
      remarks: '',
    });
    setQuickCabError(null);
    setQuickCabOpen(true);
  };

  const handleSaveQuickCab = async () => {
    if (!userProfile || !canCreateOwnCab || saving) return;

    const validation = validateCabFormInput(
      quickCabForm,
      cabs,
      subVendors,
      allActiveSiteIds,
      false,
      userProfile,
      vendors
    );
    if (!validation.valid || !validation.normalizedCode || !validation.normalizedSiteIds) {
      setQuickCabError(validation.error ?? 'Invalid cab details.');
      return;
    }

    setQuickCabError(null);
    setSaving(true);
    setSyncStatus('saving');

    try {
      const cleanDraft: CabFormDraft = {
        ...quickCabForm,
        registrationNumber: validation.normalizedCode,
        cabNumber: validation.normalizedCode,
        permittedSiteIds: validation.normalizedSiteIds,
      };
      if (isFirestoreLive) {
        const created = await saveCabWithAudit({
          actor: userProfile,
          draft: cleanDraft,
          isEdit: false,
          siteNamesById,
          vendorNamesById,
          subVendorNamesById,
          subVendors,
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: `Registered cab ${created.registrationNumber}`,
          message: `Linked to ${created.ownerName}`,
        });
      } else {
        const nextId = `cab-${Date.now()}`;
        const nextCab = normalizeCabRecord(
          nextId,
          {
            ...cleanDraft,
            cabId: nextId,
            ownerId: validation.ownerId,
            vendorId: null,
            siteIds: validation.normalizedSiteIds,
            seatingCapacity: cleanDraft.seatingCapacity ? Number(cleanDraft.seatingCapacity) : null,
            createdBy: userProfile.uid,
            updatedBy: userProfile.uid,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          siteNamesById,
          vendorNamesById,
          subVendorNamesById
        );
        setCabs((prev) => [nextCab, ...prev]);
        onToast({
          type: 'success',
          title: `Registered cab ${nextCab.registrationNumber} (Local preview)`,
        });
      }
      setQuickCabOpen(false);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setQuickCabError(msg);
      setSyncStatus('error');
      onToast({ type: 'error', title: 'Cab registration failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSubVendorStatus = async (sv: SubVendorRecord) => {
    if (!userProfile || !canUpdateSubVendors) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const currentActive = sv.active ?? sv.status === 'Active';
    const nextActive = !currentActive;

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await toggleSubVendorActiveWithAudit(userProfile, sv, nextActive, siteNamesById);
        setSyncStatus('synced');
      } else {
        setSubVendors((prev) =>
          prev.map((item) =>
            item.id === sv.id
              ? {
                  ...item,
                  active: nextActive,
                  status: nextActive ? 'Active' : 'Inactive',
                  updatedAt: new Date().toISOString(),
                }
              : item
          )
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-sub-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Sub-Vendor Management',
            action: nextActive ? 'Activated Sub-Vendor' : 'Deactivated Sub-Vendor',
            targetUid: sv.subVendorId ?? sv.id,
            recordRef: `${sv.subVendorName} (${sv.subVendorCode ?? sv.id})`,
            siteId: sv.permittedSiteIds?.[0] ?? sv.siteIds?.[0] ?? 'all',
            site: sv.permittedSites.join(', ') || 'All Sites',
            beforeValue: `active=${String(currentActive)}`,
            afterValue: `active=${String(nextActive)}`,
            summary: `${nextActive ? 'Activated' : 'Deactivated'} sub-vendor ${sv.subVendorName}`,
          },
          ...prev,
        ]);
      }
      onToast({
        type: nextActive ? 'success' : 'info',
        title: `${sv.subVendorName} ${nextActive ? 'activated' : 'deactivated'}`,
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

  const openDeleteModal = async (sv: SubVendorRecord) => {
    if (!canDeleteSubVendors) return;
    setDeleteTarget(sv);
    setDeleteChecks(null);
    setCheckingDelete(true);
    try {
      const counts = await checkSubVendorLinkedRecords(sv, cabs, subVendorBills);
      setDeleteChecks(counts);
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!userProfile || !deleteTarget || !deleteChecks || !canDeleteSubVendors) return;
    const blockers = getLinkedSubVendorSummary(deleteChecks);
    if (blockers.length > 0) {
      onToast({
        type: 'warning',
        title: 'Deletion blocked',
        message: `Sub-Vendor has linked records (${blockers.join(', ')}). Deactivate instead.`,
      });
      return;
    }

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await safeDeleteSubVendorWithAudit(userProfile, deleteTarget, deleteChecks);
        setSyncStatus('synced');
      } else {
        setSubVendors((prev) => prev.filter((sv) => sv.id !== deleteTarget.id));
      }
      if (
        selectedSubVendorId === deleteTarget.id ||
        selectedSubVendorId === deleteTarget.subVendorId
      ) {
        setSelectedSubVendorId(null);
      }
      onToast({
        type: 'info',
        title: `Deleted unlinked sub-vendor ${deleteTarget.subVendorName}`,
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

  if (!canReadSubVendors) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Access Restricted</h2>
            <p className="text-sm text-slate-600 mt-1">
              Your account role does not include Sub-Vendor Master permissions.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const renderSubVendorProfileView = () => {
    if (!selectedSubVendor) return null;
    const isActive = selectedSubVendor.active ?? selectedSubVendor.status === 'Active';
    const ownershipEnum = normalizeOwnershipEnum(selectedSubVendor.ownershipType);
    const linkedCabs = getCabsForSubVendor(selectedSubVendor);
    const activeLinkedCabCount = linkedCabs.filter(
      (c) => c.active ?? c.status === 'Active'
    ).length;
    const singleCabLimitReached = ownershipEnum === 'SINGLE_CAB_OWNER' && activeLinkedCabCount >= 1;

    const assignedSiteIds =
      selectedSubVendor.permittedSiteIds && selectedSubVendor.permittedSiteIds.length > 0
        ? selectedSubVendor.permittedSiteIds
        : selectedSubVendor.siteIds && selectedSubVendor.siteIds.length > 0
          ? selectedSubVendor.siteIds
          : selectedSubVendor.permittedSites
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

    const svNameLower = selectedSubVendor.subVendorName.trim().toLowerCase();
    const relatedTrips = DEMO_MASTER_TRIPS.filter(
      (t) =>
        t.subVendor.trim().toLowerCase() === svNameLower && (isSuperAdmin || canSite(t.site))
    );
    const relatedBills = subVendorBills.filter(
      (b) =>
        b.subVendorName.trim().toLowerCase() === svNameLower &&
        (isSuperAdmin || canSite(b.siteName))
    );

    const combinedAudit = isFirestoreLive
      ? liveAuditLogs
      : localAuditLogs.filter(
          (l) =>
            l.module === 'Sub-Vendor Management' &&
            (l.targetUid === (selectedSubVendor.subVendorId ?? selectedSubVendor.id) ||
              l.recordRef
                .toUpperCase()
                .includes((selectedSubVendor.subVendorCode ?? selectedSubVendor.id).toUpperCase()))
        );

    const parentVendorLabel = selectedSubVendor.linkedVendorId
      ? vendorNamesById[selectedSubVendor.linkedVendorId] ?? selectedSubVendor.parentVendorName
      : 'Independent (No Parent Vendor)';

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedSubVendorId(null);
              setActiveTab('basic');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Sub-Vendor Management</span>
          </button>
          <div className="flex items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            <StatusText status={selectedSubVendor.status} />
          </div>
        </div>

        {/* Sub-Vendor Header */}
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold text-slate-900">
                  {selectedSubVendor.subVendorName}
                </h1>
                <span className="font-mono text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  {selectedSubVendor.subVendorCode ?? selectedSubVendor.id.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {formatOwnershipLabel(selectedSubVendor.ownershipType)} · Parent Vendor:{' '}
                <strong>{parentVendorLabel}</strong>
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono">
                Sub-Vendor ID: {selectedSubVendor.subVendorId ?? selectedSubVendor.id} ·{' '}
                {selectedSubVendor.country || 'India'} · Updated:{' '}
                {formatTimestampValue(selectedSubVendor.updatedAt)}
              </p>
            </div>

            {(canUpdateSubVendors || canDeleteSubVendors) && (
              <div className="flex flex-wrap items-center gap-2">
                {canUpdateSubVendors && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedSubVendor)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Sub-Vendor</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleSubVendorStatus(selectedSubVendor)}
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
                {canDeleteSubVendors && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => openDeleteModal(selectedSubVendor)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5">
            <div>
              <p className="text-xs text-slate-500">Ownership Model</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">
                {formatOwnershipLabel(selectedSubVendor.ownershipType)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Active / Total Linked Cabs</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {activeLinkedCabCount} / {linkedCabs.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Permitted Operating Sites</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {assignedSiteObjects.length}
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

        {/* 8-Section Tab Panel */}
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
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Sub-Vendor System ID</dt>
                  <dd className="font-mono text-xs text-slate-900 mt-1">
                    {selectedSubVendor.subVendorId ?? selectedSubVendor.id}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Sub-Vendor Code</dt>
                  <dd className="font-mono font-semibold text-slate-900 mt-1">
                    {selectedSubVendor.subVendorCode ?? selectedSubVendor.id.toUpperCase()}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Sub-Vendor Name</dt>
                  <dd className="font-medium text-slate-900 mt-1">
                    {selectedSubVendor.subVendorName}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Ownership Type</dt>
                  <dd className="text-slate-900 mt-1">
                    {formatOwnershipLabel(selectedSubVendor.ownershipType)} (
                    <span className="font-mono text-xs">{ownershipEnum}</span>)
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Parent Vendor Relationship</dt>
                  <dd className="text-slate-900 mt-1">{parentVendorLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Created By / Last Updated</dt>
                  <dd className="font-mono text-xs text-slate-700 mt-1">
                    {selectedSubVendor.createdBy ?? 'system'} ·{' '}
                    {formatTimestampValue(selectedSubVendor.updatedAt)}
                  </dd>
                </div>
              </dl>
            )}

            {activeTab === 'contact' && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Contact Person</dt>
                  <dd className="font-medium text-slate-900 mt-1">
                    {selectedSubVendor.contactPerson || selectedSubVendor.contactName || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Mobile Number</dt>
                  <dd className="text-slate-900 mt-1 tabular-nums flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{selectedSubVendor.mobileNumber || selectedSubVendor.phone || '—'}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Alternate Mobile</dt>
                  <dd className="text-slate-900 mt-1 tabular-nums">
                    {selectedSubVendor.alternateMobile || 'Optional'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Email</dt>
                  <dd className="text-slate-900 mt-1 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span className="break-all">{selectedSubVendor.email || 'Optional'}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">City, State &amp; Pincode</dt>
                  <dd className="text-slate-900 mt-1 tabular-nums">
                    {[
                      selectedSubVendor.city,
                      selectedSubVendor.state,
                      selectedSubVendor.pincode,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'Optional'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Country</dt>
                  <dd className="text-slate-900 mt-1">{selectedSubVendor.country || 'India'}</dd>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <dt className="text-xs text-slate-500">Address</dt>
                  <dd className="text-slate-900 mt-1">
                    {selectedSubVendor.address || 'Not provided (Optional)'}
                  </dd>
                </div>
              </dl>
            )}

            {activeTab === 'sites' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-600">
                    Sites where {selectedSubVendor.subVendorName} is permitted to operate cabs and
                    log trips.
                  </p>
                  {canUpdateSubVendors && (
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedSubVendor)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md whitespace-nowrap"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Update Site Assignments</span>
                    </button>
                  )}
                </div>
                {assignedSiteObjects.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    No operating sites assigned to this sub-vendor.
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
                          <th className="px-4 py-2.5">Status</th>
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
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-700">
                      Registered cabs linked to {selectedSubVendor.subVendorName} from the shared
                      Cab Master ({activeLinkedCabCount} active ·{' '}
                      {linkedCabs.length - activeLinkedCabCount} inactive · {linkedCabs.length}{' '}
                      total).
                    </p>
                    {singleCabLimitReached && (
                      <p className="text-xs text-amber-700 mt-1">
                        Single Cab Owner limit active (1 active cab). Switch to Multi-Cab Owner to
                        register additional active cabs.
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {canCreateOwnCab && !singleCabLimitReached && (
                      <button
                        type="button"
                        onClick={() => openQuickRegisterCab(selectedSubVendor)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Register Cab</span>
                      </button>
                    )}
                    <a
                      href="#/cab-management"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                    >
                      <Car className="w-3.5 h-3.5" />
                      <span>Open Cab Management</span>
                    </a>
                  </div>
                </div>

                {linkedCabs.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                    No cabs registered to {selectedSubVendor.subVendorName} yet. Register a cab
                    above or via Cab Management.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="px-4 py-2.5">Registration Number</th>
                          <th className="px-4 py-2.5">Vehicle / Type</th>
                          <th className="px-4 py-2.5">Driver</th>
                          <th className="px-4 py-2.5">Permitted Sites</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Profile</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {linkedCabs.map((cab) => {
                          const reg = cab.registrationNumber ?? cab.cabNumber;
                          return (
                            <tr key={cab.cabId ?? cab.id}>
                              <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                                {onOpenCabProfile ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCabProfile(cab.cabId ?? cab.id)}
                                    className="hover:text-teal-700 hover:underline text-left"
                                  >
                                    {reg}
                                  </button>
                                ) : (
                                  reg
                                )}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-700">
                                {[cab.vehicleMake, cab.vehicleModel].filter(Boolean).join(' ') || '—'}{' '}
                                · {cab.vehicleType ?? cab.category}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {cab.driverName || '—'}{' '}
                                {cab.driverMobile || cab.driverPhone
                                  ? `· ${cab.driverMobile || cab.driverPhone}`
                                  : ''}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {cab.permittedSites.join(', ')}
                              </td>
                              <td className="px-4 py-3">
                                <StatusText status={cab.status} />
                              </td>
                              <td className="px-4 py-3 text-right">
                                {onOpenCabProfile && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCabProfile(cab.cabId ?? cab.id)}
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
                  Trip logs linked to {selectedSubVendor.subVendorName} across your permitted sites.
                </p>
                {relatedTrips.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                    No trips linked to this sub-vendor in your permitted sites.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="px-4 py-2.5">Trip Ref</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Site</th>
                          <th className="px-4 py-2.5">Cab</th>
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
                            <td className="px-4 py-3 font-mono text-xs text-slate-800">
                              {trp.cabNumber}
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
                      Sub-vendor payout bills and payment terms are restricted to Super Admin,
                      Accounts / Finance Team, linked Vendor, and the Sub-Vendor account itself.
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
                            {selectedSubVendor.paymentTerms ||
                              'Not Configured — Configurable per Sub-Vendor'}
                          </p>
                        </div>
                      </div>
                      {canUpdateSubVendors && (
                        <button
                          type="button"
                          onClick={() => openEditModal(selectedSubVendor)}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Edit Payment Terms
                        </button>
                      )}
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                        Sub-Vendor Settlement &amp; Payout Bills ({relatedBills.length})
                      </h3>
                      {relatedBills.length === 0 ? (
                        <div className="p-5 text-xs text-slate-500 border border-dashed border-slate-200 rounded-md flex items-center gap-2">
                          <FileText className="w-4 h-4 text-slate-400" />
                          <span>No sub-vendor bills generated in permitted sites yet.</span>
                        </div>
                      ) : (
                        <div className="overflow-x-auto border border-slate-200 rounded-md">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                                <th className="px-4 py-2.5">Bill No.</th>
                                <th className="px-4 py-2.5">Site</th>
                                <th className="px-4 py-2.5">Period</th>
                                <th className="px-4 py-2.5 text-right">Cabs / Trips</th>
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
                                  <td className="px-4 py-3 text-xs text-slate-600">{b.siteName}</td>
                                  <td className="px-4 py-3 text-xs text-slate-600">
                                    {b.billingPeriod}
                                  </td>
                                  <td className="px-4 py-3 text-right tabular-nums text-xs text-slate-700">
                                    {b.cabCount} / {b.tripCount}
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
                    <p className="text-xs text-slate-500">Current Sub-Vendor Account Status</p>
                    <div className="mt-1">
                      <StatusText status={selectedSubVendor.status} />
                    </div>
                    <p className="text-xs text-slate-600 mt-1.5">
                      Deactivating keeps historical cab, trip, and payout ledgers intact.
                    </p>
                  </div>
                  {canUpdateSubVendors && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleSubVendorStatus(selectedSubVendor)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border whitespace-nowrap ${
                        isActive
                          ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                          : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isActive ? 'Deactivate Sub-Vendor' : 'Activate Sub-Vendor'}</span>
                    </button>
                  )}
                </div>

                {canDeleteSubVendors && (
                  <div className="p-4 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">Safe Deletion Guard</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Sub-vendors linked to registered cabs, trips, or payout bills cannot be
                        deleted permanently.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => openDeleteModal(selectedSubVendor)}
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
                    Immutable audit history is restricted to Super Admin and Accounts / Finance
                    Team accounts.
                  </p>
                ) : auditError ? (
                  <p className="text-xs text-red-700">{auditError}</p>
                ) : combinedAudit.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No activity entries recorded for{' '}
                    {selectedSubVendor.subVendorCode ?? selectedSubVendor.subVendorName} yet.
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

  const columns: ColumnDef<SubVendorRecord>[] = [
    {
      key: 'subVendorName',
      header: 'Sub-Vendor & Ownership',
      sortable: true,
      sortValue: (r) => r.subVendorName,
      render: (r) => (
        <button
          type="button"
          onClick={() => {
            setSelectedSubVendorId(r.subVendorId ?? r.id);
            setActiveTab('basic');
          }}
          className="text-left group"
        >
          <p className="font-medium text-slate-900 group-hover:text-teal-700 transition-colors">
            {r.subVendorName}
          </p>
          <p className="text-xs text-slate-500">
            <span className="font-mono">{r.subVendorCode ?? r.id.toUpperCase()}</span> ·{' '}
            {formatOwnershipLabel(r.ownershipType)}
          </p>
        </button>
      ),
    },
    {
      key: 'parentVendor',
      header: 'Parent Vendor',
      render: (r) => (
        <span className="text-xs text-slate-700">
          {r.linkedVendorId
            ? vendorNamesById[r.linkedVendorId] ?? r.parentVendorName
            : 'Independent'}
        </span>
      ),
    },
    {
      key: 'contact',
      header: 'Contact Details',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{r.contactPerson || r.contactName}</p>
          <p className="text-slate-500 tabular-nums">
            {r.mobileNumber || r.phone}
            {r.email ? ` · ${r.email}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'registeredCabs',
      header: 'Linked Cabs',
      render: (r) => {
        const linked = getCabsForSubVendor(r);
        const activeCount = linked.filter((c) => c.active ?? c.status === 'Active').length;
        const numbers = linked.map((c) => c.cabNumber);
        return (
          <div className="text-xs">
            <p className="font-medium text-slate-800 tabular-nums">
              {activeCount} Active / {linked.length} Cabs
            </p>
            <p className="font-mono text-[11px] text-slate-500 truncate max-w-[200px]">
              {numbers.join(', ') || 'No cabs linked yet'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'permittedSites',
      header: 'Assigned Sites',
      render: (r) => {
        const names =
          r.permittedSiteIds && r.permittedSiteIds.length > 0
            ? r.permittedSiteIds.map((sid) => siteNamesById[sid] ?? sid)
            : r.permittedSites;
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
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusText status={r.status} />,
    },
  ];

  return (
    <div>
      {selectedSubVendor ? (
        renderSubVendorProfileView()
      ) : (
        <>
          <PageHeader
            title="Sub-Vendor Management"
            description="Manage single-cab and multi-cab sub-vendors, optional parent vendor links, active site authorizations, and linked cabs."
            demoNotice={
              isSuperAdmin
                ? 'Super Admin view: Real-time Firestore sub-vendor synchronization active across all operating sites.'
                : `Scoped view (${role}): Showing sub-vendors strictly within your assigned site and ownership boundaries.`
            }
            actions={
              <div className="flex flex-wrap items-center gap-3">
                <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
                {canCreateSubVendors && (
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Register Sub-Vendor</span>
                  </button>
                )}
              </div>
            }
          />

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Permitted Sub-Vendors</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {syncError ? '—' : scopedSubVendors.length}
                </p>
              </div>
              <UsersRound className="w-5 h-5 text-teal-600" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Single Cab vs Multi-Cab</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {syncError
                    ? '—'
                    : `${singleCabOwnerCount} Single · ${
                        scopedSubVendors.length - singleCabOwnerCount
                      } Multi`}
                </p>
              </div>
              <Car className="w-5 h-5 text-slate-500" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Independent Sub-Vendors</p>
                <p className="text-xl font-semibold text-emerald-700 tabular-nums mt-0.5">
                  {syncError ? '—' : independentCount}
                </p>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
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
                      Unable to Load Sub-Vendor Master Records (Firestore Access Error)
                    </h2>
                    <p className="text-xs text-red-800 mt-1">{syncError}</p>
                    <p className="text-xs text-slate-600 mt-2">
                      Counts are hidden while access is denied so an empty table is not mistaken
                      for zero sub-vendors.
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
                  <dd className="font-mono text-slate-900 mt-0.5">{SUB_VENDORS_COLLECTION}</dd>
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
              data={filteredSubVendors}
              columns={columns}
              isLoading={loading}
              defaultPageSize={10}
              emptyTitle={
                isFirestoreLive && subVendors.length === 0 && isSuperAdmin
                  ? 'No sub-vendor master records in Firestore yet'
                  : 'No matching sub-vendors found'
              }
              emptyDescription={
                isFirestoreLive && subVendors.length === 0 && isSuperAdmin
                  ? 'Register a single-cab or multi-cab sub-vendor or initialize starter fleet master records.'
                  : 'Adjust your search, ownership, vendor, or site filters.'
              }
              emptyAction={
                isFirestoreLive && subVendors.length === 0 && isSuperAdmin ? (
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
                      <span>Register Sub-Vendor</span>
                    </button>
                  </div>
                ) : undefined
              }
              searchPlaceholder="Search sub-vendor name, code, cab number, contact, or mobile..."
              searchFilter={(row, q) =>
                row.subVendorName.toLowerCase().includes(q) ||
                (row.subVendorCode ?? '').toLowerCase().includes(q) ||
                (row.contactPerson ?? row.contactName).toLowerCase().includes(q) ||
                (row.mobileNumber ?? row.phone).toLowerCase().includes(q) ||
                getCabsForSubVendor(row).some((c) => c.cabNumber.toLowerCase().includes(q))
              }
              filterControls={
                <>
                  <select
                    aria-label="Filter by ownership type"
                    value={ownershipFilter}
                    onChange={(e) =>
                      setOwnershipFilter(
                        e.target.value as 'All' | 'SINGLE_CAB_OWNER' | 'MULTI_CAB_OWNER'
                      )
                    }
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="All">All Ownership Types</option>
                    <option value="SINGLE_CAB_OWNER">Single Cab Owner</option>
                    <option value="MULTI_CAB_OWNER">Multi-Cab Owner</option>
                  </select>
                  {role !== 'Sub-Vendor' && (
                    <select
                      aria-label="Filter by parent vendor"
                      value={parentVendorFilter}
                      onChange={(e) => setParentVendorFilter(e.target.value)}
                      className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                    >
                      <option value="All">All Parent Vendors</option>
                      <option value="INDEPENDENT">Independent (No Parent)</option>
                      {vendors.map((v) => {
                        const vid = v.vendorId ?? v.id;
                        return (
                          <option key={vid} value={vid}>
                            {v.vendorName}
                          </option>
                        );
                      })}
                    </select>
                  )}
                  <select
                    aria-label="Filter sub-vendors by permitted site"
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
                    aria-label="Filter sub-vendors by status"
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
                setSelectedSubVendorId(r.subVendorId ?? r.id);
                setActiveTab('basic');
              }}
              onEdit={canUpdateSubVendors ? openEditModal : undefined}
              extraRowActions={
                canUpdateSubVendors
                  ? (r) => {
                      const isActive = r.active ?? r.status === 'Active';
                      return (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleToggleSubVendorStatus(r)}
                          title={isActive ? 'Deactivate sub-vendor' : 'Activate sub-vendor'}
                          aria-label={
                            isActive
                              ? `Deactivate ${r.subVendorName}`
                              : `Activate ${r.subVendorName}`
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
              onDelete={canDeleteSubVendors ? openDeleteModal : undefined}
            />
          )}
        </>
      )}

      {/* Register / Edit Sub-Vendor Modal */}
      <Modal
        open={formOpen}
        maxWidthClass="max-w-3xl"
        title={
          editingSubVendor
            ? `Edit Sub-Vendor — ${editingSubVendor.subVendorCode ?? editingSubVendor.subVendorName}`
            : 'Register Sub-Vendor Account'
        }
        subtitle={
          editingSubVendor
            ? `Preserving Sub-Vendor ID: ${editingSubVendor.subVendorId ?? editingSubVendor.id}`
            : 'Supports both single-cab owners and multi-cab fleet managers, linked to a vendor or operating independently.'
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

          {/* Section 1: Identity & Ownership */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              1. Sub-Vendor Identity, Ownership &amp; Parent Vendor
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sub-Vendor Name *
                </label>
                <input
                  type="text"
                  value={form.subVendorName}
                  onChange={(e) => setForm({ ...form, subVendorName: e.target.value })}
                  placeholder="e.g. Ramesh Transport Associates"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sub-Vendor Code *
                </label>
                <input
                  type="text"
                  value={form.subVendorCode}
                  onChange={(e) =>
                    setForm({ ...form, subVendorCode: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g. SV-RAM01"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ownership Type *
                </label>
                <select
                  aria-label="Ownership Type"
                  value={form.ownershipType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      ownershipType: e.target.value as 'SINGLE_CAB_OWNER' | 'MULTI_CAB_OWNER',
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="SINGLE_CAB_OWNER">Single Cab Owner (Max 1 Active Cab)</option>
                  <option value="MULTI_CAB_OWNER">Multi-Cab Owner (Multiple Cabs Allowed)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Linked Parent Vendor (Optional)
                </label>
                <select
                  aria-label="Linked Parent Vendor"
                  value={form.linkedVendorId}
                  onChange={(e) => setForm({ ...form, linkedVendorId: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="">Independent (No Parent Vendor)</option>
                  {activeVendors.map((v) => {
                    const vid = v.vendorId ?? v.id;
                    return (
                      <option key={vid} value={vid}>
                        {v.vendorName} ({v.vendorCode})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Active Sub-Vendor Account</span>
                </label>
              </div>
            </div>
          </div>

          {/* Section 2: Contact & Address */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              2. Contact &amp; Address Details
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
                  Address (Optional)
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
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

          {/* Section 3: Permitted Operating Sites */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  3. Permitted Operating Sites (Active Sites Only) *
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select one or multiple active sites where this sub-vendor may operate cabs.
                </p>
              </div>
              <span className="text-xs text-slate-600 tabular-nums">
                {form.permittedSiteIds.length} site(s) selected
              </span>
            </div>
            {activePermittedSites.length === 0 ? (
              <p className="text-xs text-amber-700 p-3 bg-amber-50 border border-amber-200 rounded-md">
                No active permitted sites found. Activate a site in Site Management before
                assigning sites.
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

          {/* Section 4: Configurable Payment Terms (No default assumed) */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              4. Payment Configuration (Configurable — No Default Assumed)
            </h3>
            <input
              type="text"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
              placeholder="Optional configurable terms (leave blank until agreed with sub-vendor)"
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
              onClick={handleSaveSubVendor}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md transition-colors"
            >
              {saving
                ? 'Saving...'
                : editingSubVendor
                  ? 'Save Sub-Vendor Updates'
                  : 'Register Sub-Vendor'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Quick Register Cab Modal (Reuses shared Cabs model, never duplicates cab records) */}
      <Modal
        open={quickCabOpen}
        maxWidthClass="max-w-2xl"
        title={`Register Cab — ${quickCabForm.ownerName}`}
        subtitle="Writes directly to the shared Cab Master record linked to this sub-vendor."
        onClose={() => setQuickCabOpen(false)}
      >
        <div className="space-y-4">
          {quickCabError && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{quickCabError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Registration Number *
              </label>
              <input
                type="text"
                value={quickCabForm.registrationNumber}
                onChange={(e) =>
                  setQuickCabForm({
                    ...quickCabForm,
                    registrationNumber: e.target.value.toUpperCase(),
                  })
                }
                placeholder="e.g. KA-01-XY-9876"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Make</label>
              <input
                type="text"
                value={quickCabForm.vehicleMake}
                onChange={(e) => setQuickCabForm({ ...quickCabForm, vehicleMake: e.target.value })}
                placeholder="e.g. Maruti Suzuki"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Vehicle Model
              </label>
              <input
                type="text"
                value={quickCabForm.vehicleModel}
                onChange={(e) => setQuickCabForm({ ...quickCabForm, vehicleModel: e.target.value })}
                placeholder="e.g. Dzire Tour S"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Vehicle Type *
              </label>
              <input
                type="text"
                list="sv-quick-cab-types"
                value={quickCabForm.vehicleType}
                onChange={(e) => setQuickCabForm({ ...quickCabForm, vehicleType: e.target.value })}
                placeholder="e.g. Sedan, SUV"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
              <datalist id="sv-quick-cab-types">
                {DEFAULT_VEHICLE_TYPES.map((vt) => (
                  <option key={vt} value={vt} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Seating Capacity
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={quickCabForm.seatingCapacity}
                onChange={(e) =>
                  setQuickCabForm({ ...quickCabForm, seatingCapacity: e.target.value })
                }
                placeholder="Optional (e.g. 4)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Driver Name</label>
              <input
                type="text"
                value={quickCabForm.driverName}
                onChange={(e) => setQuickCabForm({ ...quickCabForm, driverName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Driver Mobile
              </label>
              <input
                type="text"
                value={quickCabForm.driverMobile}
                onChange={(e) => setQuickCabForm({ ...quickCabForm, driverMobile: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Insurance Expiry
              </label>
              <input
                type="date"
                value={quickCabForm.insuranceExpiryDate}
                onChange={(e) =>
                  setQuickCabForm({ ...quickCabForm, insuranceExpiryDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Permit Expiry
              </label>
              <input
                type="date"
                value={quickCabForm.permitExpiryDate}
                onChange={(e) =>
                  setQuickCabForm({ ...quickCabForm, permitExpiryDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fitness Expiry
              </label>
              <input
                type="date"
                value={quickCabForm.fitnessExpiryDate}
                onChange={(e) =>
                  setQuickCabForm({ ...quickCabForm, fitnessExpiryDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">Permitted Operating Sites *</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activePermittedSites.map((s) => {
                const sid = s.siteId ?? s.id;
                const checked = quickCabForm.permittedSiteIds.includes(sid);
                return (
                  <label
                    key={sid}
                    className={`flex items-center gap-2 text-xs p-2 border rounded-md cursor-pointer ${
                      checked
                        ? 'border-teal-400 bg-teal-50/60 text-slate-900'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setQuickCabForm((prev) => ({
                          ...prev,
                          permittedSiteIds: checked
                            ? prev.permittedSiteIds.filter((id) => id !== sid)
                            : [...prev.permittedSiteIds, sid],
                        }))
                      }
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                    />
                    <span className="truncate">{s.siteName}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              disabled={saving}
              onClick={() => setQuickCabOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveQuickCab}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md"
            >
              {saving ? 'Saving...' : 'Register Cab'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Safe Delete Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Delete Sub-Vendor — ${deleteTarget.subVendorName}`
            : 'Delete Sub-Vendor'
        }
        subtitle="Sub-vendors with registered cabs, trips, or payout bills cannot be permanently deleted."
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="space-y-4">
            {checkingDelete ? (
              <p className="text-xs text-slate-600">
                Checking linked cabs, trips, and sub-vendor bills...
              </p>
            ) : deleteChecks && getLinkedSubVendorSummary(deleteChecks).length > 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Deletion Blocked — Linked Fleet or Historical Records</span>
                </p>
                <p>
                  <strong>{deleteTarget.subVendorName}</strong> has{' '}
                  {getLinkedSubVendorSummary(deleteChecks).join(', ')}. Permanent deletion is
                  blocked to protect historical trips and settlement ledgers.
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-700">
                No linked cabs, trips, or bills detected for{' '}
                <strong>{deleteTarget.subVendorName}</strong>. Confirm permanent deletion?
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
              {deleteChecks && getLinkedSubVendorSummary(deleteChecks).length > 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    if (target.active ?? target.status === 'Active') {
                      await handleToggleSubVendorStatus(target);
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-md"
                >
                  Deactivate Sub-Vendor Instead
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingDelete || saving}
                  onClick={handleConfirmSafeDelete}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-md"
                >
                  {saving ? 'Deleting...' : 'Delete Sub-Vendor'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
