import {
  Unsubscribe,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEMO_MASTER_TRIPS,
} from '../data/demoData';
import {
  SITE_CATALOG,
  normalizeUserRole,
  resolveCanonicalSiteId,
  resolveSiteDisplayName,
} from '../security/permissions';
import {
  AuditLogRecord,
  CabOwnerType,
  CabOwnershipType,
  CabRecord,
  FirestoreUserProfile,
  RecordStatus,
  SubVendorBillRecord,
  SubVendorOwnershipType,
  SubVendorRecord,
  UserRole,
  VendorRecord,
} from '../types/models';
import { firebaseAuth } from './auth';
import {
  OperationType,
  SnapshotMetadataInfo,
  firestoreServiceStatus,
  getFriendlyFirestoreError,
  handleFirestoreError,
  requireFirestore,
} from './firestore';
import { AUDIT_LOGS_COLLECTION } from './userProfileService';

export const VENDORS_COLLECTION = 'vendors';
export const VENDOR_CODES_COLLECTION = 'vendor_codes';
export const SUB_VENDORS_COLLECTION = 'sub_vendors';
export const SUB_VENDOR_CODES_COLLECTION = 'sub_vendor_codes';
export const CABS_COLLECTION = 'cabs';
export const CAB_CODES_COLLECTION = 'cab_codes';

export const DEFAULT_VEHICLE_TYPES = [
  'Sedan',
  'SUV',
  'Hatchback',
  'MUV',
  'Tempo Traveller',
  'Electric Sedan',
  'Electric SUV',
  'Coach / Bus',
] as const;

export const DEFAULT_VEHICLE_CATEGORIES = [
  '4-Seater Compact',
  '4-Seater Executive',
  '6-Seater MUV',
  '7-Seater SUV',
  '12-Seater Traveller',
  'EV Zero-Emission',
] as const;

const VALID_ROLES: UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
];

export interface VendorFormDraft {
  vendorId?: string;
  vendorName: string;
  legalName: string;
  vendorCode: string;
  contactPerson: string;
  mobileNumber: string;
  alternateMobile: string;
  email: string;
  billingAddress: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  paymentTerms: string;
  permittedSiteIds: string[];
  active: boolean;
}

export interface SubVendorFormDraft {
  subVendorId?: string;
  subVendorName: string;
  subVendorCode: string;
  ownershipType: 'SINGLE_CAB_OWNER' | 'MULTI_CAB_OWNER';
  linkedVendorId: string; // '' when independent
  contactPerson: string;
  mobileNumber: string;
  alternateMobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  paymentTerms: string;
  permittedSiteIds: string[];
  active: boolean;
}

export interface CabFormDraft {
  cabId?: string;
  registrationNumber: string;
  cabNumber?: string;
  vehicleMake: string;
  vehicleModel: string;
  vehicleType: string;
  vehicleCategory: string;
  category?: string;
  seatingCapacity: string;
  ownershipType: CabOwnershipType;
  ownerType?: CabOwnerType;
  ownerId?: string;
  vendorId: string;
  subVendorId: string;
  vendorAccessAuthorized: boolean;
  ownerName: string;
  driverName: string;
  driverMobile: string;
  driverPhone?: string;
  insuranceExpiryDate: string;
  permitExpiryDate: string;
  fitnessExpiryDate: string;
  permittedSiteIds: string[];
  active: boolean;
  remarks: string;
}

export interface MasterValidationResult {
  valid: boolean;
  error?: string;
  duplicateWarning?: string | null;
  expiryWarnings?: string[];
  normalizedCode?: string;
  normalizedOwnershipType?: CabOwnershipType;
  ownerId?: string;
  normalizedSiteIds?: string[];
}

export interface CabDocumentExpiryEntry {
  key: 'insuranceExpiryDate' | 'permitExpiryDate' | 'fitnessExpiryDate';
  label: string;
  date: string;
  status: 'missing' | 'valid' | 'expiring_soon' | 'expired';
  daysRemaining: number | null;
}

export interface CabExpiryEvaluation {
  hasExpired: boolean;
  hasExpiringSoon: boolean;
  expiredLabels: string[];
  expiringSoonLabels: string[];
  entries: CabDocumentExpiryEntry[];
}

export interface VendorLinkedCounts {
  subVendors: number;
  cabs: number;
  trips: number;
  bills: number;
}

export interface SubVendorLinkedCounts {
  cabs: number;
  trips: number;
  bills: number;
}

export interface CabLinkedCounts {
  trips: number;
  expenses: number;
}

function sanitizeString(value: unknown, maxLen = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeOptional(value: unknown, maxLen = 300): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

export function isValidCalendarDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function evaluateCabDocumentExpiry(
  cab: Pick<CabRecord, 'insuranceExpiryDate' | 'permitExpiryDate' | 'fitnessExpiryDate'>,
  refDateIso?: string
): CabExpiryEvaluation {
  const todayStr = refDateIso || new Date().toISOString().slice(0, 10);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);

  const specs: Array<{
    key: 'insuranceExpiryDate' | 'permitExpiryDate' | 'fitnessExpiryDate';
    label: string;
  }> = [
    { key: 'insuranceExpiryDate', label: 'Insurance' },
    { key: 'permitExpiryDate', label: 'Permit' },
    { key: 'fitnessExpiryDate', label: 'Fitness' },
  ];

  const entries: CabDocumentExpiryEntry[] = specs.map(({ key, label }) => {
    const raw = sanitizeString(cab[key], 16);
    if (!raw || !isValidCalendarDateString(raw)) {
      return { key, label, date: '', status: 'missing', daysRemaining: null };
    }
    const [y, m, d] = raw.split('-').map(Number);
    const targetUtc = Date.UTC(y, m - 1, d);
    const daysRemaining = Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000));
    const status: CabDocumentExpiryEntry['status'] =
      daysRemaining < 0 ? 'expired' : daysRemaining <= 30 ? 'expiring_soon' : 'valid';
    return { key, label, date: raw, status, daysRemaining };
  });

  const expiredLabels = entries
    .filter((e) => e.status === 'expired')
    .map((e) => `${e.label} (${e.date})`);
  const expiringSoonLabels = entries
    .filter((e) => e.status === 'expiring_soon')
    .map((e) => `${e.label} (${e.daysRemaining}d)`);

  return {
    hasExpired: expiredLabels.length > 0,
    hasExpiringSoon: expiringSoonLabels.length > 0,
    expiredLabels,
    expiringSoonLabels,
    entries,
  };
}

export function normalizeOwnershipEnum(
  raw: SubVendorOwnershipType | unknown
): 'SINGLE_CAB_OWNER' | 'MULTI_CAB_OWNER' {
  if (raw === 'MULTI_CAB_OWNER' || raw === 'Multi-Cab Owner') return 'MULTI_CAB_OWNER';
  return 'SINGLE_CAB_OWNER';
}

export function formatOwnershipLabel(raw: SubVendorOwnershipType | unknown): string {
  return normalizeOwnershipEnum(raw) === 'MULTI_CAB_OWNER'
    ? 'Multi-Cab Owner'
    : 'Single Cab Owner';
}

export function normalizeCabOwnershipType(raw: CabOwnerType | unknown): CabOwnershipType {
  if (raw === 'COMPANY_OWNED' || raw === 'Company') return 'COMPANY_OWNED';
  if (raw === 'VENDOR_OWNED' || raw === 'OWNED_BY_VENDOR' || raw === 'Vendor') return 'VENDOR_OWNED';
  return 'SUBVENDOR_OWNED';
}

export function normalizeCabOwnerType(
  raw: CabOwnerType | unknown
): 'OWNED_BY_VENDOR' | 'OWNED_BY_SUBVENDOR' | 'COMPANY_OWNED' {
  const canonical = normalizeCabOwnershipType(raw);
  if (canonical === 'COMPANY_OWNED') return 'COMPANY_OWNED';
  if (canonical === 'VENDOR_OWNED') return 'OWNED_BY_VENDOR';
  return 'OWNED_BY_SUBVENDOR';
}

export function formatCabOwnerTypeLabel(raw: CabOwnerType | unknown): string {
  const canonical = normalizeCabOwnershipType(raw);
  if (canonical === 'COMPANY_OWNED') return 'Company Owned';
  if (canonical === 'VENDOR_OWNED') return 'Vendor Owned';
  return 'Sub-Vendor Owned';
}

export function generateEntityId(prefix: 'ven' | 'sub' | 'cab', codeOrNumber: string): string {
  const clean = codeOrNumber
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${clean || 'rec'}-${suffix}`;
}

function extractCanonicalSiteIds(
  raw: Record<string, unknown>,
  legacyNamesKey: 'linkedSites' | 'permittedSites'
): string[] {
  const arrA = Array.isArray(raw.permittedSiteIds)
    ? raw.permittedSiteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const arrB = Array.isArray(raw.siteIds)
    ? raw.siteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const baseIds = arrA.length > 0 ? arrA : arrB;
  if (baseIds.length > 0) {
    return Array.from(new Set(baseIds.map((s) => s.trim())));
  }

  const legacy = Array.isArray(raw[legacyNamesKey])
    ? (raw[legacyNamesKey] as unknown[]).filter(
        (s): s is string => typeof s === 'string' && s.trim().length > 0
      )
    : [];
  return Array.from(
    new Set(
      legacy
        .map((s) => resolveCanonicalSiteId(s))
        .filter((s): s is string => Boolean(s))
    )
  );
}

export function normalizeVendorRecord(
  id: string,
  raw: Record<string, unknown>,
  siteNamesById: Record<string, string> = {}
): VendorRecord {
  const canonicalId =
    typeof raw.vendorId === 'string' && raw.vendorId.trim() ? raw.vendorId.trim() : id;
  const active = typeof raw.active === 'boolean' ? raw.active : raw.status !== 'Inactive';
  const status: RecordStatus = active ? 'Active' : 'Inactive';
  const permittedSiteIds = extractCanonicalSiteIds(raw, 'linkedSites');
  const linkedSites = permittedSiteIds.map(
    (sid) => siteNamesById[sid] ?? resolveSiteDisplayName(sid)
  );
  const mobileNumber = sanitizeString(raw.mobileNumber ?? raw.phone, 32);

  return {
    id: canonicalId,
    vendorId: canonicalId,
    vendorName: sanitizeString(raw.vendorName, 140) || 'Unnamed Vendor',
    legalName: sanitizeString(raw.legalName, 160),
    vendorCode: sanitizeString(raw.vendorCode, 32).toUpperCase() || canonicalId.toUpperCase(),
    contactPerson: sanitizeString(raw.contactPerson, 120),
    phone: mobileNumber,
    mobileNumber,
    alternateMobile: sanitizeString(raw.alternateMobile, 32),
    email: sanitizeString(raw.email, 254),
    billingAddress: sanitizeString(raw.billingAddress, 300),
    city: sanitizeString(raw.city, 80),
    state: sanitizeString(raw.state, 80),
    country: sanitizeString(raw.country, 80),
    pincode: sanitizeString(raw.pincode, 16),
    paymentTerms: sanitizeString(raw.paymentTerms, 160),
    permittedSiteIds,
    siteIds: permittedSiteIds,
    linkedSites,
    totalSubVendors: typeof raw.totalSubVendors === 'number' ? raw.totalSubVendors : 0,
    totalCabs: typeof raw.totalCabs === 'number' ? raw.totalCabs : 0,
    active,
    status,
    createdBy: sanitizeString(raw.createdBy, 128) || undefined,
    updatedBy: sanitizeString(raw.updatedBy, 128) || undefined,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export function normalizeSubVendorRecord(
  id: string,
  raw: Record<string, unknown>,
  siteNamesById: Record<string, string> = {},
  vendorNamesById: Record<string, string> = {}
): SubVendorRecord {
  const canonicalId =
    typeof raw.subVendorId === 'string' && raw.subVendorId.trim() ? raw.subVendorId.trim() : id;
  const active = typeof raw.active === 'boolean' ? raw.active : raw.status !== 'Inactive';
  const status: RecordStatus = active ? 'Active' : 'Inactive';
  const permittedSiteIds = extractCanonicalSiteIds(raw, 'permittedSites');
  const permittedSites = permittedSiteIds.map(
    (sid) => siteNamesById[sid] ?? resolveSiteDisplayName(sid)
  );
  const linkedVendorId =
    sanitizeOptional(raw.linkedVendorId ?? raw.vendorId, 128);
  const parentVendorName = linkedVendorId
    ? vendorNamesById[linkedVendorId] ?? sanitizeString(raw.parentVendorName, 140) ?? linkedVendorId
    : sanitizeString(raw.parentVendorName, 140) || 'Independent (No Parent Vendor)';
  const mobileNumber = sanitizeString(raw.mobileNumber ?? raw.phone, 32);
  const contactPerson = sanitizeString(raw.contactPerson ?? raw.contactName, 120);
  const ownershipType = normalizeOwnershipEnum(raw.ownershipType);
  const registeredCabs = Array.isArray(raw.registeredCabs)
    ? raw.registeredCabs.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];

  return {
    id: canonicalId,
    subVendorId: canonicalId,
    subVendorCode: sanitizeString(raw.subVendorCode, 32).toUpperCase() || canonicalId.toUpperCase(),
    subVendorName: sanitizeString(raw.subVendorName, 140) || 'Unnamed Sub-Vendor',
    ownershipType,
    linkedVendorId,
    vendorId: linkedVendorId,
    contactPerson,
    contactName: contactPerson,
    phone: mobileNumber,
    mobileNumber,
    alternateMobile: sanitizeString(raw.alternateMobile, 32),
    email: sanitizeString(raw.email, 254),
    address: sanitizeString(raw.address, 300),
    city: sanitizeString(raw.city, 80),
    state: sanitizeString(raw.state, 80),
    country: sanitizeString(raw.country, 80),
    pincode: sanitizeString(raw.pincode, 16),
    paymentTerms: sanitizeString(raw.paymentTerms, 160),
    registeredCabs,
    permittedSiteIds,
    siteIds: permittedSiteIds,
    permittedSites,
    parentVendorName,
    active,
    status,
    createdBy: sanitizeString(raw.createdBy, 128) || undefined,
    updatedBy: sanitizeString(raw.updatedBy, 128) || undefined,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export function normalizeCabRecord(
  id: string,
  raw: Record<string, unknown>,
  siteNamesById: Record<string, string> = {},
  vendorNamesById: Record<string, string> = {},
  subVendorNamesById: Record<string, string> = {}
): CabRecord {
  const canonicalId =
    typeof raw.cabId === 'string' && raw.cabId.trim() ? raw.cabId.trim() : id;
  const active = typeof raw.active === 'boolean' ? raw.active : raw.status !== 'Inactive';
  const status: RecordStatus = active ? 'Active' : 'Inactive';
  const permittedSiteIds = extractCanonicalSiteIds(raw, 'permittedSites');
  const permittedSites = permittedSiteIds.map(
    (sid) => siteNamesById[sid] ?? resolveSiteDisplayName(sid)
  );
  const ownershipType = normalizeCabOwnershipType(raw.ownershipType ?? raw.ownerType);
  const rawVendorId = sanitizeOptional(raw.vendorId, 128);
  const rawSubVendorId = sanitizeOptional(raw.subVendorId, 128);
  const vendorId = ownershipType === 'COMPANY_OWNED' ? null : rawVendorId;
  const subVendorId = ownershipType === 'SUBVENDOR_OWNED' ? rawSubVendorId : null;
  const ownerId =
    ownershipType === 'COMPANY_OWNED'
      ? 'COMPANY'
      : ownershipType === 'VENDOR_OWNED'
        ? vendorId || sanitizeString(raw.ownerId, 128)
        : subVendorId || sanitizeString(raw.ownerId, 128);

  const resolvedOwnerName =
    ownershipType === 'COMPANY_OWNED'
      ? sanitizeString(raw.ownerName, 140) || 'Company Fleet'
      : ownershipType === 'VENDOR_OWNED'
        ? (vendorId && vendorNamesById[vendorId]) || sanitizeString(raw.ownerName, 140) || vendorId || 'Vendor'
        : (subVendorId && subVendorNamesById[subVendorId]) || sanitizeString(raw.ownerName, 140) || subVendorId || 'Sub-Vendor';

  const registrationNumber = sanitizeString(raw.registrationNumber ?? raw.cabNumber, 32)
    .replace(/\s+/g, ' ')
    .toUpperCase();
  const vehicleType = sanitizeString(raw.vehicleType ?? raw.category, 40) || 'Sedan';
  const vehicleCategory = sanitizeString(raw.vehicleCategory, 40);
  const driverMobile = sanitizeString(raw.driverMobile ?? raw.driverPhone, 32);
  const rawCap = raw.seatingCapacity;
  const seatingCapacity =
    typeof rawCap === 'number' && Number.isFinite(rawCap) && rawCap > 0
      ? Math.round(rawCap)
      : null;

  return {
    id: canonicalId,
    cabId: canonicalId,
    registrationNumber,
    cabNumber: registrationNumber,
    vehicleMake: sanitizeString(raw.vehicleMake, 80),
    vehicleModel: sanitizeString(raw.vehicleModel, 100),
    vehicleType,
    vehicleCategory,
    category: vehicleType,
    seatingCapacity,
    ownershipType,
    ownerType: ownershipType,
    ownerId,
    vendorId,
    subVendorId,
    vendorAccessAuthorized: ownershipType === 'SUBVENDOR_OWNED' && raw.vendorAccessAuthorized === true,
    ownerName: resolvedOwnerName,
    driverName: sanitizeString(raw.driverName, 120),
    driverMobile,
    driverPhone: driverMobile,
    insuranceExpiryDate: sanitizeString(raw.insuranceExpiryDate, 16),
    permitExpiryDate: sanitizeString(raw.permitExpiryDate, 16),
    fitnessExpiryDate: sanitizeString(raw.fitnessExpiryDate, 16),
    remarks: sanitizeString(raw.remarks, 500),
    permittedSiteIds,
    siteIds: permittedSiteIds,
    permittedSites,
    active,
    status,
    createdBy: sanitizeString(raw.createdBy, 128) || undefined,
    updatedBy: sanitizeString(raw.updatedBy, 128) || undefined,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

function validatePermittedSitesSelection(
  siteIds: string[],
  activeSiteIds: string[],
  isEdit: boolean,
  actorProfile?: FirestoreUserProfile | null
): { valid: boolean; error?: string; normalizedSiteIds?: string[] } {
  const cleaned = Array.from(
    new Set(
      (siteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s) ?? s.trim())
        .filter((s) => Boolean(s))
    )
  );
  if (cleaned.length === 0) {
    return { valid: false, error: 'Assign at least one active operating site.' };
  }

  if (activeSiteIds.length > 0) {
    const inactiveOrUnknown = cleaned.filter((sid) => !activeSiteIds.includes(sid));
    if (inactiveOrUnknown.length > 0) {
      return {
        valid: false,
        error: `Inactive or invalid site(s) cannot be assigned: ${inactiveOrUnknown.join(', ')}.`,
      };
    }
  }

  const actorRole = normalizeUserRole(actorProfile?.role);
  if (actorProfile && actorRole !== 'Super Admin') {
    const actorPermitted = (actorProfile.siteIds ?? []).map(
      (id) => resolveCanonicalSiteId(id) ?? id
    );
    const disallowed = cleaned.filter((sid) => !actorPermitted.includes(sid));
    if (!isEdit && disallowed.length > 0) {
      return {
        valid: false,
        error: `Unauthorized site assignment blocked: ${disallowed.join(', ')}.`,
      };
    }
    if (!cleaned.some((sid) => actorPermitted.includes(sid))) {
      return {
        valid: false,
        error: 'Select at least one site within your assigned operating hub permissions.',
      };
    }
  }

  return { valid: true, normalizedSiteIds: cleaned };
}

export function validateVendorFormInput(
  draft: VendorFormDraft,
  existingVendors: VendorRecord[],
  activeSiteIds: string[],
  isEdit: boolean,
  actorProfile?: FirestoreUserProfile | null
): MasterValidationResult {
  const vendorName = draft.vendorName.trim();
  const normalizedCode = draft.vendorCode.trim().toUpperCase();
  const contactPerson = draft.contactPerson.trim();
  const mobileNumber = draft.mobileNumber.trim();
  const alternateMobile = draft.alternateMobile.trim();
  const email = draft.email.trim();
  const pincode = draft.pincode.trim();

  if (vendorName.length < 2 || vendorName.length > 140) {
    return { valid: false, error: 'Vendor Name is required (2–140 characters).' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(normalizedCode)) {
    return {
      valid: false,
      error:
        'Vendor Code is required (2–32 uppercase letters, numbers, hyphens, or underscores).',
    };
  }
  if (contactPerson.length < 2 || contactPerson.length > 120) {
    return { valid: false, error: 'Contact Person is required (2–120 characters).' };
  }
  if (!/^[+0-9()\s-]{6,24}$/.test(mobileNumber)) {
    return {
      valid: false,
      error: 'Valid Mobile Number is required (6–24 digits/phone characters).',
    };
  }
  if (alternateMobile && !/^[+0-9()\s-]{6,24}$/.test(alternateMobile)) {
    return { valid: false, error: 'Alternate mobile number format is invalid.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: 'Email address format is invalid.' };
  }
  if (pincode && !/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    return { valid: false, error: 'Pincode format is invalid.' };
  }

  const siteCheck = validatePermittedSitesSelection(
    draft.permittedSiteIds,
    activeSiteIds,
    isEdit,
    actorProfile
  );
  if (!siteCheck.valid || !siteCheck.normalizedSiteIds) {
    return { valid: false, error: siteCheck.error };
  }

  const targetId = draft.vendorId?.trim();
  const dupCode = existingVendors.find(
    (v) =>
      v.vendorCode.trim().toUpperCase() === normalizedCode &&
      (!isEdit || (v.id !== targetId && v.vendorId !== targetId))
  );
  if (dupCode) {
    return {
      valid: false,
      error: `Duplicate Vendor Code "${normalizedCode}" is already registered to "${dupCode.vendorName}".`,
    };
  }

  const cleanPhone = mobileNumber.replace(/\D/g, '');
  const potentialDup = existingVendors.find((v) => {
    if (isEdit && (v.id === targetId || v.vendorId === targetId)) return false;
    const sameName = v.vendorName.trim().toLowerCase() === vendorName.toLowerCase();
    const vPhone = (v.mobileNumber ?? v.phone ?? '').replace(/\D/g, '');
    const sameMobile = Boolean(
      cleanPhone &&
        vPhone &&
        (cleanPhone === vPhone ||
          (cleanPhone.length >= 10 &&
            vPhone.length >= 10 &&
            cleanPhone.slice(-10) === vPhone.slice(-10)))
    );
    return sameName || sameMobile;
  });

  return {
    valid: true,
    normalizedCode,
    normalizedSiteIds: siteCheck.normalizedSiteIds,
    duplicateWarning: potentialDup
      ? `Possible duplicate vendor: "${potentialDup.vendorName}" (${potentialDup.vendorCode}) matches name or mobile number.`
      : null,
  };
}

export function validateSubVendorFormInput(
  draft: SubVendorFormDraft,
  existingSubVendors: SubVendorRecord[],
  activeSiteIds: string[],
  isEdit: boolean,
  actorProfile?: FirestoreUserProfile | null
): MasterValidationResult {
  const subVendorName = draft.subVendorName.trim();
  const normalizedCode = draft.subVendorCode.trim().toUpperCase();
  const contactPerson = draft.contactPerson.trim();
  const mobileNumber = draft.mobileNumber.trim();
  const alternateMobile = draft.alternateMobile.trim();
  const email = draft.email.trim();
  const pincode = draft.pincode.trim();

  if (subVendorName.length < 2 || subVendorName.length > 140) {
    return { valid: false, error: 'Sub-Vendor Name is required (2–140 characters).' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(normalizedCode)) {
    return {
      valid: false,
      error:
        'Sub-Vendor Code is required (2–32 uppercase letters, numbers, hyphens, or underscores).',
    };
  }
  if (draft.ownershipType !== 'SINGLE_CAB_OWNER' && draft.ownershipType !== 'MULTI_CAB_OWNER') {
    return { valid: false, error: 'Select Single Cab Owner or Multi-Cab Owner.' };
  }
  if (contactPerson.length < 2 || contactPerson.length > 120) {
    return { valid: false, error: 'Contact Person is required (2–120 characters).' };
  }
  if (!/^[+0-9()\s-]{6,24}$/.test(mobileNumber)) {
    return {
      valid: false,
      error: 'Valid Mobile Number is required (6–24 digits/phone characters).',
    };
  }
  if (alternateMobile && !/^[+0-9()\s-]{6,24}$/.test(alternateMobile)) {
    return { valid: false, error: 'Alternate mobile number format is invalid.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: 'Email address format is invalid.' };
  }
  if (pincode && !/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    return { valid: false, error: 'Pincode format is invalid.' };
  }

  const siteCheck = validatePermittedSitesSelection(
    draft.permittedSiteIds,
    activeSiteIds,
    isEdit,
    actorProfile
  );
  if (!siteCheck.valid || !siteCheck.normalizedSiteIds) {
    return { valid: false, error: siteCheck.error };
  }

  const targetId = draft.subVendorId?.trim();
  const dupCode = existingSubVendors.find(
    (sv) =>
      (sv.subVendorCode ?? sv.id).trim().toUpperCase() === normalizedCode &&
      (!isEdit || (sv.id !== targetId && sv.subVendorId !== targetId))
  );
  if (dupCode) {
    return {
      valid: false,
      error: `Duplicate Sub-Vendor Code "${normalizedCode}" is already registered to "${dupCode.subVendorName}".`,
    };
  }

  const cleanPhone = mobileNumber.replace(/\D/g, '');
  const potentialDup = existingSubVendors.find((sv) => {
    if (isEdit && (sv.id === targetId || sv.subVendorId === targetId)) return false;
    const sameName = sv.subVendorName.trim().toLowerCase() === subVendorName.toLowerCase();
    const svPhone = (sv.mobileNumber ?? sv.phone ?? '').replace(/\D/g, '');
    const sameMobile = Boolean(
      cleanPhone &&
        svPhone &&
        (cleanPhone === svPhone ||
          (cleanPhone.length >= 10 &&
            svPhone.length >= 10 &&
            cleanPhone.slice(-10) === svPhone.slice(-10)))
    );
    return sameName || sameMobile;
  });

  return {
    valid: true,
    normalizedCode,
    normalizedSiteIds: siteCheck.normalizedSiteIds,
    duplicateWarning: potentialDup
      ? `Possible duplicate sub-vendor: "${potentialDup.subVendorName}" (${potentialDup.subVendorCode ?? potentialDup.id}) matches name or mobile number.`
      : null,
  };
}

export function validateCabFormInput(
  draft: CabFormDraft,
  existingCabs: CabRecord[],
  subVendors: SubVendorRecord[],
  activeSiteIds: string[],
  isEdit: boolean,
  actorProfile?: FirestoreUserProfile | null,
  vendors: VendorRecord[] = []
): MasterValidationResult {
  const normalizedRegistration = (draft.registrationNumber || draft.cabNumber || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  const compactReg = normalizedRegistration.replace(/\s+/g, '');
  if (!/^[A-Z0-9 -]{4,32}$/.test(normalizedRegistration) || compactReg.replace(/[^A-Z0-9]/g, '').length < 4) {
    return {
      valid: false,
      error: 'Registration Number must be 4–32 uppercase letters, numbers, spaces, or hyphens.',
    };
  }

  const ownershipType = normalizeCabOwnershipType(draft.ownershipType ?? draft.ownerType);
  const vendorId = draft.vendorId.trim();
  const subVendorId = draft.subVendorId.trim();

  if (ownershipType === 'COMPANY_OWNED' && (vendorId || subVendorId)) {
    return {
      valid: false,
      error: 'Company-owned cabs cannot be linked to a Vendor or Sub-Vendor.',
    };
  }
  if (ownershipType === 'VENDOR_OWNED') {
    if (!vendorId) {
      return { valid: false, error: 'Select the owning active Vendor account.' };
    }
    if (subVendorId) {
      return { valid: false, error: 'Vendor-owned cabs cannot also link to a Sub-Vendor.' };
    }
  }
  if (ownershipType === 'SUBVENDOR_OWNED' && !subVendorId) {
    return { valid: false, error: 'Select the owning active Sub-Vendor account.' };
  }

  const vehicleType = (draft.vehicleType || draft.category || '').trim();
  if (vehicleType.length < 2 || vehicleType.length > 40) {
    return { valid: false, error: 'Select or enter a valid Vehicle Type (2–40 characters).' };
  }

  if (draft.seatingCapacity.trim() !== '') {
    const cap = Number(draft.seatingCapacity);
    if (!Number.isFinite(cap) || !Number.isInteger(cap) || cap <= 0 || cap > 100) {
      return { valid: false, error: 'Seating Capacity must be a positive whole number (1–100).' };
    }
  }

  const driverMobile = (draft.driverMobile || draft.driverPhone || '').trim();
  if (driverMobile && !/^[+0-9()\s-]{6,24}$/.test(driverMobile)) {
    return { valid: false, error: 'Driver mobile number format is invalid.' };
  }

  const expiryFields: Array<[string, string]> = [
    [draft.insuranceExpiryDate.trim(), 'Insurance expiry date'],
    [draft.permitExpiryDate.trim(), 'Permit expiry date'],
    [draft.fitnessExpiryDate.trim(), 'Fitness expiry date'],
  ];
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonStr = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const expiryWarnings: string[] = [];
  for (const [dateVal, label] of expiryFields) {
    if (!dateVal) continue;
    if (!isValidCalendarDateString(dateVal)) {
      return { valid: false, error: `${label} must be a valid calendar date (YYYY-MM-DD).` };
    }
    if (dateVal < todayStr) {
      expiryWarnings.push(`${label} (${dateVal}) has expired.`);
    } else if (dateVal <= soonStr) {
      expiryWarnings.push(`${label} (${dateVal}) is expiring within 30 days.`);
    }
  }

  const actorRole = normalizeUserRole(actorProfile?.role);
  if (
    actorRole === 'Sub-Vendor' &&
    (ownershipType !== 'SUBVENDOR_OWNED' ||
      !actorProfile?.subVendorId ||
      subVendorId !== actorProfile.subVendorId)
  ) {
    return {
      valid: false,
      error: 'Sub-Vendor accounts may only register or modify their own cabs.',
    };
  }

  const siteCheck = validatePermittedSitesSelection(
    draft.permittedSiteIds,
    activeSiteIds,
    isEdit,
    actorProfile
  );
  if (!siteCheck.valid || !siteCheck.normalizedSiteIds) {
    return { valid: false, error: siteCheck.error };
  }

  const targetCabId = draft.cabId?.trim();
  const isAdmin = !actorRole || actorRole === 'Super Admin' || actorRole === 'Operations Admin';
  if (isEdit && targetCabId && !isAdmin) {
    const existingCab = existingCabs.find((c) => c.id === targetCabId || c.cabId === targetCabId);
    if (existingCab) {
      const prevOwnership = normalizeCabOwnershipType(existingCab.ownershipType ?? existingCab.ownerType);
      const prevVendor = (existingCab.vendorId ?? '').trim();
      const prevSub = (existingCab.subVendorId ?? '').trim();
      const prevSites = Array.from(
        new Set(existingCab.permittedSiteIds ?? existingCab.siteIds ?? [])
      ).sort();
      const nextSites = [...siteCheck.normalizedSiteIds].sort();
      const sitesChanged =
        prevSites.length !== nextSites.length || prevSites.some((s, i) => s !== nextSites[i]);

      if (
        prevOwnership !== ownershipType ||
        prevVendor !== vendorId ||
        prevSub !== subVendorId ||
        Boolean(existingCab.vendorAccessAuthorized) !== Boolean(draft.vendorAccessAuthorized) ||
        sitesChanged
      ) {
        return {
          valid: false,
          error: 'Only Super Admin or Operations Admin may change cab ownership or permitted sites.',
        };
      }
    }
  }

  const dupCab = existingCabs.find((c) => {
    const cReg = (c.registrationNumber ?? c.cabNumber ?? '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    return cReg === compactReg && (!isEdit || (c.id !== targetCabId && c.cabId !== targetCabId));
  });
  if (dupCab) {
    return {
      valid: false,
      error: `Duplicate Registration Number "${normalizedRegistration}" is already registered.`,
    };
  }

  let resolvedOwnerId = 'COMPANY';
  if (ownershipType === 'VENDOR_OWNED') {
    resolvedOwnerId = vendorId;
    if (vendors.length > 0) {
      const matchedVendor = vendors.find((v) => v.id === vendorId || v.vendorId === vendorId);
      if (!matchedVendor) {
        return { valid: false, error: `Selected Vendor "${vendorId}" does not exist.` };
      }
      if (matchedVendor.active === false || matchedVendor.status === 'Inactive') {
        return {
          valid: false,
          error: `Vendor "${matchedVendor.vendorName}" is inactive and cannot own newly saved cabs.`,
        };
      }
      const vendorSites = matchedVendor.permittedSiteIds ?? matchedVendor.siteIds ?? [];
      if (vendorSites.length > 0) {
        const outsideSites = siteCheck.normalizedSiteIds.filter((s) => !vendorSites.includes(s));
        if (outsideSites.length > 0) {
          return {
            valid: false,
            error: `Selected operating site(s) exceed permitted sites for Vendor "${matchedVendor.vendorName}".`,
          };
        }
      }
    }
  } else if (ownershipType === 'SUBVENDOR_OWNED') {
    resolvedOwnerId = subVendorId;
    const ownerSub = subVendors.find(
      (sv) => sv.id === subVendorId || sv.subVendorId === subVendorId
    );
    if (subVendors.length > 0 && !ownerSub) {
      return { valid: false, error: `Selected Sub-Vendor "${subVendorId}" does not exist.` };
    }
    if (ownerSub) {
      if (ownerSub.active === false || ownerSub.status === 'Inactive') {
        return {
          valid: false,
          error: `Sub-Vendor "${ownerSub.subVendorName}" is inactive and cannot own newly saved cabs.`,
        };
      }
      const subSites = ownerSub.permittedSiteIds ?? ownerSub.siteIds ?? [];
      if (subSites.length > 0) {
        const outsideSites = siteCheck.normalizedSiteIds.filter((s) => !subSites.includes(s));
        if (outsideSites.length > 0) {
          return {
            valid: false,
            error: `Selected operating site(s) exceed permitted sites for Sub-Vendor "${ownerSub.subVendorName}".`,
          };
        }
      }
      if (draft.active && normalizeOwnershipEnum(ownerSub.ownershipType) === 'SINGLE_CAB_OWNER') {
        const activeCountExcludingSelf = existingCabs.filter(
          (c) =>
            (c.subVendorId === (ownerSub.subVendorId ?? ownerSub.id) ||
              c.ownerName === ownerSub.subVendorName) &&
            (c.active ?? c.status === 'Active') &&
            (!isEdit || (c.id !== targetCabId && c.cabId !== targetCabId))
        ).length;
        if (activeCountExcludingSelf >= 1) {
          return {
            valid: false,
            error: `"${ownerSub.subVendorName}" is set to Single Cab Owner (SINGLE_CAB_OWNER) and already has an active cab. Switch their Sub-Vendor profile to Multi-Cab Owner first to register additional cabs.`,
          };
        }
      }
    }
  }

  return {
    valid: true,
    normalizedCode: normalizedRegistration,
    normalizedOwnershipType: ownershipType,
    ownerId: resolvedOwnerId,
    normalizedSiteIds: siteCheck.normalizedSiteIds,
    expiryWarnings,
  };
}

function getExactPermittedSiteIds(profile: FirestoreUserProfile): string[] {
  return Array.from(
    new Set(
      (profile.siteIds ?? [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => id.length > 0)
    )
  );
}

export function subscribePermittedVendors(
  profile: FirestoreUserProfile | null,
  siteNamesById: Record<string, string>,
  onVendors: (vendors: VendorRecord[], meta: SnapshotMetadataInfo) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  const role = normalizeUserRole(profile?.role);
  if (!profile || !profile.active || !role || role === 'Sub-Vendor') {
    onVendors([], { fromCache: false, hasPendingWrites: false });
    return () => {};
  }
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }
  const activeAuthUser = firebaseAuth?.currentUser;
  if (!activeAuthUser || activeAuthUser.uid !== profile.uid) {
    onError('Firebase Authentication session is not ready for this user UID.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    if (role === 'Vendor') {
      if (!profile.vendorId) {
        onVendors([], { fromCache: false, hasPendingWrites: false });
        return () => {};
      }
      return onSnapshot(
        doc(db, VENDORS_COLLECTION, profile.vendorId),
        { includeMetadataChanges: true },
        (snap) => {
          const items = snap.exists()
            ? [normalizeVendorRecord(snap.id, snap.data() as Record<string, unknown>, siteNamesById)]
            : [];
          onVendors(items, {
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
        },
        (err) => onError(getFriendlyFirestoreError(err))
      );
    }

    const q =
      role === 'Super Admin'
        ? query(collection(db, VENDORS_COLLECTION), limit(250))
        : (() => {
            const siteIds = getExactPermittedSiteIds(profile);
            return siteIds.length > 0
              ? query(
                  collection(db, VENDORS_COLLECTION),
                  where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
                  limit(150)
                )
              : null;
          })();

    if (!q) {
      onVendors([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) =>
            normalizeVendorRecord(d.id, d.data() as Record<string, unknown>, siteNamesById)
          )
          .sort((a, b) => a.vendorName.localeCompare(b.vendorName));
        onVendors(items, {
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

export function subscribePermittedSubVendors(
  profile: FirestoreUserProfile | null,
  siteNamesById: Record<string, string>,
  vendorNamesById: Record<string, string>,
  onSubVendors: (subVendors: SubVendorRecord[], meta: SnapshotMetadataInfo) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  const role = normalizeUserRole(profile?.role);
  if (!profile || !profile.active || !role) {
    onSubVendors([], { fromCache: false, hasPendingWrites: false });
    return () => {};
  }
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }
  const activeAuthUser = firebaseAuth?.currentUser;
  if (!activeAuthUser || activeAuthUser.uid !== profile.uid) {
    onError('Firebase Authentication session is not ready for this user UID.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    if (role === 'Sub-Vendor') {
      if (!profile.subVendorId) {
        onSubVendors([], { fromCache: false, hasPendingWrites: false });
        return () => {};
      }
      return onSnapshot(
        doc(db, SUB_VENDORS_COLLECTION, profile.subVendorId),
        { includeMetadataChanges: true },
        (snap) => {
          const items = snap.exists()
            ? [
                normalizeSubVendorRecord(
                  snap.id,
                  snap.data() as Record<string, unknown>,
                  siteNamesById,
                  vendorNamesById
                ),
              ]
            : [];
          onSubVendors(items, {
            fromCache: snap.metadata.fromCache,
            hasPendingWrites: snap.metadata.hasPendingWrites,
          });
        },
        (err) => onError(getFriendlyFirestoreError(err))
      );
    }

    const siteIds = getExactPermittedSiteIds(profile);
    if (role !== 'Super Admin' && siteIds.length === 0) {
      onSubVendors([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    const q =
      role === 'Super Admin'
        ? query(collection(db, SUB_VENDORS_COLLECTION), limit(250))
        : role === 'Vendor'
          ? profile.vendorId
            ? query(
                collection(db, SUB_VENDORS_COLLECTION),
                where('vendorId', '==', profile.vendorId),
                where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
                limit(150)
              )
            : null
          : query(
              collection(db, SUB_VENDORS_COLLECTION),
              where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
              limit(150)
            );

    if (!q) {
      onSubVendors([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) =>
            normalizeSubVendorRecord(
              d.id,
              d.data() as Record<string, unknown>,
              siteNamesById,
              vendorNamesById
            )
          )
          .sort((a, b) => a.subVendorName.localeCompare(b.subVendorName));
        onSubVendors(items, {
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

export function subscribePermittedCabs(
  profile: FirestoreUserProfile | null,
  siteNamesById: Record<string, string>,
  vendorNamesById: Record<string, string>,
  subVendorNamesById: Record<string, string>,
  onCabs: (cabs: CabRecord[], meta: SnapshotMetadataInfo) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  const role = normalizeUserRole(profile?.role);
  if (!profile || !profile.active || !role) {
    onCabs([], { fromCache: false, hasPendingWrites: false });
    return () => {};
  }
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }
  const activeAuthUser = firebaseAuth?.currentUser;
  if (!activeAuthUser || activeAuthUser.uid !== profile.uid) {
    onError('Firebase Authentication session is not ready for this user UID.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    const siteIds = getExactPermittedSiteIds(profile);
    if (role !== 'Super Admin' && siteIds.length === 0) {
      onCabs([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    if (role === 'Vendor') {
      if (!profile.vendorId) {
        onCabs([], { fromCache: false, hasPendingWrites: false });
        return () => {};
      }
      const vendorOwnedMap = new Map<string, CabRecord>();
      const vendorAuthorizedMap = new Map<string, CabRecord>();
      const emitCombined = (meta: SnapshotMetadataInfo) => {
        const combined = new Map<string, CabRecord>();
        vendorOwnedMap.forEach((v, k) => combined.set(k, v));
        vendorAuthorizedMap.forEach((v, k) => combined.set(k, v));
        const sorted = Array.from(combined.values())
          .filter((c) => c.ownershipType === 'VENDOR_OWNED' || c.vendorAccessAuthorized === true)
          .sort((a, b) => (a.registrationNumber ?? a.cabNumber).localeCompare(b.registrationNumber ?? b.cabNumber));
        onCabs(sorted, meta);
      };

      const qOwned = query(
        collection(db, CABS_COLLECTION),
        where('vendorId', '==', profile.vendorId),
        where('ownershipType', '==', 'VENDOR_OWNED'),
        where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
        limit(200)
      );
      const qAuthorized = query(
        collection(db, CABS_COLLECTION),
        where('vendorId', '==', profile.vendorId),
        where('vendorAccessAuthorized', '==', true),
        where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
        limit(100)
      );

      const unsubA = onSnapshot(
        qOwned,
        { includeMetadataChanges: true },
        (snapshot) => {
          vendorOwnedMap.clear();
          for (const d of snapshot.docs) {
            vendorOwnedMap.set(
              d.id,
              normalizeCabRecord(d.id, d.data() as Record<string, unknown>, siteNamesById, vendorNamesById, subVendorNamesById)
            );
          }
          emitCombined({
            fromCache: snapshot.metadata.fromCache,
            hasPendingWrites: snapshot.metadata.hasPendingWrites,
          });
        },
        (err) => onError(getFriendlyFirestoreError(err))
      );

      const unsubB = onSnapshot(
        qAuthorized,
        { includeMetadataChanges: true },
        (snapshot) => {
          vendorAuthorizedMap.clear();
          for (const d of snapshot.docs) {
            vendorAuthorizedMap.set(
              d.id,
              normalizeCabRecord(d.id, d.data() as Record<string, unknown>, siteNamesById, vendorNamesById, subVendorNamesById)
            );
          }
          emitCombined({
            fromCache: snapshot.metadata.fromCache,
            hasPendingWrites: snapshot.metadata.hasPendingWrites,
          });
        },
        (err) => {
          // Silently ignore secondary index warm-up if no shared sub-vendor cabs exist yet
          if (vendorOwnedMap.size === 0) {
            onError(getFriendlyFirestoreError(err));
          }
        }
      );

      return () => {
        unsubA();
        unsubB();
      };
    }

    const q =
      role === 'Super Admin'
        ? query(collection(db, CABS_COLLECTION), limit(300))
        : role === 'Sub-Vendor'
          ? profile.subVendorId
            ? query(
                collection(db, CABS_COLLECTION),
                where('subVendorId', '==', profile.subVendorId),
                where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
                limit(100)
              )
            : null
          : query(
              collection(db, CABS_COLLECTION),
              where('siteIds', 'array-contains-any', siteIds.slice(0, 30)),
              limit(250)
            );

    if (!q) {
      onCabs([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) =>
            normalizeCabRecord(
              d.id,
              d.data() as Record<string, unknown>,
              siteNamesById,
              vendorNamesById,
              subVendorNamesById
            )
          )
          .sort((a, b) => (a.registrationNumber ?? a.cabNumber).localeCompare(b.registrationNumber ?? b.cabNumber));
        onCabs(items, {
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

export function subscribeEntityAuditLogs(
  entityId: string,
  entityCode: string,
  entityName: string,
  moduleFilter: 'Vendor Management' | 'Sub-Vendor Management' | 'Cab Management',
  actor: FirestoreUserProfile | null,
  onLogs: (logs: AuditLogRecord[]) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (
    !actor ||
    !actor.active ||
    (actor.role !== 'Super Admin' && actor.role !== 'Accounts / Finance Team') ||
    firestoreServiceStatus.state !== 'configured_initialized'
  ) {
    onLogs([]);
    return () => {};
  }

  try {
    const db = requireFirestore();
    const targetUpper = entityCode.trim().toUpperCase();
    const q =
      actor.role === 'Super Admin'
        ? query(collection(db, AUDIT_LOGS_COLLECTION), orderBy('createdAt', 'desc'), limit(100))
        : query(
            collection(db, AUDIT_LOGS_COLLECTION),
            where('siteId', '==', actor.siteIds[0] ?? 'all'),
            orderBy('createdAt', 'desc'),
            limit(60)
          );

    return onSnapshot(
      q,
      (snapshot) => {
        const matched = snapshot.docs
          .map((d): AuditLogRecord => {
            const data = d.data() as Record<string, unknown>;
            const tsRaw = data.createdAt as { toDate?: () => Date } | undefined;
            const timestamp =
              tsRaw && typeof tsRaw.toDate === 'function'
                ? tsRaw.toDate().toISOString()
                : typeof data.timestamp === 'string'
                  ? data.timestamp
                  : new Date().toISOString();

            return {
              id: d.id,
              timestamp,
              actorUid: typeof data.actorUid === 'string' ? data.actorUid : undefined,
              actorName: typeof data.actorName === 'string' ? data.actorName : 'System',
              actorRole: (VALID_ROLES.includes(data.actorRole as UserRole)
                ? data.actorRole
                : 'Super Admin') as UserRole,
              module: typeof data.module === 'string' ? data.module : moduleFilter,
              action: typeof data.action === 'string' ? data.action : 'Updated',
              recordRef: typeof data.recordRef === 'string' ? data.recordRef : d.id,
              targetUid: typeof data.targetUid === 'string' ? data.targetUid : undefined,
              siteId: typeof data.siteId === 'string' ? data.siteId : undefined,
              site: typeof data.site === 'string' ? data.site : 'All Sites',
              beforeValue: typeof data.beforeValue === 'string' ? data.beforeValue : undefined,
              afterValue: typeof data.afterValue === 'string' ? data.afterValue : undefined,
              summary: typeof data.summary === 'string' ? data.summary : '',
            };
          })
          .filter(
            (log) =>
              log.module === moduleFilter &&
              (log.targetUid === entityId ||
                (targetUpper.length > 0 && log.recordRef.toUpperCase().includes(targetUpper)) ||
                (entityName.length > 0 &&
                  log.recordRef.toLowerCase().includes(entityName.toLowerCase())))
          );
        onLogs(matched);
      },
      (err) => onError(getFriendlyFirestoreError(err))
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

export async function saveVendorWithAudit({
  actor,
  draft,
  isEdit,
  previousVendor,
  siteNamesById,
}: {
  actor: FirestoreUserProfile;
  draft: VendorFormDraft;
  isEdit: boolean;
  previousVendor?: VendorRecord | null;
  siteNamesById: Record<string, string>;
}): Promise<VendorRecord> {
  const db = requireFirestore();
  const normalizedCode = draft.vendorCode.trim().toUpperCase();
  const normalizedSiteIds = Array.from(
    new Set(
      (draft.permittedSiteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s) ?? s.trim())
        .filter((s) => Boolean(s))
    )
  );
  const targetVendorId =
    isEdit && previousVendor
      ? previousVendor.vendorId ?? previousVendor.id
      : draft.vendorId?.trim() || generateEntityId('ven', normalizedCode);

  const oldCode = previousVendor?.vendorCode.trim().toUpperCase();
  const vendorRef = doc(db, VENDORS_COLLECTION, targetVendorId);
  const newCodeRef = doc(db, VENDOR_CODES_COLLECTION, normalizedCode);
  const oldCodeRef =
    oldCode && oldCode !== normalizedCode ? doc(db, VENDOR_CODES_COLLECTION, oldCode) : null;
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  const payload = {
    vendorId: targetVendorId,
    vendorName: draft.vendorName.trim(),
    legalName: sanitizeOptional(draft.legalName, 160),
    vendorCode: normalizedCode,
    contactPerson: draft.contactPerson.trim(),
    mobileNumber: draft.mobileNumber.trim(),
    alternateMobile: sanitizeOptional(draft.alternateMobile, 32),
    email: sanitizeOptional(draft.email, 254),
    billingAddress: sanitizeOptional(draft.billingAddress, 300),
    city: sanitizeOptional(draft.city, 80),
    state: sanitizeOptional(draft.state, 80),
    country: sanitizeOptional(draft.country, 80),
    pincode: sanitizeOptional(draft.pincode, 16),
    paymentTerms: sanitizeOptional(draft.paymentTerms, 160),
    permittedSiteIds: normalizedSiteIds,
    siteIds: normalizedSiteIds,
    active: draft.active,
    createdBy: previousVendor?.createdBy || actor.uid,
    updatedBy: actor.uid,
    createdAt:
      isEdit && previousVendor?.createdAt ? previousVendor.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(newCodeRef);
      if (codeSnap.exists() && codeSnap.data()?.vendorId !== targetVendorId) {
        throw new Error(
          `DUPLICATE_VENDOR_CODE: Vendor Code "${normalizedCode}" is already assigned to another vendor.`
        );
      }

      if (isEdit && previousVendor) {
        const existingSnap = await tx.get(vendorRef);
        if (!existingSnap.exists()) {
          throw new Error(`Vendor "${targetVendorId}" does not exist in Firestore.`);
        }
        tx.update(vendorRef, {
          vendorName: payload.vendorName,
          legalName: payload.legalName,
          vendorCode: payload.vendorCode,
          contactPerson: payload.contactPerson,
          mobileNumber: payload.mobileNumber,
          alternateMobile: payload.alternateMobile,
          email: payload.email,
          billingAddress: payload.billingAddress,
          city: payload.city,
          state: payload.state,
          country: payload.country,
          pincode: payload.pincode,
          paymentTerms: payload.paymentTerms,
          permittedSiteIds: payload.permittedSiteIds,
          siteIds: payload.siteIds,
          active: payload.active,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(vendorRef, payload);
      }

      tx.set(newCodeRef, {
        vendorId: targetVendorId,
        vendorCode: normalizedCode,
        updatedAt: serverTimestamp(),
      });
      if (oldCodeRef) tx.delete(oldCodeRef);

      const siteNamesLabel =
        normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid).join(', ') || 'Unassigned';
      const beforeValue =
        isEdit && previousVendor
          ? `name="${previousVendor.vendorName}"; code=${previousVendor.vendorCode}; sites=[${(
              previousVendor.permittedSiteIds ?? previousVendor.siteIds ?? []
            ).join(',')}]; active=${String(
              previousVendor.active ?? previousVendor.status === 'Active'
            )}`
          : '';
      const afterValue = `name="${payload.vendorName}"; code=${normalizedCode}; sites=[${normalizedSiteIds.join(
        ','
      )}]; active=${String(payload.active)}`;

      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Vendor Management',
        action: isEdit ? 'Updated Vendor Profile' : 'Created Vendor',
        targetUid: targetVendorId,
        recordRef: `${payload.vendorName} (${normalizedCode})`,
        siteId: normalizedSiteIds[0],
        site: siteNamesLabel.slice(0, 180),
        beforeValue: beforeValue ? beforeValue.slice(0, 500) : null,
        afterValue: afterValue.slice(0, 500),
        summary: isEdit
          ? `Updated vendor ${payload.vendorName} (${normalizedCode}) across ${normalizedSiteIds.length} site(s)`
          : `Registered vendor ${payload.vendorName} (${normalizedCode}) linked to ${siteNamesLabel}`,
        createdAt: serverTimestamp(),
      });
    });

    return normalizeVendorRecord(
      targetVendorId,
      {
        ...payload,
        createdAt: previousVendor?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      siteNamesById
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_VENDOR_CODE:')) {
      throw new Error(error.message.replace('DUPLICATE_VENDOR_CODE:', '').trim());
    }
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `${VENDORS_COLLECTION}/${targetVendorId}`
    );
  }
}

export async function toggleVendorActiveWithAudit(
  actor: FirestoreUserProfile,
  vendor: VendorRecord,
  nextActive: boolean,
  siteNamesById: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const vendorId = vendor.vendorId ?? vendor.id;
  const vendorRef = doc(db, VENDORS_COLLECTION, vendorId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  batch.update(vendorRef, {
    active: nextActive,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  const siteIds = vendor.permittedSiteIds ?? vendor.siteIds ?? [];
  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Vendor Management',
    action: nextActive ? 'Activated Vendor' : 'Deactivated Vendor',
    targetUid: vendorId,
    recordRef: `${vendor.vendorName} (${vendor.vendorCode})`,
    siteId: siteIds[0] ?? 'all',
    site:
      siteIds.map((id) => siteNamesById[id] ?? id).join(', ') ||
      vendor.linkedSites.join(', ') ||
      'All Sites',
    beforeValue: `active=${String(vendor.active ?? vendor.status === 'Active')}`,
    afterValue: `active=${String(nextActive)}`,
    summary: `${nextActive ? 'Activated' : 'Deactivated'} vendor ${vendor.vendorName} (${vendor.vendorCode})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${VENDORS_COLLECTION}/${vendorId}`);
  }
}

export async function checkVendorLinkedRecords(
  vendor: VendorRecord,
  subVendors: SubVendorRecord[] = [],
  cabs: CabRecord[] = []
): Promise<VendorLinkedCounts> {
  const vendorId = vendor.vendorId ?? vendor.id;
  const linkedSv = subVendors.filter(
    (sv) =>
      sv.linkedVendorId === vendorId ||
      sv.vendorId === vendorId ||
      sv.parentVendorName.trim().toLowerCase() === vendor.vendorName.trim().toLowerCase()
  ).length;
  const linkedCabs = cabs.filter(
    (c) =>
      c.vendorId === vendorId ||
      (c.ownerType === 'OWNED_BY_VENDOR' &&
        c.ownerName.trim().toLowerCase() === vendor.vendorName.trim().toLowerCase())
  ).length;
  const localTrips = DEMO_MASTER_TRIPS.filter(
    (t) => t.vendor.trim().toLowerCase() === vendor.vendorName.trim().toLowerCase()
  ).length;

  let fsTrips = 0;
  let fsBills = 0;
  if (firestoreServiceStatus.state === 'configured_initialized') {
    try {
      const db = requireFirestore();
      const [tripsSnap, billsSnap] = await Promise.all([
        getDocs(query(collection(db, 'master_trips'), where('vendorId', '==', vendorId), limit(5))),
        getDocs(query(collection(db, 'vendor_bills'), where('vendorId', '==', vendorId), limit(5))),
      ]);
      fsTrips = tripsSnap.size;
      fsBills = billsSnap.size;
    } catch {
      fsTrips = 0;
      fsBills = 0;
    }
  }

  return {
    subVendors: linkedSv,
    cabs: linkedCabs,
    trips: Math.max(localTrips, fsTrips),
    bills: fsBills,
  };
}

export function getLinkedVendorSummary(counts: VendorLinkedCounts): string[] {
  const parts: string[] = [];
  if (counts.subVendors > 0) parts.push(`${counts.subVendors} sub-vendor(s)`);
  if (counts.cabs > 0) parts.push(`${counts.cabs} cab(s)`);
  if (counts.trips > 0) parts.push(`${counts.trips} trip(s)`);
  if (counts.bills > 0) parts.push(`${counts.bills} vendor bill(s)`);
  return parts;
}

export async function safeDeleteVendorWithAudit(
  actor: FirestoreUserProfile,
  vendor: VendorRecord,
  counts: VendorLinkedCounts
): Promise<void> {
  const blockers = getLinkedVendorSummary(counts);
  if (blockers.length > 0) {
    throw new Error(
      `Cannot delete "${vendor.vendorName}" because linked records exist (${blockers.join(
        ', '
      )}). Deactivate the vendor instead.`
    );
  }

  const db = requireFirestore();
  const vendorId = vendor.vendorId ?? vendor.id;
  const vendorRef = doc(db, VENDORS_COLLECTION, vendorId);
  const codeRef = doc(db, VENDOR_CODES_COLLECTION, vendor.vendorCode.trim().toUpperCase());
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (codeSnap.exists() && codeSnap.data()?.vendorId === vendorId) {
        tx.delete(codeRef);
      }
      tx.delete(vendorRef);
      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Vendor Management',
        action: 'Deleted Unlinked Vendor',
        targetUid: vendorId,
        recordRef: `${vendor.vendorName} (${vendor.vendorCode})`,
        siteId: vendor.permittedSiteIds?.[0] ?? vendor.siteIds?.[0] ?? 'all',
        site: vendor.linkedSites.join(', ') || 'All Sites',
        beforeValue: `name="${vendor.vendorName}"; code=${vendor.vendorCode}`,
        afterValue: 'Deleted (no linked history)',
        summary: `Deleted unlinked vendor ${vendor.vendorName} (${vendor.vendorCode})`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${VENDORS_COLLECTION}/${vendorId}`);
  }
}

export async function saveSubVendorWithAudit({
  actor,
  draft,
  isEdit,
  previousSubVendor,
  siteNamesById,
  vendorNamesById,
}: {
  actor: FirestoreUserProfile;
  draft: SubVendorFormDraft;
  isEdit: boolean;
  previousSubVendor?: SubVendorRecord | null;
  siteNamesById: Record<string, string>;
  vendorNamesById: Record<string, string>;
}): Promise<SubVendorRecord> {
  const db = requireFirestore();
  const normalizedCode = draft.subVendorCode.trim().toUpperCase();
  const normalizedSiteIds = Array.from(
    new Set(
      (draft.permittedSiteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s) ?? s.trim())
        .filter((s) => Boolean(s))
    )
  );
  const targetSubVendorId =
    isEdit && previousSubVendor
      ? previousSubVendor.subVendorId ?? previousSubVendor.id
      : draft.subVendorId?.trim() || generateEntityId('sub', normalizedCode);

  const oldCode = previousSubVendor?.subVendorCode?.trim().toUpperCase();
  const svRef = doc(db, SUB_VENDORS_COLLECTION, targetSubVendorId);
  const newCodeRef = doc(db, SUB_VENDOR_CODES_COLLECTION, normalizedCode);
  const oldCodeRef =
    oldCode && oldCode !== normalizedCode ? doc(db, SUB_VENDOR_CODES_COLLECTION, oldCode) : null;
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const linkedVendorId = draft.linkedVendorId.trim() || null;

  const payload = {
    subVendorId: targetSubVendorId,
    subVendorName: draft.subVendorName.trim(),
    subVendorCode: normalizedCode,
    ownershipType: draft.ownershipType,
    linkedVendorId,
    vendorId: linkedVendorId,
    contactPerson: draft.contactPerson.trim(),
    mobileNumber: draft.mobileNumber.trim(),
    alternateMobile: sanitizeOptional(draft.alternateMobile, 32),
    email: sanitizeOptional(draft.email, 254),
    address: sanitizeOptional(draft.address, 300),
    city: sanitizeOptional(draft.city, 80),
    state: sanitizeOptional(draft.state, 80),
    country: sanitizeOptional(draft.country, 80),
    pincode: sanitizeOptional(draft.pincode, 16),
    paymentTerms: sanitizeOptional(draft.paymentTerms, 160),
    permittedSiteIds: normalizedSiteIds,
    siteIds: normalizedSiteIds,
    active: draft.active,
    createdBy: previousSubVendor?.createdBy || actor.uid,
    updatedBy: actor.uid,
    createdAt:
      isEdit && previousSubVendor?.createdAt
        ? previousSubVendor.createdAt
        : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(newCodeRef);
      if (codeSnap.exists() && codeSnap.data()?.subVendorId !== targetSubVendorId) {
        throw new Error(
          `DUPLICATE_SUB_VENDOR_CODE: Sub-Vendor Code "${normalizedCode}" is already assigned.`
        );
      }

      if (isEdit && previousSubVendor) {
        const existingSnap = await tx.get(svRef);
        if (!existingSnap.exists()) {
          throw new Error(`Sub-Vendor "${targetSubVendorId}" does not exist in Firestore.`);
        }
        tx.update(svRef, {
          subVendorName: payload.subVendorName,
          subVendorCode: payload.subVendorCode,
          ownershipType: payload.ownershipType,
          linkedVendorId: payload.linkedVendorId,
          vendorId: payload.vendorId,
          contactPerson: payload.contactPerson,
          mobileNumber: payload.mobileNumber,
          alternateMobile: payload.alternateMobile,
          email: payload.email,
          address: payload.address,
          city: payload.city,
          state: payload.state,
          country: payload.country,
          pincode: payload.pincode,
          paymentTerms: payload.paymentTerms,
          permittedSiteIds: payload.permittedSiteIds,
          siteIds: payload.siteIds,
          active: payload.active,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(svRef, payload);
      }

      tx.set(newCodeRef, {
        subVendorId: targetSubVendorId,
        subVendorCode: normalizedCode,
        updatedAt: serverTimestamp(),
      });
      if (oldCodeRef) tx.delete(oldCodeRef);

      const siteNamesLabel =
        normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid).join(', ') || 'Unassigned';
      const parentLabel = linkedVendorId
        ? vendorNamesById[linkedVendorId] ?? linkedVendorId
        : 'Independent (No Parent Vendor)';

      const beforeValue =
        isEdit && previousSubVendor
          ? `name="${previousSubVendor.subVendorName}"; type=${normalizeOwnershipEnum(
              previousSubVendor.ownershipType
            )}; parent=${previousSubVendor.linkedVendorId ?? 'Independent'}; sites=[${(
              previousSubVendor.permittedSiteIds ?? previousSubVendor.siteIds ?? []
            ).join(',')}]; active=${String(
              previousSubVendor.active ?? previousSubVendor.status === 'Active'
            )}`
          : '';
      const afterValue = `name="${payload.subVendorName}"; type=${payload.ownershipType}; parent=${
        linkedVendorId ?? 'Independent'
      }; sites=[${normalizedSiteIds.join(',')}]; active=${String(payload.active)}`;

      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Sub-Vendor Management',
        action: isEdit ? 'Updated Sub-Vendor Profile' : 'Created Sub-Vendor',
        targetUid: targetSubVendorId,
        recordRef: `${payload.subVendorName} (${normalizedCode})`,
        siteId: normalizedSiteIds[0],
        site: siteNamesLabel.slice(0, 180),
        beforeValue: beforeValue ? beforeValue.slice(0, 500) : null,
        afterValue: afterValue.slice(0, 500),
        summary: isEdit
          ? `Updated ${payload.subVendorName} (${payload.ownershipType}, parent: ${parentLabel})`
          : `Registered ${payload.subVendorName} (${payload.ownershipType}, parent: ${parentLabel})`,
        createdAt: serverTimestamp(),
      });
    });

    return normalizeSubVendorRecord(
      targetSubVendorId,
      {
        ...payload,
        createdAt: previousSubVendor?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      siteNamesById,
      vendorNamesById
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_SUB_VENDOR_CODE:')) {
      throw new Error(error.message.replace('DUPLICATE_SUB_VENDOR_CODE:', '').trim());
    }
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `${SUB_VENDORS_COLLECTION}/${targetSubVendorId}`
    );
  }
}

export async function toggleSubVendorActiveWithAudit(
  actor: FirestoreUserProfile,
  subVendor: SubVendorRecord,
  nextActive: boolean,
  siteNamesById: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const subVendorId = subVendor.subVendorId ?? subVendor.id;
  const svRef = doc(db, SUB_VENDORS_COLLECTION, subVendorId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  batch.update(svRef, {
    active: nextActive,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  const siteIds = subVendor.permittedSiteIds ?? subVendor.siteIds ?? [];
  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Sub-Vendor Management',
    action: nextActive ? 'Activated Sub-Vendor' : 'Deactivated Sub-Vendor',
    targetUid: subVendorId,
    recordRef: `${subVendor.subVendorName} (${subVendor.subVendorCode ?? subVendorId})`,
    siteId: siteIds[0] ?? 'all',
    site:
      siteIds.map((id) => siteNamesById[id] ?? id).join(', ') ||
      subVendor.permittedSites.join(', ') ||
      'All Sites',
    beforeValue: `active=${String(subVendor.active ?? subVendor.status === 'Active')}`,
    afterValue: `active=${String(nextActive)}`,
    summary: `${nextActive ? 'Activated' : 'Deactivated'} sub-vendor ${subVendor.subVendorName}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SUB_VENDORS_COLLECTION}/${subVendorId}`);
  }
}

export async function checkSubVendorLinkedRecords(
  subVendor: SubVendorRecord,
  cabs: CabRecord[] = [],
  subVendorBills: SubVendorBillRecord[] = []
): Promise<SubVendorLinkedCounts> {
  const subVendorId = subVendor.subVendorId ?? subVendor.id;
  const linkedCabs = cabs.filter(
    (c) =>
      c.subVendorId === subVendorId ||
      c.ownerName.trim().toLowerCase() === subVendor.subVendorName.trim().toLowerCase()
  ).length;
  const localTrips = DEMO_MASTER_TRIPS.filter(
    (t) => t.subVendor.trim().toLowerCase() === subVendor.subVendorName.trim().toLowerCase()
  ).length;
  const localBills = subVendorBills.filter(
    (b) => b.subVendorName.trim().toLowerCase() === subVendor.subVendorName.trim().toLowerCase()
  ).length;

  let fsTrips = 0;
  let fsBills = 0;
  if (firestoreServiceStatus.state === 'configured_initialized') {
    try {
      const db = requireFirestore();
      const [tripsSnap, billsSnap] = await Promise.all([
        getDocs(
          query(collection(db, 'master_trips'), where('subVendorId', '==', subVendorId), limit(5))
        ),
        getDocs(
          query(collection(db, 'vendor_bills'), where('subVendorId', '==', subVendorId), limit(5))
        ),
      ]);
      fsTrips = tripsSnap.size;
      fsBills = billsSnap.size;
    } catch {
      fsTrips = 0;
      fsBills = 0;
    }
  }

  return {
    cabs: linkedCabs,
    trips: Math.max(localTrips, fsTrips),
    bills: Math.max(localBills, fsBills),
  };
}

export function getLinkedSubVendorSummary(counts: SubVendorLinkedCounts): string[] {
  const parts: string[] = [];
  if (counts.cabs > 0) parts.push(`${counts.cabs} registered cab(s)`);
  if (counts.trips > 0) parts.push(`${counts.trips} trip(s)`);
  if (counts.bills > 0) parts.push(`${counts.bills} sub-vendor bill(s)`);
  return parts;
}

export async function safeDeleteSubVendorWithAudit(
  actor: FirestoreUserProfile,
  subVendor: SubVendorRecord,
  counts: SubVendorLinkedCounts
): Promise<void> {
  const blockers = getLinkedSubVendorSummary(counts);
  if (blockers.length > 0) {
    throw new Error(
      `Cannot delete "${subVendor.subVendorName}" because linked records exist (${blockers.join(
        ', '
      )}). Deactivate the sub-vendor instead.`
    );
  }

  const db = requireFirestore();
  const subVendorId = subVendor.subVendorId ?? subVendor.id;
  const svRef = doc(db, SUB_VENDORS_COLLECTION, subVendorId);
  const code = (subVendor.subVendorCode ?? subVendorId).trim().toUpperCase();
  const codeRef = doc(db, SUB_VENDOR_CODES_COLLECTION, code);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (codeSnap.exists() && codeSnap.data()?.subVendorId === subVendorId) {
        tx.delete(codeRef);
      }
      tx.delete(svRef);
      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Sub-Vendor Management',
        action: 'Deleted Unlinked Sub-Vendor',
        targetUid: subVendorId,
        recordRef: `${subVendor.subVendorName} (${code})`,
        siteId: subVendor.permittedSiteIds?.[0] ?? subVendor.siteIds?.[0] ?? 'all',
        site: subVendor.permittedSites.join(', ') || 'All Sites',
        beforeValue: `name="${subVendor.subVendorName}"; code=${code}`,
        afterValue: 'Deleted (no linked history)',
        summary: `Deleted unlinked sub-vendor ${subVendor.subVendorName} (${code})`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${SUB_VENDORS_COLLECTION}/${subVendorId}`);
  }
}

function getCabCodeDocKey(regNumber: string): string {
  return regNumber
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

export async function saveCabWithAudit({
  actor,
  draft,
  isEdit,
  previousCab,
  siteNamesById,
  vendorNamesById,
  subVendorNamesById,
  subVendors = [],
}: {
  actor: FirestoreUserProfile;
  draft: CabFormDraft;
  isEdit: boolean;
  previousCab?: CabRecord | null;
  siteNamesById: Record<string, string>;
  vendorNamesById: Record<string, string>;
  subVendorNamesById: Record<string, string>;
  subVendors?: SubVendorRecord[];
}): Promise<CabRecord> {
  const db = requireFirestore();
  const normalizedRegistration = (draft.registrationNumber || draft.cabNumber || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  const regCodeKey = getCabCodeDocKey(normalizedRegistration);
  const oldReg = (previousCab?.registrationNumber ?? previousCab?.cabNumber ?? '').trim().toUpperCase();
  const oldCodeKey = oldReg ? getCabCodeDocKey(oldReg) : '';

  const normalizedSiteIds = Array.from(
    new Set(
      (draft.permittedSiteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s) ?? s.trim())
        .filter((s) => Boolean(s))
    )
  );
  const targetCabId =
    isEdit && previousCab
      ? previousCab.cabId ?? previousCab.id
      : draft.cabId?.trim() || generateEntityId('cab', normalizedRegistration);

  const ownershipType = normalizeCabOwnershipType(draft.ownershipType ?? draft.ownerType);
  const matchedSub =
    ownershipType === 'SUBVENDOR_OWNED'
      ? subVendors.find(
          (sv) =>
            sv.id === draft.subVendorId.trim() ||
            sv.subVendorId === draft.subVendorId.trim()
        )
      : undefined;

  const subVendorId =
    ownershipType === 'SUBVENDOR_OWNED' ? draft.subVendorId.trim() || null : null;
  const vendorAccessAuthorized =
    ownershipType === 'SUBVENDOR_OWNED' && draft.vendorAccessAuthorized === true;
  const vendorId =
    ownershipType === 'COMPANY_OWNED'
      ? null
      : ownershipType === 'VENDOR_OWNED'
        ? draft.vendorId.trim() || null
        : vendorAccessAuthorized
          ? sanitizeOptional(matchedSub?.linkedVendorId ?? matchedSub?.vendorId ?? draft.vendorId, 128)
          : null;
  const ownerId =
    ownershipType === 'COMPANY_OWNED'
      ? 'COMPANY'
      : ownershipType === 'VENDOR_OWNED'
        ? vendorId || 'VENDOR'
        : subVendorId || 'SUBVENDOR';

  const ownerName =
    ownershipType === 'COMPANY_OWNED'
      ? 'Company Fleet'
      : ownershipType === 'VENDOR_OWNED'
        ? (vendorId && vendorNamesById[vendorId]) || draft.ownerName.trim() || vendorId || 'Vendor'
        : (subVendorId && subVendorNamesById[subVendorId]) ||
          draft.ownerName.trim() ||
          subVendorId ||
          'Sub-Vendor';

  const seatingCapacity =
    draft.seatingCapacity.trim() !== '' && Number.isFinite(Number(draft.seatingCapacity))
      ? Math.round(Number(draft.seatingCapacity))
      : null;

  const cabRef = doc(db, CABS_COLLECTION, targetCabId);
  const newCodeRef = doc(db, CAB_CODES_COLLECTION, regCodeKey);
  const oldCodeRef =
    isEdit && oldCodeKey && oldCodeKey !== regCodeKey
      ? doc(db, CAB_CODES_COLLECTION, oldCodeKey)
      : null;
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  const payload = {
    cabId: targetCabId,
    registrationNumber: normalizedRegistration,
    vehicleMake: sanitizeOptional(draft.vehicleMake, 80),
    vehicleModel: sanitizeOptional(draft.vehicleModel, 100),
    vehicleType: sanitizeString(draft.vehicleType || draft.category, 40) || 'Sedan',
    vehicleCategory: sanitizeOptional(draft.vehicleCategory, 40),
    seatingCapacity,
    ownershipType,
    ownerId,
    vendorId,
    subVendorId,
    vendorAccessAuthorized,
    ownerName,
    driverName: sanitizeOptional(draft.driverName, 120),
    driverMobile: sanitizeOptional(draft.driverMobile || draft.driverPhone, 32),
    insuranceExpiryDate: sanitizeOptional(draft.insuranceExpiryDate, 16),
    permitExpiryDate: sanitizeOptional(draft.permitExpiryDate, 16),
    fitnessExpiryDate: sanitizeOptional(draft.fitnessExpiryDate, 16),
    remarks: sanitizeOptional(draft.remarks, 500),
    permittedSiteIds: normalizedSiteIds,
    siteIds: normalizedSiteIds,
    active: draft.active,
    createdBy: previousCab?.createdBy || actor.uid,
    updatedBy: actor.uid,
    createdAt: isEdit && previousCab?.createdAt ? previousCab.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(newCodeRef);
      if (codeSnap.exists() && codeSnap.data()?.cabId !== targetCabId) {
        throw new Error(
          `DUPLICATE_CAB_REG: Registration number "${normalizedRegistration}" is already assigned to another cab.`
        );
      }

      if (isEdit && previousCab) {
        const existingSnap = await tx.get(cabRef);
        if (!existingSnap.exists()) {
          throw new Error(`Cab "${targetCabId}" does not exist in Firestore.`);
        }
        const actorRole = normalizeUserRole(actor.role);
        if (actorRole === 'Sub-Vendor') {
          tx.update(cabRef, {
            vehicleMake: payload.vehicleMake,
            vehicleModel: payload.vehicleModel,
            vehicleType: payload.vehicleType,
            vehicleCategory: payload.vehicleCategory,
            seatingCapacity: payload.seatingCapacity,
            driverName: payload.driverName,
            driverMobile: payload.driverMobile,
            insuranceExpiryDate: payload.insuranceExpiryDate,
            permitExpiryDate: payload.permitExpiryDate,
            fitnessExpiryDate: payload.fitnessExpiryDate,
            remarks: payload.remarks,
            active: payload.active,
            updatedBy: actor.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(cabRef, {
            registrationNumber: payload.registrationNumber,
            vehicleMake: payload.vehicleMake,
            vehicleModel: payload.vehicleModel,
            vehicleType: payload.vehicleType,
            vehicleCategory: payload.vehicleCategory,
            seatingCapacity: payload.seatingCapacity,
            ownershipType: payload.ownershipType,
            ownerId: payload.ownerId,
            vendorId: payload.vendorId,
            subVendorId: payload.subVendorId,
            vendorAccessAuthorized: payload.vendorAccessAuthorized,
            ownerName: payload.ownerName,
            driverName: payload.driverName,
            driverMobile: payload.driverMobile,
            insuranceExpiryDate: payload.insuranceExpiryDate,
            permitExpiryDate: payload.permitExpiryDate,
            fitnessExpiryDate: payload.fitnessExpiryDate,
            remarks: payload.remarks,
            permittedSiteIds: payload.permittedSiteIds,
            siteIds: payload.siteIds,
            active: payload.active,
            updatedBy: actor.uid,
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        tx.set(cabRef, payload);
      }

      if (!(isEdit && normalizeUserRole(actor.role) === 'Sub-Vendor')) {
        tx.set(newCodeRef, {
          cabId: targetCabId,
          registrationNumber: normalizedRegistration,
          updatedAt: serverTimestamp(),
        });
        if (oldCodeRef) {
          tx.delete(oldCodeRef);
        }
      }

      const siteLabel = normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid).join(', ');
      const prevOwnership = previousCab
        ? normalizeCabOwnershipType(previousCab.ownershipType ?? previousCab.ownerType)
        : null;
      const beforeSummary =
        isEdit && previousCab
          ? `reg=${previousCab.registrationNumber ?? previousCab.cabNumber}; owner=${prevOwnership}:${previousCab.ownerName}; sites=[${(previousCab.permittedSiteIds ?? previousCab.siteIds ?? []).join(',')}]; driver=${previousCab.driverName || 'none'}; active=${String(previousCab.active ?? previousCab.status === 'Active')}`
          : '';
      const afterSummary = `reg=${normalizedRegistration}; owner=${ownershipType}:${ownerName}; sites=[${normalizedSiteIds.join(',')}]; driver=${payload.driverName || 'none'}; active=${String(draft.active)}`;

      const ownershipChanged =
        isEdit &&
        previousCab &&
        (prevOwnership !== ownershipType ||
          (previousCab.vendorId ?? null) !== vendorId ||
          (previousCab.subVendorId ?? null) !== subVendorId);

      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Cab Management',
        action: isEdit
          ? ownershipChanged
            ? 'Updated Cab Ownership & Profile'
            : 'Updated Cab Record'
          : 'Registered Cab',
        targetUid: targetCabId,
        recordRef: `${normalizedRegistration} (${ownerName})`,
        siteId: normalizedSiteIds[0],
        site: siteLabel.slice(0, 180),
        beforeValue: beforeSummary ? beforeSummary.slice(0, 500) : null,
        afterValue: afterSummary.slice(0, 500),
        summary: `${isEdit ? 'Updated' : 'Registered'} cab ${normalizedRegistration} (${formatCabOwnerTypeLabel(
          ownershipType
        )}: ${ownerName})`,
        createdAt: serverTimestamp(),
      });
    });

    return normalizeCabRecord(
      targetCabId,
      {
        ...payload,
        createdAt: previousCab?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      siteNamesById,
      vendorNamesById,
      subVendorNamesById
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_CAB_REG:')) {
      throw new Error(error.message.replace('DUPLICATE_CAB_REG:', '').trim());
    }
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `${CABS_COLLECTION}/${targetCabId}`
    );
  }
}

export async function toggleCabActiveWithAudit(
  actor: FirestoreUserProfile,
  cab: CabRecord,
  nextActive: boolean,
  siteNamesById: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const cabId = cab.cabId ?? cab.id;
  const cabReg = cab.registrationNumber ?? cab.cabNumber;
  const cabRef = doc(db, CABS_COLLECTION, cabId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  batch.update(cabRef, {
    active: nextActive,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  const siteIds = cab.permittedSiteIds ?? cab.siteIds ?? [];
  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Cab Management',
    action: nextActive ? 'Activated Cab' : 'Deactivated Cab',
    targetUid: cabId,
    recordRef: cabReg,
    siteId: siteIds[0] ?? 'all',
    site:
      siteIds.map((id) => siteNamesById[id] ?? id).join(', ') ||
      cab.permittedSites.join(', ') ||
      'All Sites',
    beforeValue: `active=${String(cab.active ?? cab.status === 'Active')}`,
    afterValue: `active=${String(nextActive)}`,
    summary: `${nextActive ? 'Activated' : 'Deactivated'} cab ${cabReg}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CABS_COLLECTION}/${cabId}`);
  }
}

export async function checkCabLinkedRecords(cab: CabRecord): Promise<CabLinkedCounts> {
  const cabId = cab.cabId ?? cab.id;
  const cabRegUpper = (cab.registrationNumber ?? cab.cabNumber).trim().toUpperCase();
  const localTrips = DEMO_MASTER_TRIPS.filter(
    (t) => t.cabNumber.trim().toUpperCase() === cabRegUpper
  ).length;

  let fsTrips = 0;
  let fsExpenses = 0;
  if (firestoreServiceStatus.state === 'configured_initialized') {
    try {
      const db = requireFirestore();
      const [tripsByCabId, tripsByNumber, expensesSnap] = await Promise.all([
        getDocs(query(collection(db, 'master_trips'), where('cabId', '==', cabId), limit(5))),
        getDocs(query(collection(db, 'master_trips'), where('cabNumber', '==', cabRegUpper), limit(5))),
        getDocs(query(collection(db, 'daily_cab_expenses'), where('cabId', '==', cabId), limit(5))),
      ]);
      fsTrips = Math.max(tripsByCabId.size, tripsByNumber.size);
      fsExpenses = expensesSnap.size;
    } catch {
      fsTrips = 0;
      fsExpenses = 0;
    }
  }

  return {
    trips: Math.max(localTrips, fsTrips),
    expenses: fsExpenses,
  };
}

export function getLinkedCabSummary(counts: CabLinkedCounts): string[] {
  const parts: string[] = [];
  if (counts.trips > 0) parts.push(`${counts.trips} trip(s)`);
  if (counts.expenses > 0) parts.push(`${counts.expenses} daily expense(s)`);
  return parts;
}

export async function safeDeleteCabWithAudit(
  actor: FirestoreUserProfile,
  cab: CabRecord,
  counts: CabLinkedCounts
): Promise<void> {
  const cabReg = cab.registrationNumber ?? cab.cabNumber;
  const blockers = getLinkedCabSummary(counts);
  if (blockers.length > 0) {
    throw new Error(
      `Cannot delete cab "${cabReg}" because linked records exist (${blockers.join(
        ', '
      )}). Deactivate the cab instead.`
    );
  }

  const db = requireFirestore();
  const cabId = cab.cabId ?? cab.id;
  const cabRef = doc(db, CABS_COLLECTION, cabId);
  const codeKey = getCabCodeDocKey(cabReg);
  const codeRef = codeKey ? doc(db, CAB_CODES_COLLECTION, codeKey) : null;
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  try {
    await runTransaction(db, async (tx) => {
      if (codeRef) {
        const codeSnap = await tx.get(codeRef);
        if (codeSnap.exists() && codeSnap.data()?.cabId === cabId) {
          tx.delete(codeRef);
        }
      }
      tx.delete(cabRef);
      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Cab Management',
        action: 'Deleted Unlinked Cab',
        targetUid: cabId,
        recordRef: cabReg,
        siteId: cab.permittedSiteIds?.[0] ?? cab.siteIds?.[0] ?? 'all',
        site: cab.permittedSites.join(', ') || 'All Sites',
        beforeValue: `cab=${cabReg}; owner=${cab.ownerName}`,
        afterValue: 'Deleted (no linked history)',
        summary: `Deleted unlinked cab ${cabReg}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${CABS_COLLECTION}/${cabId}`);
  }
}

export async function seedDefaultFleetMastersToFirestore(
  actor: FirestoreUserProfile,
  demoVendors: VendorRecord[],
  demoSubVendors: SubVendorRecord[],
  demoCabs: CabRecord[],
  siteIdLookupByName: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const batch = writeBatch(db);

  const vendorIdByName: Record<string, string> = {};
  for (const v of demoVendors) {
    const vendorId = v.vendorId ?? v.id;
    const vendorCode = v.vendorCode.trim().toUpperCase();
    vendorIdByName[v.vendorName] = vendorId;

    const mappedSiteIds = Array.from(
      new Set(
        v.linkedSites
          .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
          .filter((id): id is string => Boolean(id))
      )
    );
    const siteIds = mappedSiteIds.length > 0 ? mappedSiteIds : ['site-1'];

    batch.set(doc(db, VENDORS_COLLECTION, vendorId), {
      vendorId,
      vendorName: v.vendorName,
      legalName: null,
      vendorCode,
      contactPerson: v.contactPerson,
      mobileNumber: v.phone,
      alternateMobile: null,
      email: v.email || null,
      billingAddress: null,
      city: null,
      state: null,
      country: 'India',
      pincode: null,
      paymentTerms: null,
      permittedSiteIds: siteIds,
      siteIds,
      active: v.status === 'Active',
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, VENDOR_CODES_COLLECTION, vendorCode), {
      vendorId,
      vendorCode,
      updatedAt: serverTimestamp(),
    });
  }

  const subVendorByName: Record<string, { id: string; vendorId: string | null }> = {};
  for (let i = 0; i < demoSubVendors.length; i++) {
    const sv = demoSubVendors[i];
    const subVendorId = sv.subVendorId ?? sv.id;
    const subVendorCode = (sv.subVendorCode ?? `SV-00${i + 1}`).toUpperCase();
    const linkedVendorId = vendorIdByName[sv.parentVendorName] ?? null;
    subVendorByName[sv.subVendorName] = { id: subVendorId, vendorId: linkedVendorId };

    const mappedSiteIds = Array.from(
      new Set(
        sv.permittedSites
          .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
          .filter((id): id is string => Boolean(id))
      )
    );
    const siteIds = mappedSiteIds.length > 0 ? mappedSiteIds : ['site-1'];

    batch.set(doc(db, SUB_VENDORS_COLLECTION, subVendorId), {
      subVendorId,
      subVendorName: sv.subVendorName,
      subVendorCode,
      ownershipType: normalizeOwnershipEnum(sv.ownershipType),
      linkedVendorId,
      vendorId: linkedVendorId,
      contactPerson: sv.contactName,
      mobileNumber: sv.phone,
      alternateMobile: null,
      email: sv.email || null,
      address: null,
      city: null,
      state: null,
      country: 'India',
      pincode: null,
      paymentTerms: null,
      permittedSiteIds: siteIds,
      siteIds,
      active: sv.status === 'Active',
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, SUB_VENDOR_CODES_COLLECTION, subVendorCode), {
      subVendorId,
      subVendorCode,
      updatedAt: serverTimestamp(),
    });
  }

  for (const c of demoCabs) {
    const cabId = c.cabId ?? c.id;
    const registrationNumber = (c.registrationNumber ?? c.cabNumber).trim().toUpperCase();
    const mappedSiteIds = Array.from(
      new Set(
        c.permittedSites
          .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
          .filter((id): id is string => Boolean(id))
      )
    );
    const siteIds = mappedSiteIds.length > 0 ? mappedSiteIds : ['site-1'];
    const subMatch = subVendorByName[c.ownerName];
    const ownershipType = normalizeCabOwnershipType(c.ownershipType ?? c.ownerType);
    const vendorId =
      ownershipType === 'VENDOR_OWNED'
        ? vendorIdByName[c.ownerName] ?? 'ven-1'
        : null;
    const subVendorId =
      ownershipType === 'SUBVENDOR_OWNED'
        ? subMatch?.id ?? 'sub-1'
        : null;
    const ownerId =
      ownershipType === 'COMPANY_OWNED'
        ? 'COMPANY'
        : ownershipType === 'VENDOR_OWNED'
          ? vendorId ?? 'ven-1'
          : subVendorId ?? 'sub-1';

    batch.set(doc(db, CABS_COLLECTION, cabId), {
      cabId,
      registrationNumber,
      vehicleMake: c.vehicleMake || null,
      vehicleModel: c.vehicleModel || null,
      vehicleType: c.vehicleType || c.category || 'Sedan',
      vehicleCategory: c.vehicleCategory || null,
      seatingCapacity: c.seatingCapacity ?? null,
      ownershipType,
      ownerId,
      vendorId,
      subVendorId,
      vendorAccessAuthorized: false,
      ownerName: c.ownerName,
      driverName: c.driverName || null,
      driverMobile: c.driverMobile || c.driverPhone || null,
      insuranceExpiryDate: c.insuranceExpiryDate || null,
      permitExpiryDate: c.permitExpiryDate || null,
      fitnessExpiryDate: c.fitnessExpiryDate || null,
      remarks: c.remarks || null,
      permittedSiteIds: siteIds,
      siteIds,
      active: c.status === 'Active',
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const codeKey = getCabCodeDocKey(registrationNumber);
    if (codeKey) {
      batch.set(doc(db, CAB_CODES_COLLECTION, codeKey), {
        cabId,
        registrationNumber,
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.set(doc(collection(db, AUDIT_LOGS_COLLECTION)), {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Vendor Management',
    action: 'Initialized Fleet Master Records',
    recordRef: `${demoVendors.length} vendors · ${demoSubVendors.length} sub-vendors · ${demoCabs.length} cabs`,
    siteId: 'all',
    site: 'All Sites',
    beforeValue: 'Empty fleet master collections',
    afterValue: `Vendors=${demoVendors.length}; SubVendors=${demoSubVendors.length}; Cabs=${demoCabs.length}`,
    summary: `Initialized starter Vendor, Sub-Vendor, and Cab records in Cloud Firestore`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, VENDORS_COLLECTION);
  }
}

export function getSeedSiteListFallback(): { id: string; siteName: string; siteCode: string }[] {
  return [...SITE_CATALOG];
}
