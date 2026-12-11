import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  Copy,
  History,
  Layers,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { SyncStatusBadge } from '../components/firebase/SyncStatusBadge';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import { useBillingData } from '../context/BillingDataContext';
import {
  DEMO_CLIENTS,
  DEMO_RATE_CARDS,
  DEMO_SITES,
  DEMO_SUB_VENDORS,
  DEMO_VENDORS,
} from '../data/demoData';
import {
  RateCardFormDraft,
  RateCardLookupMaps,
  RateCardSimulationResult,
  SyncStatus,
  buildNewVersionDraftFromCard,
  calculateRateCardSimulationTS,
  firestoreServiceStatus,
  formatTimestampValue,
  getCalculationMethodLabel,
  getRateCardTypeLabel,
  normalizeClientRecord,
  normalizeRateCardRecord,
  normalizeSubVendorRecord,
  normalizeVendorRecord,
  resolveEffectiveRateCardStatus,
  safeDeleteRateCardWithAudit,
  saveRateCardWithAudit,
  selectApplicableRateCardTS,
  subscribePermittedClients,
  subscribePermittedRateCards,
  subscribePermittedSites,
  subscribePermittedSubVendors,
  subscribePermittedVendors,
  subscribeRateCardVersions,
  transitionRateCardStatusWithAudit,
  validateRateCardDraftTS,
  validateRateCardSlabsTS,
} from '../firebase';
import { usePermissions } from '../security/usePermissions';
import {
  CabTypeRateMatrix,
  ClientRecord,
  KmCalculationBasis,
  RateCalculationMethod,
  RateCardRecord,
  RateCardSlabItem,
  RateCardStatus,
  RateCardType,
  RateCardVersionRecord,
  RateSlabRecord,
  RecordStatus,
  SiteRecord,
  SlabCalculationType,
  SlabEvaluationMode,
  SubVendorRecord,
  ToastMessage,
  VendorRecord,
} from '../types/models';
import { formatDateIST, formatINR } from '../utils/formatters';
import {
  STANDARD_CAB_TYPES,
  createDefaultCabTypeRatesList,
  createEmptyCabTypeMatrix,
  formatRateTierSummary,
  getConfiguredCabTypeEntries,
  hasAnyCabTypeRates,
  parseNumericInput,
} from '../utils/rateCalculations';

interface SiteRateSlabsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

type ActiveTab = 'rate_cards' | 'simulator' | 'quick_slabs';

interface CabTypeDraft {
  cabType: string;
  clientFixedAmount: string;
  clientExtraKmRate: string;
  clientGuardRouteAmount: string;
  vendorFixedAmount: string;
  vendorExtraKmRate: string;
  vendorGuardRouteAmount: string;
  subVendorFixedAmount: string;
  subVendorExtraKmRate: string;
  subVendorGuardRouteAmount: string;
}

interface SlabFormState {
  siteName: string;
  slabName: string;
  minKm: string;
  maxKm: string;
  effectiveDate: string;
  status: RecordStatus;
  cabTypeDrafts: CabTypeDraft[];
}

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

function toDraft(entry: CabTypeRateMatrix): CabTypeDraft {
  return {
    cabType: entry.cabType,
    clientFixedAmount:
      entry.clientRates.fixedAmount !== null ? String(entry.clientRates.fixedAmount) : '',
    clientExtraKmRate:
      entry.clientRates.extraKmRate !== null ? String(entry.clientRates.extraKmRate) : '',
    clientGuardRouteAmount:
      entry.clientRates.guardRouteAmount !== null && entry.clientRates.guardRouteAmount !== undefined
        ? String(entry.clientRates.guardRouteAmount)
        : '',
    vendorFixedAmount:
      entry.vendorRates.fixedAmount !== null ? String(entry.vendorRates.fixedAmount) : '',
    vendorExtraKmRate:
      entry.vendorRates.extraKmRate !== null ? String(entry.vendorRates.extraKmRate) : '',
    vendorGuardRouteAmount:
      entry.vendorRates.guardRouteAmount !== null && entry.vendorRates.guardRouteAmount !== undefined
        ? String(entry.vendorRates.guardRouteAmount)
        : '',
    subVendorFixedAmount:
      entry.subVendorRates.fixedAmount !== null
        ? String(entry.subVendorRates.fixedAmount)
        : '',
    subVendorExtraKmRate:
      entry.subVendorRates.extraKmRate !== null
        ? String(entry.subVendorRates.extraKmRate)
        : '',
    subVendorGuardRouteAmount:
      entry.subVendorRates.guardRouteAmount !== null &&
      entry.subVendorRates.guardRouteAmount !== undefined
        ? String(entry.subVendorRates.guardRouteAmount)
        : '',
  };
}

function toMatrix(draft: CabTypeDraft): CabTypeRateMatrix {
  return {
    cabType: draft.cabType,
    clientRates: {
      fixedAmount: parseNumericInput(draft.clientFixedAmount),
      extraKmRate: parseNumericInput(draft.clientExtraKmRate),
      guardRouteAmount: parseNumericInput(draft.clientGuardRouteAmount),
    },
    vendorRates: {
      fixedAmount: parseNumericInput(draft.vendorFixedAmount),
      extraKmRate: parseNumericInput(draft.vendorExtraKmRate),
      guardRouteAmount: parseNumericInput(draft.vendorGuardRouteAmount),
    },
    subVendorRates: {
      fixedAmount: parseNumericInput(draft.subVendorFixedAmount),
      extraKmRate: parseNumericInput(draft.subVendorExtraKmRate),
      guardRouteAmount: parseNumericInput(draft.subVendorGuardRouteAmount),
    },
  };
}

function emptyQuickSlabForm(defaultSiteName: string): SlabFormState {
  return {
    siteName: defaultSiteName,
    slabName: '',
    minKm: '0',
    maxKm: '',
    effectiveDate: new Date().toISOString().slice(0, 10),
    status: 'Active',
    cabTypeDrafts: createDefaultCabTypeRatesList().map(toDraft),
  };
}

function emptyRateCardDraft(defaultSiteId: string): RateCardFormDraft {
  return {
    rateCardName: '',
    rateCardCode: '',
    siteId: defaultSiteId,
    rateType: 'CLIENT_BILLING',
    clientId: '',
    vendorId: '',
    subVendorId: '',
    vehicleType: 'Sedan',
    vehicleCategory: '',
    calculationMethod: '',
    fixedTripAmount: '',
    perKmRate: '',
    kmCalculationBasis: 'BILLABLE_KM',
    hourlyRate: '',
    minimumBillableHours: '',
    additionalHourRate: '',
    packageAmount: '',
    packageIncludedKm: '',
    packageIncludedHours: '',
    packageExtraKmRate: '',
    packageExtraHourRate: '',
    slabEvaluationMode: 'FINAL_SLAB_REACHED',
    slabs: [
      {
        slabId: 'slab-row-1',
        label: 'Base Slab',
        minimumValue: 0,
        maximumValue: 40,
        fixedAmount: null,
        rateAmount: null,
        calculationType: 'FIXED',
        additionalRules: '',
      },
    ],
    guardRouteEnabled: true,
    guardRouteAmount: '',
    guardRouteNotes: 'Added into billing when trip/roster has Guard Route flagged.',
    effectiveFrom: new Date().toISOString().slice(0, 10),
    effectiveTo: '',
    status: 'DRAFT',
    versionNumber: 1,
    isDemoPlaceholder: false,
  };
}

function cardToDraft(card: RateCardRecord): RateCardFormDraft {
  return {
    rateCardId: card.rateCardId ?? card.id,
    rateCardName: card.rateCardName,
    rateCardCode: card.rateCardCode,
    siteId: card.siteId,
    rateType: card.rateType,
    clientId: card.clientId ?? '',
    vendorId: card.vendorId ?? '',
    subVendorId: card.subVendorId ?? '',
    vehicleType: card.vehicleType ?? '',
    vehicleCategory: card.vehicleCategory ?? '',
    calculationMethod: card.calculationMethod,
    fixedTripAmount: card.fixedTripAmount != null ? String(card.fixedTripAmount) : '',
    perKmRate: card.perKmRate != null ? String(card.perKmRate) : '',
    kmCalculationBasis: card.kmCalculationBasis ?? 'BILLABLE_KM',
    hourlyRate: card.hourlyRate != null ? String(card.hourlyRate) : '',
    minimumBillableHours: card.minimumBillableHours != null ? String(card.minimumBillableHours) : '',
    additionalHourRate: card.additionalHourRate != null ? String(card.additionalHourRate) : '',
    packageAmount: card.packageAmount != null ? String(card.packageAmount) : '',
    packageIncludedKm: card.packageIncludedKm != null ? String(card.packageIncludedKm) : '',
    packageIncludedHours: card.packageIncludedHours != null ? String(card.packageIncludedHours) : '',
    packageExtraKmRate: card.packageExtraKmRate != null ? String(card.packageExtraKmRate) : '',
    packageExtraHourRate: card.packageExtraHourRate != null ? String(card.packageExtraHourRate) : '',
    slabEvaluationMode: card.slabEvaluationMode ?? 'FINAL_SLAB_REACHED',
    slabs: (card.slabs ?? []).map((s) => ({ ...s })),
    guardRouteEnabled: card.guardRouteEnabled === true,
    guardRouteAmount: card.guardRouteAmount != null ? String(card.guardRouteAmount) : '',
    guardRouteNotes: card.guardRouteNotes ?? '',
    effectiveFrom: card.effectiveFrom,
    effectiveTo: card.effectiveTo ?? '',
    status: card.status,
    versionNumber: card.versionNumber ?? 1,
    previousVersionId: card.previousVersionId ?? null,
    isDemoPlaceholder: card.isDemoPlaceholder === true,
  };
}

export function SiteRateSlabsPage({ onToast }: SiteRateSlabsPageProps) {
  const { firebaseUser, userProfile } = useAuth();
  const { rateSlabs: slabs, setRateSlabs: setSlabs, rateCards: localCards, setRateCards: setLocalCards } =
    useBillingData();
  const { can, canSite, role, isSuperAdmin, filterByScope } = usePermissions();

  const isFirestoreLive = firestoreServiceStatus.state === 'configured_initialized';
  const isExternalPartner = role === 'Vendor' || role === 'Sub-Vendor';
  const canReadRateCards = can('rate_cards', 'read') && !isExternalPartner;
  const canCreateRateCards = can('rate_cards', 'create') && !isExternalPartner;
  const canUpdateRateCards = can('rate_cards', 'update') && !isExternalPartner;
  const canApproveRateCards = can('rate_cards', 'approve') && !isExternalPartner;
  const canDeleteRateCards = can('rate_cards', 'delete') && isSuperAdmin;

  const [activeTab, setActiveTab] = useState<ActiveTab>('rate_cards');

  // Master reference records (Sites, Clients, Vendors, Sub-Vendors)
  const [sites, setSites] = useState<SiteRecord[]>(() =>
    isFirestoreLive ? [] : normalizeSiteFallback()
  );
  const [clients, setClients] = useState<ClientRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_CLIENTS.map((c) => normalizeClientRecord(c.id, c as unknown as Record<string, unknown>))
  );
  const [vendors, setVendors] = useState<VendorRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_VENDORS.map((v) => normalizeVendorRecord(v.id, v as unknown as Record<string, unknown>))
  );
  const [subVendors, setSubVendors] = useState<SubVendorRecord[]>(() =>
    isFirestoreLive
      ? []
      : DEMO_SUB_VENDORS.map((sv) =>
          normalizeSubVendorRecord(sv.id, sv as unknown as Record<string, unknown>)
        )
  );
  const [liveRateCards, setLiveRateCards] = useState<RateCardRecord[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isFirestoreLive ? 'idle' : 'offline');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [loadingCards, setLoadingCards] = useState<boolean>(isFirestoreLive && canReadRateCards);
  const [syncNonce, setSyncNonce] = useState<number>(0);

  // Filters for Rate Cards table
  const [searchQuery, setSearchQuery] = useState('');
  const [rcSiteFilter, setRcSiteFilter] = useState('All');
  const [rcTypeFilter, setRcTypeFilter] = useState<'All' | RateCardType>('All');
  const [rcStatusFilter, setRcStatusFilter] = useState<'All' | RateCardStatus>('All');
  const [rcVehicleFilter, setRcVehicleFilter] = useState('All');
  const [rcDateFilter, setRcDateFilter] = useState('');

  // Create / Edit Rate Card modal state
  const [rcModalOpen, setRcModalOpen] = useState(false);
  const [rcEditing, setRcEditing] = useState<RateCardRecord | null>(null);
  const [rcDraft, setRcDraft] = useState<RateCardFormDraft>(() => emptyRateCardDraft('site-1'));
  const [rcFormError, setRcFormError] = useState<string | null>(null);
  const [rcSaving, setRcSaving] = useState(false);
  const [confirmActivateDraft, setConfirmActivateDraft] = useState(false);

  // View / Detail / Versions / Status Change / Delete modals
  const [viewingCard, setViewingCard] = useState<RateCardRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'slabs' | 'guard' | 'versions'>('overview');
  const [cardVersions, setCardVersions] = useState<RateCardVersionRecord[]>([]);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [statusToggleTarget, setStatusToggleTarget] = useState<{
    card: RateCardRecord;
    nextStatus: 'ACTIVE' | 'INACTIVE';
  } | null>(null);
  const [deleteCardTarget, setDeleteCardTarget] = useState<RateCardRecord | null>(null);

  // Calculation Simulator state
  const [simSiteId, setSimSiteId] = useState('');
  const [simRateType, setSimRateType] = useState<RateCardType>('CLIENT_BILLING');
  const [simPartyId, setSimPartyId] = useState('');
  const [simDate, setSimDate] = useState(new Date().toISOString().slice(0, 10));
  const [simVehicleType, setSimVehicleType] = useState('Sedan');
  const [simVehicleCategory, setSimVehicleCategory] = useState('');
  const [simKm, setSimKm] = useState('45');
  const [simBaseKm, setSimBaseKm] = useState('40');
  const [simHours, setSimHours] = useState('8');
  const [simHasGuardRoute, setSimHasGuardRoute] = useState(true);
  const [simGuardTrips, setSimGuardTrips] = useState('1');
  const [simIncludeDraftDemo, setSimIncludeDraftDemo] = useState(false);
  const [simResult, setSimResult] = useState<RateCardSimulationResult | null>(null);

  // Legacy Quick Slab Matrix states (preserved with Guard Route enhancement)
  const [quickSiteFilter, setQuickSiteFilter] = useState('All');
  const [quickCabTypeFilter, setQuickCabTypeFilter] = useState('All');
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickEditing, setQuickEditing] = useState<RateSlabRecord | null>(null);
  const [quickViewing, setQuickViewing] = useState<RateSlabRecord | null>(null);
  const [quickDeleteTarget, setQuickDeleteTarget] = useState<RateSlabRecord | null>(null);
  const [quickForm, setQuickForm] = useState<SlabFormState>(() =>
    emptyQuickSlabForm(DEMO_SITES[0].siteName)
  );
  const [activeCabType, setActiveCabType] = useState<string>('Sedan');
  const [customCabTypeInput, setCustomCabTypeInput] = useState('');
  const [customCabTypeHint, setCustomCabTypeHint] = useState<string | null>(null);
  const customCabInputRef = useRef<HTMLInputElement | null>(null);

  // Lookup maps
  const lookups: RateCardLookupMaps = useMemo(() => {
    const siteNamesById: Record<string, string> = {};
    for (const s of normalizeSiteFallback()) siteNamesById[s.id] = s.siteName;
    for (const s of sites) siteNamesById[s.siteId ?? s.id] = s.siteName;

    const clientNamesById: Record<string, string> = {};
    for (const c of clients) clientNamesById[c.clientId ?? c.id] = c.clientName;

    const vendorNamesById: Record<string, string> = {};
    for (const v of vendors) vendorNamesById[v.vendorId ?? v.id] = v.vendorName;

    const subVendorNamesById: Record<string, string> = {};
    for (const sv of subVendors) subVendorNamesById[sv.subVendorId ?? sv.id] = sv.subVendorName;

    return { siteNamesById, clientNamesById, vendorNamesById, subVendorNamesById };
  }, [sites, clients, vendors, subVendors]);

  const lookupsRef = useRef(lookups);
  lookupsRef.current = lookups;

  const userScopeKey = `${userProfile?.uid ?? ''}|${userProfile?.role ?? ''}|${String(
    userProfile?.active ?? false
  )}|${(userProfile?.siteIds ?? []).join(',')}`;

  // Subscribe Sites, Clients, Vendors, Sub-Vendors, and Rate Cards
  useEffect(() => {
    if (!isFirestoreLive || !canReadRateCards || !userProfile || !firebaseUser) {
      if (!isFirestoreLive) {
        setLoadingCards(false);
        setSyncStatus('offline');
      }
      return;
    }

    setLoadingCards(true);
    setSyncError(null);

    const unsubSites = subscribePermittedSites(
      userProfile,
      (liveSites) => setSites(liveSites),
      () => setSites((prev) => (prev.length > 0 ? prev : normalizeSiteFallback()))
    );

    const unsubClients = subscribePermittedClients(
      userProfile,
      lookupsRef.current.siteNamesById,
      (items) => setClients(items),
      () => {}
    );

    const unsubVendors = subscribePermittedVendors(
      userProfile,
      lookupsRef.current.siteNamesById,
      (items) => setVendors(items),
      () => {}
    );

    const unsubSubVendors = subscribePermittedSubVendors(
      userProfile,
      lookupsRef.current.siteNamesById,
      lookupsRef.current.vendorNamesById,
      (items) => setSubVendors(items),
      () => {}
    );

    const unsubCards = subscribePermittedRateCards(
      userProfile,
      lookupsRef.current,
      (cards, meta) => {
        setLiveRateCards(cards);
        setLoadingCards(false);
        setSyncError(null);
        setSyncStatus(
          meta.hasPendingWrites ? 'saving' : meta.fromCache ? 'offline' : 'synced'
        );
      },
      (errMessage) => {
        setLiveRateCards([]);
        setLoadingCards(false);
        setSyncStatus('error');
        setSyncError(errMessage);
      }
    );

    return () => {
      unsubSites();
      unsubClients();
      unsubVendors();
      unsubSubVendors();
      unsubCards();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirestoreLive, canReadRateCards, firebaseUser?.uid, userScopeKey, syncNonce]);

  // Versions listener when Detail Modal opens
  useEffect(() => {
    if (!viewingCard || !isFirestoreLive || !userProfile) {
      setCardVersions([]);
      setVersionsError(null);
      return;
    }
    const unsub = subscribeRateCardVersions(
      viewingCard,
      userProfile,
      (versions) => {
        setCardVersions(versions);
        setVersionsError(null);
      },
      (err) => setVersionsError(err)
    );
    return () => unsub();
  }, [viewingCard, isFirestoreLive, userProfile]);

  const permittedSites = useMemo(() => {
    const base = sites.length > 0 || isFirestoreLive ? sites : normalizeSiteFallback();
    return base.filter((s) => isSuperAdmin || canSite(s.siteId ?? s.id) || canSite(s.siteName));
  }, [sites, isFirestoreLive, isSuperAdmin, canSite]);

  const activePermittedSites = useMemo(
    () => permittedSites.filter((s) => s.active ?? s.status === 'Active'),
    [permittedSites]
  );

  // Set initial simulator site once sites arrive
  useEffect(() => {
    if (!simSiteId && activePermittedSites.length > 0) {
      setSimSiteId(activePermittedSites[0].siteId ?? activePermittedSites[0].id);
    }
  }, [simSiteId, activePermittedSites]);

  // All displayed Rate Cards with resolved names and dynamic expiry evaluation
  const rateCards = useMemo(() => {
    const raw = isFirestoreLive ? liveRateCards : localCards;
    return raw.map((rc) => ({
      ...normalizeRateCardRecord(rc.id, rc as unknown as Record<string, unknown>, lookups),
      status: resolveEffectiveRateCardStatus(rc),
    }));
  }, [isFirestoreLive, liveRateCards, localCards, lookups]);

  const filteredRateCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rateCards.filter((rc) => {
      const matchesScope = isSuperAdmin || canSite(rc.siteId) || canSite(rc.siteName);
      if (!matchesScope) return false;
      if (rcSiteFilter !== 'All' && rc.siteId !== rcSiteFilter) return false;
      if (rcTypeFilter !== 'All' && rc.rateType !== rcTypeFilter) return false;
      if (rcStatusFilter !== 'All' && rc.status !== rcStatusFilter) return false;
      if (
        rcVehicleFilter !== 'All' &&
        (rc.vehicleType || '').toLowerCase() !== rcVehicleFilter.toLowerCase()
      ) {
        return false;
      }
      if (rcDateFilter.trim()) {
        if (rc.effectiveFrom > rcDateFilter.trim()) return false;
        if (rc.effectiveTo && rc.effectiveTo < rcDateFilter.trim()) return false;
      }
      if (q) {
        const hay = `${rc.rateCardCode} ${rc.rateCardName} ${rc.partyName} ${rc.siteName} ${
          rc.vehicleType ?? ''
        } ${rc.vehicleCategory ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    rateCards,
    isSuperAdmin,
    canSite,
    rcSiteFilter,
    rcTypeFilter,
    rcStatusFilter,
    rcVehicleFilter,
    rcDateFilter,
    searchQuery,
  ]);

  // Summary metrics
  const metrics = useMemo(() => {
    if (syncError) {
      return { total: '—', activeClients: '—', activePayables: '—', guardEnabled: '—' };
    }
    const scoped = rateCards.filter((rc) => isSuperAdmin || canSite(rc.siteId));
    return {
      total: String(scoped.length),
      activeClients: String(
        scoped.filter((rc) => rc.rateType === 'CLIENT_BILLING' && rc.status === 'ACTIVE').length
      ),
      activePayables: String(
        scoped.filter(
          (rc) =>
            (rc.rateType === 'VENDOR_PAYABLE' || rc.rateType === 'SUBVENDOR_PAYABLE') &&
            rc.status === 'ACTIVE'
        ).length
      ),
      guardEnabled: String(scoped.filter((rc) => rc.guardRouteEnabled).length),
    };
  }, [rateCards, syncError, isSuperAdmin, canSite]);

  // Dynamic Partner dropdown options filtered to chosen Site
  const siteClients = useMemo(() => {
    return clients.filter((c) => {
      if (c.active === false || c.status === 'Inactive') return false;
      if (!rcDraft.siteId) return true;
      const cSites = c.siteIds ?? (c.siteId ? [c.siteId] : []);
      return cSites.length === 0 || cSites.includes(rcDraft.siteId);
    });
  }, [clients, rcDraft.siteId]);

  const siteVendors = useMemo(() => {
    return vendors.filter((v) => {
      if (v.active === false || v.status === 'Inactive') return false;
      if (!rcDraft.siteId) return true;
      const vSites = v.permittedSiteIds ?? v.siteIds ?? [];
      return vSites.length === 0 || vSites.includes(rcDraft.siteId);
    });
  }, [vendors, rcDraft.siteId]);

  const siteSubVendors = useMemo(() => {
    return subVendors.filter((sv) => {
      if (sv.active === false || sv.status === 'Inactive') return false;
      if (!rcDraft.siteId) return true;
      const svSites = sv.permittedSiteIds ?? sv.siteIds ?? [];
      return svSites.length === 0 || svSites.includes(rcDraft.siteId);
    });
  }, [subVendors, rcDraft.siteId]);

  // Simulator partner options filtered to simSiteId
  const simPartnerOptions = useMemo(() => {
    if (simRateType === 'CLIENT_BILLING') {
      return clients
        .filter((c) => {
          const cSites = c.siteIds ?? (c.siteId ? [c.siteId] : []);
          return !simSiteId || cSites.length === 0 || cSites.includes(simSiteId);
        })
        .map((c) => ({ id: c.clientId ?? c.id, name: c.clientName }));
    }
    if (simRateType === 'VENDOR_PAYABLE') {
      return vendors
        .filter((v) => {
          const vSites = v.permittedSiteIds ?? v.siteIds ?? [];
          return !simSiteId || vSites.length === 0 || vSites.includes(simSiteId);
        })
        .map((v) => ({ id: v.vendorId ?? v.id, name: v.vendorName }));
    }
    return subVendors
      .filter((sv) => {
        const svSites = sv.permittedSiteIds ?? sv.siteIds ?? [];
        return !simSiteId || svSites.length === 0 || svSites.includes(simSiteId);
      })
      .map((sv) => ({ id: sv.subVendorId ?? sv.id, name: sv.subVendorName }));
  }, [simRateType, simSiteId, clients, vendors, subVendors]);

  useEffect(() => {
    if (simPartnerOptions.length > 0 && !simPartnerOptions.some((p) => p.id === simPartyId)) {
      setSimPartyId(simPartnerOptions[0].id);
    } else if (simPartnerOptions.length === 0) {
      setSimPartyId('');
    }
  }, [simPartnerOptions, simPartyId]);

  // Live Slab gap & validation check inside Rate Card modal
  const liveSlabDiagnostic = useMemo(() => {
    if (rcDraft.calculationMethod !== 'SLAB_BASED') return null;
    return validateRateCardSlabsTS(rcDraft.slabs, rcDraft.slabEvaluationMode);
  }, [rcDraft.calculationMethod, rcDraft.slabs, rcDraft.slabEvaluationMode]);

  function openCreateRateCardModal() {
    const defaultSite =
      activePermittedSites[0]?.siteId ?? activePermittedSites[0]?.id ?? 'site-1';
    setRcEditing(null);
    setRcDraft(emptyRateCardDraft(defaultSite));
    setRcFormError(null);
    setRcModalOpen(true);
  }

  function openEditRateCardModal(card: RateCardRecord) {
    setRcEditing(card);
    setRcDraft(cardToDraft(card));
    setRcFormError(null);
    setRcModalOpen(true);
  }

  function openNewVersionModal(card: RateCardRecord) {
    setRcEditing(null);
    setRcDraft(buildNewVersionDraftFromCard(card));
    setRcFormError(null);
    setRcModalOpen(true);
  }

  function addSlabRow() {
    setRcDraft((prev) => {
      const last = prev.slabs[prev.slabs.length - 1];
      const nextMin =
        last && last.maximumValue !== null
          ? prev.slabEvaluationMode === 'INCREMENTAL'
            ? last.maximumValue
            : last.maximumValue + 1
          : 0;
      return {
        ...prev,
        slabs: [
          ...prev.slabs,
          {
            slabId: `slab-row-${prev.slabs.length + 1}`,
            label: `Slab ${prev.slabs.length + 1}`,
            minimumValue: nextMin,
            maximumValue: null,
            fixedAmount: null,
            rateAmount: null,
            calculationType: 'PER_KM',
            additionalRules: '',
          },
        ],
      };
    });
  }

  function updateSlabRow(index: number, patch: Partial<RateCardSlabItem>) {
    setRcDraft((prev) => ({
      ...prev,
      slabs: prev.slabs.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    }));
  }

  function removeSlabRow(index: number) {
    setRcDraft((prev) => ({
      ...prev,
      slabs: prev.slabs.filter((_, idx) => idx !== index),
    }));
  }

  async function executeSaveRateCard(targetStatus: RateCardStatus) {
    const draftToSave: RateCardFormDraft = {
      ...rcDraft,
      status: targetStatus,
    };

    const validation = validateRateCardDraftTS(
      draftToSave,
      rateCards,
      { sites, clients, vendors, subVendors },
      Boolean(rcEditing),
      targetStatus
    );

    if (!validation.valid) {
      setRcFormError(validation.error ?? 'Please correct validation errors before saving.');
      return;
    }

    if (!isFirestoreLive || !userProfile) {
      const code = validation.normalizedCode!;
      const partyName =
        draftToSave.rateType === 'CLIENT_BILLING'
          ? lookups.clientNamesById[draftToSave.clientId] || draftToSave.clientId
          : draftToSave.rateType === 'VENDOR_PAYABLE'
            ? lookups.vendorNamesById[draftToSave.vendorId] || draftToSave.vendorId
            : lookups.subVendorNamesById[draftToSave.subVendorId] || draftToSave.subVendorId;
      const newCard: RateCardRecord = {
        id: rcEditing?.id ?? `rc-${Date.now()}`,
        rateCardId: rcEditing?.rateCardId ?? rcEditing?.id ?? `rc-${Date.now()}`,
        rateCardName: draftToSave.rateCardName.trim(),
        rateCardCode: code,
        siteId: draftToSave.siteId,
        siteName: lookups.siteNamesById[draftToSave.siteId] ?? draftToSave.siteId,
        rateType: draftToSave.rateType,
        clientId: draftToSave.rateType === 'CLIENT_BILLING' ? draftToSave.clientId : null,
        vendorId: draftToSave.rateType === 'VENDOR_PAYABLE' ? draftToSave.vendorId : null,
        subVendorId: draftToSave.rateType === 'SUBVENDOR_PAYABLE' ? draftToSave.subVendorId : null,
        partyName,
        vehicleType: draftToSave.vehicleType.trim(),
        vehicleCategory: draftToSave.vehicleCategory.trim(),
        calculationMethod: draftToSave.calculationMethod,
        fixedTripAmount: parseNumericInput(draftToSave.fixedTripAmount),
        perKmRate: parseNumericInput(draftToSave.perKmRate),
        kmCalculationBasis: draftToSave.kmCalculationBasis,
        hourlyRate: parseNumericInput(draftToSave.hourlyRate),
        minimumBillableHours: parseNumericInput(draftToSave.minimumBillableHours),
        additionalHourRate: parseNumericInput(draftToSave.additionalHourRate),
        packageAmount: parseNumericInput(draftToSave.packageAmount),
        packageIncludedKm: parseNumericInput(draftToSave.packageIncludedKm),
        packageIncludedHours: parseNumericInput(draftToSave.packageIncludedHours),
        packageExtraKmRate: parseNumericInput(draftToSave.packageExtraKmRate),
        packageExtraHourRate: parseNumericInput(draftToSave.packageExtraHourRate),
        slabEvaluationMode: draftToSave.slabEvaluationMode,
        slabs: draftToSave.slabs,
        guardRouteEnabled: draftToSave.guardRouteEnabled,
        guardRouteAmount: parseNumericInput(draftToSave.guardRouteAmount),
        guardRouteNotes: draftToSave.guardRouteNotes.trim(),
        effectiveFrom: draftToSave.effectiveFrom,
        effectiveTo: draftToSave.effectiveTo.trim(),
        status: targetStatus,
        versionNumber: rcEditing ? (rcEditing.versionNumber || 1) + 1 : draftToSave.versionNumber || 1,
        previousVersionId: draftToSave.previousVersionId ?? null,
        isDemoPlaceholder: Boolean(draftToSave.isDemoPlaceholder),
      };

      setLocalCards((prev) =>
        rcEditing ? prev.map((x) => (x.id === rcEditing.id ? newCard : x)) : [newCard, ...prev]
      );
      setRcModalOpen(false);
      setConfirmActivateDraft(false);
      onToast({
        title: rcEditing ? 'Rate card updated (local preview)' : 'Rate card created (local preview)',
        message: `${newCard.rateCardCode} saved with status ${targetStatus}.`,
        type: 'success',
      });
      return;
    }

    setRcSaving(true);
    setRcFormError(null);
    try {
      const saved = await saveRateCardWithAudit({
        actor: userProfile,
        draft: draftToSave,
        isEdit: Boolean(rcEditing),
        previousCard: rcEditing,
        existingCards: rateCards,
        lookups,
        refs: { sites, clients, vendors, subVendors },
      });
      setRcModalOpen(false);
      setConfirmActivateDraft(false);
      onToast({
        title: targetStatus === 'ACTIVE' ? 'Rate card activated' : 'Rate card saved',
        message: `${saved.rateCardCode} (v${saved.versionNumber}) persisted to Firestore.`,
        type: 'success',
      });
    } catch (err) {
      setRcFormError(err instanceof Error ? err.message : 'Unable to save rate card.');
    } finally {
      setRcSaving(false);
    }
  }

  async function handleConfirmStatusTransition() {
    if (!statusToggleTarget) return;
    const { card, nextStatus } = statusToggleTarget;

    if (!isFirestoreLive || !userProfile) {
      const validation = validateRateCardDraftTS(
        cardToDraft(card),
        rateCards,
        { sites, clients, vendors, subVendors },
        true,
        nextStatus
      );
      if (!validation.valid) {
        onToast({
          title: 'Cannot change rate card status',
          message: validation.error ?? 'Validation failed.',
          type: 'error',
        });
        setStatusToggleTarget(null);
        return;
      }
      setLocalCards((prev) =>
        prev.map((x) =>
          x.id === card.id
            ? { ...x, status: nextStatus, versionNumber: (x.versionNumber || 1) + 1 }
            : x
        )
      );
      setStatusToggleTarget(null);
      onToast({
        title: nextStatus === 'ACTIVE' ? 'Rate card activated' : 'Rate card deactivated',
        message: `${card.rateCardCode} is now ${nextStatus}.`,
        type: 'success',
      });
      return;
    }

    try {
      await transitionRateCardStatusWithAudit({
        actor: userProfile,
        card,
        nextStatus,
        existingCards: rateCards,
        lookups,
        refs: { sites, clients, vendors, subVendors },
      });
      onToast({
        title: nextStatus === 'ACTIVE' ? 'Rate card activated' : 'Rate card deactivated',
        message: `${card.rateCardCode} updated and version snapshot recorded.`,
        type: 'success',
      });
    } catch (err) {
      onToast({
        title: 'Status change failed',
        message: err instanceof Error ? err.message : 'Unable to update status.',
        type: 'error',
      });
    } finally {
      setStatusToggleTarget(null);
    }
  }

  async function handleConfirmDeleteRateCard() {
    if (!deleteCardTarget) return;
    if (!isFirestoreLive || !userProfile) {
      setLocalCards((prev) => prev.filter((x) => x.id !== deleteCardTarget.id));
      onToast({
        title: 'Draft deleted',
        message: `${deleteCardTarget.rateCardCode} removed.`,
        type: 'info',
      });
      setDeleteCardTarget(null);
      return;
    }
    try {
      await safeDeleteRateCardWithAudit(userProfile, deleteCardTarget);
      onToast({
        title: 'Draft deleted',
        message: `${deleteCardTarget.rateCardCode} deleted cleanly.`,
        type: 'success',
      });
    } catch (err) {
      onToast({
        title: 'Delete blocked',
        message: err instanceof Error ? err.message : 'Unable to delete rate card.',
        type: 'error',
      });
    } finally {
      setDeleteCardTarget(null);
    }
  }

  function handleRunSimulation() {
    const selection = selectApplicableRateCardTS(rateCards, {
      siteId: simSiteId,
      rateType: simRateType,
      partyId: simPartyId,
      tripDate: simDate,
      vehicleType: simVehicleType,
      vehicleCategory: simVehicleCategory,
      includeDraftDemo: simIncludeDraftDemo,
    });
    if (!selection.found || !selection.rateCard) {
      setSimResult({
        ok: false,
        isSimulation: true,
        code: selection.code,
        error: selection.error,
      });
      return;
    }
    const calc = calculateRateCardSimulationTS(selection.rateCard, {
      vehicleType: simVehicleType,
      vehicleCategory: simVehicleCategory,
      kilometres: Number(simKm) || 0,
      baseKm: Number(simBaseKm) || 0,
      hours: Number(simHours) || 0,
      hasGuardRoute: simHasGuardRoute,
      guardRouteTrips: simHasGuardRoute ? Number(simGuardTrips) || 1 : 0,
    });
    setSimResult(calc);
  }

  // Legacy Quick Slab Matrix handlers (kept backward compatible + Guard Route)
  const scopedSlabs = filterByScope('rate_cards', slabs, (s) => ({
    siteIdOrName: sites.find((site) => site.siteName === s.siteName)?.siteId ?? s.siteName,
  })).filter((s) => {
    const matchesSite = quickSiteFilter === 'All' || s.siteName === quickSiteFilter;
    const matchesCabType =
      quickCabTypeFilter === 'All' ||
      (s.cabTypeRates ?? []).some(
        (entry) =>
          entry.cabType.toLowerCase() === quickCabTypeFilter.toLowerCase() &&
          hasAnyCabTypeRates(entry)
      );
    return matchesSite && matchesCabType;
  });

  function openQuickCreateModal() {
    setQuickEditing(null);
    setQuickForm(
      emptyQuickSlabForm(
        activePermittedSites[0]?.siteName ?? DEMO_SITES[0].siteName
      )
    );
    setActiveCabType('Sedan');
    setQuickModalOpen(true);
  }

  function openQuickEditModal(slab: RateSlabRecord) {
    setQuickEditing(slab);
    const existingEntries =
      slab.cabTypeRates && slab.cabTypeRates.length > 0
        ? slab.cabTypeRates
        : createDefaultCabTypeRatesList();
    setQuickForm({
      siteName: slab.siteName,
      slabName: slab.slabName,
      minKm: slab.minKm,
      maxKm: slab.maxKm,
      effectiveDate: slab.effectiveDate,
      status: slab.status,
      cabTypeDrafts: existingEntries.map(toDraft),
    });
    setActiveCabType(existingEntries[0]?.cabType ?? 'Sedan');
    setQuickModalOpen(true);
  }

  function updateQuickCabDraftField(
    cabType: string,
    field: keyof Omit<CabTypeDraft, 'cabType'>,
    value: string
  ) {
    setQuickForm((prev) => ({
      ...prev,
      cabTypeDrafts: prev.cabTypeDrafts.map((entry) =>
        entry.cabType === cabType ? { ...entry, [field]: value } : entry
      ),
    }));
  }

  function handleAddCustomCabType() {
    const clean = customCabTypeInput.trim();
    if (!clean) {
      setCustomCabTypeHint('Enter a cab type name (e.g., EV Sedan) before clicking Add.');
      customCabInputRef.current?.focus();
      return;
    }
    const existing = quickForm.cabTypeDrafts.find(
      (entry) => entry.cabType.toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      setActiveCabType(existing.cabType);
      setCustomCabTypeInput('');
      setCustomCabTypeHint(`Switched to "${existing.cabType}".`);
      return;
    }
    const newDraft = toDraft(createEmptyCabTypeMatrix(clean));
    setQuickForm((prev) => ({ ...prev, cabTypeDrafts: [...prev.cabTypeDrafts, newDraft] }));
    setActiveCabType(clean);
    setCustomCabTypeInput('');
    setCustomCabTypeHint(null);
  }

  function handleSaveQuickSlab() {
    if (!quickForm.slabName.trim()) {
      onToast({ title: 'Validation error', message: 'Enter a slab name.', type: 'error' });
      return;
    }
    const cabTypeRates = quickForm.cabTypeDrafts.map(toMatrix);
    const configured = cabTypeRates.filter(hasAnyCabTypeRates);
    const primary = configured[0] ?? cabTypeRates[0];
    const nextRecord: RateSlabRecord = {
      id: quickEditing ? quickEditing.id : `slab-${Date.now()}`,
      siteName: quickForm.siteName,
      slabName: quickForm.slabName.trim(),
      cabCategory: configured.map((c) => c.cabType).join(', ') || primary.cabType,
      cabTypeRates,
      minKm: quickForm.minKm.trim() || '0',
      maxKm: quickForm.maxKm.trim() || 'Open',
      clientRates: primary.clientRates,
      vendorRates: primary.vendorRates,
      subVendorRates: primary.subVendorRates,
      effectiveDate: quickForm.effectiveDate || '2026-12-01',
      isDemoPlaceholder: true,
      status: quickForm.status,
    };
    setSlabs((prev) =>
      quickEditing ? prev.map((s) => (s.id === quickEditing.id ? nextRecord : s)) : [nextRecord, ...prev]
    );
    setQuickModalOpen(false);
    onToast({
      title: quickEditing ? 'Quick rate slab updated' : 'Quick rate slab created',
      message: `Guard Route & tier rates saved for ${nextRecord.siteName}.`,
      type: 'success',
    });
  }

  // Table columns for Rate Cards
  const rateCardColumns: ColumnDef<RateCardRecord>[] = [
    {
      key: 'code',
      header: 'Code / Version',
      render: (r) => (
        <div>
          <p className="text-xs font-mono font-semibold text-slate-900 tabular-nums">
            {r.rateCardCode}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            v{r.versionNumber}
            {r.isDemoPlaceholder ? ' · Demo Template' : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Rate Card & Method',
      render: (r) => (
        <div className="max-w-[230px]">
          <button
            type="button"
            onClick={() => {
              setDetailTab('overview');
              setViewingCard(r);
            }}
            className="text-left text-xs font-semibold text-slate-900 hover:text-teal-700 hover:underline truncate block max-w-full"
          >
            {r.rateCardName}
          </button>
          <p className="text-[11px] text-slate-500">
            {getCalculationMethodLabel(r.calculationMethod)}
            {r.calculationMethod === 'SLAB_BASED' && r.slabs.length > 0
              ? ` (${r.slabs.length} slabs)`
              : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'rateType',
      header: 'Rate Type / Partner',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-800">
            {getRateCardTypeLabel(r.rateType)}
          </p>
          <p className="text-[11px] text-slate-500 truncate max-w-[170px]">{r.partyName}</p>
        </div>
      ),
    },
    {
      key: 'site',
      header: 'Site & Vehicle',
      render: (r) => (
        <div>
          <p className="text-xs text-slate-800">{r.siteName}</p>
          <p className="text-[11px] text-slate-500">
            {r.vehicleType || 'All Vehicle Types'}
            {r.vehicleCategory ? ` · ${r.vehicleCategory}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'guardRoute',
      header: 'Guard Route',
      render: (r) => (
        <div className="tabular-nums">
          {r.guardRouteEnabled ? (
            <span className="text-xs font-medium text-slate-900">
              {r.guardRouteAmount !== null && r.guardRouteAmount !== undefined
                ? `${formatINR(r.guardRouteAmount)} / trip`
                : 'Enabled (Pending Rate)'}
            </span>
          ) : (
            <span className="text-xs text-slate-400">Disabled</span>
          )}
        </div>
      ),
    },
    {
      key: 'effective',
      header: 'Effective Window',
      render: (r) => (
        <div className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
          {formatDateIST(r.effectiveFrom)} →{' '}
          {r.effectiveTo ? formatDateIST(r.effectiveTo) : 'Open'}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusText status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setDetailTab('overview');
              setViewingCard(r);
            }}
            className="text-teal-700 hover:underline font-medium"
          >
            View
          </button>
          {canUpdateRateCards && (
            <button
              type="button"
              onClick={() => openEditRateCardModal(r)}
              className="text-slate-600 hover:text-slate-900"
              title="Edit Rate Card"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {canApproveRateCards && !r.isDemoPlaceholder && r.status !== 'EXPIRED' && (
            <button
              type="button"
              onClick={() =>
                setStatusToggleTarget({
                  card: r,
                  nextStatus: r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                })
              }
              className={
                r.status === 'ACTIVE'
                  ? 'text-amber-700 hover:text-amber-900'
                  : 'text-emerald-700 hover:text-emerald-900'
              }
              title={r.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
            >
              <Power className="w-3.5 h-3.5" />
            </button>
          )}
          {canDeleteRateCards && r.status === 'DRAFT' && !r.isDemoPlaceholder && (
            <button
              type="button"
              onClick={() => setDeleteCardTarget(r)}
              className="text-red-600 hover:text-red-800"
              title="Delete Draft"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  // Quick Slab Matrix columns
  const quickSlabColumns: ColumnDef<RateSlabRecord>[] = [
    {
      key: 'slab',
      header: 'Slab & Site',
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.slabName}</p>
          <p className="text-xs text-slate-500">
            {r.siteName} · {r.minKm}–{r.maxKm} KM
          </p>
        </div>
      ),
    },
    {
      key: 'cabCategory',
      header: 'Configured Cab Types',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-0.5 text-xs">
            {entries.map((entry) => (
              <div key={entry.cabType} className="text-slate-800 font-medium">
                {entry.cabType}
              </div>
            ))}
          </div>
        );
      },
    },
    {
      key: 'client',
      header: 'Client + Guard Route',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-0.5 text-xs tabular-nums">
            {entries.map((entry) => (
              <div key={entry.cabType} className="text-slate-700">
                {formatRateTierSummary(entry.clientRates)}
              </div>
            ))}
          </div>
        );
      },
    },
    {
      key: 'vendor',
      header: 'Vendor + Guard Route',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-0.5 text-xs tabular-nums">
            {entries.map((entry) => (
              <div key={entry.cabType} className="text-slate-700">
                {formatRateTierSummary(entry.vendorRates)}
              </div>
            ))}
          </div>
        );
      },
    },
    {
      key: 'subVendor',
      header: 'Sub-Vendor + Guard Route',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-0.5 text-xs tabular-nums">
            {entries.map((entry) => (
              <div key={entry.cabType} className="text-slate-700">
                {formatRateTierSummary(entry.subVendorRates)}
              </div>
            ))}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusText status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setQuickViewing(r)}
            className="text-teal-700 hover:underline font-medium"
          >
            View
          </button>
          {canUpdateRateCards && (
            <button
              type="button"
              onClick={() => openQuickEditModal(r)}
              className="text-slate-600 hover:text-slate-900"
              title="Edit Quick Slab"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {canDeleteRateCards && (
            <button
              type="button"
              onClick={() => setQuickDeleteTarget(r)}
              className="text-red-600 hover:text-red-800"
              title="Delete"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const activeDraftCab =
    quickForm.cabTypeDrafts.find((d) => d.cabType === activeCabType) ??
    quickForm.cabTypeDrafts[0];

  if (!canReadRateCards) {
    return (
      <div>
        <PageHeader
          title="Rate Cards & Slab Management"
          description="Site-wise Client Billing, Vendor Payable, Sub-Vendor Payable rate cards and Guard Route charges."
        />
        <div className="bg-red-50 border border-red-200 rounded-md p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-red-900">Access Restricted</p>
            <p className="text-xs text-red-800 mt-1">
              Your account role ({role}) is not permitted to inspect commercial client, vendor, or
              sub-vendor rate cards. Contact Super Admin if access is required.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Rate Cards & Slab Management"
        description="Site-wise Client Billing, Vendor Payable, and Sub-Vendor Payable rate cards with Guard Route charges and calculation simulation."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {isFirestoreLive && (
              <>
                <SyncStatusBadge status={syncStatus} errorMessage={syncError} />
                <button
                  type="button"
                  onClick={() => setSyncNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </>
            )}
            {activeTab === 'quick_slabs' && canCreateRateCards && (
              <button
                type="button"
                onClick={openQuickCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 text-white text-sm font-medium rounded-md hover:bg-teal-800"
              >
                <Plus className="w-4 h-4" />
                Add Quick Slab Matrix
              </button>
            )}
            {activeTab !== 'quick_slabs' && canCreateRateCards && (
              <button
                type="button"
                onClick={openCreateRateCardModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 text-white text-sm font-medium rounded-md hover:bg-teal-800"
              >
                <Plus className="w-4 h-4" />
                Create Rate Card
              </button>
            )}
          </div>
        }
      />

      {/* Error / Permission Notices */}
      {syncError && (
        <div className="mb-4 bg-red-50 border border-red-200 rounded-md px-4 py-3 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div className="text-xs text-red-800">
            <p className="font-semibold">Firestore Rate Card Listener Error</p>
            <p className="mt-0.5">{syncError}</p>
          </div>
        </div>
      )}

      {!canUpdateRateCards && (
        <div className="mb-4 bg-slate-50 border border-slate-200 rounded-md px-4 py-2.5 flex items-center gap-2 text-xs text-slate-700">
          <Shield className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            Read-Only Rate View ({role}): Rate card creation, editing, and activation are
            restricted to Super Admin and Accounts / Finance Team.
          </span>
        </div>
      )}

      {/* Flat Metric Strip (Zero rounded pills / Zero border-l-4) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-md mb-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Permitted Rate Cards
          </p>
          <p className="text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loadingCards ? '...' : metrics.total}
          </p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Active Client Cards
          </p>
          <p className="text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loadingCards ? '...' : metrics.activeClients}
          </p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Active Vendor / Sub-Vendor
          </p>
          <p className="text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loadingCards ? '...' : metrics.activePayables}
          </p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Guard Route Configured
          </p>
          <p className="text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loadingCards ? '...' : metrics.guardEnabled}
          </p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="border-b border-slate-200 mb-4 flex flex-wrap gap-6">
        <button
          type="button"
          onClick={() => setActiveTab('rate_cards')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
            activeTab === 'rate_cards'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Layers className="w-4 h-4" />
          Site-Wise Rate Cards ({filteredRateCards.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('simulator')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
            activeTab === 'simulator'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Calculator className="w-4 h-4" />
          Calculation Simulator
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('quick_slabs')}
          className={`pb-2.5 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
            activeTab === 'quick_slabs'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Quick Slab Matrix ({scopedSlabs.length})
        </button>
      </div>

      {/* TAB 1: Rate Cards Directory */}
      {activeTab === 'rate_cards' && (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 mb-4">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code, name, partner..."
              className="lg:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            />
            <select
              value={rcSiteFilter}
              onChange={(e) => setRcSiteFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Permitted Sites</option>
              {permittedSites.map((s) => (
                <option key={s.id} value={s.siteId ?? s.id}>
                  {s.siteName}
                </option>
              ))}
            </select>
            <select
              value={rcTypeFilter}
              onChange={(e) => setRcTypeFilter(e.target.value as 'All' | RateCardType)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Rate Types</option>
              <option value="CLIENT_BILLING">Client Billing</option>
              <option value="VENDOR_PAYABLE">Vendor Payable</option>
              <option value="SUBVENDOR_PAYABLE">Sub-Vendor Payable</option>
            </select>
            <select
              value={rcStatusFilter}
              onChange={(e) => setRcStatusFilter(e.target.value as 'All' | RateCardStatus)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="DRAFT">DRAFT</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
            <div className="flex gap-2">
              <select
                value={rcVehicleFilter}
                onChange={(e) => setRcVehicleFilter(e.target.value)}
                className="flex-1 px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="All">All Vehicles</option>
                {STANDARD_CAB_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={rcDateFilter}
                onChange={(e) => setRcDateFilter(e.target.value)}
                title="Filter active effective on date"
                className="px-2 py-2 text-xs border border-slate-300 rounded-md bg-white"
              />
            </div>
          </div>

          {!isFirestoreLive && (
            <div className="mb-3 bg-amber-50 border border-amber-200 rounded-md px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Showing Demo Rate Card templates (Status: DRAFT, Preview Only). Demo templates
                contain zero invented tariff figures and cannot be activated for live billing.
              </span>
              {rateCards.length === 0 && (
                <button
                  type="button"
                  onClick={() => setLocalCards(DEMO_RATE_CARDS)}
                  className="text-teal-700 font-medium hover:underline shrink-0"
                >
                  Restore Demo Templates
                </button>
              )}
            </div>
          )}

          <DataTable
            data={filteredRateCards}
            columns={rateCardColumns}
            emptyTitle="No matching site rate cards"
            emptyDescription="Create a new Client, Vendor, or Sub-Vendor rate card, or adjust your site/status filters."
          />
        </div>
      )}

      {/* TAB 2: Calculation Simulator */}
      {activeTab === 'simulator' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Simulation Preview Only — No Financial Document Generated
              </p>
              <p className="mt-0.5">
                Tests site-level rate card lookup, vehicle scope matching, effective date checks,
                calculation formulas, and roster Guard Route addition without saving invoices or bills.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-4 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Simulation Inputs</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Operating Site *
                  </label>
                  <select
                    value={simSiteId}
                    onChange={(e) => setSimSiteId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  >
                    <option value="">Select Site...</option>
                    {permittedSites.map((s) => (
                      <option key={s.id} value={s.siteId ?? s.id}>
                        {s.siteName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rate Card Type *
                  </label>
                  <select
                    value={simRateType}
                    onChange={(e) => setSimRateType(e.target.value as RateCardType)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  >
                    <option value="CLIENT_BILLING">Client Billing</option>
                    <option value="VENDOR_PAYABLE">Vendor Payable</option>
                    <option value="SUBVENDOR_PAYABLE">Sub-Vendor Payable</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {simRateType === 'CLIENT_BILLING'
                      ? 'Client *'
                      : simRateType === 'VENDOR_PAYABLE'
                        ? 'Vendor *'
                        : 'Sub-Vendor *'}
                  </label>
                  <select
                    value={simPartyId}
                    onChange={(e) => setSimPartyId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  >
                    {simPartnerOptions.length === 0 ? (
                      <option value="">No partner assigned to this site</option>
                    ) : (
                      simPartnerOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Trip Date *
                  </label>
                  <input
                    type="date"
                    value={simDate}
                    onChange={(e) => setSimDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cab Vehicle Type
                  </label>
                  <input
                    type="text"
                    value={simVehicleType}
                    onChange={(e) => setSimVehicleType(e.target.value)}
                    placeholder="Sedan / SUV"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vehicle Category (Optional)
                  </label>
                  <input
                    type="text"
                    value={simVehicleCategory}
                    onChange={(e) => setSimVehicleCategory(e.target.value)}
                    placeholder="e.g., AC Sedan"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Billable Kilometres
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={simKm}
                    onChange={(e) => setSimKm(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Base KM (For Base-KM Method)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={simBaseKm}
                    onChange={(e) => setSimBaseKm(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Duty Hours (Hourly / Package)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={simHours}
                    onChange={(e) => setSimHours(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-2">
                <p className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                  Guard Route (Per Roster)
                </p>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={simHasGuardRoute}
                      onChange={(e) => setSimHasGuardRoute(e.target.checked)}
                    />
                    Roster has Guard Route Flag
                  </label>
                  {simHasGuardRoute && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-600">Guard Trips:</span>
                      <input
                        type="number"
                        min="1"
                        value={simGuardTrips}
                        onChange={(e) => setSimGuardTrips(e.target.value)}
                        className="w-20 px-2.5 py-1 text-xs border border-slate-300 rounded-md tabular-nums"
                      />
                    </div>
                  )}
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={simIncludeDraftDemo}
                    onChange={(e) => setSimIncludeDraftDemo(e.target.checked)}
                  />
                  Include Draft / Demo Templates in preview lookup (off for live billing)
                </label>
              </div>

              <button
                type="button"
                onClick={handleRunSimulation}
                className="w-full py-2.5 bg-teal-700 text-white text-sm font-medium rounded-md hover:bg-teal-800 inline-flex items-center justify-center gap-2"
              >
                <Calculator className="w-4 h-4" />
                Run Calculation Simulation
              </button>
            </div>

            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Simulation Result & Formula Breakdown
              </h3>
              {!simResult ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  Enter trip parameters and click Run Calculation Simulation to test strict site-wise
                  rate card matching and Guard Route billing addition.
                </p>
              ) : !simResult.ok ? (
                <div className="bg-red-50 border border-red-200 rounded-md p-4 text-xs text-red-900 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                    Rate Calculation Blocked ({simResult.code ?? 'VALIDATION_ERROR'})
                  </p>
                  <p>{simResult.error}</p>
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Matched Rate Card</span>
                      <span className="font-semibold text-slate-900">
                        {simResult.rateCard?.rateCardCode} (v{simResult.rateCard?.versionNumber})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Rate Type & Partner</span>
                      <span className="font-medium text-slate-800">
                        {simResult.rateCard
                          ? `${getRateCardTypeLabel(simResult.rateCard.rateType)} · ${
                              simResult.rateCard.partyName
                            }`
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Calculation Method</span>
                      <span className="font-medium text-slate-800">
                        {getCalculationMethodLabel(simResult.rateCard?.calculationMethod ?? '')}
                      </span>
                    </div>
                    {simResult.appliedSlab && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Applied Slab</span>
                        <span className="font-medium text-slate-800 tabular-nums">
                          {simResult.appliedSlab.minimumValue}–
                          {simResult.appliedSlab.maximumValue ?? '∞'} (
                          {simResult.appliedSlab.calculationType})
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                    <p className="font-semibold text-slate-700">Step-by-Step Breakdown</p>
                    {(simResult.steps ?? []).map((line, i) => (
                      <p key={i} className="text-slate-600 tabular-nums">
                        {i + 1}. {line}
                      </p>
                    ))}
                  </div>

                  <div className="border-t border-slate-200 pt-3 space-y-1.5 tabular-nums">
                    <div className="flex justify-between text-slate-700">
                      <span>Base Rate Charge</span>
                      <span className="font-medium">
                        {formatINR(simResult.baseCalculatedAmount ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <span>Guard Route (Per Roster)</span>
                      <span className="font-medium">
                        {formatINR(simResult.guardRouteCharge ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm font-semibold text-slate-900 border-t border-slate-200 pt-2">
                      <span>Simulated Total (Excl. Tax/Toll)</span>
                      <span>{formatINR(simResult.totalAmount ?? 0)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Quick Slab Matrix (Billing Modal Shortcut with Guard Route) */}
      {activeTab === 'quick_slabs' && (
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <select
              value={quickSiteFilter}
              onChange={(e) => setQuickSiteFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Permitted Sites</option>
              {permittedSites.map((s) => (
                <option key={s.id} value={s.siteName}>
                  {s.siteName}
                </option>
              ))}
            </select>
            <select
              value={quickCabTypeFilter}
              onChange={(e) => setQuickCabTypeFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="All">All Cab Types</option>
              {STANDARD_CAB_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <DataTable
            data={scopedSlabs}
            columns={quickSlabColumns}
            searchPlaceholder="Search quick slab packages..."
            searchFilter={(r, q) =>
              r.slabName.toLowerCase().includes(q) ||
              r.siteName.toLowerCase().includes(q) ||
              r.cabCategory.toLowerCase().includes(q)
            }
          />
        </div>
      )}

      {/* CREATE / EDIT RATE CARD MODAL */}
      <Modal
        open={rcModalOpen}
        onClose={() => setRcModalOpen(false)}
        title={rcEditing ? `Edit Rate Card — ${rcEditing.rateCardCode}` : 'Create Site Rate Card'}
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          {rcDraft.isDemoPlaceholder && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Demo Placeholder Template: Demo rate cards cannot be activated for live billing.
                Create a configured business rate card with real tariff values instead.
              </span>
            </div>
          )}

          {rcFormError && (
            <div className="bg-red-50 border border-red-200 rounded-md p-3 text-xs text-red-900">
              {rcFormError}
            </div>
          )}

          {/* Core Identity & Party Separation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Rate Card Name *
              </label>
              <input
                type="text"
                value={rcDraft.rateCardName}
                onChange={(e) => setRcDraft({ ...rcDraft, rateCardName: e.target.value })}
                placeholder="e.g., Meridian BLR Sedan Q1 Rate Card"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Rate Card Code *
              </label>
              <input
                type="text"
                value={rcDraft.rateCardCode}
                onChange={(e) =>
                  setRcDraft({ ...rcDraft, rateCardCode: e.target.value.toUpperCase() })
                }
                placeholder="e.g., BLR-CB-MER-01"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Operating Site *
              </label>
              <select
                value={rcDraft.siteId}
                disabled={Boolean(rcEditing)}
                onChange={(e) =>
                  setRcDraft({
                    ...rcDraft,
                    siteId: e.target.value,
                    clientId: '',
                    vendorId: '',
                    subVendorId: '',
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md disabled:bg-slate-100"
              >
                <option value="">Select Active Site...</option>
                {activePermittedSites.map((s) => (
                  <option key={s.id} value={s.siteId ?? s.id}>
                    {s.siteName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Rate Type (Strict Separation) *
              </label>
              <select
                value={rcDraft.rateType}
                disabled={Boolean(rcEditing)}
                onChange={(e) =>
                  setRcDraft({
                    ...rcDraft,
                    rateType: e.target.value as RateCardType,
                    clientId: '',
                    vendorId: '',
                    subVendorId: '',
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md disabled:bg-slate-100"
              >
                <option value="CLIENT_BILLING">Client Billing (Receivable)</option>
                <option value="VENDOR_PAYABLE">Vendor Payable</option>
                <option value="SUBVENDOR_PAYABLE">Sub-Vendor Payable</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {rcDraft.rateType === 'CLIENT_BILLING'
                  ? 'Assigned Client *'
                  : rcDraft.rateType === 'VENDOR_PAYABLE'
                    ? 'Permitted Vendor *'
                    : 'Permitted Sub-Vendor *'}
              </label>
              {rcDraft.rateType === 'CLIENT_BILLING' && (
                <select
                  value={rcDraft.clientId}
                  onChange={(e) => setRcDraft({ ...rcDraft, clientId: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                >
                  <option value="">Select Client for Site...</option>
                  {siteClients.map((c) => (
                    <option key={c.id} value={c.clientId ?? c.id}>
                      {c.clientName}
                    </option>
                  ))}
                </select>
              )}
              {rcDraft.rateType === 'VENDOR_PAYABLE' && (
                <select
                  value={rcDraft.vendorId}
                  onChange={(e) => setRcDraft({ ...rcDraft, vendorId: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                >
                  <option value="">Select Vendor for Site...</option>
                  {siteVendors.map((v) => (
                    <option key={v.id} value={v.vendorId ?? v.id}>
                      {v.vendorName}
                    </option>
                  ))}
                </select>
              )}
              {rcDraft.rateType === 'SUBVENDOR_PAYABLE' && (
                <select
                  value={rcDraft.subVendorId}
                  onChange={(e) => setRcDraft({ ...rcDraft, subVendorId: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                >
                  <option value="">Select Sub-Vendor for Site...</option>
                  {siteSubVendors.map((sv) => (
                    <option key={sv.id} value={sv.subVendorId ?? sv.id}>
                      {sv.subVendorName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Type
                </label>
                <input
                  type="text"
                  value={rcDraft.vehicleType}
                  onChange={(e) => setRcDraft({ ...rcDraft, vehicleType: e.target.value })}
                  placeholder="Sedan / SUV"
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Category (Opt.)
                </label>
                <input
                  type="text"
                  value={rcDraft.vehicleCategory}
                  onChange={(e) => setRcDraft({ ...rcDraft, vehicleCategory: e.target.value })}
                  placeholder="AC / Non-AC"
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Effective From *
              </label>
              <input
                type="date"
                value={rcDraft.effectiveFrom}
                onChange={(e) => setRcDraft({ ...rcDraft, effectiveFrom: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Effective To (Optional)
              </label>
              <input
                type="date"
                value={rcDraft.effectiveTo}
                onChange={(e) => setRcDraft({ ...rcDraft, effectiveTo: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Calculation Method *
              </label>
              <select
                value={rcDraft.calculationMethod}
                onChange={(e) =>
                  setRcDraft({
                    ...rcDraft,
                    calculationMethod: e.target.value as RateCalculationMethod | '',
                  })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              >
                <option value="">Select Calculation Method...</option>
                <option value="FIXED_TRIP">Fixed Trip Rate</option>
                <option value="PER_KM">Per Kilometre Rate</option>
                <option value="SLAB_BASED">Slab-Based Rate</option>
                <option value="HOURLY">Hourly Rate</option>
                <option value="PACKAGE">Package Rate (KM + Hours + Extra)</option>
              </select>
            </div>
          </div>

          {/* Method-Specific Inputs */}
          {rcDraft.calculationMethod === 'FIXED_TRIP' && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fixed Trip Amount (INR ₹ per Trip) *
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={rcDraft.fixedTripAmount}
                onChange={(e) => setRcDraft({ ...rcDraft, fixedTripAmount: e.target.value })}
                placeholder="Enter contracted fixed amount"
                className="w-full sm:w-64 px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
              />
            </div>
          )}

          {rcDraft.calculationMethod === 'PER_KM' && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Per Kilometre Rate (INR ₹ / KM) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rcDraft.perKmRate}
                  onChange={(e) => setRcDraft({ ...rcDraft, perKmRate: e.target.value })}
                  placeholder="Enter per KM rate"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  KM Calculation Basis *
                </label>
                <select
                  value={rcDraft.kmCalculationBasis}
                  onChange={(e) =>
                    setRcDraft({
                      ...rcDraft,
                      kmCalculationBasis: e.target.value as KmCalculationBasis | '',
                    })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="BILLABLE_KM">Billable KM (Approved Total KM)</option>
                  <option value="BASE_KM">Base / Point-to-Point KM</option>
                </select>
              </div>
            </div>
          )}

          {rcDraft.calculationMethod === 'HOURLY' && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hourly Rate (INR ₹ / hr) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rcDraft.hourlyRate}
                  onChange={(e) => setRcDraft({ ...rcDraft, hourlyRate: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Minimum Billable Hours *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={rcDraft.minimumBillableHours}
                  onChange={(e) =>
                    setRcDraft({ ...rcDraft, minimumBillableHours: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Additional Hour Rate (Opt.)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rcDraft.additionalHourRate}
                  onChange={(e) =>
                    setRcDraft({ ...rcDraft, additionalHourRate: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
            </div>
          )}

          {rcDraft.calculationMethod === 'PACKAGE' && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Package Base Amount (INR ₹) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rcDraft.packageAmount}
                  onChange={(e) => setRcDraft({ ...rcDraft, packageAmount: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Included KM *
                </label>
                <input
                  type="number"
                  min="0"
                  value={rcDraft.packageIncludedKm}
                  onChange={(e) => setRcDraft({ ...rcDraft, packageIncludedKm: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Included Hours
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={rcDraft.packageIncludedHours}
                  onChange={(e) =>
                    setRcDraft({ ...rcDraft, packageIncludedHours: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Extra KM Rate (INR ₹ / KM)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rcDraft.packageExtraKmRate}
                  onChange={(e) =>
                    setRcDraft({ ...rcDraft, packageExtraKmRate: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Extra Hour Rate (INR ₹ / hr)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={rcDraft.packageExtraHourRate}
                  onChange={(e) =>
                    setRcDraft({ ...rcDraft, packageExtraHourRate: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                />
              </div>
            </div>
          )}

          {rcDraft.calculationMethod === 'SLAB_BASED' && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">
                    Slab Builder (KM or Hour Tiers)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Define non-overlapping slab bounds. Open-ended maximum left blank applies to
                    the final tier.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={rcDraft.slabEvaluationMode}
                    onChange={(e) =>
                      setRcDraft({
                        ...rcDraft,
                        slabEvaluationMode: e.target.value as SlabEvaluationMode | '',
                      })
                    }
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="FINAL_SLAB_REACHED">Final Slab Reached</option>
                    <option value="INCREMENTAL">Incremental Slab Slice</option>
                  </select>
                  <button
                    type="button"
                    onClick={addSlabRow}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-teal-700 text-white text-xs font-medium rounded-md hover:bg-teal-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Slab
                  </button>
                </div>
              </div>

              {liveSlabDiagnostic && !liveSlabDiagnostic.valid && (
                <div className="bg-red-50 border border-red-200 rounded-md px-3 py-2 text-xs text-red-800">
                  {liveSlabDiagnostic.error}
                </div>
              )}
              {liveSlabDiagnostic &&
                liveSlabDiagnostic.valid &&
                liveSlabDiagnostic.gaps.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-amber-800">
                    {liveSlabDiagnostic.gaps.join(' ')}
                  </div>
                )}

              <div className="space-y-2">
                {rcDraft.slabs.map((slab, idx) => (
                  <div
                    key={slab.slabId + idx}
                    className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-white border border-slate-200 rounded-md p-2.5 items-end"
                  >
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Min</label>
                      <input
                        type="number"
                        min="0"
                        value={slab.minimumValue}
                        onChange={(e) =>
                          updateSlabRow(idx, { minimumValue: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Max (Open=blank)</label>
                      <input
                        type="number"
                        min="0"
                        value={slab.maximumValue ?? ''}
                        onChange={(e) =>
                          updateSlabRow(idx, {
                            maximumValue:
                              e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Type</label>
                      <select
                        value={slab.calculationType}
                        onChange={(e) =>
                          updateSlabRow(idx, {
                            calculationType: e.target.value as SlabCalculationType,
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded"
                      >
                        <option value="FIXED">FIXED</option>
                        <option value="PER_KM">PER_KM</option>
                        <option value="PER_HOUR">PER_HOUR</option>
                        <option value="FIXED_PLUS_PER_KM">FIXED + PER_KM</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Fixed (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={slab.fixedAmount ?? ''}
                        onChange={(e) =>
                          updateSlabRow(idx, {
                            fixedAmount:
                              e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Rate (₹/Unit)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={slab.rateAmount ?? ''}
                        onChange={(e) =>
                          updateSlabRow(idx, {
                            rateAmount:
                              e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded tabular-nums"
                      />
                    </div>
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => removeSlabRow(idx)}
                        disabled={rcDraft.slabs.length <= 1}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded disabled:opacity-40"
                        title="Remove slab row"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* DEDICATED GUARD ROUTE HEADING (Explicit Custom Requirement Across Client, Vendor, Sub-Vendor) */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  Guard Route
                </h4>
                <p className="text-[11px] text-slate-500">
                  Configured independently for {getRateCardTypeLabel(rcDraft.rateType)}. Added
                  automatically at billing time per Guard Route entries in the daily roster.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={rcDraft.guardRouteEnabled}
                  onChange={(e) =>
                    setRcDraft({ ...rcDraft, guardRouteEnabled: e.target.checked })
                  }
                />
                Enable Guard Route Charge
              </label>
            </div>
            {rcDraft.guardRouteEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guard Route Amount (INR ₹ per Roster Guard Trip) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={rcDraft.guardRouteAmount}
                    onChange={(e) =>
                      setRcDraft({ ...rcDraft, guardRouteAmount: e.target.value })
                    }
                    placeholder="Enter Guard Route amount"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guard Route Notes
                  </label>
                  <input
                    type="text"
                    value={rcDraft.guardRouteNotes}
                    onChange={(e) =>
                      setRcDraft({ ...rcDraft, guardRouteNotes: e.target.value })
                    }
                    placeholder="Applied per roster Guard Route entry"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setRcModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={rcSaving}
              onClick={() => executeSaveRateCard('DRAFT')}
              className="px-4 py-2 text-xs font-medium text-slate-800 border border-slate-300 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50"
            >
              Save as Draft
            </button>
            {canApproveRateCards && !rcDraft.isDemoPlaceholder && (
              <button
                type="button"
                disabled={rcSaving}
                onClick={() => setConfirmActivateDraft(true)}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50"
              >
                Save & Activate
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* RATE CARD DETAIL & VERSION HISTORY MODAL */}
      <Modal
        open={Boolean(viewingCard)}
        onClose={() => setViewingCard(null)}
        title={
          viewingCard
            ? `${viewingCard.rateCardName} (${viewingCard.rateCardCode})`
            : 'Rate Card Details'
        }
        maxWidthClass="max-w-4xl"
      >
        {viewingCard && (
          <div className="space-y-4">
            <div className="border-b border-slate-200 flex gap-5">
              {(
                [
                  ['overview', 'Overview'],
                  ['slabs', `Slabs (${viewingCard.slabs.length})`],
                  ['guard', 'Guard Route'],
                  ['versions', 'Versions & Audit History'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setDetailTab(tabKey)}
                  className={`pb-2 text-xs font-medium border-b-2 ${
                    detailTab === tabKey
                      ? 'border-teal-700 text-teal-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                  <p className="font-semibold text-slate-800">Card Scope</p>
                  <p>
                    <span className="text-slate-500">Rate Type:</span>{' '}
                    {getRateCardTypeLabel(viewingCard.rateType)}
                  </p>
                  <p>
                    <span className="text-slate-500">Linked Partner:</span> {viewingCard.partyName}
                  </p>
                  <p>
                    <span className="text-slate-500">Site:</span> {viewingCard.siteName}
                  </p>
                  <p>
                    <span className="text-slate-500">Vehicle Scope:</span>{' '}
                    {viewingCard.vehicleType || 'All Types'}
                    {viewingCard.vehicleCategory ? ` · ${viewingCard.vehicleCategory}` : ''}
                  </p>
                  <p>
                    <span className="text-slate-500">Status / Version:</span> {viewingCard.status} ·
                    v{viewingCard.versionNumber}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-md p-3 space-y-1.5 tabular-nums">
                  <p className="font-semibold text-slate-800">Calculation Configuration</p>
                  <p>
                    <span className="text-slate-500">Method:</span>{' '}
                    {getCalculationMethodLabel(viewingCard.calculationMethod)}
                  </p>
                  <p>
                    <span className="text-slate-500">Effective Period:</span>{' '}
                    {formatDateIST(viewingCard.effectiveFrom)} →{' '}
                    {viewingCard.effectiveTo ? formatDateIST(viewingCard.effectiveTo) : 'Open-ended'}
                  </p>
                  {viewingCard.calculationMethod === 'FIXED_TRIP' && (
                    <p>
                      <span className="text-slate-500">Fixed Trip:</span>{' '}
                      {viewingCard.fixedTripAmount != null
                        ? formatINR(viewingCard.fixedTripAmount)
                        : 'Not set'}
                    </p>
                  )}
                  {viewingCard.calculationMethod === 'PER_KM' && (
                    <p>
                      <span className="text-slate-500">Per KM:</span>{' '}
                      {viewingCard.perKmRate != null
                        ? `${formatINR(viewingCard.perKmRate)} / km (${viewingCard.kmCalculationBasis})`
                        : 'Not set'}
                    </p>
                  )}
                  {viewingCard.calculationMethod === 'HOURLY' && (
                    <p>
                      <span className="text-slate-500">Hourly:</span>{' '}
                      {viewingCard.hourlyRate != null
                        ? `${formatINR(viewingCard.hourlyRate)}/hr · Min ${viewingCard.minimumBillableHours}h`
                        : 'Not set'}
                    </p>
                  )}
                  {viewingCard.calculationMethod === 'PACKAGE' && (
                    <p>
                      <span className="text-slate-500">Package:</span>{' '}
                      {viewingCard.packageAmount != null
                        ? `${formatINR(viewingCard.packageAmount)} (${viewingCard.packageIncludedKm ?? 0} km / ${viewingCard.packageIncludedHours ?? 0} hr)`
                        : 'Not set'}
                    </p>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'slabs' && (
              <div className="space-y-2 text-xs">
                {viewingCard.slabs.length === 0 ? (
                  <p className="text-slate-500">
                    No slab rows attached (Calculation Method:{' '}
                    {getCalculationMethodLabel(viewingCard.calculationMethod)}).
                  </p>
                ) : (
                  viewingCard.slabs.map((s) => (
                    <div
                      key={s.slabId}
                      className="border border-slate-200 rounded-md p-2.5 flex flex-wrap justify-between gap-2 tabular-nums"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          {s.minimumValue} – {s.maximumValue ?? '∞'}
                        </span>
                        <span className="ml-2 text-slate-500">({s.calculationType})</span>
                      </div>
                      <div className="font-medium text-slate-800">
                        {s.fixedAmount != null ? `Fixed ${formatINR(s.fixedAmount)}` : ''}
                        {s.fixedAmount != null && s.rateAmount != null ? ' + ' : ''}
                        {s.rateAmount != null ? `${formatINR(s.rateAmount)}/unit` : ''}
                        {s.fixedAmount == null && s.rateAmount == null ? 'Pending configuration' : ''}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {detailTab === 'guard' && (
              <div className="border border-slate-200 rounded-md p-4 space-y-2 text-xs">
                <h4 className="font-semibold text-slate-900 uppercase tracking-wide">
                  Guard Route ({getRateCardTypeLabel(viewingCard.rateType)})
                </h4>
                <p>
                  <span className="text-slate-500">Status:</span>{' '}
                  {viewingCard.guardRouteEnabled ? 'Enabled per Roster Flag' : 'Disabled'}
                </p>
                <p className="tabular-nums">
                  <span className="text-slate-500">Configured Charge:</span>{' '}
                  {viewingCard.guardRouteAmount != null
                    ? `${formatINR(viewingCard.guardRouteAmount)} per Guard Route trip`
                    : 'Not configured yet'}
                </p>
                {viewingCard.guardRouteNotes && (
                  <p className="text-slate-600">{viewingCard.guardRouteNotes}</p>
                )}
              </div>
            )}

            {detailTab === 'versions' && (
              <div className="space-y-2 text-xs">
                {versionsError && (
                  <div className="bg-red-50 border border-red-200 rounded-md p-2.5 text-red-800">
                    {versionsError}
                  </div>
                )}
                {cardVersions.length === 0 ? (
                  <p className="text-slate-500 flex items-center gap-1.5">
                    <History className="w-4 h-4" />
                    Current version: v{viewingCard.versionNumber}. Version snapshots append
                    automatically on every Firestore save and activation.
                  </p>
                ) : (
                  cardVersions.map((ver) => (
                    <div
                      key={ver.id}
                      className="border border-slate-200 rounded-md p-3 flex flex-wrap justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          v{ver.versionNumber} — {ver.actionLabel}
                        </p>
                        <p className="text-slate-500">
                          Actor: {ver.actorName || ver.actorUid} · Status: {ver.statusAtSnapshot} ·{' '}
                          Guard Route:{' '}
                          {ver.guardRouteAmount != null ? formatINR(ver.guardRouteAmount) : 'None'}
                        </p>
                      </div>
                      <span className="text-slate-500 tabular-nums">
                        {formatTimestampValue(ver.createdAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
              {canCreateRateCards && (
                <button
                  type="button"
                  onClick={() => {
                    const card = viewingCard;
                    setViewingCard(null);
                    openNewVersionModal(card);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Create New Version (Rev v{(viewingCard.versionNumber || 1) + 1})
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingCard(null)}
                className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-md hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* QUICK SLAB MATRIX MODAL (Preserved with Guard Route Heading across Client, Vendor, Sub-Vendor) */}
      <Modal
        open={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        title={
          quickEditing
            ? `Edit Quick Slab — ${quickEditing.slabName}`
            : 'Add Quick Rate Slab Matrix'
        }
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Operating Site
              </label>
              <select
                value={quickForm.siteName}
                onChange={(e) => setQuickForm({ ...quickForm, siteName: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              >
                {permittedSites.map((s) => (
                  <option key={s.id} value={s.siteName}>
                    {s.siteName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Slab Name *</label>
              <input
                type="text"
                value={quickForm.slabName}
                onChange={(e) => setQuickForm({ ...quickForm, slabName: e.target.value })}
                placeholder="e.g., Base Shift Package (40 KM)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Min KM</label>
              <input
                type="number"
                value={quickForm.minKm}
                onChange={(e) => setQuickForm({ ...quickForm, minKm: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Max KM</label>
              <input
                type="number"
                value={quickForm.maxKm}
                onChange={(e) => setQuickForm({ ...quickForm, maxKm: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md tabular-nums"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <div className="flex flex-wrap gap-1.5 mb-3">
              {quickForm.cabTypeDrafts.map((entry) => (
                <button
                  key={entry.cabType}
                  type="button"
                  onClick={() => setActiveCabType(entry.cabType)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border ${
                    entry.cabType === activeDraftCab.cabType
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {entry.cabType}
                  {(entry.clientFixedAmount ||
                    entry.vendorFixedAmount ||
                    entry.subVendorFixedAmount ||
                    entry.clientGuardRouteAmount) && <Check className="w-3 h-3 inline ml-1" />}
                </button>
              ))}
            </div>
            <div className="flex gap-2 mb-3">
              <input
                ref={customCabInputRef}
                type="text"
                value={customCabTypeInput}
                onChange={(e) => {
                  setCustomCabTypeInput(e.target.value);
                  setCustomCabTypeHint(null);
                }}
                placeholder="Add custom cab type (e.g., EV Sedan)"
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
              />
              <button
                type="button"
                onClick={handleAddCustomCabType}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Add Cab Type
              </button>
            </div>
            {customCabTypeHint && (
              <p className="text-[11px] text-amber-700 mb-2">{customCabTypeHint}</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                <p className="text-xs font-semibold text-slate-900">Client Rates</p>
                <input
                  type="number"
                  min="0"
                  placeholder="Fixed Package (₹)"
                  value={activeDraftCab.clientFixedAmount}
                  onChange={(e) =>
                    updateQuickCabDraftField(
                      activeDraftCab.cabType,
                      'clientFixedAmount',
                      e.target.value
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Extra KM (₹/km)"
                  value={activeDraftCab.clientExtraKmRate}
                  onChange={(e) =>
                    updateQuickCabDraftField(
                      activeDraftCab.cabType,
                      'clientExtraKmRate',
                      e.target.value
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <div>
                  <label className="block text-[11px] font-semibold text-teal-800 mb-0.5">
                    Guard Route (₹ / Roster Trip)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Guard Route (₹)"
                    value={activeDraftCab.clientGuardRouteAmount}
                    onChange={(e) =>
                      updateQuickCabDraftField(
                        activeDraftCab.cabType,
                        'clientGuardRouteAmount',
                        e.target.value
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-teal-300 rounded bg-white tabular-nums"
                  />
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                <p className="text-xs font-semibold text-slate-900">Vendor Rates</p>
                <input
                  type="number"
                  min="0"
                  placeholder="Fixed Package (₹)"
                  value={activeDraftCab.vendorFixedAmount}
                  onChange={(e) =>
                    updateQuickCabDraftField(
                      activeDraftCab.cabType,
                      'vendorFixedAmount',
                      e.target.value
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Extra KM (₹/km)"
                  value={activeDraftCab.vendorExtraKmRate}
                  onChange={(e) =>
                    updateQuickCabDraftField(
                      activeDraftCab.cabType,
                      'vendorExtraKmRate',
                      e.target.value
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <div>
                  <label className="block text-[11px] font-semibold text-teal-800 mb-0.5">
                    Guard Route (₹ / Roster Trip)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Guard Route (₹)"
                    value={activeDraftCab.vendorGuardRouteAmount}
                    onChange={(e) =>
                      updateQuickCabDraftField(
                        activeDraftCab.cabType,
                        'vendorGuardRouteAmount',
                        e.target.value
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-teal-300 rounded bg-white tabular-nums"
                  />
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                <p className="text-xs font-semibold text-slate-900">Sub-Vendor Rates</p>
                <input
                  type="number"
                  min="0"
                  placeholder="Fixed Package (₹)"
                  value={activeDraftCab.subVendorFixedAmount}
                  onChange={(e) =>
                    updateQuickCabDraftField(
                      activeDraftCab.cabType,
                      'subVendorFixedAmount',
                      e.target.value
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Extra KM (₹/km)"
                  value={activeDraftCab.subVendorExtraKmRate}
                  onChange={(e) =>
                    updateQuickCabDraftField(
                      activeDraftCab.cabType,
                      'subVendorExtraKmRate',
                      e.target.value
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white tabular-nums"
                />
                <div>
                  <label className="block text-[11px] font-semibold text-teal-800 mb-0.5">
                    Guard Route (₹ / Roster Trip)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Guard Route (₹)"
                    value={activeDraftCab.subVendorGuardRouteAmount}
                    onChange={(e) =>
                      updateQuickCabDraftField(
                        activeDraftCab.cabType,
                        'subVendorGuardRouteAmount',
                        e.target.value
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-teal-300 rounded bg-white tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setQuickModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveQuickSlab}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
            >
              {quickEditing ? 'Update Quick Slab' : 'Save Quick Slab'}
            </button>
          </div>
        </div>
      </Modal>

      {/* VIEW QUICK SLAB DETAIL MODAL */}
      <Modal
        open={Boolean(quickViewing)}
        onClose={() => setQuickViewing(null)}
        title={quickViewing ? `Quick Slab Details — ${quickViewing.slabName}` : ''}
      >
        {quickViewing && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              {quickViewing.siteName} · {quickViewing.minKm}–{quickViewing.maxKm} KM · Effective{' '}
              {formatDateIST(quickViewing.effectiveDate)}
            </p>
            {(quickViewing.cabTypeRates ?? []).map((entry) => (
              <div
                key={entry.cabType}
                className="border border-slate-200 rounded-md p-3 space-y-1 tabular-nums"
              >
                <p className="font-semibold text-slate-900">{entry.cabType}</p>
                <p>Client: {formatRateTierSummary(entry.clientRates)}</p>
                <p>Vendor: {formatRateTierSummary(entry.vendorRates)}</p>
                <p>Sub-Vendor: {formatRateTierSummary(entry.subVendorRates)}</p>
              </div>
            ))}
            <div className="flex justify-end pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setQuickViewing(null)}
                className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-md hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* CONFIRMATION DIALOGS */}
      <ConfirmDialog
        open={confirmActivateDraft}
        onCancel={() => setConfirmActivateDraft(false)}
        onConfirm={() => executeSaveRateCard('ACTIVE')}
        title="Activate Rate Card for Live Billing?"
        description="Once ACTIVE, this rate card (including its Guard Route charge) applies to matching site billing & simulation lookups. Historical versions remain immutable."
        confirmLabel="Confirm & Activate"
        tone="primary"
      />

      <ConfirmDialog
        open={Boolean(statusToggleTarget)}
        onCancel={() => setStatusToggleTarget(null)}
        onConfirm={handleConfirmStatusTransition}
        title={
          statusToggleTarget?.nextStatus === 'ACTIVE'
            ? `Activate ${statusToggleTarget?.card.rateCardCode}?`
            : `Deactivate ${statusToggleTarget?.card.rateCardCode}?`
        }
        description={
          statusToggleTarget?.nextStatus === 'ACTIVE'
            ? 'This will mark the rate card ACTIVE for its configured site, partner, vehicle scope, and effective dates.'
            : 'This will mark the rate card INACTIVE. Previously generated invoices or bills remain unaffected.'
        }
        confirmLabel={
          statusToggleTarget?.nextStatus === 'ACTIVE' ? 'Activate Card' : 'Deactivate Card'
        }
        tone={statusToggleTarget?.nextStatus === 'INACTIVE' ? 'danger' : 'primary'}
      />

      <ConfirmDialog
        open={Boolean(deleteCardTarget)}
        onCancel={() => setDeleteCardTarget(null)}
        onConfirm={handleConfirmDeleteRateCard}
        title="Delete Draft Rate Card?"
        description={`Delete draft "${deleteCardTarget?.rateCardCode}"? Active/historical versioned cards cannot be deleted.`}
        confirmLabel="Delete Draft"
        tone="danger"
      />

      <ConfirmDialog
        open={Boolean(quickDeleteTarget)}
        onCancel={() => setQuickDeleteTarget(null)}
        onConfirm={() => {
          if (quickDeleteTarget) {
            setSlabs((prev) => prev.filter((s) => s.id !== quickDeleteTarget.id));
            setQuickDeleteTarget(null);
            onToast({ title: 'Quick slab removed', message: 'Entry deleted.', type: 'info' });
          }
        }}
        title="Delete Quick Slab Entry?"
        description="Delete this local quick-slab shortcut entry?"
        confirmLabel="Delete"
        tone="danger"
      />
    </div>
  );
}
