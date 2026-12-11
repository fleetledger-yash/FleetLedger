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
  DEMO_CAB_EXPENSES_LINK_FALLBACK,
  siteHasDemoOperationalSeed,
} from './siteLinkedFallback';
import { resolveCanonicalSiteId } from '../security/permissions';
import {
  AuditLogRecord,
  ClientInvoiceRecord,
  FirestoreUserProfile,
  OrganizationSettingsRecord,
  RateSlabRecord,
  RecordStatus,
  SiteRecord,
  SubVendorBillRecord,
  UserRole,
} from '../types/models';
import { AUDIT_LOGS_COLLECTION } from './userProfileService';
import {
  OperationType,
  SnapshotMetadataInfo,
  firestoreServiceStatus,
  getFriendlyFirestoreError,
  handleFirestoreError,
  requireFirestore,
} from './firestore';

export const ORGANIZATIONS_COLLECTION = 'organizations';
export const DEFAULT_ORG_DOC_ID = 'default';
export const SITES_COLLECTION = 'sites';
export const SITE_CODES_COLLECTION = 'site_codes';

const VALID_ROLES: UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
];

export interface SiteFormDraft {
  siteId?: string;
  siteName: string;
  siteCode: string;
  address: string;
  city: string;
  contactPerson: string;
  contactNumber: string;
  email: string;
  assignedManagers: string[];
  assignedClientIds: string[];
  bufferKmConfig: string;
  timezone: string;
  currency: string;
  active: boolean;
}

export interface SiteValidationResult {
  valid: boolean;
  error?: string;
  normalizedCode?: string;
}

export interface SiteLinkedCounts {
  cabs: number;
  rosters: number;
  trips: number;
  slabs: number;
  invoices: number;
  vendorBills: number;
  expenses: number;
  settlements: number;
}

export interface OrganizationSettingsInput {
  organizationName: string;
  legalName: string;
  supportEmail: string;
  supportPhone: string;
  address: string;
  gstin: string;
  currency: string;
  timezone: string;
  googleMapsBufferKm: number | null;
  invoicePrefix: string;
  gstMode: string;
  preventDuplicateRosters: boolean;
  lockIssuedInvoices: boolean;
}

export const DEFAULT_ORGANIZATION_SETTINGS: OrganizationSettingsRecord = {
  id: DEFAULT_ORG_DOC_ID,
  organizationName: 'FleetLedger Mobility Operations',
  legalName: '',
  supportEmail: '',
  supportPhone: '',
  address: '',
  gstin: '',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  googleMapsBufferKm: null,
  invoicePrefix: '',
  gstMode: 'Configurable — Pending Business Confirmation',
  preventDuplicateRosters: true,
  lockIssuedInvoices: true,
};

function sanitizeString(value: unknown, maxLen = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeOptionalField(value: unknown, maxLen = 300): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

export function generateSiteId(siteCode: string): string {
  const cleanCode = siteCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `site-${cleanCode || 'hub'}-${suffix}`;
}

export function formatTimestampValue(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') return value;
  const maybeTs = value as { toDate?: () => Date; seconds?: number };
  if (typeof maybeTs.toDate === 'function') {
    return maybeTs.toDate().toISOString();
  }
  if (typeof maybeTs.seconds === 'number') {
    return new Date(maybeTs.seconds * 1000).toISOString();
  }
  return '—';
}

export function normalizeSiteRecord(id: string, raw: Record<string, unknown>): SiteRecord {
  const active = typeof raw.active === 'boolean' ? raw.active : raw.status !== 'Inactive';
  const status: RecordStatus = active ? 'Active' : 'Inactive';
  const canonicalId = typeof raw.siteId === 'string' && raw.siteId.trim() ? raw.siteId.trim() : id;

  return {
    id: canonicalId,
    siteId: canonicalId,
    siteName: sanitizeString(raw.siteName, 120) || 'Unnamed Site',
    siteCode: sanitizeString(raw.siteCode, 32).toUpperCase() || canonicalId.toUpperCase(),
    address: sanitizeString(raw.address, 300),
    city: sanitizeString(raw.city, 80),
    contactPerson: sanitizeString(raw.contactPerson, 120),
    contactNumber: sanitizeString(raw.contactNumber, 32),
    email: sanitizeString(raw.email, 254),
    assignedManagers: Array.isArray(raw.assignedManagers)
      ? raw.assignedManagers.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
      : [],
    assignedClientIds: Array.isArray(raw.assignedClientIds)
      ? raw.assignedClientIds.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    bufferKmConfig: sanitizeString(raw.bufferKmConfig, 120) || 'Organization Default',
    timezone: sanitizeString(raw.timezone, 64) || 'Asia/Kolkata',
    currency: sanitizeString(raw.currency, 12) || 'INR',
    active,
    status,
    createdBy: sanitizeString(raw.createdBy, 128) || undefined,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export function normalizeOrganizationSettings(
  id: string,
  raw: Record<string, unknown>
): OrganizationSettingsRecord {
  const buf = raw.googleMapsBufferKm;
  return {
    id,
    organizationName:
      sanitizeString(raw.organizationName, 140) || DEFAULT_ORGANIZATION_SETTINGS.organizationName,
    legalName: sanitizeString(raw.legalName, 160),
    supportEmail: sanitizeString(raw.supportEmail, 254),
    supportPhone: sanitizeString(raw.supportPhone, 32),
    address: sanitizeString(raw.address, 300),
    gstin: sanitizeString(raw.gstin, 32).toUpperCase(),
    currency: sanitizeString(raw.currency, 12) || 'INR',
    timezone: sanitizeString(raw.timezone, 64) || 'Asia/Kolkata',
    googleMapsBufferKm: typeof buf === 'number' && Number.isFinite(buf) ? buf : null,
    invoicePrefix: sanitizeString(raw.invoicePrefix, 40),
    gstMode: sanitizeString(raw.gstMode, 120) || DEFAULT_ORGANIZATION_SETTINGS.gstMode,
    preventDuplicateRosters:
      typeof raw.preventDuplicateRosters === 'boolean' ? raw.preventDuplicateRosters : true,
    lockIssuedInvoices:
      typeof raw.lockIssuedInvoices === 'boolean' ? raw.lockIssuedInvoices : true,
    updatedByUid: sanitizeString(raw.updatedByUid, 128) || undefined,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export function validateSiteFormInput(
  draft: Pick<SiteFormDraft, 'siteId' | 'siteName' | 'siteCode' | 'email' | 'contactNumber'>,
  existingSites: SiteRecord[],
  isEdit: boolean
): SiteValidationResult {
  const siteName = draft.siteName.trim();
  const normalizedCode = draft.siteCode.trim().toUpperCase();
  const email = draft.email.trim();
  const contactNumber = draft.contactNumber.trim();

  if (siteName.length < 2 || siteName.length > 120) {
    return { valid: false, error: 'Site Name is required (2–120 characters).' };
  }

  if (!/^[A-Z0-9_-]{2,32}$/.test(normalizedCode)) {
    return {
      valid: false,
      error: 'Site Code is required (2–32 characters: uppercase letters, numbers, hyphens, or underscores).',
    };
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: 'Contact email format is invalid.' };
  }

  if (contactNumber && !/^[+0-9()\s-]{6,24}$/.test(contactNumber)) {
    return { valid: false, error: 'Contact number must contain 6–24 valid phone characters.' };
  }

  const targetSiteId = draft.siteId?.trim();
  const duplicate = existingSites.find(
    (s) =>
      s.siteCode.trim().toUpperCase() === normalizedCode &&
      (!isEdit || (s.id !== targetSiteId && s.siteId !== targetSiteId))
  );

  if (duplicate) {
    return {
      valid: false,
      error: `Duplicate Site Code "${normalizedCode}" already belongs to "${duplicate.siteName}".`,
    };
  }

  return { valid: true, normalizedCode };
}

/**
 * Live Firestore listener for operating sites scoped strictly to the signed-in user's RBAC profile.
 * Non-Super-Admin roles filter with `where('siteId', 'in', permittedSiteIds)` so security rules pass.
 */
export function subscribePermittedSites(
  profile: FirestoreUserProfile | null,
  onSites: (sites: SiteRecord[], meta: SnapshotMetadataInfo) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (!profile || !profile.active) {
    onSites([], { fromCache: false, hasPendingWrites: false });
    return () => {};
  }

  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    if (profile.role === 'Super Admin') {
      const q = query(collection(db, SITES_COLLECTION), limit(200));
      return onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snapshot) => {
          const items = snapshot.docs
            .map((d) => normalizeSiteRecord(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => a.siteName.localeCompare(b.siteName));
          onSites(items, {
            fromCache: snapshot.metadata.fromCache,
            hasPendingWrites: snapshot.metadata.hasPendingWrites,
          });
        },
        (err) => {
          onError(getFriendlyFirestoreError(err));
        }
      );
    }

    const permittedSiteIds = Array.from(
      new Set(
        (profile.siteIds ?? [])
          .map((id) => resolveCanonicalSiteId(id))
          .filter((id): id is string => Boolean(id))
      )
    );

    if (permittedSiteIds.length === 0) {
      onSites([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    // Firestore `in` operator accepts up to 30 values per query.
    const q = query(
      collection(db, SITES_COLLECTION),
      where('siteId', 'in', permittedSiteIds.slice(0, 30)),
      limit(100)
    );

    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => normalizeSiteRecord(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.siteName.localeCompare(b.siteName));
        onSites(items, {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        });
      },
      (err) => {
        onError(getFriendlyFirestoreError(err));
      }
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

function mapAuditDoc(id: string, data: Record<string, unknown>): AuditLogRecord {
  const tsRaw = data.createdAt as { toDate?: () => Date } | undefined;
  const timestamp =
    tsRaw && typeof tsRaw.toDate === 'function'
      ? tsRaw.toDate().toISOString()
      : typeof data.timestamp === 'string'
        ? data.timestamp
        : new Date().toISOString();

  return {
    id,
    timestamp,
    actorUid: typeof data.actorUid === 'string' ? data.actorUid : undefined,
    actorName: typeof data.actorName === 'string' ? data.actorName : 'System',
    actorRole: (VALID_ROLES.includes(data.actorRole as UserRole)
      ? data.actorRole
      : 'Super Admin') as UserRole,
    module: typeof data.module === 'string' ? data.module : 'Site Management',
    action: typeof data.action === 'string' ? data.action : 'Updated',
    recordRef: typeof data.recordRef === 'string' ? data.recordRef : id,
    targetUid: typeof data.targetUid === 'string' ? data.targetUid : undefined,
    siteId: typeof data.siteId === 'string' ? data.siteId : undefined,
    site: typeof data.site === 'string' ? data.site : 'All Sites',
    beforeValue: typeof data.beforeValue === 'string' ? data.beforeValue : undefined,
    afterValue: typeof data.afterValue === 'string' ? data.afterValue : undefined,
    summary: typeof data.summary === 'string' ? data.summary : '',
  };
}

/**
 * Live listener for audit logs matching a specific site (Super Admin & permitted Finance Team).
 */
export function subscribeSiteAuditLogs(
  siteId: string,
  onLogs: (logs: AuditLogRecord[]) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (!siteId || firestoreServiceStatus.state !== 'configured_initialized') {
    onLogs([]);
    return () => {};
  }

  try {
    const db = requireFirestore();
    const q = query(
      collection(db, AUDIT_LOGS_COLLECTION),
      where('siteId', '==', siteId),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        onLogs(snapshot.docs.map((d) => mapAuditDoc(d.id, d.data() as Record<string, unknown>)));
      },
      (err) => {
        onError(getFriendlyFirestoreError(err));
      }
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

/**
 * Live listener for Organization Settings (`organizations/default`).
 */
export function subscribeOrganizationSettings(
  onData: (settings: OrganizationSettingsRecord, meta: SnapshotMetadataInfo, exists: boolean) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    const ref = doc(db, ORGANIZATIONS_COLLECTION, DEFAULT_ORG_DOC_ID);
    return onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snapshot) => {
        const meta: SnapshotMetadataInfo = {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        };
        if (!snapshot.exists()) {
          onData(DEFAULT_ORGANIZATION_SETTINGS, meta, false);
          return;
        }
        onData(
          normalizeOrganizationSettings(snapshot.id, snapshot.data() as Record<string, unknown>),
          meta,
          true
        );
      },
      (err) => {
        onError(getFriendlyFirestoreError(err));
      }
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

export function subscribeOrganizationAuditLogs(
  onLogs: (logs: AuditLogRecord[]) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onLogs([]);
    return () => {};
  }

  try {
    const db = requireFirestore();
    const q = query(
      collection(db, AUDIT_LOGS_COLLECTION),
      where('siteId', '==', 'all'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs
          .map((d) => mapAuditDoc(d.id, d.data() as Record<string, unknown>))
          .filter((item) => item.module === 'Organization Settings');
        onLogs(items);
      },
      (err) => {
        onError(getFriendlyFirestoreError(err));
      }
    );
  } catch (err) {
    onError(getFriendlyFirestoreError(err));
    return () => {};
  }
}

export interface SaveSiteParams {
  actor: FirestoreUserProfile;
  draft: SiteFormDraft;
  isEdit: boolean;
  previousSite?: SiteRecord | null;
}

/**
 * Transactionally creates or updates a site while enforcing unique `siteCode` via `site_codes/{CODE}`
 * and appending an immutable `audit_logs` record with actor UID and before/after values.
 */
export async function saveSiteWithAudit({
  actor,
  draft,
  isEdit,
  previousSite,
}: SaveSiteParams): Promise<SiteRecord> {
  const db = requireFirestore();
  const normalizedCode = draft.siteCode.trim().toUpperCase();
  const targetSiteId = isEdit && previousSite ? previousSite.id : draft.siteId?.trim() || generateSiteId(normalizedCode);
  const oldCode = previousSite?.siteCode.trim().toUpperCase();

  const siteRef = doc(db, SITES_COLLECTION, targetSiteId);
  const newCodeRef = doc(db, SITE_CODES_COLLECTION, normalizedCode);
  const oldCodeRef = oldCode && oldCode !== normalizedCode ? doc(db, SITE_CODES_COLLECTION, oldCode) : null;
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  const nextPayload = {
    siteId: targetSiteId,
    siteName: draft.siteName.trim(),
    siteCode: normalizedCode,
    address: sanitizeOptionalField(draft.address, 300),
    city: sanitizeOptionalField(draft.city, 80),
    contactPerson: sanitizeOptionalField(draft.contactPerson, 120),
    contactNumber: sanitizeOptionalField(draft.contactNumber, 32),
    email: sanitizeOptionalField(draft.email, 254),
    assignedClientIds: Array.from(new Set(draft.assignedClientIds)),
    assignedManagers: Array.from(new Set(draft.assignedManagers.filter((m) => m.trim().length > 0))),
    bufferKmConfig: sanitizeOptionalField(draft.bufferKmConfig, 120),
    timezone: draft.timezone.trim() || 'Asia/Kolkata',
    currency: draft.currency.trim() || 'INR',
    active: draft.active,
    createdBy: previousSite?.createdBy || actor.uid,
    createdAt: isEdit && previousSite?.createdAt ? previousSite.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(newCodeRef);
      if (codeSnap.exists()) {
        const ownerSiteId = codeSnap.data()?.siteId;
        if (ownerSiteId !== targetSiteId) {
          throw new Error(`DUPLICATE_SITE_CODE: Site Code "${normalizedCode}" is already registered to another site.`);
        }
      }

      if (isEdit && previousSite) {
        const existingSiteSnap = await tx.get(siteRef);
        if (!existingSiteSnap.exists()) {
          throw new Error(`Site "${targetSiteId}" does not exist in Firestore yet.`);
        }
        tx.update(siteRef, {
          siteName: nextPayload.siteName,
          siteCode: nextPayload.siteCode,
          address: nextPayload.address,
          city: nextPayload.city,
          contactPerson: nextPayload.contactPerson,
          contactNumber: nextPayload.contactNumber,
          email: nextPayload.email,
          assignedClientIds: nextPayload.assignedClientIds,
          assignedManagers: nextPayload.assignedManagers,
          bufferKmConfig: nextPayload.bufferKmConfig,
          timezone: nextPayload.timezone,
          currency: nextPayload.currency,
          active: nextPayload.active,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(siteRef, nextPayload);
      }

      tx.set(newCodeRef, {
        siteId: targetSiteId,
        siteCode: normalizedCode,
        updatedAt: serverTimestamp(),
      });

      if (oldCodeRef) {
        tx.delete(oldCodeRef);
      }

      const beforeValue =
        isEdit && previousSite
          ? `name="${previousSite.siteName}"; code=${previousSite.siteCode}; active=${String(
              previousSite.active ?? previousSite.status === 'Active'
            )}; tz=${previousSite.timezone ?? 'Asia/Kolkata'}`
          : '';

      const afterValue = `name="${nextPayload.siteName}"; code=${normalizedCode}; active=${String(
        nextPayload.active
      )}; tz=${nextPayload.timezone}; currency=${nextPayload.currency}`;

      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Site Management',
        action: isEdit ? 'Updated Site Details' : 'Created Site',
        recordRef: `${nextPayload.siteName} (${normalizedCode})`,
        siteId: targetSiteId,
        site: nextPayload.siteName,
        beforeValue: beforeValue ? beforeValue.slice(0, 500) : null,
        afterValue: afterValue.slice(0, 500),
        summary: isEdit
          ? `Updated site ${normalizedCode} (${nextPayload.siteName})`
          : `Created site ${nextPayload.siteName} (${normalizedCode}) in ${nextPayload.timezone} (${nextPayload.currency})`,
        createdAt: serverTimestamp(),
      });
    });

    return normalizeSiteRecord(targetSiteId, {
      ...nextPayload,
      createdAt: previousSite?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_SITE_CODE:')) {
      throw new Error(error.message.replace('DUPLICATE_SITE_CODE:', '').trim());
    }
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `${SITES_COLLECTION}/${targetSiteId}`);
  }
}

export async function toggleSiteActiveWithAudit(
  actor: FirestoreUserProfile,
  site: SiteRecord,
  nextActive: boolean
): Promise<void> {
  const db = requireFirestore();
  const siteId = site.siteId ?? site.id;
  const siteRef = doc(db, SITES_COLLECTION, siteId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  batch.update(siteRef, {
    active: nextActive,
    updatedAt: serverTimestamp(),
  });

  const prevActive = site.active ?? site.status === 'Active';
  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Site Management',
    action: nextActive ? 'Activated Site' : 'Deactivated Site',
    recordRef: `${site.siteName} (${site.siteCode})`,
    siteId,
    site: site.siteName,
    beforeValue: `active=${String(prevActive)}`,
    afterValue: `active=${String(nextActive)}`,
    summary: `${nextActive ? 'Activated' : 'Deactivated'} site ${site.siteName} (${site.siteCode})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SITES_COLLECTION}/${siteId}`);
  }
}

export async function assignClientsToSiteWithAudit(
  actor: FirestoreUserProfile,
  site: SiteRecord,
  nextClientIds: string[],
  clientNamesById: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const siteId = site.siteId ?? site.id;
  const siteRef = doc(db, SITES_COLLECTION, siteId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const normalizedIds = Array.from(new Set(nextClientIds));
  const previousIds = Array.from(new Set(site.assignedClientIds ?? []));

  const formatNames = (ids: string[]) =>
    ids.length === 0 ? 'None' : ids.map((id) => clientNamesById[id] ?? id).join(', ');

  const beforeValue = formatNames(previousIds).slice(0, 500);
  const afterValue = formatNames(normalizedIds).slice(0, 500);

  const batch = writeBatch(db);
  batch.update(siteRef, {
    assignedClientIds: normalizedIds,
    updatedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Site Management',
    action: 'Updated Site Client Assignments',
    recordRef: `${site.siteName} (${site.siteCode})`,
    siteId,
    site: site.siteName,
    beforeValue,
    afterValue,
    summary: `Assigned ${normalizedIds.length} client(s) to ${site.siteName} (${site.siteCode})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SITES_COLLECTION}/${siteId}`);
  }
}

async function countMatchingCollectionDocs(
  collectionPath: string,
  fieldPath: string,
  value: string,
  operator: '==' | 'array-contains' = '=='
): Promise<number> {
  try {
    const db = requireFirestore();
    const q = query(collection(db, collectionPath), where(fieldPath, operator, value), limit(25));
    const snap = await getDocs(q);
    return snap.size;
  } catch {
    return 0;
  }
}

export async function checkSiteLinkedRecords(
  site: SiteRecord,
  billingData?: {
    rateSlabs: RateSlabRecord[];
    invoices: ClientInvoiceRecord[];
    subVendorBills: SubVendorBillRecord[];
  }
): Promise<SiteLinkedCounts> {
  const siteId = site.siteId ?? site.id;
  const siteNameLower = site.siteName.trim().toLowerCase();

  const localCounts = siteHasDemoOperationalSeed(siteId, site.siteName);
  const contextSlabs =
    billingData?.rateSlabs.filter((s) => s.siteName.trim().toLowerCase() === siteNameLower).length ??
    0;
  const contextInvoices =
    billingData?.invoices.filter((i) => i.siteName.trim().toLowerCase() === siteNameLower).length ??
    0;
  const contextBills =
    billingData?.subVendorBills.filter((b) => b.siteName.trim().toLowerCase() === siteNameLower)
      .length ?? 0;

  let fsCabs = 0;
  let fsRosters = 0;
  let fsTrips = 0;
  let fsSlabs = 0;
  let fsInvoices = 0;
  let fsBills = 0;
  let fsExpenses = 0;
  let fsSettlements = 0;

  if (firestoreServiceStatus.state === 'configured_initialized') {
    [fsCabs, fsRosters, fsTrips, fsSlabs, fsInvoices, fsBills, fsExpenses, fsSettlements] =
      await Promise.all([
        countMatchingCollectionDocs('cabs', 'siteIds', siteId, 'array-contains'),
        countMatchingCollectionDocs('daily_rosters', 'siteId', siteId),
        countMatchingCollectionDocs('master_trips', 'siteId', siteId),
        countMatchingCollectionDocs('rate_slabs', 'siteId', siteId),
        countMatchingCollectionDocs('client_invoices', 'siteId', siteId),
        countMatchingCollectionDocs('vendor_bills', 'siteId', siteId),
        countMatchingCollectionDocs('daily_cab_expenses', 'siteId', siteId),
        countMatchingCollectionDocs('monthly_settlements', 'siteId', siteId),
      ]);
  }

  return {
    cabs: Math.max(localCounts.cabs, fsCabs),
    rosters: Math.max(localCounts.rosters, fsRosters),
    trips: Math.max(localCounts.trips, fsTrips),
    slabs: Math.max(contextSlabs, fsSlabs),
    invoices: Math.max(contextInvoices, fsInvoices),
    vendorBills: Math.max(contextBills, fsBills),
    expenses: Math.max(localCounts.expenses, fsExpenses, DEMO_CAB_EXPENSES_LINK_FALLBACK(site.siteName)),
    settlements: Math.max(localCounts.settlements, fsSettlements),
  };
}

export function getLinkedSiteSummary(counts: SiteLinkedCounts): string[] {
  const parts: string[] = [];
  if (counts.trips > 0) parts.push(`${counts.trips} trip(s)`);
  if (counts.rosters > 0) parts.push(`${counts.rosters} roster(s)`);
  if (counts.invoices > 0) parts.push(`${counts.invoices} client invoice(s)`);
  if (counts.vendorBills > 0) parts.push(`${counts.vendorBills} vendor bill(s)`);
  if (counts.expenses > 0) parts.push(`${counts.expenses} cab expense(s)`);
  if (counts.settlements > 0) parts.push(`${counts.settlements} settlement(s)`);
  if (counts.slabs > 0) parts.push(`${counts.slabs} rate slab(s)`);
  if (counts.cabs > 0) parts.push(`${counts.cabs} registered cab(s)`);
  return parts;
}

export async function safeDeleteSiteWithAudit(
  actor: FirestoreUserProfile,
  site: SiteRecord,
  counts: SiteLinkedCounts
): Promise<void> {
  const blockers = getLinkedSiteSummary(counts);
  if (blockers.length > 0) {
    throw new Error(
      `Cannot delete "${site.siteName}" because it is linked to historical records (${blockers.join(
        ', '
      )}). Deactivate the site instead.`
    );
  }

  const db = requireFirestore();
  const siteId = site.siteId ?? site.id;
  const siteRef = doc(db, SITES_COLLECTION, siteId);
  const codeRef = doc(db, SITE_CODES_COLLECTION, site.siteCode.trim().toUpperCase());
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (codeSnap.exists() && codeSnap.data()?.siteId === siteId) {
        tx.delete(codeRef);
      }
      tx.delete(siteRef);
      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Site Management',
        action: 'Deleted Unlinked Site',
        recordRef: `${site.siteName} (${site.siteCode})`,
        siteId,
        site: site.siteName,
        beforeValue: `name="${site.siteName}"; code=${site.siteCode}; active=${String(
          site.active ?? site.status === 'Active'
        )}`,
        afterValue: 'Deleted (zero historical records)',
        summary: `Deleted unlinked site ${site.siteName} (${site.siteCode})`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${SITES_COLLECTION}/${siteId}`);
  }
}

export async function seedDefaultSitesToFirestore(
  actor: FirestoreUserProfile,
  demoSites: SiteRecord[]
): Promise<void> {
  const db = requireFirestore();
  const batch = writeBatch(db);

  for (const s of demoSites) {
    const siteId = s.siteId ?? s.id;
    const code = s.siteCode.trim().toUpperCase();
    batch.set(doc(db, SITES_COLLECTION, siteId), {
      siteId,
      siteName: s.siteName,
      siteCode: code,
      address: s.address || null,
      city: s.city || null,
      contactPerson: s.contactPerson || null,
      contactNumber: s.contactNumber || null,
      email: s.email || null,
      assignedClientIds: s.assignedClientIds ?? [],
      assignedManagers: s.assignedManagers ?? [],
      bufferKmConfig: s.bufferKmConfig || null,
      timezone: s.timezone ?? 'Asia/Kolkata',
      currency: s.currency ?? 'INR',
      active: s.status === 'Active',
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, SITE_CODES_COLLECTION, code), {
      siteId,
      siteCode: code,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(collection(db, AUDIT_LOGS_COLLECTION)), {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Site Management',
    action: 'Initialized Operating Sites',
    recordRef: `${demoSites.length} operating sites`,
    siteId: 'all',
    site: 'All Sites',
    beforeValue: 'Empty Firestore sites collection',
    afterValue: demoSites.map((s) => s.siteCode).join(', '),
    summary: `Seeded ${demoSites.length} operating sites into Cloud Firestore`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, SITES_COLLECTION);
  }
}

export async function saveOrganizationSettingsWithAudit({
  actor,
  nextSettings,
  previousSettings,
  documentExists,
}: {
  actor: FirestoreUserProfile;
  nextSettings: OrganizationSettingsInput;
  previousSettings?: OrganizationSettingsRecord | null;
  documentExists: boolean;
}): Promise<void> {
  const orgName = nextSettings.organizationName.trim();
  if (orgName.length < 2 || orgName.length > 140) {
    throw new Error('Organization name is required (2–140 characters).');
  }
  const email = nextSettings.supportEmail.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Organization support email is invalid.');
  }
  if (
    nextSettings.googleMapsBufferKm !== null &&
    (!Number.isFinite(nextSettings.googleMapsBufferKm) ||
      nextSettings.googleMapsBufferKm < 0 ||
      nextSettings.googleMapsBufferKm > 100)
  ) {
    throw new Error('Google Maps buffer KM must be between 0 and 100.');
  }

  const db = requireFirestore();
  const orgRef = doc(db, ORGANIZATIONS_COLLECTION, DEFAULT_ORG_DOC_ID);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  const payload = {
    organizationName: orgName,
    legalName: sanitizeOptionalField(nextSettings.legalName, 160),
    supportEmail: sanitizeOptionalField(nextSettings.supportEmail, 254),
    supportPhone: sanitizeOptionalField(nextSettings.supportPhone, 32),
    address: sanitizeOptionalField(nextSettings.address, 300),
    gstin: sanitizeOptionalField(nextSettings.gstin.toUpperCase(), 32),
    currency: nextSettings.currency.trim() || 'INR',
    timezone: nextSettings.timezone.trim() || 'Asia/Kolkata',
    googleMapsBufferKm: nextSettings.googleMapsBufferKm,
    invoicePrefix: sanitizeOptionalField(nextSettings.invoicePrefix, 40),
    gstMode: sanitizeOptionalField(nextSettings.gstMode, 120),
    preventDuplicateRosters: nextSettings.preventDuplicateRosters,
    lockIssuedInvoices: nextSettings.lockIssuedInvoices,
    updatedByUid: actor.uid,
    createdAt: documentExists && previousSettings?.createdAt ? previousSettings.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (documentExists) {
    batch.update(orgRef, {
      organizationName: payload.organizationName,
      legalName: payload.legalName,
      supportEmail: payload.supportEmail,
      supportPhone: payload.supportPhone,
      address: payload.address,
      gstin: payload.gstin,
      currency: payload.currency,
      timezone: payload.timezone,
      googleMapsBufferKm: payload.googleMapsBufferKm,
      invoicePrefix: payload.invoicePrefix,
      gstMode: payload.gstMode,
      preventDuplicateRosters: payload.preventDuplicateRosters,
      lockIssuedInvoices: payload.lockIssuedInvoices,
      updatedByUid: payload.updatedByUid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(orgRef, payload);
  }

  const beforeSummary = previousSettings
    ? `org="${previousSettings.organizationName}"; buffer=${previousSettings.googleMapsBufferKm ?? 'none'}; prefix="${previousSettings.invoicePrefix || 'unset'}"`
    : 'Not configured';
  const afterSummary = `org="${payload.organizationName}"; buffer=${payload.googleMapsBufferKm ?? 'none'}; prefix="${payload.invoicePrefix || 'unset'}"; dupBlock=${String(payload.preventDuplicateRosters)}; lockInv=${String(payload.lockIssuedInvoices)}`;

  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Organization Settings',
    action: documentExists ? 'Updated Organization Settings' : 'Configured Organization Settings',
    recordRef: payload.organizationName,
    siteId: 'all',
    site: 'Organization Wide',
    beforeValue: beforeSummary.slice(0, 500),
    afterValue: afterSummary.slice(0, 500),
    summary: `Saved organization settings for ${payload.organizationName} (${payload.timezone}, ${payload.currency})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${ORGANIZATIONS_COLLECTION}/${DEFAULT_ORG_DOC_ID}`);
  }
}
