import {
  Unsubscribe,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { normalizeUserRole, resolveCanonicalSiteId } from '../security/permissions';
import {
  ClientRecord,
  FirestoreUserProfile,
  FixedTripDirection,
  FixedTripRouteItem,
  KmCalculationBasis,
  RateCalculationMethod,
  RateCardRecord,
  RateCardSlabItem,
  RateCardStatus,
  RateCardType,
  RateCardVersionRecord,
  SiteRecord,
  SlabCalculationType,
  SlabEvaluationMode,
  SubVendorRecord,
  UserRole,
  VendorRecord,
} from '../types/models';
import { firebaseAuth } from './auth';
import {
  SnapshotMetadataInfo,
  firestoreServiceStatus,
  getFriendlyFirestoreError,
  requireFirestore,
} from './firestore';
import { AUDIT_LOGS_COLLECTION } from './userProfileService';

export const RATE_CARDS_COLLECTION = 'rate_cards';
export const RATE_CARD_CODES_COLLECTION = 'rate_card_codes';
export const RATE_CARD_VERSIONS_COLLECTION = 'rate_card_versions';

export const RATE_CARD_TYPES: RateCardType[] = [
  'CLIENT_BILLING',
  'VENDOR_PAYABLE',
  'SUBVENDOR_PAYABLE',
];

export const RATE_CALCULATION_METHODS: RateCalculationMethod[] = [
  'FIXED_TRIP',
  'PER_KM',
  'SLAB_BASED',
  'HOURLY',
  'PACKAGE',
];

export const RATE_CARD_STATUSES: RateCardStatus[] = [
  'DRAFT',
  'ACTIVE',
  'EXPIRED',
  'INACTIVE',
];

const CODE_REGEX = /^[A-Z0-9_-]{2,36}$/;

export interface RateCardFormDraft {
  rateCardId?: string;
  rateCardName: string;
  rateCardCode: string;
  siteId: string;
  rateType: RateCardType;
  clientId: string;
  vendorId: string;
  subVendorId: string;
  vehicleType: string;
  vehicleCategory: string;
  calculationMethod: RateCalculationMethod | '';
  fixedTripAmount: string;
  fixedTripRoutes: FixedTripRouteItem[];
  perKmRate: string;
  kmCalculationBasis: KmCalculationBasis | '';
  hourlyRate: string;
  minimumBillableHours: string;
  additionalHourRate: string;
  packageAmount: string;
  packageIncludedKm: string;
  packageIncludedHours: string;
  packageExtraKmRate: string;
  packageExtraHourRate: string;
  slabEvaluationMode: SlabEvaluationMode | '';
  slabs: RateCardSlabItem[];
  guardRouteEnabled: boolean;
  guardRouteAmount: string;
  guardRouteNotes: string;
  effectiveFrom: string;
  effectiveTo: string;
  status: RateCardStatus;
  versionNumber?: number;
  previousVersionId?: string | null;
  isDemoPlaceholder?: boolean;
}

export interface RateCardValidationResult {
  valid: boolean;
  error?: string;
  slabGaps?: string[];
  normalizedCode?: string;
  normalizedSlabs?: RateCardSlabItem[];
  normalizedFixedTripRoutes?: FixedTripRouteItem[];
}

export interface RateCardSimulationInput {
  siteId: string;
  rateType: RateCardType;
  partyId: string;
  tripDate: string;
  vehicleType?: string;
  vehicleCategory?: string;
  routeId?: string;
  fromPlace?: string;
  toPlace?: string;
  routeName?: string;
  kilometres?: number;
  baseKm?: number;
  hours?: number;
  hasGuardRoute?: boolean;
  guardRouteTrips?: number;
  includeDraftDemo?: boolean;
}

export interface RateCardSimulationResult {
  ok: boolean;
  isSimulation: true;
  code?: string;
  error?: string;
  rateCard?: RateCardRecord;
  appliedSlab?: RateCardSlabItem | null;
  appliedRoute?: FixedTripRouteItem | null;
  baseCalculatedAmount?: number;
  guardRouteCharge?: number;
  totalAmount?: number;
  steps?: string[];
}

export interface RateCardLookupMaps {
  siteNamesById: Record<string, string>;
  clientNamesById: Record<string, string>;
  vendorNamesById: Record<string, string>;
  subVendorNamesById: Record<string, string>;
}

function sanitizeString(value: unknown, maxLen = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeOptionalNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

function normalizeScopeToken(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function getRateCardTypeLabel(rateType: RateCardType): string {
  if (rateType === 'CLIENT_BILLING') return 'Client Billing';
  if (rateType === 'VENDOR_PAYABLE') return 'Vendor Payable';
  return 'Sub-Vendor Payable';
}

export function getCalculationMethodLabel(method: RateCalculationMethod | ''): string {
  switch (method) {
    case 'FIXED_TRIP':
      return 'Fixed Trip Rate';
    case 'PER_KM':
      return 'Per Kilometre Rate';
    case 'SLAB_BASED':
      return 'Slab-Based Rate';
    case 'HOURLY':
      return 'Hourly Rate';
    case 'PACKAGE':
      return 'Package Rate';
    default:
      return 'Not Configured';
  }
}

export function generateRateCardId(rateCardCode: string): string {
  const clean = rateCardCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `rc-${clean || 'card'}-${suffix}`;
}

export function isValidIsoDate(dateStr: string): boolean {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function effectiveWindowsOverlapTS(
  fromA: string,
  toA: string | undefined,
  fromB: string,
  toB: string | undefined
): boolean {
  const endA = toA && toA.trim() ? toA.trim() : '9999-12-31';
  const endB = toB && toB.trim() ? toB.trim() : '9999-12-31';
  return fromA.trim() <= endB && fromB.trim() <= endA;
}

export function resolveEffectiveRateCardStatus(
  card: Pick<RateCardRecord, 'status' | 'effectiveTo'>,
  refDateIso?: string
): RateCardStatus {
  const todayIso = refDateIso || new Date().toISOString().slice(0, 10);
  if (card.status === 'ACTIVE' && card.effectiveTo && card.effectiveTo < todayIso) {
    return 'EXPIRED';
  }
  return card.status;
}

export function normalizeRateCardRecord(
  id: string,
  raw: Record<string, unknown>,
  lookups?: Partial<RateCardLookupMaps>
): RateCardRecord {
  const rateType: RateCardType = RATE_CARD_TYPES.includes(raw.rateType as RateCardType)
    ? (raw.rateType as RateCardType)
    : 'CLIENT_BILLING';
  const rawSiteId = sanitizeString(raw.siteId, 128);
  const canonicalSiteId = resolveCanonicalSiteId(rawSiteId) ?? rawSiteId;
  const clientId = typeof raw.clientId === 'string' && raw.clientId.trim() ? raw.clientId.trim() : null;
  const vendorId = typeof raw.vendorId === 'string' && raw.vendorId.trim() ? raw.vendorId.trim() : null;
  const subVendorId =
    typeof raw.subVendorId === 'string' && raw.subVendorId.trim() ? raw.subVendorId.trim() : null;

  const inferredPartyName =
    rateType === 'CLIENT_BILLING'
      ? (clientId && lookups?.clientNamesById?.[clientId]) || sanitizeString(raw.partyName, 160) || clientId || 'Unlinked Client'
      : rateType === 'VENDOR_PAYABLE'
        ? (vendorId && lookups?.vendorNamesById?.[vendorId]) || sanitizeString(raw.partyName, 160) || vendorId || 'Unlinked Vendor'
        : (subVendorId && lookups?.subVendorNamesById?.[subVendorId]) || sanitizeString(raw.partyName, 160) || subVendorId || 'Unlinked Sub-Vendor';

  const rawSlabs = Array.isArray(raw.slabs) ? raw.slabs : [];
  const normalizedSlabs: RateCardSlabItem[] = rawSlabs.map((item, idx) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const calcType: SlabCalculationType =
      row.calculationType === 'FIXED' ||
      row.calculationType === 'PER_KM' ||
      row.calculationType === 'PER_HOUR' ||
      row.calculationType === 'FIXED_PLUS_PER_KM'
        ? row.calculationType
        : 'FIXED';
    return {
      slabId: sanitizeString(row.slabId, 64) || `slab-row-${idx + 1}`,
      label: sanitizeString(row.label, 80) || undefined,
      minimumValue: Number.isFinite(Number(row.minimumValue)) ? Number(row.minimumValue) : 0,
      maximumValue:
        row.maximumValue === null || row.maximumValue === undefined || row.maximumValue === ''
          ? null
          : Number(row.maximumValue),
      rateAmount:
        row.rateAmount === null || row.rateAmount === undefined || row.rateAmount === ''
          ? null
          : Number(row.rateAmount),
      fixedAmount:
        row.fixedAmount === null || row.fixedAmount === undefined || row.fixedAmount === ''
          ? null
          : Number(row.fixedAmount),
      calculationType: calcType,
      additionalRules: sanitizeString(row.additionalRules, 200) || undefined,
    };
  });

  const rawRoutes = Array.isArray(raw.fixedTripRoutes) ? raw.fixedTripRoutes : [];
  const normalizedRoutes: FixedTripRouteItem[] = rawRoutes.map((item, idx) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const fromPlace = sanitizeString(row.fromPlace, 80);
    const toPlace = sanitizeString(row.toPlace, 80);
    const tripDirection: FixedTripDirection =
      row.tripDirection === 'ONE_WAY' ? 'ONE_WAY' : 'TO_AND_FRO';
    const fixedAmount = sanitizeOptionalNum(row.fixedAmount);
    return {
      routeId: sanitizeString(row.routeId, 64) || `route-${idx + 1}`,
      fromPlace,
      toPlace,
      tripDirection,
      routeLabel:
        sanitizeString(row.routeLabel, 120) ||
        (fromPlace && toPlace ? `${fromPlace} - ${toPlace}` : ''),
      fixedAmount: Number.isNaN(fixedAmount) ? null : fixedAmount,
      notes: sanitizeString(row.notes, 200) || undefined,
    };
  });

  const statusRaw: RateCardStatus = RATE_CARD_STATUSES.includes(raw.status as RateCardStatus)
    ? (raw.status as RateCardStatus)
    : 'DRAFT';
  const effectiveTo = sanitizeString(raw.effectiveTo, 16);

  return {
    id,
    rateCardId: sanitizeString(raw.rateCardId, 128) || id,
    rateCardName: sanitizeString(raw.rateCardName, 140),
    rateCardCode: sanitizeString(raw.rateCardCode, 36).toUpperCase(),
    siteId: canonicalSiteId,
    siteName:
      lookups?.siteNamesById?.[canonicalSiteId] ||
      sanitizeString(raw.siteName, 140) ||
      canonicalSiteId,
    rateType,
    clientId,
    vendorId,
    subVendorId,
    partyName: inferredPartyName,
    vehicleType: sanitizeString(raw.vehicleType, 40),
    vehicleCategory: sanitizeString(raw.vehicleCategory, 40),
    calculationMethod: RATE_CALCULATION_METHODS.includes(raw.calculationMethod as RateCalculationMethod)
      ? (raw.calculationMethod as RateCalculationMethod)
      : '',
    fixedTripAmount: sanitizeOptionalNum(raw.fixedTripAmount),
    fixedTripRoutes: normalizedRoutes,
    perKmRate: sanitizeOptionalNum(raw.perKmRate),
    kmCalculationBasis:
      raw.kmCalculationBasis === 'BILLABLE_KM' || raw.kmCalculationBasis === 'BASE_KM'
        ? raw.kmCalculationBasis
        : '',
    hourlyRate: sanitizeOptionalNum(raw.hourlyRate),
    minimumBillableHours: sanitizeOptionalNum(raw.minimumBillableHours),
    additionalHourRate: sanitizeOptionalNum(raw.additionalHourRate),
    packageAmount: sanitizeOptionalNum(raw.packageAmount),
    packageIncludedKm: sanitizeOptionalNum(raw.packageIncludedKm),
    packageIncludedHours: sanitizeOptionalNum(raw.packageIncludedHours),
    packageExtraKmRate: sanitizeOptionalNum(raw.packageExtraKmRate),
    packageExtraHourRate: sanitizeOptionalNum(raw.packageExtraHourRate),
    slabEvaluationMode:
      raw.slabEvaluationMode === 'INCREMENTAL' || raw.slabEvaluationMode === 'FINAL_SLAB_REACHED'
        ? raw.slabEvaluationMode
        : '',
    slabs: normalizedSlabs,
    guardRouteEnabled: raw.guardRouteEnabled === true,
    guardRouteAmount: sanitizeOptionalNum(raw.guardRouteAmount),
    guardRouteNotes: sanitizeString(raw.guardRouteNotes, 300),
    effectiveFrom: sanitizeString(raw.effectiveFrom, 16),
    effectiveTo,
    status: resolveEffectiveRateCardStatus({ status: statusRaw, effectiveTo }),
    versionNumber: Number.isInteger(Number(raw.versionNumber)) && Number(raw.versionNumber) >= 1
      ? Number(raw.versionNumber)
      : 1,
    previousVersionId:
      typeof raw.previousVersionId === 'string' && raw.previousVersionId.trim()
        ? raw.previousVersionId.trim()
        : null,
    isDemoPlaceholder: raw.isDemoPlaceholder === true,
    approvedByUid: typeof raw.approvedByUid === 'string' ? raw.approvedByUid : null,
    approvedByName: typeof raw.approvedByName === 'string' ? raw.approvedByName : null,
    approvedAt: raw.approvedAt,
    activatedByUid: typeof raw.activatedByUid === 'string' ? raw.activatedByUid : null,
    activatedByName: typeof raw.activatedByName === 'string' ? raw.activatedByName : null,
    activatedAt: raw.activatedAt,
    deactivatedByUid: typeof raw.deactivatedByUid === 'string' ? raw.deactivatedByUid : null,
    deactivatedByName: typeof raw.deactivatedByName === 'string' ? raw.deactivatedByName : null,
    deactivatedAt: raw.deactivatedAt,
    createdBy: sanitizeString(raw.createdBy, 128),
    createdByName: sanitizeString(raw.createdByName, 120),
    updatedBy: sanitizeString(raw.updatedBy, 128),
    updatedByName: sanitizeString(raw.updatedByName, 120),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function validateRateCardSlabsTS(
  slabs: RateCardSlabItem[] = [],
  slabEvaluationMode: SlabEvaluationMode | '' = ''
): { valid: boolean; error?: string; gaps: string[]; normalizedSlabs: RateCardSlabItem[] } {
  if (!Array.isArray(slabs) || slabs.length === 0) {
    return {
      valid: false,
      error: 'At least one rate slab row is required for SLAB_BASED calculation.',
      gaps: [],
      normalizedSlabs: [],
    };
  }

  const normalized: RateCardSlabItem[] = [];
  for (let i = 0; i < slabs.length; i += 1) {
    const s = slabs[i];
    const slabId = sanitizeString(s.slabId, 64) || `slab-row-${i + 1}`;
    const min = Number(s.minimumValue);
    const max =
      s.maximumValue === null || s.maximumValue === undefined || String(s.maximumValue) === ''
        ? null
        : Number(s.maximumValue);
    const rateAmount = sanitizeOptionalNum(s.rateAmount);
    const fixedAmount = sanitizeOptionalNum(s.fixedAmount);

    if (!Number.isFinite(min) || min < 0) {
      return {
        valid: false,
        error: `Slab "${slabId}": Minimum value must be >= 0.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (max !== null && (!Number.isFinite(max) || max <= min)) {
      return {
        valid: false,
        error: `Slab "${slabId}": Maximum value (${max}) must be greater than minimum (${min}).`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (Number.isNaN(rateAmount) || Number.isNaN(fixedAmount)) {
      return {
        valid: false,
        error: `Slab "${slabId}": Enter valid numeric slab amounts.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if ((rateAmount !== null && rateAmount < 0) || (fixedAmount !== null && fixedAmount < 0)) {
      return {
        valid: false,
        error: `Slab "${slabId}": Slab rates cannot be negative.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (s.calculationType === 'FIXED' && fixedAmount === null && rateAmount === null) {
      return {
        valid: false,
        error: `Slab "${slabId}": FIXED slab requires a fixedAmount.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if ((s.calculationType === 'PER_KM' || s.calculationType === 'PER_HOUR') && rateAmount === null) {
      return {
        valid: false,
        error: `Slab "${slabId}": ${s.calculationType} slab requires a rateAmount.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (
      s.calculationType === 'FIXED_PLUS_PER_KM' &&
      (fixedAmount === null || rateAmount === null)
    ) {
      return {
        valid: false,
        error: `Slab "${slabId}": FIXED_PLUS_PER_KM requires both fixedAmount and per-KM rateAmount.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }

    normalized.push({
      slabId,
      label: sanitizeString(s.label, 80) || undefined,
      minimumValue: min,
      maximumValue: max,
      rateAmount,
      fixedAmount,
      calculationType: s.calculationType,
      additionalRules: sanitizeString(s.additionalRules, 200) || undefined,
    });
  }

  const sorted = [...normalized].sort((a, b) => a.minimumValue - b.minimumValue);
  const gaps: string[] = [];

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const curr = sorted[i];
    const next = sorted[i + 1];

    if (curr.maximumValue === null) {
      return {
        valid: false,
        error: `Open-ended slab "${curr.slabId}" (${curr.minimumValue}+) must be the final slab row.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }

    if (slabEvaluationMode === 'INCREMENTAL') {
      if (next.minimumValue < curr.maximumValue) {
        return {
          valid: false,
          error: `Overlapping incremental slabs: "${curr.slabId}" (${curr.minimumValue}–${curr.maximumValue}) overlaps "${next.slabId}" (${next.minimumValue}–${next.maximumValue ?? '∞'}).`,
          gaps: [],
          normalizedSlabs: [],
        };
      }
      if (next.minimumValue > curr.maximumValue) {
        gaps.push(`Slab gap detected between ${curr.maximumValue} and ${next.minimumValue}.`);
      }
    } else {
      if (next.minimumValue <= curr.maximumValue) {
        return {
          valid: false,
          error: `Overlapping slabs: "${curr.slabId}" (${curr.minimumValue}–${curr.maximumValue}) overlaps "${next.slabId}" (${next.minimumValue}–${next.maximumValue ?? '∞'}). Use non-overlapping bounds (e.g., 0–40 and 41–80).`,
          gaps: [],
          normalizedSlabs: [],
        };
      }
      if (next.minimumValue > curr.maximumValue + 1) {
        gaps.push(
          `Uncovered gap detected between ${curr.maximumValue} and ${next.minimumValue} (${curr.maximumValue + 1}..${next.minimumValue - 1}).`
        );
      }
    }
  }

  return { valid: true, gaps, normalizedSlabs: sorted };
}

function normalizePlaceTokenTS(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function splitRouteStringTS(raw: string): { from: string; to: string } | null {
  const cleaned = raw.replace(/\((to\s*&\s*fro|one-way)\)/gi, '').trim();
  const parts = cleaned.split(/\s*(?:<->|↔|->|→|-)\s*/).filter(Boolean);
  if (parts.length >= 2) {
    return {
      from: normalizePlaceTokenTS(parts[0]),
      to: normalizePlaceTokenTS(parts.slice(1).join(' - ')),
    };
  }
  return null;
}

export function validateFixedTripRoutesTS(
  routes: FixedTripRouteItem[] = [],
  requireAmounts = false
): { valid: boolean; error?: string; normalizedRoutes: FixedTripRouteItem[] } {
  if (!Array.isArray(routes) || routes.length === 0) {
    return { valid: true, normalizedRoutes: [] };
  }
  if (routes.length > 80) {
    return {
      valid: false,
      error: 'A single rate card supports up to 80 Fixed Trip place/route rows.',
      normalizedRoutes: [],
    };
  }

  const normalizedRoutes: FixedTripRouteItem[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < routes.length; i += 1) {
    const r = routes[i];
    const routeId = sanitizeString(r.routeId, 64) || `route-${i + 1}`;
    const fromPlace = sanitizeString(r.fromPlace, 80);
    const toPlace = sanitizeString(r.toPlace, 80);
    const tripDirection: FixedTripDirection =
      r.tripDirection === 'ONE_WAY' ? 'ONE_WAY' : 'TO_AND_FRO';
    const fixedAmount = sanitizeOptionalNum(r.fixedAmount);

    if (!fromPlace || !toPlace) {
      return {
        valid: false,
        error: `Place/Route row #${i + 1}: Enter both "From Place" and "To Place" (e.g., Delhi and GGN).`,
        normalizedRoutes: [],
      };
    }
    if (Number.isNaN(fixedAmount) || (fixedAmount !== null && fixedAmount < 0)) {
      return {
        valid: false,
        error: `Route "${fromPlace} - ${toPlace}": Fixed Rate must be a valid non-negative number.`,
        normalizedRoutes: [],
      };
    }
    if (requireAmounts && fixedAmount === null) {
      return {
        valid: false,
        error: `Route "${fromPlace} - ${toPlace}": Enter a Fixed Rate (₹) before activating.`,
        normalizedRoutes: [],
      };
    }

    const fromTok = normalizePlaceTokenTS(fromPlace);
    const toTok = normalizePlaceTokenTS(toPlace);
    const key =
      tripDirection === 'TO_AND_FRO'
        ? ['TO_AND_FRO', ...[fromTok, toTok].sort()].join('|')
        : ['ONE_WAY', fromTok, toTok].join('|');

    if (seen.has(key)) {
      return {
        valid: false,
        error: `Duplicate Fixed Trip route "${fromPlace} - ${toPlace}" (${tripDirection === 'TO_AND_FRO' ? 'To & Fro' : 'One-Way'}).`,
        normalizedRoutes: [],
      };
    }
    seen.add(key);

    normalizedRoutes.push({
      routeId,
      fromPlace,
      toPlace,
      tripDirection,
      routeLabel: sanitizeString(r.routeLabel, 120) || `${fromPlace} - ${toPlace}`,
      fixedAmount,
      notes: sanitizeString(r.notes, 200) || undefined,
    });
  }

  return { valid: true, normalizedRoutes };
}

export function matchFixedTripRouteTS(
  rateCard: RateCardRecord,
  input: Pick<RateCardSimulationInput, 'routeId' | 'fromPlace' | 'toPlace' | 'routeName'>
): FixedTripRouteItem | null {
  const routes = Array.isArray(rateCard.fixedTripRoutes) ? rateCard.fixedTripRoutes : [];
  if (routes.length === 0) return null;

  const targetId = typeof input.routeId === 'string' ? input.routeId.trim() : '';
  if (targetId) {
    const byId = routes.find((r) => r.routeId === targetId);
    if (byId) return byId;
  }

  let fromTok = normalizePlaceTokenTS(input.fromPlace);
  let toTok = normalizePlaceTokenTS(input.toPlace);
  const routeNameTok = normalizePlaceTokenTS(input.routeName);

  if ((!fromTok || !toTok) && input.routeName) {
    const split = splitRouteStringTS(input.routeName);
    if (split) {
      fromTok = fromTok || split.from;
      toTok = toTok || split.to;
    }
  }

  if (fromTok && toTok) {
    const exactForward = routes.find(
      (r) =>
        normalizePlaceTokenTS(r.fromPlace) === fromTok &&
        normalizePlaceTokenTS(r.toPlace) === toTok
    );
    if (exactForward) return exactForward;

    const toAndFroReverse = routes.find(
      (r) =>
        r.tripDirection !== 'ONE_WAY' &&
        normalizePlaceTokenTS(r.fromPlace) === toTok &&
        normalizePlaceTokenTS(r.toPlace) === fromTok
    );
    if (toAndFroReverse) return toAndFroReverse;
  }

  if (routeNameTok) {
    const byLabel = routes.find(
      (r) =>
        normalizePlaceTokenTS(r.routeLabel) === routeNameTok ||
        normalizePlaceTokenTS(`${r.fromPlace} - ${r.toPlace}`) === routeNameTok ||
        (r.tripDirection !== 'ONE_WAY' &&
          normalizePlaceTokenTS(`${r.toPlace} - ${r.fromPlace}`) === routeNameTok)
    );
    if (byLabel) return byLabel;
  }

  return null;
}

export interface RateCardValidationRefs {
  sites: SiteRecord[];
  clients: ClientRecord[];
  vendors: VendorRecord[];
  subVendors: SubVendorRecord[];
}

export function validateRateCardDraftTS(
  draft: RateCardFormDraft,
  existingCards: RateCardRecord[],
  refs: RateCardLookupMaps | Partial<RateCardValidationRefs>,
  isEdit: boolean,
  targetStatusOverride?: RateCardStatus
): RateCardValidationResult {
  const status = targetStatusOverride ?? draft.status ?? 'DRAFT';
  const name = draft.rateCardName.trim();
  const code = draft.rateCardCode.trim().toUpperCase();
  const siteId = draft.siteId.trim();

  if (name.length < 2 || name.length > 140) {
    return { valid: false, error: 'Rate Card Name is required (2–140 characters).' };
  }
  if (!CODE_REGEX.test(code)) {
    return {
      valid: false,
      error: 'Rate Card Code is required (2–36 uppercase letters, numbers, hyphens, or underscores).',
    };
  }
  if (!siteId) {
    return { valid: false, error: 'Operating Site is required.' };
  }
  if (!RATE_CARD_TYPES.includes(draft.rateType)) {
    return { valid: false, error: 'Select Client Billing, Vendor Payable, or Sub-Vendor Payable.' };
  }
  if (draft.isDemoPlaceholder && status === 'ACTIVE') {
    return {
      valid: false,
      error: 'Demo placeholder rate cards cannot be activated for live billing. Create a real business rate card instead.',
    };
  }

  if (draft.rateType === 'CLIENT_BILLING' && !draft.clientId.trim()) {
    return { valid: false, error: 'Select an assigned Client for Client Billing rate card.' };
  }
  if (draft.rateType === 'VENDOR_PAYABLE' && !draft.vendorId.trim()) {
    return { valid: false, error: 'Select a permitted Vendor for Vendor Payable rate card.' };
  }
  if (draft.rateType === 'SUBVENDOR_PAYABLE' && !draft.subVendorId.trim()) {
    return { valid: false, error: 'Select a permitted Sub-Vendor for Sub-Vendor Payable rate card.' };
  }

  const refObj = refs as Partial<RateCardValidationRefs>;
  if (Array.isArray(refObj.sites) && refObj.sites.length > 0) {
    const matchedSite = refObj.sites.find((s) => s.id === siteId || s.siteId === siteId);
    if (!matchedSite) {
      return { valid: false, error: `Selected site "${siteId}" does not exist.` };
    }
    if (matchedSite.active === false || matchedSite.status === 'Inactive') {
      return {
        valid: false,
        error: `Site "${matchedSite.siteName}" is inactive and cannot hold active rate cards.`,
      };
    }
  }

  if (draft.rateType === 'CLIENT_BILLING' && Array.isArray(refObj.clients) && refObj.clients.length > 0) {
    const c = refObj.clients.find((x) => x.id === draft.clientId || x.clientId === draft.clientId);
    if (!c) return { valid: false, error: 'Selected Client does not exist.' };
    if (c.active === false || c.status === 'Inactive') {
      return { valid: false, error: `Client "${c.clientName}" is inactive.` };
    }
    const cSites = c.siteIds ?? (c.siteId ? [c.siteId] : []);
    if (cSites.length > 0 && !cSites.includes(siteId)) {
      return { valid: false, error: `Client "${c.clientName}" is not assigned to the selected site.` };
    }
  } else if (draft.rateType === 'VENDOR_PAYABLE' && Array.isArray(refObj.vendors) && refObj.vendors.length > 0) {
    const v = refObj.vendors.find((x) => x.id === draft.vendorId || x.vendorId === draft.vendorId);
    if (!v) return { valid: false, error: 'Selected Vendor does not exist.' };
    if (v.active === false || v.status === 'Inactive') {
      return { valid: false, error: `Vendor "${v.vendorName}" is inactive.` };
    }
    const vSites = v.permittedSiteIds ?? v.siteIds ?? [];
    if (vSites.length > 0 && !vSites.includes(siteId)) {
      return { valid: false, error: `Vendor "${v.vendorName}" is not permitted on the selected site.` };
    }
  } else if (
    draft.rateType === 'SUBVENDOR_PAYABLE' &&
    Array.isArray(refObj.subVendors) &&
    refObj.subVendors.length > 0
  ) {
    const sv = refObj.subVendors.find(
      (x) => x.id === draft.subVendorId || x.subVendorId === draft.subVendorId
    );
    if (!sv) return { valid: false, error: 'Selected Sub-Vendor does not exist.' };
    if (sv.active === false || sv.status === 'Inactive') {
      return { valid: false, error: `Sub-Vendor "${sv.subVendorName}" is inactive.` };
    }
    const svSites = sv.permittedSiteIds ?? sv.siteIds ?? [];
    if (svSites.length > 0 && !svSites.includes(siteId)) {
      return { valid: false, error: `Sub-Vendor "${sv.subVendorName}" is not permitted on the selected site.` };
    }
  }

  if (!isValidIsoDate(draft.effectiveFrom)) {
    return { valid: false, error: 'Effective From must be a valid YYYY-MM-DD date.' };
  }
  if (draft.effectiveTo.trim() && !isValidIsoDate(draft.effectiveTo.trim())) {
    return { valid: false, error: 'Effective To must be a valid YYYY-MM-DD date.' };
  }
  if (draft.effectiveTo.trim() && draft.effectiveTo.trim() < draft.effectiveFrom.trim()) {
    return { valid: false, error: 'Effective To cannot be earlier than Effective From.' };
  }

  const guardAmt = sanitizeOptionalNum(draft.guardRouteAmount);
  if (Number.isNaN(guardAmt) || (guardAmt !== null && guardAmt < 0)) {
    return { valid: false, error: 'Guard Route amount must be a valid non-negative number.' };
  }
  if (draft.guardRouteEnabled && status === 'ACTIVE' && guardAmt === null) {
    return {
      valid: false,
      error: 'Enter a Guard Route amount (or disable Guard Route) before activating this rate card.',
    };
  }

  const requiringComplete = status === 'ACTIVE';
  const method = draft.calculationMethod;
  if (requiringComplete && !RATE_CALCULATION_METHODS.includes(method as RateCalculationMethod)) {
    return { valid: false, error: 'Select a calculation method before activating this rate card.' };
  }

  let normalizedSlabs: RateCardSlabItem[] = [];
  let normalizedFixedTripRoutes: FixedTripRouteItem[] = [];
  let slabGaps: string[] = [];

  if (method === 'FIXED_TRIP') {
    const amt = sanitizeOptionalNum(draft.fixedTripAmount);
    if (Number.isNaN(amt) || (amt !== null && amt < 0)) {
      return { valid: false, error: 'Default Fixed Trip amount must be >= 0.' };
    }
    const routeCheck = validateFixedTripRoutesTS(draft.fixedTripRoutes ?? [], requiringComplete);
    if (!routeCheck.valid) {
      return { valid: false, error: routeCheck.error };
    }
    normalizedFixedTripRoutes = routeCheck.normalizedRoutes;
    if (requiringComplete && amt === null && normalizedFixedTripRoutes.length === 0) {
      return {
        valid: false,
        error:
          'Fixed Trip Rate requires either at least one Place/Route (To & Fro) fixed rate or a default Fixed Trip Amount before activation.',
      };
    }
  } else if (method === 'PER_KM') {
    const amt = sanitizeOptionalNum(draft.perKmRate);
    if (Number.isNaN(amt) || (amt !== null && amt < 0)) {
      return { valid: false, error: 'Per KM rate must be >= 0.' };
    }
    if (
      requiringComplete &&
      (amt === null || (draft.kmCalculationBasis !== 'BILLABLE_KM' && draft.kmCalculationBasis !== 'BASE_KM'))
    ) {
      return {
        valid: false,
        error: 'Per Kilometre rate requires perKmRate and KM Basis (Billable KM or Base KM) before activation.',
      };
    }
  } else if (method === 'SLAB_BASED') {
    if (draft.slabs.length > 0 || requiringComplete) {
      const slabCheck = validateRateCardSlabsTS(draft.slabs, draft.slabEvaluationMode);
      if (!slabCheck.valid) {
        return { valid: false, error: slabCheck.error, slabGaps: slabCheck.gaps };
      }
      if (requiringComplete && !draft.slabEvaluationMode) {
        return {
          valid: false,
          error: 'Select Slab Evaluation Mode (Incremental or Final Slab Reached) before activation.',
          slabGaps: slabCheck.gaps,
        };
      }
      normalizedSlabs = slabCheck.normalizedSlabs;
      slabGaps = slabCheck.gaps;
    }
  } else if (method === 'HOURLY') {
    const hr = sanitizeOptionalNum(draft.hourlyRate);
    const minH = sanitizeOptionalNum(draft.minimumBillableHours);
    const addH = sanitizeOptionalNum(draft.additionalHourRate);
    if (
      Number.isNaN(hr) ||
      Number.isNaN(minH) ||
      Number.isNaN(addH) ||
      (hr !== null && hr < 0) ||
      (minH !== null && minH < 0) ||
      (addH !== null && addH < 0)
    ) {
      return { valid: false, error: 'Hourly rate values cannot be negative.' };
    }
    if (requiringComplete && (hr === null || minH === null)) {
      return { valid: false, error: 'Hourly rate requires hourlyRate and minimumBillableHours.' };
    }
  } else if (method === 'PACKAGE') {
    const pkg = sanitizeOptionalNum(draft.packageAmount);
    const incKm = sanitizeOptionalNum(draft.packageIncludedKm);
    const incHr = sanitizeOptionalNum(draft.packageIncludedHours);
    const exKm = sanitizeOptionalNum(draft.packageExtraKmRate);
    const exHr = sanitizeOptionalNum(draft.packageExtraHourRate);
    if (
      Number.isNaN(pkg) ||
      Number.isNaN(incKm) ||
      Number.isNaN(incHr) ||
      Number.isNaN(exKm) ||
      Number.isNaN(exHr) ||
      (pkg !== null && pkg < 0) ||
      (incKm !== null && incKm < 0) ||
      (incHr !== null && incHr < 0) ||
      (exKm !== null && exKm < 0) ||
      (exHr !== null && exHr < 0)
    ) {
      return { valid: false, error: 'Package numeric fields cannot be negative.' };
    }
    const hasQuota = (incKm !== null && incKm > 0) || (incHr !== null && incHr > 0);
    if (requiringComplete && (pkg === null || !hasQuota)) {
      return {
        valid: false,
        error: 'Package rate requires packageAmount and included KM and/or included Hours.',
      };
    }
  }

  const targetId = draft.rateCardId?.trim() || '';
  const dupCode = existingCards.find(
    (rc) =>
      rc.rateCardCode.trim().toUpperCase() === code &&
      (!isEdit || (rc.id !== targetId && rc.rateCardId !== targetId))
  );
  if (dupCode) {
    return {
      valid: false,
      error: `Duplicate Rate Card Code "${code}" already exists on "${dupCode.rateCardName}".`,
    };
  }

  const partyId =
    draft.rateType === 'CLIENT_BILLING'
      ? draft.clientId.trim()
      : draft.rateType === 'VENDOR_PAYABLE'
        ? draft.vendorId.trim()
        : draft.subVendorId.trim();

  if (status === 'ACTIVE') {
    const vType = normalizeScopeToken(draft.vehicleType);
    const vCat = normalizeScopeToken(draft.vehicleCategory);
    const overlap = existingCards.find((rc) => {
      if (isEdit && (rc.id === targetId || rc.rateCardId === targetId)) return false;
      if (resolveEffectiveRateCardStatus(rc) !== 'ACTIVE') return false;
      if (rc.siteId !== siteId || rc.rateType !== draft.rateType) return false;
      const rcParty =
        rc.rateType === 'CLIENT_BILLING'
          ? rc.clientId
          : rc.rateType === 'VENDOR_PAYABLE'
            ? rc.vendorId
            : rc.subVendorId;
      if (rcParty !== partyId) return false;
      if (normalizeScopeToken(rc.vehicleType) !== vType) return false;
      if (normalizeScopeToken(rc.vehicleCategory) !== vCat) return false;
      return effectiveWindowsOverlapTS(
        draft.effectiveFrom,
        draft.effectiveTo,
        rc.effectiveFrom,
        rc.effectiveTo
      );
    });

    if (overlap) {
      return {
        valid: false,
        error: `Overlapping ACTIVE rate card "${overlap.rateCardCode}" (${overlap.effectiveFrom} to ${overlap.effectiveTo || 'Open-ended'}) already exists for this site, partner, and vehicle scope.`,
      };
    }
  }

  return {
    valid: true,
    normalizedCode: code,
    normalizedSlabs,
    normalizedFixedTripRoutes,
    slabGaps,
  };
}

export function selectApplicableRateCardTS(
  rateCards: RateCardRecord[],
  input: RateCardSimulationInput
): { found: boolean; code?: string; error?: string; rateCard?: RateCardRecord } {
  const siteId = input.siteId.trim();
  const partyId = input.partyId.trim();
  const tripDate = input.tripDate.trim();
  if (!siteId) return { found: false, code: 'MISSING_SITE', error: 'Site is required.' };
  if (!partyId) return { found: false, code: 'MISSING_PARTY', error: 'Select Client, Vendor, or Sub-Vendor.' };
  if (!isValidIsoDate(tripDate)) {
    return { found: false, code: 'INVALID_DATE', error: 'Trip Date must be YYYY-MM-DD.' };
  }

  // Strict site isolation: never cross-fallback to any other site
  const sitePartyMatches = rateCards.filter((rc) => {
    if (rc.siteId !== siteId || rc.rateType !== input.rateType) return false;
    const rcParty =
      input.rateType === 'CLIENT_BILLING'
        ? rc.clientId
        : input.rateType === 'VENDOR_PAYABLE'
          ? rc.vendorId
          : rc.subVendorId;
    return rcParty === partyId;
  });

  if (sitePartyMatches.length === 0) {
    return {
      found: false,
      code: 'RATE_CARD_NOT_FOUND',
      error: `No ${getRateCardTypeLabel(input.rateType)} rate card exists for this partner on the selected site. Other sites cannot be used as fallback.`,
    };
  }

  const eligibleStatus = sitePartyMatches.filter((rc) => {
    if (input.includeDraftDemo) return rc.status === 'ACTIVE' || rc.status === 'DRAFT';
    return resolveEffectiveRateCardStatus(rc, tripDate) === 'ACTIVE' && !rc.isDemoPlaceholder;
  });

  if (eligibleStatus.length === 0) {
    return {
      found: false,
      code: 'RATE_CARD_NOT_ACTIVE',
      error: 'Matching rate card exists on this site, but none are ACTIVE for billing (Draft, Expired, Inactive, or Demo placeholder only).',
    };
  }

  const dateMatches = eligibleStatus.filter((rc) => {
    if (!rc.effectiveFrom || tripDate < rc.effectiveFrom) return false;
    if (rc.effectiveTo && tripDate > rc.effectiveTo) return false;
    return true;
  });

  if (dateMatches.length === 0) {
    return {
      found: false,
      code: 'RATE_CARD_OUTSIDE_EFFECTIVE_DATES',
      error: `No active rate card on this site covers date ${tripDate}.`,
    };
  }

  const vType = normalizeScopeToken(input.vehicleType);
  const vCat = normalizeScopeToken(input.vehicleCategory);
  const matchedWithScore: Array<{ rc: RateCardRecord; specificity: number }> = [];

  for (const rc of dateMatches) {
    const rcType = normalizeScopeToken(rc.vehicleType);
    const rcCat = normalizeScopeToken(rc.vehicleCategory);
    if (rcType && vType !== rcType) continue;
    if (rcCat && vCat !== rcCat) continue;
    const specificity = rcType && rcCat ? 3 : rcType ? 2 : rcCat ? 1 : 0;
    matchedWithScore.push({ rc, specificity });
  }

  if (matchedWithScore.length === 0) {
    return {
      found: false,
      code: 'VEHICLE_MISMATCH',
      error: `Active rate card(s) on this site do not match cab vehicle type "${input.vehicleType || 'Unspecified'}" / category "${input.vehicleCategory || 'All'}".`,
    };
  }

  const maxSpec = Math.max(...matchedWithScore.map((m) => m.specificity));
  const best = matchedWithScore.filter((m) => m.specificity === maxSpec).map((m) => m.rc);

  if (best.length > 1) {
    return {
      found: false,
      code: 'AMBIGUOUS_RATE_CARD',
      error: `Ambiguous rate selection: ${best.length} active rate cards (${best.map((b) => b.rateCardCode).join(', ')}) match the same site, partner, date, and vehicle scope.`,
    };
  }

  return { found: true, rateCard: best[0] };
}

export function calculateRateCardSimulationTS(
  rateCard: RateCardRecord,
  input: Pick<
    RateCardSimulationInput,
    | 'kilometres'
    | 'baseKm'
    | 'hours'
    | 'hasGuardRoute'
    | 'guardRouteTrips'
    | 'vehicleType'
    | 'vehicleCategory'
    | 'routeId'
    | 'fromPlace'
    | 'toPlace'
    | 'routeName'
  >
): RateCardSimulationResult {
  const method = rateCard.calculationMethod;
  if (!method) {
    return {
      ok: false,
      isSimulation: true,
      error: `Rate card "${rateCard.rateCardCode}" has no calculation method configured.`,
    };
  }

  const cardType = normalizeScopeToken(rateCard.vehicleType);
  const cardCat = normalizeScopeToken(rateCard.vehicleCategory);
  if (cardType && normalizeScopeToken(input.vehicleType) !== cardType) {
    return {
      ok: false,
      isSimulation: true,
      error: `Vehicle type mismatch: card expects "${rateCard.vehicleType}", got "${input.vehicleType || 'Unspecified'}".`,
    };
  }
  if (cardCat && normalizeScopeToken(input.vehicleCategory) !== cardCat) {
    return {
      ok: false,
      isSimulation: true,
      error: `Vehicle category mismatch: card expects "${rateCard.vehicleCategory}", got "${input.vehicleCategory || 'Unspecified'}".`,
    };
  }

  const billableKm = Math.max(0, Number(input.kilometres ?? 0) || 0);
  const baseKm = Math.max(0, Number(input.baseKm ?? input.kilometres ?? 0) || 0);
  const hours = Math.max(0, Number(input.hours ?? 0) || 0);
  const guardTrips = input.hasGuardRoute
    ? Math.max(1, Number(input.guardRouteTrips ?? 1) || 1)
    : Math.max(0, Number(input.guardRouteTrips ?? 0) || 0);

  const steps: string[] = [];
  let baseCalculatedAmount = 0;
  let appliedSlab: RateCardSlabItem | null = null;
  let appliedRoute: FixedTripRouteItem | null = null;

  if (method === 'FIXED_TRIP') {
    const fixedRoutes = Array.isArray(rateCard.fixedTripRoutes) ? rateCard.fixedTripRoutes : [];
    const hasRouteQuery = Boolean(
      input.routeId?.trim() ||
        input.fromPlace?.trim() ||
        input.toPlace?.trim() ||
        input.routeName?.trim()
    );

    if (hasRouteQuery) {
      const matched = matchFixedTripRouteTS(rateCard, input);
      if (matched) {
        if (matched.fixedAmount === null || matched.fixedAmount === undefined) {
          return {
            ok: false,
            isSimulation: true,
            error: `Route "${matched.fromPlace} - ${matched.toPlace}" has no fixed amount configured yet.`,
          };
        }
        appliedRoute = matched;
        baseCalculatedAmount = matched.fixedAmount;
        const dirArrow = matched.tripDirection === 'ONE_WAY' ? '→' : '↔';
        const dirLabel = matched.tripDirection === 'ONE_WAY' ? 'One-Way' : 'To & Fro';
        steps.push(
          `Fixed Trip Route (${matched.fromPlace} ${dirArrow} ${matched.toPlace} · ${dirLabel}): ₹${baseCalculatedAmount.toFixed(2)}`
        );
      } else if (rateCard.fixedTripAmount !== null && rateCard.fixedTripAmount !== undefined) {
        baseCalculatedAmount = rateCard.fixedTripAmount;
        steps.push(
          `Default Fixed Trip Rate (unlisted route fallback): ₹${baseCalculatedAmount.toFixed(2)}`
        );
      } else {
        return {
          ok: false,
          isSimulation: true,
          code: 'ROUTE_NOT_CONFIGURED',
          error: `No Fixed Trip route configured for "${input.routeName || `${input.fromPlace || '?'} - ${input.toPlace || '?'}`}" on "${rateCard.rateCardCode}".`,
        };
      }
    } else if (rateCard.fixedTripAmount !== null && rateCard.fixedTripAmount !== undefined) {
      baseCalculatedAmount = rateCard.fixedTripAmount;
      steps.push(`Fixed Trip Rate: ₹${baseCalculatedAmount.toFixed(2)}`);
    } else if (fixedRoutes.length > 0) {
      return {
        ok: false,
        isSimulation: true,
        code: 'ROUTE_REQUIRED',
        error: `Select a To & Fro place/route (${fixedRoutes
          .slice(0, 4)
          .map((r) => `${r.fromPlace} - ${r.toPlace}`)
          .join(', ')}) to calculate this Fixed Trip Rate card.`,
      };
    } else {
      return {
        ok: false,
        isSimulation: true,
        error: 'Fixed Trip amount or To & Fro route rates are not configured on this card.',
      };
    }
  } else if (method === 'PER_KM') {
    if (rateCard.perKmRate === null || rateCard.perKmRate === undefined || !rateCard.kmCalculationBasis) {
      return { ok: false, isSimulation: true, error: 'Per KM rate or KM basis is not configured.' };
    }
    const kmUsed = rateCard.kmCalculationBasis === 'BASE_KM' ? baseKm : billableKm;
    baseCalculatedAmount = Math.round(kmUsed * rateCard.perKmRate * 100) / 100;
    steps.push(
      `Per KM (${rateCard.kmCalculationBasis === 'BASE_KM' ? 'Base KM' : 'Billable KM'}): ${kmUsed} km × ₹${rateCard.perKmRate.toFixed(2)} = ₹${baseCalculatedAmount.toFixed(2)}`
    );
  } else if (method === 'HOURLY') {
    if (
      rateCard.hourlyRate === null ||
      rateCard.hourlyRate === undefined ||
      rateCard.minimumBillableHours === null ||
      rateCard.minimumBillableHours === undefined
    ) {
      return { ok: false, isSimulation: true, error: 'Hourly rate or minimum billable hours missing.' };
    }
    const minH = rateCard.minimumBillableHours;
    const hrRate = rateCard.hourlyRate;
    const addlRate = rateCard.additionalHourRate ?? hrRate;
    const effectiveHours = Math.max(hours, minH);
    if (effectiveHours <= minH) {
      baseCalculatedAmount = Math.round(minH * hrRate * 100) / 100;
      steps.push(`Hourly Minimum (${minH}h min vs ${hours}h actual): ₹${baseCalculatedAmount.toFixed(2)}`);
    } else {
      const basePart = minH * hrRate;
      const extraHours = effectiveHours - minH;
      const extraPart = extraHours * addlRate;
      baseCalculatedAmount = Math.round((basePart + extraPart) * 100) / 100;
      steps.push(`Hourly Base (${minH}h min): ₹${basePart.toFixed(2)}`);
      steps.push(`Additional Hours (${extraHours}h × ₹${addlRate.toFixed(2)}): ₹${extraPart.toFixed(2)}`);
    }
  } else if (method === 'PACKAGE') {
    if (rateCard.packageAmount === null || rateCard.packageAmount === undefined) {
      return { ok: false, isSimulation: true, error: 'Package base amount is not configured.' };
    }
    const pkg = rateCard.packageAmount;
    const incKm = rateCard.packageIncludedKm ?? 0;
    const incHr = rateCard.packageIncludedHours ?? 0;
    const exKmRate = rateCard.packageExtraKmRate ?? 0;
    const exHrRate = rateCard.packageExtraHourRate ?? 0;
    const extraKm = incKm > 0 ? Math.max(0, billableKm - incKm) : 0;
    const extraHr = incHr > 0 ? Math.max(0, hours - incHr) : 0;
    const extraKmCharge = Math.round(extraKm * exKmRate * 100) / 100;
    const extraHrCharge = Math.round(extraHr * exHrRate * 100) / 100;
    baseCalculatedAmount = Math.round((pkg + extraKmCharge + extraHrCharge) * 100) / 100;
    steps.push(`Package Base (${incKm} km / ${incHr} hr): ₹${pkg.toFixed(2)}`);
    if (extraKm > 0) {
      steps.push(`Extra KM (${extraKm} km × ₹${exKmRate.toFixed(2)}): ₹${extraKmCharge.toFixed(2)}`);
    }
    if (extraHr > 0) {
      steps.push(`Extra Hours (${extraHr} hr × ₹${exHrRate.toFixed(2)}): ₹${extraHrCharge.toFixed(2)}`);
    }
  } else if (method === 'SLAB_BASED') {
    const slabCheck = validateRateCardSlabsTS(rateCard.slabs, rateCard.slabEvaluationMode || '');
    if (!slabCheck.valid || !rateCard.slabEvaluationMode) {
      return {
        ok: false,
        isSimulation: true,
        error: slabCheck.error || 'Slab configuration or evaluation mode is missing.',
      };
    }
    const sorted = slabCheck.normalizedSlabs;
    const hasHourSlab = sorted.some((s) => s.calculationType === 'PER_HOUR');
    const metric = hasHourSlab && hours > 0 && billableKm === 0 ? hours : billableKm;

    if (rateCard.slabEvaluationMode === 'FINAL_SLAB_REACHED') {
      const matched = sorted.find(
        (s) => metric >= s.minimumValue && (s.maximumValue === null || metric <= s.maximumValue)
      );
      if (!matched) {
        return {
          ok: false,
          isSimulation: true,
          error: `Value (${metric}) falls inside an uncovered slab gap on "${rateCard.rateCardCode}".`,
        };
      }
      appliedSlab = matched;
      if (matched.calculationType === 'FIXED') {
        baseCalculatedAmount = matched.fixedAmount ?? matched.rateAmount ?? 0;
        steps.push(
          `Final Slab (${matched.minimumValue}–${matched.maximumValue ?? '∞'}): Fixed ₹${baseCalculatedAmount.toFixed(2)}`
        );
      } else if (matched.calculationType === 'PER_KM' || matched.calculationType === 'PER_HOUR') {
        baseCalculatedAmount = Math.round(metric * (matched.rateAmount ?? 0) * 100) / 100;
        steps.push(
          `Final Slab (${matched.minimumValue}–${matched.maximumValue ?? '∞'}): ${metric} × ₹${(matched.rateAmount ?? 0).toFixed(2)} = ₹${baseCalculatedAmount.toFixed(2)}`
        );
      } else {
        const fix = matched.fixedAmount ?? 0;
        const extra = Math.max(0, metric - matched.minimumValue);
        const varAmt = Math.round(extra * (matched.rateAmount ?? 0) * 100) / 100;
        baseCalculatedAmount = Math.round((fix + varAmt) * 100) / 100;
        steps.push(
          `Final Slab (${matched.minimumValue}–${matched.maximumValue ?? '∞'}): Base ₹${fix.toFixed(2)} + (${extra} × ₹${(matched.rateAmount ?? 0).toFixed(2)}) = ₹${baseCalculatedAmount.toFixed(2)}`
        );
      }
    } else {
      let running = 0;
      const slices: RateCardSlabItem[] = [];
      for (const s of sorted) {
        if (metric <= s.minimumValue && !(metric === 0 && s.minimumValue === 0)) continue;
        const upper = s.maximumValue === null ? metric : Math.min(metric, s.maximumValue);
        const span = Math.max(0, upper - s.minimumValue);
        if (span === 0 && !(metric === 0 && s.minimumValue === 0 && s.calculationType === 'FIXED')) {
          continue;
        }
        let sliceCharge = 0;
        if (s.calculationType === 'FIXED') {
          sliceCharge = s.fixedAmount ?? s.rateAmount ?? 0;
        } else if (s.calculationType === 'FIXED_PLUS_PER_KM') {
          sliceCharge = (s.fixedAmount ?? 0) + span * (s.rateAmount ?? 0);
        } else {
          sliceCharge = span * (s.rateAmount ?? 0);
        }
        sliceCharge = Math.round(sliceCharge * 100) / 100;
        running = Math.round((running + sliceCharge) * 100) / 100;
        slices.push(s);
        steps.push(
          `Incremental Slab (${s.minimumValue}–${s.maximumValue ?? '∞'} · ${span} units): ₹${sliceCharge.toFixed(2)}`
        );
      }
      if (slices.length === 0) {
        return {
          ok: false,
          isSimulation: true,
          error: `Value (${metric}) did not match any slab range on "${rateCard.rateCardCode}".`,
        };
      }
      appliedSlab = slices[slices.length - 1];
      baseCalculatedAmount = running;
    }
  }

  let guardRouteCharge = 0;
  if (guardTrips > 0) {
    if (!rateCard.guardRouteEnabled || rateCard.guardRouteAmount === null || rateCard.guardRouteAmount === undefined) {
      steps.push('Guard Route (Roster Flag): Not enabled/configured on this card (₹0.00)');
    } else {
      guardRouteCharge = Math.round(guardTrips * rateCard.guardRouteAmount * 100) / 100;
      steps.push(
        `Guard Route (Per Roster · ${guardTrips} trip${guardTrips > 1 ? 's' : ''}): ${guardTrips} × ₹${rateCard.guardRouteAmount.toFixed(2)} = ₹${guardRouteCharge.toFixed(2)}`
      );
    }
  }

  const totalAmount = Math.round((baseCalculatedAmount + guardRouteCharge) * 100) / 100;
  return {
    ok: true,
    isSimulation: true,
    rateCard,
    appliedSlab,
    appliedRoute,
    baseCalculatedAmount,
    guardRouteCharge,
    totalAmount,
    steps,
  };
}

export function subscribePermittedRateCards(
  profile: FirestoreUserProfile | null,
  lookups: Partial<RateCardLookupMaps>,
  onCards: (cards: RateCardRecord[], meta: SnapshotMetadataInfo) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  const normalizedRole = profile ? normalizeUserRole(profile.role) : null;
  if (
    !profile ||
    !profile.active ||
    !normalizedRole ||
    normalizedRole === 'Vendor' ||
    normalizedRole === 'Sub-Vendor'
  ) {
    onCards([], { fromCache: false, hasPendingWrites: false });
    return () => {};
  }

  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }

  const activeAuthUser = firebaseAuth?.currentUser;
  if (!activeAuthUser || activeAuthUser.uid !== profile.uid) {
    onError('Firebase Authentication session is not ready for this user UID. Please sign in again.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    if (normalizedRole === 'Super Admin') {
      const q = query(collection(db, RATE_CARDS_COLLECTION), limit(250));
      return onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snapshot) => {
          const items = snapshot.docs
            .map((d) => normalizeRateCardRecord(d.id, d.data() as Record<string, unknown>, lookups))
            .sort((a, b) => a.rateCardCode.localeCompare(b.rateCardCode));
          onCards(items, {
            fromCache: snapshot.metadata.fromCache,
            hasPendingWrites: snapshot.metadata.hasPendingWrites,
          });
        },
        (err) => onError(getFriendlyFirestoreError(err))
      );
    }

    const permittedSiteIds = Array.from(
      new Set(
        (profile.siteIds ?? [])
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => id.length > 0)
      )
    );

    if (permittedSiteIds.length === 0) {
      onCards([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    const q = query(
      collection(db, RATE_CARDS_COLLECTION),
      where('siteId', 'in', permittedSiteIds.slice(0, 30)),
      limit(200)
    );

    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => normalizeRateCardRecord(d.id, d.data() as Record<string, unknown>, lookups))
          .sort((a, b) => a.rateCardCode.localeCompare(b.rateCardCode));
        onCards(items, {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        });
      },
      (err) => onError(getFriendlyFirestoreError(err))
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

export function subscribeRateCardVersions(
  rateCard: RateCardRecord | null,
  profile: FirestoreUserProfile | null,
  onVersions: (versions: RateCardVersionRecord[]) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  const normalizedRole = profile ? normalizeUserRole(profile.role) : null;
  if (
    !rateCard ||
    !profile ||
    !profile.active ||
    !normalizedRole ||
    normalizedRole === 'Vendor' ||
    normalizedRole === 'Sub-Vendor' ||
    firestoreServiceStatus.state !== 'configured_initialized'
  ) {
    onVersions([]);
    return () => {};
  }

  try {
    const db = requireFirestore();
    const targetCardId = rateCard.rateCardId ?? rateCard.id;
    const q =
      normalizedRole === 'Super Admin'
        ? query(
            collection(db, RATE_CARD_VERSIONS_COLLECTION),
            where('rateCardId', '==', targetCardId),
            limit(50)
          )
        : query(
            collection(db, RATE_CARD_VERSIONS_COLLECTION),
            where('rateCardId', '==', targetCardId),
            where('siteId', '==', rateCard.siteId),
            limit(50)
          );

    return onSnapshot(
      q,
      (snapshot) => {
        const list: RateCardVersionRecord[] = snapshot.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              versionId: sanitizeString(raw.versionId, 128) || d.id,
              rateCardId: sanitizeString(raw.rateCardId, 128),
              rateCardCode: sanitizeString(raw.rateCardCode, 36),
              rateCardName: sanitizeString(raw.rateCardName, 140),
              versionNumber: Number(raw.versionNumber ?? 1),
              siteId: sanitizeString(raw.siteId, 128),
              siteName: sanitizeString(raw.siteName, 140),
              rateType: (RATE_CARD_TYPES.includes(raw.rateType as RateCardType)
                ? raw.rateType
                : 'CLIENT_BILLING') as RateCardType,
              partyId: sanitizeString(raw.partyId, 128),
              partyName: sanitizeString(raw.partyName, 160),
              vehicleType: sanitizeString(raw.vehicleType, 40),
              vehicleCategory: sanitizeString(raw.vehicleCategory, 40),
              calculationMethod: (RATE_CALCULATION_METHODS.includes(
                raw.calculationMethod as RateCalculationMethod
              )
                ? raw.calculationMethod
                : '') as RateCalculationMethod | '',
              snapshotJson: sanitizeString(raw.snapshotJson, 24000),
              statusAtSnapshot: (RATE_CARD_STATUSES.includes(raw.statusAtSnapshot as RateCardStatus)
                ? raw.statusAtSnapshot
                : 'DRAFT') as RateCardStatus,
              effectiveFrom: sanitizeString(raw.effectiveFrom, 16),
              effectiveTo: sanitizeString(raw.effectiveTo, 16),
              guardRouteAmount: sanitizeOptionalNum(raw.guardRouteAmount),
              actionLabel: sanitizeString(raw.actionLabel, 120),
              actorUid: sanitizeString(raw.actorUid, 128),
              actorName: sanitizeString(raw.actorName, 120),
              createdAt: raw.createdAt,
            };
          })
          .sort((a, b) => b.versionNumber - a.versionNumber);
        onVersions(list);
      },
      (err) => onError(getFriendlyFirestoreError(err))
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

function buildRateCardFirestoreDoc(
  actor: FirestoreUserProfile,
  draft: RateCardFormDraft,
  targetId: string,
  normalizedCode: string,
  versionNumber: number,
  targetStatus: RateCardStatus,
  lookups: RateCardLookupMaps,
  previousCard?: RateCardRecord | null
) {
  const clientId = draft.rateType === 'CLIENT_BILLING' ? draft.clientId.trim() : null;
  const vendorId = draft.rateType === 'VENDOR_PAYABLE' ? draft.vendorId.trim() : null;
  const subVendorId = draft.rateType === 'SUBVENDOR_PAYABLE' ? draft.subVendorId.trim() : null;
  const partyName =
    draft.rateType === 'CLIENT_BILLING'
      ? lookups.clientNamesById[clientId ?? ''] || clientId || ''
      : draft.rateType === 'VENDOR_PAYABLE'
        ? lookups.vendorNamesById[vendorId ?? ''] || vendorId || ''
        : lookups.subVendorNamesById[subVendorId ?? ''] || subVendorId || '';

  const siteName = lookups.siteNamesById[draft.siteId] || draft.siteId;
  const guardAmt = sanitizeOptionalNum(draft.guardRouteAmount);
  const slabsClean: RateCardSlabItem[] = (draft.slabs ?? []).map((s, idx) => ({
    slabId: sanitizeString(s.slabId, 64) || `slab-row-${idx + 1}`,
    ...(s.label?.trim() ? { label: s.label.trim().slice(0, 80) } : {}),
    minimumValue: Number(s.minimumValue),
    maximumValue: s.maximumValue === null || String(s.maximumValue) === '' ? null : Number(s.maximumValue),
    rateAmount: sanitizeOptionalNum(s.rateAmount),
    fixedAmount: sanitizeOptionalNum(s.fixedAmount),
    calculationType: s.calculationType,
    ...(s.additionalRules?.trim() ? { additionalRules: s.additionalRules.trim().slice(0, 200) } : {}),
  }));

  const fixedTripRoutesClean: FixedTripRouteItem[] = (draft.fixedTripRoutes ?? []).map((r, idx) => {
    const fromPlace = sanitizeString(r.fromPlace, 80);
    const toPlace = sanitizeString(r.toPlace, 80);
    const fixedAmount = sanitizeOptionalNum(r.fixedAmount);
    return {
      routeId: sanitizeString(r.routeId, 64) || `route-${idx + 1}`,
      fromPlace,
      toPlace,
      tripDirection: r.tripDirection === 'ONE_WAY' ? 'ONE_WAY' : 'TO_AND_FRO',
      routeLabel:
        sanitizeString(r.routeLabel, 120) ||
        (fromPlace && toPlace ? `${fromPlace} - ${toPlace}` : ''),
      fixedAmount: Number.isNaN(fixedAmount) ? null : fixedAmount,
      ...(r.notes?.trim() ? { notes: r.notes.trim().slice(0, 200) } : {}),
    };
  });

  return {
    rateCardId: targetId,
    rateCardName: draft.rateCardName.trim().slice(0, 140),
    rateCardCode: normalizedCode,
    siteId: draft.siteId.trim(),
    siteName: siteName.slice(0, 140),
    rateType: draft.rateType,
    clientId,
    vendorId,
    subVendorId,
    partyName: partyName.slice(0, 160),
    vehicleType: draft.vehicleType.trim().slice(0, 40),
    vehicleCategory: draft.vehicleCategory.trim().slice(0, 40),
    calculationMethod: draft.calculationMethod || '',
    fixedTripAmount: sanitizeOptionalNum(draft.fixedTripAmount),
    fixedTripRoutes: fixedTripRoutesClean,
    perKmRate: sanitizeOptionalNum(draft.perKmRate),
    kmCalculationBasis: draft.kmCalculationBasis || '',
    hourlyRate: sanitizeOptionalNum(draft.hourlyRate),
    minimumBillableHours: sanitizeOptionalNum(draft.minimumBillableHours),
    additionalHourRate: sanitizeOptionalNum(draft.additionalHourRate),
    packageAmount: sanitizeOptionalNum(draft.packageAmount),
    packageIncludedKm: sanitizeOptionalNum(draft.packageIncludedKm),
    packageIncludedHours: sanitizeOptionalNum(draft.packageIncludedHours),
    packageExtraKmRate: sanitizeOptionalNum(draft.packageExtraKmRate),
    packageExtraHourRate: sanitizeOptionalNum(draft.packageExtraHourRate),
    slabEvaluationMode: draft.slabEvaluationMode || '',
    slabs: slabsClean,
    guardRouteEnabled: draft.guardRouteEnabled === true,
    guardRouteAmount: Number.isNaN(guardAmt) ? null : guardAmt,
    guardRouteNotes: draft.guardRouteNotes.trim().slice(0, 300),
    effectiveFrom: draft.effectiveFrom.trim(),
    effectiveTo: draft.effectiveTo.trim(),
    status: targetStatus,
    versionNumber,
    previousVersionId: draft.previousVersionId ?? previousCard?.previousVersionId ?? null,
    isDemoPlaceholder: draft.isDemoPlaceholder === true,
    approvedByUid:
      targetStatus === 'ACTIVE' ? actor.uid : previousCard?.approvedByUid ?? null,
    approvedByName:
      targetStatus === 'ACTIVE' ? actor.fullName.slice(0, 120) : previousCard?.approvedByName ?? null,
    approvedAt:
      targetStatus === 'ACTIVE' ? serverTimestamp() : previousCard?.approvedAt ?? null,
    activatedByUid:
      targetStatus === 'ACTIVE' ? actor.uid : previousCard?.activatedByUid ?? null,
    activatedByName:
      targetStatus === 'ACTIVE' ? actor.fullName.slice(0, 120) : previousCard?.activatedByName ?? null,
    activatedAt:
      targetStatus === 'ACTIVE' ? serverTimestamp() : previousCard?.activatedAt ?? null,
    deactivatedByUid:
      targetStatus === 'INACTIVE' ? actor.uid : previousCard?.deactivatedByUid ?? null,
    deactivatedByName:
      targetStatus === 'INACTIVE' ? actor.fullName.slice(0, 120) : previousCard?.deactivatedByName ?? null,
    deactivatedAt:
      targetStatus === 'INACTIVE' ? serverTimestamp() : previousCard?.deactivatedAt ?? null,
    createdBy: previousCard?.createdBy || actor.uid,
    createdByName: previousCard?.createdByName || actor.fullName.slice(0, 120),
    updatedBy: actor.uid,
    updatedByName: actor.fullName.slice(0, 120),
  };
}

export interface SaveRateCardParams {
  actor: FirestoreUserProfile;
  draft: RateCardFormDraft;
  isEdit: boolean;
  previousCard?: RateCardRecord | null;
  existingCards: RateCardRecord[];
  lookups: RateCardLookupMaps;
  refs?: RateCardValidationRefs;
  actionNote?: string;
}

export async function saveRateCardWithAudit({
  actor,
  draft,
  isEdit,
  previousCard,
  existingCards,
  lookups,
  refs,
  actionNote,
}: SaveRateCardParams): Promise<RateCardRecord> {
  const db = requireFirestore();
  const validation = validateRateCardDraftTS(
    draft,
    existingCards,
    refs ?? lookups,
    isEdit,
    draft.status
  );
  if (!validation.valid || !validation.normalizedCode) {
    throw new Error(validation.error || 'Rate card validation failed.');
  }

  const normalizedCode = validation.normalizedCode;
  const targetId =
    isEdit && previousCard
      ? previousCard.rateCardId ?? previousCard.id
      : draft.rateCardId?.trim() || generateRateCardId(normalizedCode);

  const nextVersionNumber =
    isEdit && previousCard ? (previousCard.versionNumber || 1) + 1 : draft.versionNumber || 1;

  const oldCode = previousCard?.rateCardCode?.trim().toUpperCase();
  const cardRef = doc(db, RATE_CARDS_COLLECTION, targetId);
  const newCodeRef = doc(db, RATE_CARD_CODES_COLLECTION, normalizedCode);
  const oldCodeRef =
    oldCode && oldCode !== normalizedCode ? doc(db, RATE_CARD_CODES_COLLECTION, oldCode) : null;
  const versionId = `${targetId}-v${nextVersionNumber}-${Date.now().toString(36)}`;
  const versionRef = doc(db, RATE_CARD_VERSIONS_COLLECTION, versionId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  const docPayload = buildRateCardFirestoreDoc(
    actor,
    draft,
    targetId,
    normalizedCode,
    nextVersionNumber,
    draft.status,
    lookups,
    previousCard
  );

  const partyId =
    docPayload.clientId ?? docPayload.vendorId ?? docPayload.subVendorId ?? 'unknown';

  const snapshotJson = JSON.stringify({
    rateCardCode: docPayload.rateCardCode,
    rateCardName: docPayload.rateCardName,
    siteId: docPayload.siteId,
    rateType: docPayload.rateType,
    partyId,
    vehicleType: docPayload.vehicleType,
    vehicleCategory: docPayload.vehicleCategory,
    calculationMethod: docPayload.calculationMethod,
    fixedTripAmount: docPayload.fixedTripAmount,
    fixedTripRoutes: docPayload.fixedTripRoutes,
    perKmRate: docPayload.perKmRate,
    kmCalculationBasis: docPayload.kmCalculationBasis,
    hourlyRate: docPayload.hourlyRate,
    minimumBillableHours: docPayload.minimumBillableHours,
    additionalHourRate: docPayload.additionalHourRate,
    packageAmount: docPayload.packageAmount,
    packageIncludedKm: docPayload.packageIncludedKm,
    packageIncludedHours: docPayload.packageIncludedHours,
    packageExtraKmRate: docPayload.packageExtraKmRate,
    packageExtraHourRate: docPayload.packageExtraHourRate,
    slabEvaluationMode: docPayload.slabEvaluationMode,
    slabs: docPayload.slabs,
    guardRouteEnabled: docPayload.guardRouteEnabled,
    guardRouteAmount: docPayload.guardRouteAmount,
    effectiveFrom: docPayload.effectiveFrom,
    effectiveTo: docPayload.effectiveTo,
    status: docPayload.status,
    versionNumber: nextVersionNumber,
  }).slice(0, 23900);

  const actionLabel =
    actionNote ||
    (draft.status === 'ACTIVE'
      ? isEdit
        ? 'Updated & Activated Rate Card'
        : 'Created & Activated Rate Card'
      : isEdit
        ? 'Updated Rate Card'
        : 'Created Rate Card Draft');

  await runTransaction(db, async (tx) => {
    const codeSnap = await tx.get(newCodeRef);
    if (codeSnap.exists() && codeSnap.data()?.rateCardId !== targetId) {
      throw new Error(`Duplicate Rate Card Code "${normalizedCode}" already exists.`);
    }

    if (isEdit && previousCard) {
      const existingSnap = await tx.get(cardRef);
      if (!existingSnap.exists()) {
        throw new Error(`Rate Card "${targetId}" does not exist in Firestore yet.`);
      }
      tx.update(cardRef, {
        ...docPayload,
        createdBy: existingSnap.data().createdBy ?? docPayload.createdBy,
        createdAt: existingSnap.data().createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(cardRef, {
        ...docPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    tx.set(newCodeRef, {
      rateCardId: targetId,
      rateCardCode: normalizedCode,
      updatedAt: serverTimestamp(),
    });

    if (oldCodeRef) {
      tx.delete(oldCodeRef);
    }

    tx.set(versionRef, {
      versionId,
      rateCardId: targetId,
      rateCardCode: normalizedCode,
      rateCardName: docPayload.rateCardName,
      versionNumber: nextVersionNumber,
      siteId: docPayload.siteId,
      siteName: docPayload.siteName,
      rateType: docPayload.rateType,
      partyId,
      partyName: docPayload.partyName,
      vehicleType: docPayload.vehicleType,
      vehicleCategory: docPayload.vehicleCategory,
      calculationMethod: docPayload.calculationMethod,
      guardRouteAmount: docPayload.guardRouteAmount,
      effectiveFrom: docPayload.effectiveFrom,
      effectiveTo: docPayload.effectiveTo,
      statusAtSnapshot: docPayload.status,
      snapshotJson,
      actionLabel: actionLabel.slice(0, 120),
      actorUid: actor.uid,
      actorName: actor.fullName.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    const summary = `${normalizedCode} (${getRateCardTypeLabel(docPayload.rateType)} -> ${docPayload.partyName}, v${nextVersionNumber}, status=${docPayload.status}, guardRoute=${docPayload.guardRouteEnabled ? `₹${docPayload.guardRouteAmount ?? 0}` : 'Off'})`;
    tx.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'Rate Cards & Slabs',
      action: actionLabel.slice(0, 120),
      targetUid: targetId,
      recordRef: normalizedCode,
      siteId: docPayload.siteId,
      site: docPayload.siteName.slice(0, 180),
      beforeValue: previousCard
        ? `${previousCard.rateCardCode} v${previousCard.versionNumber} (${previousCard.status})`.slice(0, 500)
        : null,
      afterValue: `${normalizedCode} v${nextVersionNumber} (${docPayload.status})`.slice(0, 500),
      summary: summary.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  });

  return {
    ...(docPayload as unknown as RateCardRecord),
    id: targetId,
    partyName: docPayload.partyName,
  };
}

export async function transitionRateCardStatusWithAudit({
  actor,
  card,
  nextStatus,
  existingCards,
  lookups,
  refs,
}: {
  actor: FirestoreUserProfile;
  card: RateCardRecord;
  nextStatus: 'ACTIVE' | 'INACTIVE';
  existingCards: RateCardRecord[];
  lookups: RateCardLookupMaps;
  refs?: RateCardValidationRefs;
}): Promise<RateCardRecord> {
  const draft: RateCardFormDraft = {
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
    fixedTripRoutes: (card.fixedTripRoutes ?? []).map((r) => ({ ...r })),
    perKmRate: card.perKmRate != null ? String(card.perKmRate) : '',
    kmCalculationBasis: card.kmCalculationBasis ?? '',
    hourlyRate: card.hourlyRate != null ? String(card.hourlyRate) : '',
    minimumBillableHours: card.minimumBillableHours != null ? String(card.minimumBillableHours) : '',
    additionalHourRate: card.additionalHourRate != null ? String(card.additionalHourRate) : '',
    packageAmount: card.packageAmount != null ? String(card.packageAmount) : '',
    packageIncludedKm: card.packageIncludedKm != null ? String(card.packageIncludedKm) : '',
    packageIncludedHours: card.packageIncludedHours != null ? String(card.packageIncludedHours) : '',
    packageExtraKmRate: card.packageExtraKmRate != null ? String(card.packageExtraKmRate) : '',
    packageExtraHourRate: card.packageExtraHourRate != null ? String(card.packageExtraHourRate) : '',
    slabEvaluationMode: card.slabEvaluationMode ?? '',
    slabs: card.slabs ?? [],
    guardRouteEnabled: card.guardRouteEnabled,
    guardRouteAmount: card.guardRouteAmount != null ? String(card.guardRouteAmount) : '',
    guardRouteNotes: card.guardRouteNotes ?? '',
    effectiveFrom: card.effectiveFrom,
    effectiveTo: card.effectiveTo ?? '',
    status: nextStatus,
    versionNumber: card.versionNumber,
    previousVersionId: card.previousVersionId,
    isDemoPlaceholder: card.isDemoPlaceholder,
  };

  return saveRateCardWithAudit({
    actor,
    draft,
    isEdit: true,
    previousCard: card,
    existingCards,
    lookups,
    refs,
    actionNote: nextStatus === 'ACTIVE' ? 'Activated Rate Card' : 'Deactivated Rate Card',
  });
}

export function buildNewVersionDraftFromCard(card: RateCardRecord): RateCardFormDraft {
  const nextVer = (card.versionNumber || 1) + 1;
  const suffix = `-V${nextVer}`;
  const candidateCode = `${card.rateCardCode.slice(0, 36 - suffix.length)}${suffix}`;

  return {
    rateCardName: `${card.rateCardName} (Rev v${nextVer})`.slice(0, 140),
    rateCardCode: candidateCode,
    siteId: card.siteId,
    rateType: card.rateType,
    clientId: card.clientId ?? '',
    vendorId: card.vendorId ?? '',
    subVendorId: card.subVendorId ?? '',
    vehicleType: card.vehicleType ?? '',
    vehicleCategory: card.vehicleCategory ?? '',
    calculationMethod: card.calculationMethod,
    fixedTripAmount: card.fixedTripAmount != null ? String(card.fixedTripAmount) : '',
    fixedTripRoutes: (card.fixedTripRoutes ?? []).map((r) => ({ ...r })),
    perKmRate: card.perKmRate != null ? String(card.perKmRate) : '',
    kmCalculationBasis: card.kmCalculationBasis ?? '',
    hourlyRate: card.hourlyRate != null ? String(card.hourlyRate) : '',
    minimumBillableHours: card.minimumBillableHours != null ? String(card.minimumBillableHours) : '',
    additionalHourRate: card.additionalHourRate != null ? String(card.additionalHourRate) : '',
    packageAmount: card.packageAmount != null ? String(card.packageAmount) : '',
    packageIncludedKm: card.packageIncludedKm != null ? String(card.packageIncludedKm) : '',
    packageIncludedHours: card.packageIncludedHours != null ? String(card.packageIncludedHours) : '',
    packageExtraKmRate: card.packageExtraKmRate != null ? String(card.packageExtraKmRate) : '',
    packageExtraHourRate: card.packageExtraHourRate != null ? String(card.packageExtraHourRate) : '',
    slabEvaluationMode: card.slabEvaluationMode ?? '',
    slabs: card.slabs.map((s) => ({ ...s })),
    guardRouteEnabled: card.guardRouteEnabled,
    guardRouteAmount: card.guardRouteAmount != null ? String(card.guardRouteAmount) : '',
    guardRouteNotes: card.guardRouteNotes ?? '',
    effectiveFrom: card.effectiveFrom,
    effectiveTo: card.effectiveTo ?? '',
    status: 'DRAFT',
    versionNumber: nextVer,
    previousVersionId: card.rateCardId ?? card.id,
    isDemoPlaceholder: false,
  };
}

export async function safeDeleteRateCardWithAudit(
  actor: FirestoreUserProfile,
  card: RateCardRecord
): Promise<void> {
  if (actor.role !== 'Super Admin') {
    throw new Error('Only Super Admin can delete unlinked draft rate cards.');
  }
  if (card.status !== 'DRAFT') {
    throw new Error(
      'Active, Expired, or Inactive rate cards cannot be deleted to preserve financial history. Deactivate instead.'
    );
  }
  const db = requireFirestore();
  const targetId = card.rateCardId ?? card.id;

  const versionsSnap = await getDocs(
    query(
      collection(db, RATE_CARD_VERSIONS_COLLECTION),
      where('rateCardId', '==', targetId),
      limit(5)
    )
  );
  if (versionsSnap.size > 1) {
    throw new Error(
      'Rate cards with multiple historical version snapshots cannot be deleted. Deactivate instead.'
    );
  }

  const cardRef = doc(db, RATE_CARDS_COLLECTION, targetId);
  const codeRef = doc(db, RATE_CARD_CODES_COLLECTION, card.rateCardCode.trim().toUpperCase());
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  await runTransaction(db, async (tx) => {
    tx.delete(cardRef);
    tx.delete(codeRef);
    tx.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role as UserRole,
      module: 'Rate Cards & Slabs',
      action: 'Deleted Draft Rate Card',
      targetUid: targetId,
      recordRef: card.rateCardCode,
      siteId: card.siteId,
      site: card.siteName.slice(0, 180),
      beforeValue: `${card.rateCardCode} (${card.status})`.slice(0, 500),
      summary: `Deleted unlinked draft rate card "${card.rateCardName}" (${card.rateCardCode}).`,
      createdAt: serverTimestamp(),
    });
  });
}
