import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Car,
  CheckCircle2,
  Clock,
  Database,
  FileCheck2,
  History,
  Info,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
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
import {
  DEMO_AUDIT_LOGS,
  DEMO_CABS,
  DEMO_MASTER_TRIPS,
  DEMO_SITES,
  DEMO_SUB_VENDORS,
  DEMO_VENDORS,
} from '../data/demoData';
import {
  CABS_COLLECTION,
  CabFormDraft,
  CabLinkedCounts,
  DEFAULT_VEHICLE_CATEGORIES,
  DEFAULT_VEHICLE_TYPES,
  SyncStatus,
  checkCabLinkedRecords,
  evaluateCabDocumentExpiry,
  firebaseConfigStatus,
  firestoreServiceStatus,
  formatCabOwnerTypeLabel,
  formatOwnershipLabel,
  formatTimestampValue,
  getFriendlyFirestoreError,
  getLinkedCabSummary,
  normalizeCabOwnershipType,
  normalizeCabRecord,
  normalizeSubVendorRecord,
  normalizeVendorRecord,
  requireFirestore,
  safeDeleteCabWithAudit,
  saveCabWithAudit,
  seedDefaultFleetMastersToFirestore,
  subscribeEntityAuditLogs,
  subscribePermittedCabs,
  subscribePermittedSites,
  subscribePermittedSubVendors,
  subscribePermittedVendors,
  toggleCabActiveWithAudit,
  validateCabFormInput,
} from '../firebase';
import { resolveCanonicalSiteId } from '../security/permissions';
import { usePermissions } from '../security/usePermissions';
import {
  AuditLogRecord,
  CabOwnershipType,
  CabRecord,
  MasterTripRecord,
  SiteRecord,
  SubVendorRecord,
  ToastMessage,
  VendorRecord,
} from '../types/models';

interface CabManagementPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
  initialCabId?: string | null;
  onClearInitialCab?: () => void;
}

type CabProfileTab = 'overview' | 'sites' | 'documents' | 'trips' | 'activity';

const PROFILE_TABS: { id: CabProfileTab; label: string }[] = [
  { id: 'overview', label: 'Overview & Ownership' },
  { id: 'sites', label: 'Permitted Sites' },
  { id: 'documents', label: 'Documents & Compliance' },
  { id: 'trips', label: 'Related Trips' },
  { id: 'activity', label: 'Activity History' },
];

const EMPTY_CAB_FORM: CabFormDraft = {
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

export function CabManagementPage({
  onToast,
  initialCabId,
  onClearInitialCab,
}: CabManagementPageProps) {
  const { firebaseUser, userProfile } = useAuth();
  const { can, canSite, role, isSuperAdmin, filterByScope } = usePermissions();

  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';
  const isSubVendorUser = role === 'Sub-Vendor';
  const isAdminRole = isSuperAdmin || role === 'Operations Admin';
  const canReadCabs = can('cabs', 'read');
  const canCreateCabs = can('cabs', 'create');
  const canUpdateCabs = can('cabs', 'update');
  const canDeleteCabs = can('cabs', 'delete');
  const canReadAuditLogs = can('audit_logs', 'read');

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

  const [loading, setLoading] = useState<boolean>(isFirestoreLive && canReadCabs);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState<number>(0);
  const [saving, setSaving] = useState<boolean>(false);

  const [ownershipFilter, setOwnershipFilter] = useState<'All' | CabOwnershipType>('All');
  const [vendorFilter, setVendorFilter] = useState<string>('All');
  const [subVendorFilter, setSubVendorFilter] = useState<string>('All');
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState<string>('All');
  const [expiryFilter, setExpiryFilter] = useState<'All' | 'Expired' | 'ExpiringSoon' | 'Valid'>('All');
  const [siteFilter, setSiteFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');

  const [selectedCabId, setSelectedCabId] = useState<string | null>(null);
  const [profileTab, setProfileTab] = useState<CabProfileTab>('overview');
  const [liveCabTrips, setLiveCabTrips] = useState<MasterTripRecord[]>([]);
  const [loadingTrips, setLoadingTrips] = useState<boolean>(false);
  const [liveAuditLogs, setLiveAuditLogs] = useState<AuditLogRecord[]>([]);
  const [localAuditLogs, setLocalAuditLogs] = useState<AuditLogRecord[]>(DEMO_AUDIT_LOGS);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingCab, setEditingCab] = useState<CabRecord | null>(null);
  const [form, setForm] = useState<CabFormDraft>(EMPTY_CAB_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<CabRecord | null>(null);
  const [deleteChecks, setDeleteChecks] = useState<CabLinkedCounts | null>(null);
  const [checkingDelete, setCheckingDelete] = useState<boolean>(false);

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

  const activeSubVendors = useMemo(
    () => subVendors.filter((sv) => sv.active ?? sv.status === 'Active'),
    [subVendors]
  );

  const userProfileScopeKey = `${userProfile?.uid ?? ''}|${userProfile?.role ?? ''}|${String(
    userProfile?.active ?? false
  )}|${(userProfile?.siteIds ?? []).join(',')}|${userProfile?.vendorId ?? ''}|${
    userProfile?.subVendorId ?? ''
  }`;

  // 1. Live sites listener
  useEffect(() => {
    if (!isFirestoreLive || !canReadCabs || !userProfile) return;
    const unsub = subscribePermittedSites(
      userProfile,
      (liveSites) => setSites(liveSites),
      () => setSites((prev) => (prev.length > 0 ? prev : normalizeSiteFallback()))
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadCabs, userProfileScopeKey, syncNonce]);

  // 2. Live cabs, vendors, sub-vendors listeners
  useEffect(() => {
    if (!canReadCabs) {
      setCabs([]);
      setVendors([]);
      setSubVendors([]);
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

    const unsubCabs = subscribePermittedCabs(
      userProfile,
      siteNamesByIdRef.current,
      vendorNamesByIdRef.current,
      subVendorNamesByIdRef.current,
      (items, meta) => {
        setCabs(items);
        setLoading(false);
        setSyncError(null);
        setSyncStatus(
          meta.hasPendingWrites ? 'saving' : meta.fromCache ? 'offline' : 'synced'
        );
      },
      (errMessage) => {
        setCabs([]);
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

    const unsubSubVendors = subscribePermittedSubVendors(
      userProfile,
      siteNamesByIdRef.current,
      vendorNamesByIdRef.current,
      (items) => setSubVendors(items),
      () => {}
    );

    return () => {
      unsubCabs();
      unsubVendors();
      unsubSubVendors();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadCabs, firebaseUser?.uid, userProfileScopeKey, role, syncNonce]);

  const scopedCabs = useMemo(
    () =>
      filterByScope('cabs', cabs, (c) => {
        const sub = subVendors.find(
          (sv) =>
            (c.subVendorId && (sv.subVendorId === c.subVendorId || sv.id === c.subVendorId)) ||
            sv.subVendorName.trim().toLowerCase() === c.ownerName.trim().toLowerCase()
        );
        const ownerNorm = normalizeCabOwnershipType(c.ownershipType ?? c.ownerType);
        return {
          siteIdsOrNames: [...(c.permittedSiteIds ?? c.siteIds ?? []), ...(c.permittedSites ?? [])],
          vendorIdOrName:
            c.vendorId ??
            sub?.linkedVendorId ??
            sub?.vendorId ??
            sub?.parentVendorName ??
            (ownerNorm === 'VENDOR_OWNED' ? c.ownerName : null),
          subVendorIdOrName:
            c.subVendorId ??
            sub?.subVendorId ??
            sub?.id ??
            (ownerNorm === 'SUBVENDOR_OWNED' ? c.ownerName : null),
          ownershipType: ownerNorm,
          ownerType: ownerNorm,
          vendorAccessAuthorized: c.vendorAccessAuthorized === true,
          ownerName: c.ownerName,
        };
      }),
    [filterByScope, cabs, subVendors]
  );

  // Open deep-linked cab profile requested from Vendor or Sub-Vendor Management
  useEffect(() => {
    if (!initialCabId || scopedCabs.length === 0) return;
    const normTarget = initialCabId.trim().toUpperCase();
    const matched = scopedCabs.find(
      (c) =>
        c.id === initialCabId ||
        c.cabId === initialCabId ||
        (c.registrationNumber ?? c.cabNumber).trim().toUpperCase() === normTarget
    );
    if (matched) {
      setSelectedCabId(matched.cabId ?? matched.id);
      setProfileTab('overview');
      onClearInitialCab?.();
    }
  }, [initialCabId, scopedCabs, onClearInitialCab]);

  const selectedCab = useMemo(
    () =>
      scopedCabs.find(
        (c) => (c.cabId ?? c.id) === selectedCabId || c.id === selectedCabId
      ) ?? null,
    [scopedCabs, selectedCabId]
  );

  // 3. Load live trips & audit logs when viewing a Cab Profile
  useEffect(() => {
    if (!selectedCab || !isFirestoreLive || !userProfile) {
      setLiveCabTrips([]);
      setLoadingTrips(false);
      return;
    }
    let cancelled = false;
    const loadTrips = async () => {
      setLoadingTrips(true);
      try {
        const db = requireFirestore();
        const cabId = selectedCab.cabId ?? selectedCab.id;
        const siteIds = actorPermittedSiteIds.slice(0, 30);
        const q =
          isSuperAdmin
            ? query(collection(db, 'master_trips'), where('cabId', '==', cabId), limit(50))
            : role === 'Vendor' && userProfile.vendorId && siteIds.length > 0
              ? query(
                  collection(db, 'master_trips'),
                  where('cabId', '==', cabId),
                  where('vendorId', '==', userProfile.vendorId),
                  where('siteId', 'in', siteIds),
                  limit(50)
                )
              : role === 'Sub-Vendor' && userProfile.subVendorId && siteIds.length > 0
                ? query(
                    collection(db, 'master_trips'),
                    where('cabId', '==', cabId),
                    where('subVendorId', '==', userProfile.subVendorId),
                    where('siteId', 'in', siteIds),
                    limit(50)
                  )
                : siteIds.length > 0
                  ? query(
                      collection(db, 'master_trips'),
                      where('cabId', '==', cabId),
                      where('siteId', 'in', siteIds),
                      limit(50)
                    )
                  : null;
        if (!q) {
          if (!cancelled) setLiveCabTrips([]);
          return;
        }
        const snap = await getDocs(q);
        if (cancelled) return;
        const parsed: MasterTripRecord[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const siteIdRaw = typeof raw.siteId === 'string' ? raw.siteId : '';
          return {
            id: d.id,
            tripRef: typeof raw.tripRef === 'string' ? raw.tripRef : d.id.toUpperCase(),
            date: typeof raw.tripDate === 'string' ? raw.tripDate : typeof raw.date === 'string' ? raw.date : '',
            site: siteNamesByIdRef.current[siteIdRaw] ?? (typeof raw.siteName === 'string' ? raw.siteName : siteIdRaw),
            cabNumber:
              typeof raw.cabNumber === 'string'
                ? raw.cabNumber
                : selectedCab.registrationNumber ?? selectedCab.cabNumber,
            driver: typeof raw.driverName === 'string' ? raw.driverName : selectedCab.driverName || '—',
            client: typeof raw.clientName === 'string' ? raw.clientName : String(raw.clientId ?? '—'),
            vendor: typeof raw.vendorName === 'string' ? raw.vendorName : String(raw.vendorId ?? '—'),
            subVendor:
              typeof raw.subVendorName === 'string' ? raw.subVendorName : String(raw.subVendorId ?? '—'),
            pickupLocation: typeof raw.pickupLocation === 'string' ? raw.pickupLocation : '—',
            dropLocation: typeof raw.dropLocation === 'string' ? raw.dropLocation : '—',
            startingKm: typeof raw.startingKm === 'number' ? raw.startingKm : null,
            closingKm: typeof raw.closingKm === 'number' ? raw.closingKm : null,
            totalKm: typeof raw.kmValue === 'number' ? raw.kmValue : null,
            status: (typeof raw.status === 'string' ? raw.status : 'Verified') as MasterTripRecord['status'],
          };
        });
        setLiveCabTrips(parsed);
      } catch {
        if (!cancelled) setLiveCabTrips([]);
      } finally {
        if (!cancelled) setLoadingTrips(false);
      }
    };
    void loadTrips();
    return () => {
      cancelled = true;
    };
  }, [selectedCab, isFirestoreLive, userProfile, isSuperAdmin, role, actorPermittedSiteIds]);

  useEffect(() => {
    if (!selectedCab || !isFirestoreLive || !canReadAuditLogs) {
      setLiveAuditLogs([]);
      setAuditError(null);
      return;
    }
    const unsub = subscribeEntityAuditLogs(
      selectedCab.cabId ?? selectedCab.id,
      selectedCab.registrationNumber ?? selectedCab.cabNumber,
      selectedCab.ownerName,
      'Cab Management',
      userProfile,
      (logs) => {
        setLiveAuditLogs(logs);
        setAuditError(null);
      },
      (err) => setAuditError(err)
    );
    return () => unsub();
  }, [selectedCab, isFirestoreLive, canReadAuditLogs, userProfile]);

  const availableVehicleTypes = useMemo(() => {
    const set = new Set<string>(DEFAULT_VEHICLE_TYPES);
    for (const c of scopedCabs) {
      const vt = (c.vehicleType ?? c.category ?? '').trim();
      if (vt) set.add(vt);
    }
    return Array.from(set);
  }, [scopedCabs]);

  const availableVehicleCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_VEHICLE_CATEGORIES);
    for (const c of scopedCabs) {
      const vc = (c.vehicleCategory ?? '').trim();
      if (vc) set.add(vc);
    }
    return Array.from(set);
  }, [scopedCabs]);

  const filteredCabs = useMemo(() => {
    return scopedCabs.filter((c) => {
      const isActive = c.active ?? c.status === 'Active';
      if (statusFilter === 'Active' && !isActive) return false;
      if (statusFilter === 'Inactive' && isActive) return false;

      const ownership = normalizeCabOwnershipType(c.ownershipType ?? c.ownerType);
      if (ownershipFilter !== 'All' && ownership !== ownershipFilter) return false;

      if (vendorFilter !== 'All' && c.vendorId !== vendorFilter) return false;
      if (subVendorFilter !== 'All' && c.subVendorId !== subVendorFilter) return false;

      const vType = (c.vehicleType ?? c.category ?? '').trim();
      if (vehicleTypeFilter !== 'All' && vType !== vehicleTypeFilter) return false;

      if (expiryFilter !== 'All') {
        const exp = evaluateCabDocumentExpiry(c);
        if (expiryFilter === 'Expired' && !exp.hasExpired) return false;
        if (expiryFilter === 'ExpiringSoon' && !exp.hasExpiringSoon) return false;
        if (expiryFilter === 'Valid' && (exp.hasExpired || exp.hasExpiringSoon)) return false;
      }

      if (siteFilter !== 'All') {
        const ids = c.permittedSiteIds ?? c.siteIds ?? [];
        const matchedSite = siteById[siteFilter];
        const hasIdMatch = ids.includes(siteFilter);
        const hasNameMatch = matchedSite
          ? c.permittedSites.some(
              (n) => n.trim().toLowerCase() === matchedSite.siteName.trim().toLowerCase()
            )
          : false;
        if (!hasIdMatch && !hasNameMatch) return false;
      }
      return true;
    });
  }, [
    scopedCabs,
    statusFilter,
    ownershipFilter,
    vendorFilter,
    subVendorFilter,
    vehicleTypeFilter,
    expiryFilter,
    siteFilter,
    siteById,
  ]);

  const activeCabCount = useMemo(
    () => scopedCabs.filter((c) => c.active ?? c.status === 'Active').length,
    [scopedCabs]
  );

  const documentAlertStats = useMemo(() => {
    let expired = 0;
    let expiringSoon = 0;
    for (const c of scopedCabs) {
      const ev = evaluateCabDocumentExpiry(c);
      if (ev.hasExpired) expired += 1;
      else if (ev.hasExpiringSoon) expiringSoon += 1;
    }
    return { expired, expiringSoon, total: expired + expiringSoon };
  }, [scopedCabs]);

  const ownershipBreakdown = useMemo(() => {
    let company = 0;
    let vendor = 0;
    let subVendor = 0;
    for (const c of scopedCabs) {
      const kind = normalizeCabOwnershipType(c.ownershipType ?? c.ownerType);
      if (kind === 'COMPANY_OWNED') company += 1;
      else if (kind === 'VENDOR_OWNED') vendor += 1;
      else subVendor += 1;
    }
    return { company, vendor, subVendor };
  }, [scopedCabs]);

  const ownSubVendorRecord = useMemo(() => {
    if (!isSubVendorUser || !userProfile?.subVendorId) return null;
    return (
      subVendors.find(
        (sv) =>
          sv.subVendorId === userProfile.subVendorId || sv.id === userProfile.subVendorId
      ) ?? null
    );
  }, [isSubVendorUser, userProfile, subVendors]);

  const selectedFormSubVendor = useMemo(
    () =>
      subVendors.find(
        (sv) => sv.id === form.subVendorId || sv.subVendorId === form.subVendorId
      ) ?? null,
    [subVendors, form.subVendorId]
  );

  const selectedFormVendor = useMemo(
    () =>
      vendors.find((v) => v.id === form.vendorId || v.vendorId === form.vendorId) ?? null,
    [vendors, form.vendorId]
  );

  const liveFormExpiryWarnings = useMemo(() => {
    if (!modalOpen) return [];
    const ev = evaluateCabDocumentExpiry({
      insuranceExpiryDate: form.insuranceExpiryDate,
      permitExpiryDate: form.permitExpiryDate,
      fitnessExpiryDate: form.fitnessExpiryDate,
    });
    return [...ev.expiredLabels.map((l) => `${l} has expired`), ...ev.expiringSoonLabels.map((l) => `${l} expiring soon`)];
  }, [modalOpen, form.insuranceExpiryDate, form.permitExpiryDate, form.fitnessExpiryDate]);

  const openAddModal = () => {
    if (!canCreateCabs) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }

    const defaultSiteId = activePermittedSites[0]?.siteId ?? activePermittedSites[0]?.id ?? '';
    if (isSubVendorUser && userProfile?.subVendorId) {
      const svId = userProfile.subVendorId;
      const sv = ownSubVendorRecord;
      const svAllowedSites = (sv?.permittedSiteIds ?? sv?.siteIds ?? []).filter((sid) =>
        allActiveSiteIds.includes(sid)
      );
      setEditingCab(null);
      setForm({
        ...EMPTY_CAB_FORM,
        ownershipType: 'SUBVENDOR_OWNED',
        subVendorId: svId,
        vendorId: '',
        vendorAccessAuthorized: false,
        ownerName: sv?.subVendorName ?? userProfile.fullName,
        permittedSiteIds:
          svAllowedSites.length > 0 ? svAllowedSites : defaultSiteId ? [defaultSiteId] : [],
      });
    } else {
      const firstSv = activeSubVendors[0] ?? subVendors[0];
      const firstSvSites = (firstSv?.permittedSiteIds ?? firstSv?.siteIds ?? []).filter((sid) =>
        allActiveSiteIds.includes(sid)
      );
      setEditingCab(null);
      setForm({
        ...EMPTY_CAB_FORM,
        ownershipType: firstSv ? 'SUBVENDOR_OWNED' : 'COMPANY_OWNED',
        subVendorId: firstSv ? firstSv.subVendorId ?? firstSv.id : '',
        vendorId: '',
        vendorAccessAuthorized: false,
        ownerName: firstSv ? firstSv.subVendorName : 'Company Fleet',
        permittedSiteIds:
          firstSvSites.length > 0 ? firstSvSites : defaultSiteId ? [defaultSiteId] : [],
      });
    }
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (cab: CabRecord) => {
    if (!canUpdateCabs) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const existingSiteIds =
      cab.permittedSiteIds && cab.permittedSiteIds.length > 0
        ? cab.permittedSiteIds
        : cab.siteIds && cab.siteIds.length > 0
          ? cab.siteIds
          : cab.permittedSites
              .map((n) => siteIdLookupByName[n] ?? resolveCanonicalSiteId(n))
              .filter((id): id is string => Boolean(id));

    const normOwnership = normalizeCabOwnershipType(cab.ownershipType ?? cab.ownerType);
    const matchedVendor =
      cab.vendorId ??
      vendors.find((v) => v.vendorName.trim().toLowerCase() === cab.ownerName.trim().toLowerCase())
        ?.vendorId ??
      vendors.find((v) => v.vendorName.trim().toLowerCase() === cab.ownerName.trim().toLowerCase())
        ?.id ??
      '';
    const matchedSubVendor =
      cab.subVendorId ??
      subVendors.find(
        (sv) => sv.subVendorName.trim().toLowerCase() === cab.ownerName.trim().toLowerCase()
      )?.subVendorId ??
      subVendors.find(
        (sv) => sv.subVendorName.trim().toLowerCase() === cab.ownerName.trim().toLowerCase()
      )?.id ??
      '';

    setEditingCab(cab);
    setForm({
      cabId: cab.cabId ?? cab.id,
      registrationNumber: cab.registrationNumber ?? cab.cabNumber,
      vehicleMake: cab.vehicleMake ?? '',
      vehicleModel: cab.vehicleModel ?? '',
      vehicleType: cab.vehicleType ?? cab.category ?? 'Sedan',
      vehicleCategory: cab.vehicleCategory ?? '',
      seatingCapacity:
        typeof cab.seatingCapacity === 'number' && cab.seatingCapacity > 0
          ? String(cab.seatingCapacity)
          : '',
      ownershipType: normOwnership,
      vendorId: normOwnership === 'COMPANY_OWNED' ? '' : matchedVendor,
      subVendorId: normOwnership === 'SUBVENDOR_OWNED' ? matchedSubVendor : '',
      vendorAccessAuthorized:
        normOwnership === 'SUBVENDOR_OWNED' && cab.vendorAccessAuthorized === true,
      ownerName: cab.ownerName,
      driverName: cab.driverName ?? '',
      driverMobile: cab.driverMobile ?? cab.driverPhone ?? '',
      insuranceExpiryDate: cab.insuranceExpiryDate ?? '',
      permitExpiryDate: cab.permitExpiryDate ?? '',
      fitnessExpiryDate: cab.fitnessExpiryDate ?? '',
      permittedSiteIds: existingSiteIds,
      active: cab.active ?? cab.status === 'Active',
      remarks: cab.remarks ?? '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleOwnershipTypeChange = (nextOwnership: CabOwnershipType) => {
    if (isSubVendorUser || (editingCab && !isAdminRole)) return;
    if (nextOwnership === 'COMPANY_OWNED') {
      setForm((prev) => ({
        ...prev,
        ownershipType: nextOwnership,
        vendorId: '',
        subVendorId: '',
        vendorAccessAuthorized: false,
        ownerName: 'Company Fleet',
      }));
    } else if (nextOwnership === 'VENDOR_OWNED') {
      const v = activeVendors[0] ?? vendors[0];
      const vSites = (v?.permittedSiteIds ?? v?.siteIds ?? []).filter((sid) =>
        allActiveSiteIds.includes(sid)
      );
      setForm((prev) => {
        const filtered = prev.permittedSiteIds.filter((s) => vSites.includes(s));
        return {
          ...prev,
          ownershipType: nextOwnership,
          vendorId: v ? v.vendorId ?? v.id : '',
          subVendorId: '',
          vendorAccessAuthorized: false,
          ownerName: v ? v.vendorName : '',
          permittedSiteIds:
            filtered.length > 0 ? filtered : vSites.length > 0 ? [vSites[0]] : prev.permittedSiteIds,
        };
      });
    } else {
      const sv = activeSubVendors[0] ?? subVendors[0];
      const svSites = (sv?.permittedSiteIds ?? sv?.siteIds ?? []).filter((sid) =>
        allActiveSiteIds.includes(sid)
      );
      setForm((prev) => {
        const filtered = prev.permittedSiteIds.filter((s) => svSites.includes(s));
        return {
          ...prev,
          ownershipType: nextOwnership,
          subVendorId: sv ? sv.subVendorId ?? sv.id : '',
          vendorId: '',
          vendorAccessAuthorized: false,
          ownerName: sv ? sv.subVendorName : '',
          permittedSiteIds:
            filtered.length > 0 ? filtered : svSites.length > 0 ? [svSites[0]] : prev.permittedSiteIds,
        };
      });
    }
  };

  const toggleSiteSelection = (siteId: string) => {
    if (editingCab && !isAdminRole) return;
    const siteObj = siteById[siteId];
    const isSiteActive = siteObj ? (siteObj.active ?? siteObj.status === 'Active') : true;
    const currentlySelected = form.permittedSiteIds.includes(siteId);
    if (!currentlySelected && !isSiteActive) {
      onToast({
        type: 'warning',
        title: 'Inactive site blocked',
        message: 'Inactive sites cannot be assigned to cabs.',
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

  const handleSaveCab = async () => {
    if (!userProfile || !can('cabs', editingCab ? 'update' : 'create')) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    if (saving) return;

    const validation = validateCabFormInput(
      form,
      cabs,
      subVendors,
      allActiveSiteIds,
      Boolean(editingCab),
      userProfile,
      vendors
    );
    if (!validation.valid || !validation.normalizedCode || !validation.normalizedSiteIds) {
      setFormError(validation.error ?? 'Invalid cab details.');
      return;
    }

    setFormError(null);
    setSaving(true);
    setSyncStatus('saving');

    try {
      const effectiveVendorId =
        form.ownershipType === 'SUBVENDOR_OWNED' && form.vendorAccessAuthorized
          ? selectedFormSubVendor?.linkedVendorId ?? selectedFormSubVendor?.vendorId ?? ''
          : form.ownershipType === 'VENDOR_OWNED'
            ? form.vendorId
            : '';

      const cleanDraft: CabFormDraft = {
        ...form,
        registrationNumber: validation.normalizedCode,
        cabNumber: validation.normalizedCode,
        vendorId: effectiveVendorId,
        permittedSiteIds: validation.normalizedSiteIds,
      };

      if (isFirestoreLive) {
        const saved = await saveCabWithAudit({
          actor: userProfile,
          draft: cleanDraft,
          isEdit: Boolean(editingCab),
          previousCab: editingCab,
          siteNamesById,
          vendorNamesById,
          subVendorNamesById,
          subVendors,
        });
        setSyncStatus('synced');
        onToast({
          type: 'success',
          title: editingCab
            ? `Updated cab ${saved.registrationNumber}`
            : `Registered cab ${saved.registrationNumber}`,
          message: `${formatCabOwnerTypeLabel(saved.ownershipType)} · ${saved.ownerName}`,
        });
      } else {
        const nextId = editingCab ? editingCab.cabId ?? editingCab.id : `cab-${Date.now()}`;
        const mappedNames = validation.normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid);
        const nextRecord = normalizeCabRecord(
          nextId,
          {
            ...cleanDraft,
            cabId: nextId,
            ownerId: validation.ownerId,
            vendorId: effectiveVendorId || null,
            subVendorId:
              cleanDraft.ownershipType === 'SUBVENDOR_OWNED'
                ? cleanDraft.subVendorId || null
                : null,
            siteIds: validation.normalizedSiteIds,
            permittedSites: mappedNames,
            seatingCapacity: cleanDraft.seatingCapacity
              ? Number(cleanDraft.seatingCapacity)
              : null,
            createdBy: editingCab?.createdBy ?? userProfile.uid,
            updatedBy: userProfile.uid,
            createdAt: editingCab?.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          siteNamesById,
          vendorNamesById,
          subVendorNamesById
        );
        setCabs((prev) =>
          editingCab
            ? prev.map((c) => (c.id === editingCab.id ? nextRecord : c))
            : [nextRecord, ...prev]
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-cab-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Cab Management',
            action: editingCab ? 'Updated Cab Record' : 'Registered Cab',
            targetUid: nextId,
            recordRef: `${nextRecord.registrationNumber} (${nextRecord.ownerName})`,
            siteId: validation.normalizedSiteIds![0],
            site: mappedNames.join(', '),
            beforeValue: editingCab
              ? `reg=${editingCab.registrationNumber}; owner=${editingCab.ownershipType}:${editingCab.ownerName}; active=${String(editingCab.active ?? editingCab.status === 'Active')}`
              : undefined,
            afterValue: `reg=${nextRecord.registrationNumber}; owner=${nextRecord.ownershipType}:${nextRecord.ownerName}; active=${String(nextRecord.active)}`,
            summary: `${editingCab ? 'Updated' : 'Registered'} cab ${nextRecord.registrationNumber}`,
          },
          ...prev,
        ]);
        onToast({
          type: 'success',
          title: editingCab ? 'Cab updated (Local preview)' : 'Cab registered (Local preview)',
        });
      }

      if (validation.expiryWarnings && validation.expiryWarnings.length > 0) {
        onToast({
          type: 'warning',
          title: 'Compliance Notice',
          message: validation.expiryWarnings[0],
        });
      }

      setModalOpen(false);
    } catch (err) {
      const msg = getFriendlyFirestoreError(err);
      setFormError(msg);
      setSyncStatus('error');
      setSyncError(msg);
      onToast({ type: 'error', title: 'Unable to save cab', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCabStatus = async (cab: CabRecord) => {
    if (!userProfile || !canUpdateCabs) {
      onToast({ type: 'error', title: 'Permission denied' });
      return;
    }
    const currentActive = cab.active ?? cab.status === 'Active';
    const nextActive = !currentActive;

    if (
      nextActive &&
      normalizeCabOwnershipType(cab.ownershipType ?? cab.ownerType) === 'SUBVENDOR_OWNED' &&
      cab.subVendorId
    ) {
      const sv = subVendors.find(
        (item) => item.id === cab.subVendorId || item.subVendorId === cab.subVendorId
      );
      if (sv && sv.ownershipType === 'SINGLE_CAB_OWNER') {
        const otherActive = cabs.filter(
          (other) =>
            (other.subVendorId === cab.subVendorId ||
              other.ownerName.trim().toLowerCase() === sv.subVendorName.trim().toLowerCase()) &&
            other.id !== cab.id &&
            (other.active ?? other.status === 'Active')
        ).length;
        if (otherActive >= 1) {
          onToast({
            type: 'warning',
            title: 'Single Cab Owner limit reached',
            message: `${sv.subVendorName} already has an active cab. Switch their profile to Multi-Cab Owner first.`,
          });
          return;
        }
      }
    }

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await toggleCabActiveWithAudit(userProfile, cab, nextActive, siteNamesById);
        setSyncStatus('synced');
      } else {
        setCabs((prev) =>
          prev.map((c) =>
            c.id === cab.id
              ? {
                  ...c,
                  active: nextActive,
                  status: nextActive ? 'Active' : 'Inactive',
                  updatedBy: userProfile.uid,
                  updatedAt: new Date().toISOString(),
                }
              : c
          )
        );
        setLocalAuditLogs((prev) => [
          {
            id: `aud-cab-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actorUid: userProfile.uid,
            actorName: userProfile.fullName,
            actorRole: userProfile.role,
            module: 'Cab Management',
            action: nextActive ? 'Activated Cab' : 'Deactivated Cab',
            targetUid: cab.cabId ?? cab.id,
            recordRef: cab.registrationNumber ?? cab.cabNumber,
            siteId: cab.permittedSiteIds?.[0] ?? cab.siteIds?.[0] ?? 'all',
            site: cab.permittedSites.join(', ') || 'All Sites',
            beforeValue: `active=${String(currentActive)}`,
            afterValue: `active=${String(nextActive)}`,
            summary: `${nextActive ? 'Activated' : 'Deactivated'} cab ${
              cab.registrationNumber ?? cab.cabNumber
            }`,
          },
          ...prev,
        ]);
      }
      onToast({
        type: nextActive ? 'success' : 'info',
        title: `${cab.registrationNumber ?? cab.cabNumber} ${
          nextActive ? 'activated' : 'deactivated'
        }`,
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

  const openDeleteModal = async (cab: CabRecord) => {
    if (!canDeleteCabs) return;
    setDeleteTarget(cab);
    setDeleteChecks(null);
    setCheckingDelete(true);
    try {
      const counts = await checkCabLinkedRecords(cab);
      setDeleteChecks(counts);
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!userProfile || !deleteTarget || !deleteChecks || !canDeleteCabs) return;
    const blockers = getLinkedCabSummary(deleteChecks);
    if (blockers.length > 0) {
      onToast({
        type: 'warning',
        title: 'Deletion blocked',
        message: `Cab has linked records (${blockers.join(', ')}). Deactivate instead.`,
      });
      return;
    }

    setSaving(true);
    setSyncStatus('saving');
    try {
      if (isFirestoreLive) {
        await safeDeleteCabWithAudit(userProfile, deleteTarget, deleteChecks);
        setSyncStatus('synced');
      } else {
        setCabs((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      }
      if (selectedCabId === deleteTarget.id || selectedCabId === deleteTarget.cabId) {
        setSelectedCabId(null);
      }
      onToast({
        type: 'info',
        title: `Deleted unlinked cab ${deleteTarget.registrationNumber ?? deleteTarget.cabNumber}`,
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

  const renderComplianceCell = (cab: CabRecord) => {
    const ev = evaluateCabDocumentExpiry(cab);
    if (ev.hasExpired) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Expired: {ev.expiredLabels[0]}</span>
        </span>
      );
    }
    if (ev.hasExpiringSoon) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>Due soon: {ev.expiringSoonLabels[0]}</span>
        </span>
      );
    }
    const recordedCount = ev.entries.filter((e) => e.status === 'valid').length;
    if (recordedCount > 0) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{recordedCount}/3 Valid</span>
        </span>
      );
    }
    return <span className="text-xs text-slate-400">Dates optional</span>;
  };

  const renderCabProfileView = () => {
    if (!selectedCab) return null;
    const isActive = selectedCab.active ?? selectedCab.status === 'Active';
    const ownership = normalizeCabOwnershipType(selectedCab.ownershipType ?? selectedCab.ownerType);
    const expiryEval = evaluateCabDocumentExpiry(selectedCab);
    const regUpper = (selectedCab.registrationNumber ?? selectedCab.cabNumber).trim().toUpperCase();

    const assignedSiteIds =
      selectedCab.permittedSiteIds && selectedCab.permittedSiteIds.length > 0
        ? selectedCab.permittedSiteIds
        : selectedCab.siteIds && selectedCab.siteIds.length > 0
          ? selectedCab.siteIds
          : selectedCab.permittedSites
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

    const fallbackDemoTrips =
      !isFirestoreLive || liveCabTrips.length === 0
        ? DEMO_MASTER_TRIPS.filter(
            (t) =>
              t.cabNumber.trim().toUpperCase() === regUpper &&
              (isSuperAdmin || canSite(t.site))
          )
        : [];
    const relatedTrips = liveCabTrips.length > 0 ? liveCabTrips : fallbackDemoTrips;

    const combinedAudit = isFirestoreLive
      ? liveAuditLogs
      : localAuditLogs.filter(
          (l) =>
            l.module === 'Cab Management' &&
            (l.targetUid === (selectedCab.cabId ?? selectedCab.id) ||
              l.recordRef.toUpperCase().includes(regUpper))
        );

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedCabId(null);
              setProfileTab('overview');
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Cab Management</span>
          </button>
          <div className="flex items-center gap-3">
            <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
            <StatusText status={selectedCab.status} />
          </div>
        </div>

        {/* Cab Profile Header */}
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold font-mono text-slate-900">{regUpper}</h1>
                <span className="text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  {formatCabOwnerTypeLabel(ownership)}
                </span>
              </div>
              <p className="text-sm text-slate-700 mt-1">
                {[selectedCab.vehicleMake, selectedCab.vehicleModel].filter(Boolean).join(' ') ||
                  'Vehicle model optional'}{' '}
                · {selectedCab.vehicleType ?? selectedCab.category}
                {selectedCab.vehicleCategory ? ` (${selectedCab.vehicleCategory})` : ''}
                {selectedCab.seatingCapacity ? ` · ${selectedCab.seatingCapacity} Seats` : ''}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono">
                Cab ID: {selectedCab.cabId ?? selectedCab.id} · Owner ID:{' '}
                {selectedCab.ownerId || 'COMPANY'} · Updated:{' '}
                {formatTimestampValue(selectedCab.updatedAt)}
              </p>
            </div>

            {(canUpdateCabs || canDeleteCabs) && (
              <div className="flex flex-wrap items-center gap-2">
                {canUpdateCabs && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedCab)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Cab</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleCabStatus(selectedCab)}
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
                {canDeleteCabs && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => openDeleteModal(selectedCab)}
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
              <p className="text-xs text-slate-500">Owner Entity</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                {selectedCab.ownerName}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Permitted Operating Sites</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {assignedSiteObjects.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Document Compliance</p>
              <div className="mt-1">{renderComplianceCell(selectedCab)}</div>
            </div>
            <div>
              <p className="text-xs text-slate-500">Related Historical Trips</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                {relatedTrips.length}
              </p>
            </div>
          </div>
        </section>

        {/* 5-Tab Cab Profile Panel */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3">
            {PROFILE_TABS.map((tab) => {
              const active = profileTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProfileTab(tab.id)}
                  className={`px-3.5 py-3 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                    active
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
            {profileTab === 'overview' && (
              <div className="space-y-6">
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Registration Number</dt>
                    <dd className="font-mono font-semibold text-slate-900 mt-1">{regUpper}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Vehicle Make &amp; Model</dt>
                    <dd className="text-slate-900 mt-1">
                      {[selectedCab.vehicleMake, selectedCab.vehicleModel]
                        .filter(Boolean)
                        .join(' ') || 'Optional'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Type / Category / Seating</dt>
                    <dd className="text-slate-900 mt-1 tabular-nums">
                      {selectedCab.vehicleType ?? selectedCab.category}
                      {selectedCab.vehicleCategory ? ` · ${selectedCab.vehicleCategory}` : ''}
                      {selectedCab.seatingCapacity
                        ? ` · ${selectedCab.seatingCapacity}-Seater`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Ownership Model</dt>
                    <dd className="font-medium text-slate-900 mt-1">
                      {formatCabOwnerTypeLabel(ownership)} (
                      <span className="font-mono text-xs">{ownership}</span>)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Owner Entity &amp; ID</dt>
                    <dd className="text-slate-900 mt-1">
                      {selectedCab.ownerName}{' '}
                      <span className="font-mono text-xs text-slate-500">
                        ({selectedCab.ownerId || 'COMPANY'})
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Vendor Visibility Control</dt>
                    <dd className="text-xs text-slate-700 mt-1">
                      {ownership === 'COMPANY_OWNED'
                        ? 'Company-owned (not linked to vendors)'
                        : ownership === 'VENDOR_OWNED'
                          ? 'Directly owned by Vendor'
                          : selectedCab.vendorAccessAuthorized
                            ? 'Authorized for linked parent Vendor access'
                            : 'Private to Sub-Vendor & Hub Operations'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Primary Driver Name</dt>
                    <dd className="text-slate-900 mt-1">
                      {selectedCab.driverName || 'Optional / Unassigned'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Driver Mobile</dt>
                    <dd className="text-slate-900 mt-1 tabular-nums flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {selectedCab.driverMobile || selectedCab.driverPhone || 'Optional'}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Created / Last Modified</dt>
                    <dd className="font-mono text-xs text-slate-700 mt-1">
                      {formatTimestampValue(selectedCab.createdAt)} ·{' '}
                      {formatTimestampValue(selectedCab.updatedAt)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-xs text-slate-500">Remarks / Notes</dt>
                    <dd className="text-slate-800 mt-1">
                      {selectedCab.remarks || 'No operational remarks recorded.'}
                    </dd>
                  </div>
                </dl>

                {!isActive && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2">
                    <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <span>
                      This cab is currently <strong>Inactive</strong>. It cannot be assigned to new
                      active trips, while all historical trips, expenses, and audit records remain
                      preserved.
                    </span>
                  </div>
                )}
              </div>
            )}

            {profileTab === 'sites' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-600">
                    Multi-site operating hubs permitted for <strong>{regUpper}</strong>. Billing
                    and payout rates resolve per trip from the operating site&apos;s{' '}
                    <strong>Site Rate Slabs</strong> — no fixed cab-level billing rates exist.
                  </p>
                  {canUpdateCabs && isAdminRole && (
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedCab)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md whitespace-nowrap"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Update Permitted Sites</span>
                    </button>
                  )}
                </div>
                {assignedSiteObjects.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    No operating sites assigned to this cab.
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

            {profileTab === 'documents' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">
                    Optional compliance expiry dates trigger proactive warnings when expired or due
                    within 30 days.
                  </p>
                  {canUpdateCabs && (
                    <button
                      type="button"
                      onClick={() => openEditModal(selectedCab)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      <span>Update Expiry Dates</span>
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="px-4 py-2.5">Document</th>
                        <th className="px-4 py-2.5">Expiry Date</th>
                        <th className="px-4 py-2.5">Remaining Window</th>
                        <th className="px-4 py-2.5">Compliance Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {expiryEval.entries.map((entry) => (
                        <tr key={entry.key}>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {entry.label} Certificate
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                            {entry.date || 'Not recorded'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                            {entry.daysRemaining === null
                              ? '—'
                              : entry.daysRemaining < 0
                                ? `${Math.abs(entry.daysRemaining)} day(s) overdue`
                                : `${entry.daysRemaining} day(s) left`}
                          </td>
                          <td className="px-4 py-3">
                            {entry.status === 'expired' ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Expired</span>
                              </span>
                            ) : entry.status === 'expiring_soon' ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                                <Clock className="w-3.5 h-3.5" />
                                <span>Expiring within 30 days</span>
                              </span>
                            ) : entry.status === 'valid' ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Valid</span>
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">Optional / Not Set</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {profileTab === 'trips' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Trip logs referencing <strong>{regUpper}</strong> within your permitted sites
                  (historical trips remain visible even when a cab is deactivated).
                </p>
                {loadingTrips ? (
                  <p className="text-xs text-slate-500 py-4">Loading linked trip records...</p>
                ) : relatedTrips.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                    No trips linked to cab {regUpper} in your permitted sites yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="px-4 py-2.5">Trip Ref</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Site</th>
                          <th className="px-4 py-2.5">Route</th>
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
                            <td className="px-4 py-3 text-xs text-slate-600">
                              {trp.pickupLocation} → {trp.dropLocation}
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

            {profileTab === 'activity' && (
              <div className="space-y-4">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Created By:{' '}
                    <strong className="font-mono">{selectedCab.createdBy ?? 'system'}</strong> (
                    {formatTimestampValue(selectedCab.createdAt)})
                  </span>
                  <span>
                    Last Updated By:{' '}
                    <strong className="font-mono">{selectedCab.updatedBy ?? 'system'}</strong> (
                    {formatTimestampValue(selectedCab.updatedAt)})
                  </span>
                </div>

                {!canReadAuditLogs ? (
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      Detailed immutable audit logs are restricted to Super Admin and Accounts /
                      Finance Team accounts.
                    </span>
                  </p>
                ) : auditError ? (
                  <p className="text-xs text-red-700">{auditError}</p>
                ) : combinedAudit.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No activity log entries recorded for {regUpper} yet.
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

  const columns: ColumnDef<CabRecord>[] = [
    {
      key: 'registrationNumber',
      header: 'Registration & Vehicle',
      sortable: true,
      sortValue: (r) => r.registrationNumber ?? r.cabNumber,
      render: (r) => (
        <button
          type="button"
          onClick={() => {
            setSelectedCabId(r.cabId ?? r.id);
            setProfileTab('overview');
          }}
          className="text-left group"
        >
          <p className="font-mono text-xs font-semibold text-slate-900 group-hover:text-teal-700 transition-colors">
            {r.registrationNumber ?? r.cabNumber}
          </p>
          <p className="text-xs text-slate-500">
            {[r.vehicleMake, r.vehicleModel].filter(Boolean).join(' ') || 'Vehicle model optional'}
          </p>
        </button>
      ),
    },
    {
      key: 'vehicleType',
      header: 'Type & Specs',
      sortable: true,
      sortValue: (r) => r.vehicleType ?? r.category,
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{r.vehicleType ?? r.category}</p>
          <p className="text-slate-500 tabular-nums">
            {r.vehicleCategory || 'Standard'}
            {r.seatingCapacity ? ` · ${r.seatingCapacity} Seats` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'ownerName',
      header: 'Ownership & Owner',
      sortable: true,
      sortValue: (r) => r.ownerName,
      render: (r) => {
        const ownership = normalizeCabOwnershipType(r.ownershipType ?? r.ownerType);
        return (
          <div className="text-xs">
            <p className="font-medium text-slate-900">{r.ownerName}</p>
            <p className="text-slate-500">
              {formatCabOwnerTypeLabel(ownership)}
              {ownership === 'SUBVENDOR_OWNED' && r.vendorAccessAuthorized
                ? ' · Shared with Vendor'
                : ''}
            </p>
          </div>
        );
      },
    },
    {
      key: 'driverName',
      header: 'Primary Driver',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.driverName || '—'}</p>
          <p className="text-slate-500 tabular-nums">
            {r.driverMobile || r.driverPhone || 'Optional'}
          </p>
        </div>
      ),
    },
    {
      key: 'permittedSites',
      header: 'Permitted Sites',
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
      key: 'compliance',
      header: 'Documents',
      render: (r) => renderComplianceCell(r),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusText status={r.status} />,
    },
  ];

  const isNonAdminEditingCab = Boolean(editingCab) && !isAdminRole;
  const isOwnerLocked = isSubVendorUser || isNonAdminEditingCab;

  return (
    <div>
      {selectedCab ? (
        renderCabProfileView()
      ) : (
        <>
          <PageHeader
            title="Cab Management"
            description="Manage unique vehicle registrations across Company Fleet, Vendor, and Sub-Vendor ownership models with multi-site permissions and document compliance."
            demoNotice={
              isSuperAdmin
                ? 'Super Admin view: Real-time Firestore Cab Master with atomic registration uniqueness and Site Rate Slab per-trip billing alignment.'
                : isSubVendorUser
                  ? 'Sub-Vendor portal: Manage your registered vehicles. Ownership and operating site changes require Super Admin or Operations Admin approval.'
                  : role === 'Vendor'
                    ? 'Vendor view: Showing Vendor-owned cabs and Sub-Vendor cabs explicitly authorized for Vendor visibility.'
                    : `Scoped view (${role}): Showing cabs strictly within your assigned operating site boundaries.`
            }
            actions={
              <div className="flex flex-wrap items-center gap-3">
                <SyncStatusBadge status={saving ? 'saving' : syncStatus} errorMessage={syncError} />
                {canCreateCabs && (
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Register Cab</span>
                  </button>
                )}
              </div>
            }
          />

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Permitted Fleet Cabs</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {syncError ? '—' : scopedCabs.length}
                </p>
              </div>
              <Car className="w-5 h-5 text-teal-600" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Active Vehicles</p>
                <p className="text-xl font-semibold text-emerald-700 tabular-nums mt-0.5">
                  {syncError ? '—' : activeCabCount}
                </p>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Compliance Alerts</p>
                <p className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {syncError ? '—' : documentAlertStats.total}
                </p>
                {!syncError && (
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {documentAlertStats.expired} expired · {documentAlertStats.expiringSoon} ≤30d
                  </p>
                )}
              </div>
              <FileCheck2 className="w-5 h-5 text-amber-600" />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
              <p className="text-xs text-slate-500">Ownership Mix</p>
              <p className="text-sm font-semibold text-slate-900 tabular-nums mt-1">
                {syncError
                  ? '—'
                  : `${ownershipBreakdown.company} Co · ${ownershipBreakdown.vendor} Ven · ${ownershipBreakdown.subVendor} SV`}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Rates resolve per trip via Site Rate Slabs
              </p>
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
                      Unable to Load Cab Master Records (Firestore Access Error)
                    </h2>
                    <p className="text-xs text-red-800 mt-1">{syncError}</p>
                    <p className="text-xs text-slate-600 mt-2">
                      Counts are hidden while access is denied so an empty table is not mistaken for
                      zero registered vehicles.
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
                  <dd className="font-mono text-slate-900 mt-0.5">{CABS_COLLECTION}</dd>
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
              data={filteredCabs}
              columns={columns}
              isLoading={loading}
              defaultPageSize={10}
              emptyTitle={
                isFirestoreLive && cabs.length === 0 && isSuperAdmin
                  ? 'No cabs registered in Firestore yet'
                  : 'No matching cabs found'
              }
              emptyDescription={
                isFirestoreLive && cabs.length === 0 && isSuperAdmin
                  ? 'Register a vehicle or initialize starter fleet master records in Cloud Firestore.'
                  : 'Adjust your ownership, vendor, site, compliance, or status filters.'
              }
              emptyAction={
                isFirestoreLive && cabs.length === 0 && isSuperAdmin ? (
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
                      <span>Register Cab</span>
                    </button>
                  </div>
                ) : undefined
              }
              searchPlaceholder="Search registration, make, model, owner, or driver..."
              searchFilter={(row, q) =>
                (row.registrationNumber ?? row.cabNumber).toLowerCase().includes(q) ||
                (row.vehicleMake ?? '').toLowerCase().includes(q) ||
                row.vehicleModel.toLowerCase().includes(q) ||
                (row.vehicleType ?? row.category).toLowerCase().includes(q) ||
                row.ownerName.toLowerCase().includes(q) ||
                row.driverName.toLowerCase().includes(q) ||
                (row.driverMobile ?? row.driverPhone).toLowerCase().includes(q)
              }
              filterControls={
                <>
                  <select
                    aria-label="Filter cabs by ownership type"
                    value={ownershipFilter}
                    onChange={(e) =>
                      setOwnershipFilter(e.target.value as 'All' | CabOwnershipType)
                    }
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="All">All Ownership Models</option>
                    <option value="COMPANY_OWNED">Company Owned</option>
                    <option value="VENDOR_OWNED">Vendor Owned</option>
                    <option value="SUBVENDOR_OWNED">Sub-Vendor Owned</option>
                  </select>
                  {role !== 'Sub-Vendor' && (
                    <select
                      aria-label="Filter cabs by vendor"
                      value={vendorFilter}
                      onChange={(e) => setVendorFilter(e.target.value)}
                      className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                    >
                      <option value="All">All Vendors</option>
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
                    aria-label="Filter cabs by sub-vendor"
                    value={subVendorFilter}
                    onChange={(e) => setSubVendorFilter(e.target.value)}
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="All">All Sub-Vendors</option>
                    {subVendors.map((sv) => {
                      const svId = sv.subVendorId ?? sv.id;
                      return (
                        <option key={svId} value={svId}>
                          {sv.subVendorName}
                        </option>
                      );
                    })}
                  </select>
                  <select
                    aria-label="Filter cabs by vehicle type"
                    value={vehicleTypeFilter}
                    onChange={(e) => setVehicleTypeFilter(e.target.value)}
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="All">All Vehicle Types</option>
                    {availableVehicleTypes.map((vt) => (
                      <option key={vt} value={vt}>
                        {vt}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter cabs by permitted site"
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
                    aria-label="Filter cabs by document expiry"
                    value={expiryFilter}
                    onChange={(e) =>
                      setExpiryFilter(
                        e.target.value as 'All' | 'Expired' | 'ExpiringSoon' | 'Valid'
                      )
                    }
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="All">All Compliance States</option>
                    <option value="Expired">Expired Document</option>
                    <option value="ExpiringSoon">Expiring ≤ 30 Days</option>
                    <option value="Valid">Documents Valid / Clear</option>
                  </select>
                  <select
                    aria-label="Filter cabs by status"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'All' | 'Active' | 'Inactive')
                    }
                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="All">All Statuses</option>
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </>
              }
              onView={(r) => {
                setSelectedCabId(r.cabId ?? r.id);
                setProfileTab('overview');
              }}
              onEdit={canUpdateCabs ? openEditModal : undefined}
              extraRowActions={
                canUpdateCabs
                  ? (r) => {
                      const isActive = r.active ?? r.status === 'Active';
                      const reg = r.registrationNumber ?? r.cabNumber;
                      return (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleToggleCabStatus(r)}
                          title={isActive ? 'Deactivate cab' : 'Activate cab'}
                          aria-label={isActive ? `Deactivate ${reg}` : `Activate ${reg}`}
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
              onDelete={canDeleteCabs ? openDeleteModal : undefined}
            />
          )}
        </>
      )}

      {/* Register / Edit Cab Modal */}
      <Modal
        open={modalOpen}
        maxWidthClass="max-w-3xl"
        title={
          editingCab
            ? `Edit Cab — ${editingCab.registrationNumber ?? editingCab.cabNumber}`
            : 'Register Fleet Vehicle'
        }
        subtitle={
          editingCab
            ? `Preserving Cab ID: ${editingCab.cabId ?? editingCab.id}`
            : 'Unique registration number with Company, Vendor, or Sub-Vendor ownership and multi-site access.'
        }
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-5">
          {formError && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {liveFormExpiryWarnings.length > 0 && !formError && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 flex items-start gap-2">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <span>Compliance Alert: {liveFormExpiryWarnings.join(' · ')}</span>
            </div>
          )}

          {isNonAdminEditingCab && (
            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
              Ownership mapping, registration number, and permitted site assignments are locked to{' '}
              <strong>Super Admin</strong> or <strong>Operations Admin</strong> roles.
            </div>
          )}

          {/* Section 1: Vehicle Identity & Specs */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              1. Vehicle Identity &amp; Specification
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Registration Number *
                </label>
                <input
                  type="text"
                  disabled={isNonAdminEditingCab}
                  placeholder="e.g. KA-01-AB-1234"
                  value={form.registrationNumber}
                  onChange={(e) =>
                    setForm({ ...form, registrationNumber: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Make
                </label>
                <input
                  type="text"
                  placeholder="e.g. Maruti Suzuki / Toyota"
                  value={form.vehicleMake}
                  onChange={(e) => setForm({ ...form, vehicleMake: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Model
                </label>
                <input
                  type="text"
                  placeholder="e.g. Dzire Tour S / Innova Crysta"
                  value={form.vehicleModel}
                  onChange={(e) => setForm({ ...form, vehicleModel: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Type (Configurable) *
                </label>
                <input
                  type="text"
                  list="cab-vehicle-types"
                  placeholder="Select or type (e.g. Sedan, SUV)"
                  value={form.vehicleType}
                  onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <datalist id="cab-vehicle-types">
                  {availableVehicleTypes.map((vt) => (
                    <option key={vt} value={vt} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Category (Configurable)
                </label>
                <input
                  type="text"
                  list="cab-vehicle-categories"
                  placeholder="Optional (e.g. 4-Seater Executive)"
                  value={form.vehicleCategory}
                  onChange={(e) => setForm({ ...form, vehicleCategory: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <datalist id="cab-vehicle-categories">
                  {availableVehicleCategories.map((vc) => (
                    <option key={vc} value={vc} />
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
                  step={1}
                  placeholder="Optional (e.g. 4, 7, 12)"
                  value={form.seatingCapacity}
                  onChange={(e) => setForm({ ...form, seatingCapacity: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 pt-1">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Active Fleet Vehicle (eligible for roster &amp; trip assignment)</span>
                </label>
              </div>
            </div>
          </div>

          {/* Section 2: Ownership Mapping */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              2. Ownership Mapping
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ownership Model *
                </label>
                <select
                  disabled={isOwnerLocked}
                  aria-label="Ownership Model"
                  value={form.ownershipType}
                  onChange={(e) => handleOwnershipTypeChange(e.target.value as CabOwnershipType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md disabled:bg-slate-100"
                >
                  <option value="COMPANY_OWNED">Company Owned (COMPANY_OWNED)</option>
                  <option value="VENDOR_OWNED">Vendor Owned (VENDOR_OWNED)</option>
                  <option value="SUBVENDOR_OWNED">Sub-Vendor Owned (SUBVENDOR_OWNED)</option>
                </select>
              </div>

              {form.ownershipType === 'COMPANY_OWNED' && (
                <div className="flex items-center">
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 w-full">
                    Owner: <strong>Company Fleet</strong> (<span className="font-mono">COMPANY</span>) — no Vendor or Sub-Vendor linked.
                  </p>
                </div>
              )}

              {form.ownershipType === 'VENDOR_OWNED' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Owning Active Vendor *
                  </label>
                  <select
                    disabled={isOwnerLocked}
                    aria-label="Owning Vendor"
                    value={form.vendorId}
                    onChange={(e) => {
                      const vid = e.target.value;
                      const v = vendors.find((item) => item.id === vid || item.vendorId === vid);
                      const vSites = (v?.permittedSiteIds ?? v?.siteIds ?? []).filter((sid) =>
                        allActiveSiteIds.includes(sid)
                      );
                      setForm((prev) => {
                        const kept = prev.permittedSiteIds.filter((s) => vSites.includes(s));
                        return {
                          ...prev,
                          vendorId: vid,
                          subVendorId: '',
                          vendorAccessAuthorized: false,
                          ownerName: v?.vendorName ?? '',
                          permittedSiteIds:
                            kept.length > 0
                              ? kept
                              : vSites.length > 0
                                ? [vSites[0]]
                                : prev.permittedSiteIds,
                        };
                      });
                    }}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md disabled:bg-slate-100"
                  >
                    <option value="">Select Active Vendor...</option>
                    {activeVendors.map((v) => {
                      const vid = v.vendorId ?? v.id;
                      return (
                        <option key={vid} value={vid}>
                          {v.vendorName} ({v.vendorCode})
                        </option>
                      );
                    })}
                    {form.vendorId &&
                      !activeVendors.some((v) => (v.vendorId ?? v.id) === form.vendorId) && (
                        <option value={form.vendorId}>
                          {vendorNamesById[form.vendorId] ?? form.vendorId} (Inactive)
                        </option>
                      )}
                  </select>
                  {selectedFormVendor && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      Vendor Permitted Sites: {selectedFormVendor.linkedSites.join(', ') || 'None'}
                    </p>
                  )}
                </div>
              )}

              {form.ownershipType === 'SUBVENDOR_OWNED' && (
                <div className="space-y-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Owning Active Sub-Vendor *
                    </label>
                    <select
                      disabled={isOwnerLocked}
                      aria-label="Owning Sub-Vendor"
                      value={form.subVendorId}
                      onChange={(e) => {
                        const svId = e.target.value;
                        const sv = subVendors.find(
                          (item) => item.id === svId || item.subVendorId === svId
                        );
                        const svSites = (sv?.permittedSiteIds ?? sv?.siteIds ?? []).filter((sid) =>
                          allActiveSiteIds.includes(sid)
                        );
                        setForm((prev) => {
                          const kept = prev.permittedSiteIds.filter((s) => svSites.includes(s));
                          return {
                            ...prev,
                            subVendorId: svId,
                            vendorId: '',
                            vendorAccessAuthorized: false,
                            ownerName: sv?.subVendorName ?? '',
                            permittedSiteIds:
                              kept.length > 0
                                ? kept
                                : svSites.length > 0
                                  ? [svSites[0]]
                                  : prev.permittedSiteIds,
                          };
                        });
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md disabled:bg-slate-100"
                    >
                      <option value="">Select Active Sub-Vendor...</option>
                      {activeSubVendors.map((sv) => {
                        const svId = sv.subVendorId ?? sv.id;
                        return (
                          <option key={svId} value={svId}>
                            {sv.subVendorName} ({formatOwnershipLabel(sv.ownershipType)})
                          </option>
                        );
                      })}
                      {form.subVendorId &&
                        !activeSubVendors.some(
                          (sv) => (sv.subVendorId ?? sv.id) === form.subVendorId
                        ) && (
                          <option value={form.subVendorId}>
                            {subVendorNamesById[form.subVendorId] ?? form.subVendorId} (Inactive)
                          </option>
                        )}
                    </select>
                  </div>
                  {selectedFormSubVendor && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-slate-500">
                        {formatOwnershipLabel(selectedFormSubVendor.ownershipType)} · Parent Vendor:{' '}
                        {selectedFormSubVendor.linkedVendorId
                          ? vendorNamesById[selectedFormSubVendor.linkedVendorId] ??
                            selectedFormSubVendor.parentVendorName
                          : 'Independent'}
                      </p>
                      {isAdminRole && selectedFormSubVendor.linkedVendorId && (
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.vendorAccessAuthorized}
                            onChange={(e) =>
                              setForm({ ...form, vendorAccessAuthorized: e.target.checked })
                            }
                            className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                          />
                          <span>
                            Authorize linked parent Vendor (
                            {vendorNamesById[selectedFormSubVendor.linkedVendorId] ??
                              selectedFormSubVendor.parentVendorName}
                            ) to view this cab
                          </span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Section 3: Driver & Compliance Documents */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              3. Driver &amp; Compliance Documents
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Driver Name
                </label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={form.driverName}
                  onChange={(e) => setForm({ ...form, driverName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Driver Mobile
                </label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={form.driverMobile}
                  onChange={(e) => setForm({ ...form, driverMobile: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div className="hidden lg:block" />
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Insurance Expiry Date
                </label>
                <input
                  type="date"
                  value={form.insuranceExpiryDate}
                  onChange={(e) => setForm({ ...form, insuranceExpiryDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Permit Expiry Date
                </label>
                <input
                  type="date"
                  value={form.permitExpiryDate}
                  onChange={(e) => setForm({ ...form, permitExpiryDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fitness Expiry Date
                </label>
                <input
                  type="date"
                  value={form.fitnessExpiryDate}
                  onChange={(e) => setForm({ ...form, fitnessExpiryDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Operational Remarks
                </label>
                <input
                  type="text"
                  placeholder="Optional compliance or fleet assignment notes"
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* Section 4: Permitted Operating Sites */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  4. Permitted Operating Sites (Active Sites Only) *
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Billing and vendor rates resolve dynamically per trip from each site&apos;s Rate
                  Slabs (no fixed cab-level rates).
                </p>
              </div>
              <span className="text-xs text-slate-600 tabular-nums">
                {form.permittedSiteIds.length} site(s) selected
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
              {activePermittedSites.map((s) => {
                const sid = s.siteId ?? s.id;
                const checked = form.permittedSiteIds.includes(sid);
                const ownerPermitted =
                  form.ownershipType === 'VENDOR_OWNED' && selectedFormVendor
                    ? (selectedFormVendor.permittedSiteIds ?? selectedFormVendor.siteIds ?? []).includes(
                        sid
                      )
                    : form.ownershipType === 'SUBVENDOR_OWNED' && selectedFormSubVendor
                      ? (
                          selectedFormSubVendor.permittedSiteIds ??
                          selectedFormSubVendor.siteIds ??
                          []
                        ).includes(sid)
                      : true;
                return (
                  <label
                    key={sid}
                    className={`flex items-center justify-between gap-2 text-xs p-2.5 border rounded-md ${
                      isNonAdminEditingCab ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                    } ${
                      checked
                        ? 'border-teal-400 bg-teal-50/60 text-slate-900'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        disabled={isNonAdminEditingCab}
                        checked={checked}
                        onChange={() => toggleSiteSelection(sid)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                      />
                      <span className="truncate">
                        {s.siteName}
                        {!ownerPermitted ? ' (Outside owner sites)' : ''}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {s.siteCode}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveCab}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md transition-colors"
            >
              {saving ? 'Saving...' : editingCab ? 'Save Cab Updates' : 'Register Cab'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Safe Delete Cab Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? `Delete Cab — ${deleteTarget.registrationNumber ?? deleteTarget.cabNumber}`
            : 'Delete Cab'
        }
        subtitle="Cabs linked to historical trips or expense logs cannot be permanently deleted."
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="space-y-4">
            {checkingDelete ? (
              <p className="text-xs text-slate-600">Checking linked trips and expenses...</p>
            ) : deleteChecks && getLinkedCabSummary(deleteChecks).length > 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>Deletion Blocked — Historical Records Linked</span>
                </p>
                <p>
                  Cab <strong>{deleteTarget.registrationNumber ?? deleteTarget.cabNumber}</strong>{' '}
                  has {getLinkedCabSummary(deleteChecks).join(', ')}. Permanent deletion is blocked;
                  deactivate the cab instead to preserve historical reports.
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-700">
                No linked trips or expense logs detected for{' '}
                <strong>{deleteTarget.registrationNumber ?? deleteTarget.cabNumber}</strong>.
                Confirm permanent deletion?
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
              {deleteChecks && getLinkedCabSummary(deleteChecks).length > 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    if (target.active ?? target.status === 'Active') {
                      await handleToggleCabStatus(target);
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-amber-900 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-md"
                >
                  Deactivate Cab Instead
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checkingDelete || saving}
                  onClick={handleConfirmSafeDelete}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-md"
                >
                  {saving ? 'Deleting...' : 'Delete Cab'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
