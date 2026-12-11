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
import { DEMO_MASTER_TRIPS } from '../data/demoData';
import {
  SITE_CATALOG,
  normalizeUserRole,
  resolveCanonicalSiteId,
  resolveSiteDisplayName,
} from '../security/permissions';
import {
  AuditLogRecord,
  ClientInvoiceRecord,
  ClientRecord,
  FirestoreUserProfile,
  RecordStatus,
  UserRole,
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

export const CLIENTS_COLLECTION = 'clients';
export const CLIENT_CODES_COLLECTION = 'client_codes';

const VALID_ROLES: UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
];

export interface ClientFormDraft {
  clientId?: string;
  clientName: string;
  legalName: string;
  clientCode: string;
  contactPerson: string;
  mobileNumber: string;
  email: string;
  billingEmail: string;
  billingAddress: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber: string;
  paymentTerms: string;
  siteIds: string[];
  invoiceGroupingPreference: string;
  groupBySite: boolean;
  groupByBillingPeriod: boolean;
  billingContactName: string;
  taxGstConfig: string;
  invoiceNotes: string;
  active: boolean;
}

export interface ClientValidationResult {
  valid: boolean;
  error?: string;
  duplicateWarning?: string | null;
  normalizedCode?: string;
  normalizedSiteIds?: string[];
}

export interface ClientLinkedCounts {
  trips: number;
  invoices: number;
}

export const INVOICE_GROUPING_OPTIONS = [
  'Configurable — Pending Policy',
  'Group by Site',
  'Group by Billing Period',
  'Group by Site & Billing Period',
  'Consolidated Single Invoice',
] as const;

function sanitizeString(value: unknown, maxLen = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeOptional(value: unknown, maxLen = 300): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

export function generateClientId(clientCode: string): string {
  const cleanCode = clientCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `cli-${cleanCode || 'acct'}-${suffix}`;
}

export function normalizeClientRecord(
  id: string,
  raw: Record<string, unknown>,
  siteNamesById: Record<string, string> = {}
): ClientRecord {
  const canonicalId =
    typeof raw.clientId === 'string' && raw.clientId.trim() ? raw.clientId.trim() : id;
  const active = typeof raw.active === 'boolean' ? raw.active : raw.status !== 'Inactive';
  const status: RecordStatus = active ? 'Active' : 'Inactive';

  const rawSiteIds = Array.isArray(raw.siteIds)
    ? raw.siteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const rawOperatingSites = Array.isArray(raw.operatingSites)
    ? raw.operatingSites.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];

  const siteIds =
    rawSiteIds.length > 0
      ? Array.from(new Set(rawSiteIds))
      : Array.from(
          new Set(
            rawOperatingSites
              .map((s) => resolveCanonicalSiteId(s))
              .filter((s): s is string => Boolean(s))
          )
        );

  const operatingSites =
    rawOperatingSites.length > 0 && rawSiteIds.length === 0
      ? rawOperatingSites
      : siteIds.map((sid) => siteNamesById[sid] ?? resolveSiteDisplayName(sid));

  const mobileNumber = sanitizeString(raw.mobileNumber ?? raw.phone, 32);
  const gstNumber = sanitizeString(raw.gstNumber ?? raw.gstinPlaceholder, 32).toUpperCase();
  const paymentTerms = sanitizeString(raw.paymentTerms ?? raw.billingCycle, 120);
  const grouping =
    sanitizeString(raw.invoiceGroupingPreference, 120) || 'Configurable — Pending Policy';

  return {
    id: canonicalId,
    clientId: canonicalId,
    clientName: sanitizeString(raw.clientName, 140) || 'Unnamed Client',
    legalName: sanitizeString(raw.legalName, 160),
    clientCode: sanitizeString(raw.clientCode, 32).toUpperCase() || canonicalId.toUpperCase(),
    contactPerson: sanitizeString(raw.contactPerson, 120),
    phone: mobileNumber,
    mobileNumber,
    email: sanitizeString(raw.email, 254),
    billingEmail: sanitizeString(raw.billingEmail, 254),
    billingAddress: sanitizeString(raw.billingAddress, 300),
    city: sanitizeString(raw.city, 80),
    state: sanitizeString(raw.state, 80),
    country: sanitizeString(raw.country, 80) || 'India',
    pincode: sanitizeString(raw.pincode, 16),
    gstNumber,
    gstinPlaceholder: gstNumber,
    paymentTerms,
    billingCycle: paymentTerms || 'Configurable',
    siteId: sanitizeString(raw.siteId, 128) || siteIds[0] || undefined,
    siteIds,
    operatingSites,
    invoiceGroupingPreference: grouping,
    groupBySite: typeof raw.groupBySite === 'boolean' ? raw.groupBySite : grouping.includes('Site'),
    groupByBillingPeriod:
      typeof raw.groupByBillingPeriod === 'boolean'
        ? raw.groupByBillingPeriod
        : grouping.includes('Period'),
    billingContactName: sanitizeString(raw.billingContactName, 120),
    taxGstConfig: sanitizeString(raw.taxGstConfig, 160),
    invoiceNotes: sanitizeString(raw.invoiceNotes, 500),
    active,
    status,
    createdBy: sanitizeString(raw.createdBy, 128) || undefined,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export function validateClientFormInput(
  draft: ClientFormDraft,
  existingClients: ClientRecord[],
  isEdit: boolean,
  actorProfile?: FirestoreUserProfile | null
): ClientValidationResult {
  const clientName = draft.clientName.trim();
  const normalizedCode = draft.clientCode.trim().toUpperCase();
  const email = draft.email.trim();
  const billingEmail = draft.billingEmail.trim();
  const mobileNumber = draft.mobileNumber.trim();
  const pincode = draft.pincode.trim();
  const gstNumber = draft.gstNumber.trim().toUpperCase();

  if (clientName.length < 2 || clientName.length > 140) {
    return { valid: false, error: 'Client Name is mandatory (2–140 characters).' };
  }

  if (!/^[A-Z0-9_-]{2,32}$/.test(normalizedCode)) {
    return {
      valid: false,
      error:
        'Client Code is mandatory (2–32 uppercase letters, numbers, hyphens, or underscores).',
    };
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: 'Primary email address format is invalid.' };
  }

  if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) {
    return { valid: false, error: 'Billing email address format is invalid.' };
  }

  if (mobileNumber && !/^[+0-9()\s-]{6,24}$/.test(mobileNumber)) {
    return { valid: false, error: 'Mobile number must be 6–24 valid digits/phone characters.' };
  }

  if (pincode && !/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    return { valid: false, error: 'Pincode format is invalid.' };
  }

  if (gstNumber && !/^[A-Z0-9]{10,18}$/.test(gstNumber)) {
    return {
      valid: false,
      error: 'GST number (when provided) must be 10–18 alphanumeric characters without spaces.',
    };
  }

  const normalizedSiteIds = Array.from(
    new Set(
      (draft.siteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s) ?? s.trim())
        .filter((s) => Boolean(s))
    )
  );

  if (normalizedSiteIds.length === 0) {
    return { valid: false, error: 'Assign at least one operating site to the client.' };
  }

  const actorRole = normalizeUserRole(actorProfile?.role);
  if (actorProfile && actorRole !== 'Super Admin') {
    const actorPermitted = (actorProfile.siteIds ?? []).map(
      (id) => resolveCanonicalSiteId(id) ?? id
    );
    if (!normalizedSiteIds.some((sid) => actorPermitted.includes(sid))) {
      return {
        valid: false,
        error: 'Select at least one site within your authorized site scope.',
      };
    }
    if (!isEdit) {
      const disallowed = normalizedSiteIds.filter((sid) => !actorPermitted.includes(sid));
      if (disallowed.length > 0) {
        return {
          valid: false,
          error: `You can only register new clients onto your assigned sites (${disallowed.join(', ')} denied).`,
        };
      }
    }
  }

  const targetId = draft.clientId?.trim();
  const dupCode = existingClients.find(
    (c) =>
      c.clientCode.trim().toUpperCase() === normalizedCode &&
      (!isEdit || (c.id !== targetId && c.clientId !== targetId))
  );

  if (dupCode) {
    return {
      valid: false,
      error: `Duplicate Client Code "${normalizedCode}" is already registered to "${dupCode.clientName}".`,
    };
  }

  const potentialDup = existingClients.find((c) => {
    if (isEdit && (c.id === targetId || c.clientId === targetId)) return false;
    const sameName = c.clientName.trim().toLowerCase() === clientName.toLowerCase();
    const sameGst =
      Boolean(gstNumber) &&
      (c.gstNumber ?? c.gstinPlaceholder ?? '').trim().toUpperCase() === gstNumber;
    const sameEmail = Boolean(email) && c.email.trim().toLowerCase() === email.toLowerCase();
    return sameName || sameGst || sameEmail;
  });

  return {
    valid: true,
    normalizedCode,
    normalizedSiteIds,
    duplicateWarning: potentialDup
      ? `Possible duplicate client detected: "${potentialDup.clientName}" (${potentialDup.clientCode}). Verify before continuing.`
      : null,
  };
}

/**
 * Real-time Cloud Firestore listener for Clients scoped to the signed-in user's role & siteIds.
 * Vendors and Sub-Vendors are strictly excluded.
 */
export function subscribePermittedClients(
  profile: FirestoreUserProfile | null,
  siteNamesById: Record<string, string>,
  onClients: (clients: ClientRecord[], meta: SnapshotMetadataInfo) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  const normalizedRole = normalizeUserRole(profile?.role);
  if (
    !profile ||
    !profile.active ||
    !normalizedRole ||
    normalizedRole === 'Vendor' ||
    normalizedRole === 'Sub-Vendor'
  ) {
    onClients([], { fromCache: false, hasPendingWrites: false });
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
      const q = query(collection(db, CLIENTS_COLLECTION), limit(200));
      return onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snapshot) => {
          const items = snapshot.docs
            .map((d) =>
              normalizeClientRecord(d.id, d.data() as Record<string, unknown>, siteNamesById)
            )
            .sort((a, b) => a.clientName.localeCompare(b.clientName));
          onClients(items, {
            fromCache: snapshot.metadata.fromCache,
            hasPendingWrites: snapshot.metadata.hasPendingWrites,
          });
        },
        (err) => onError(getFriendlyFirestoreError(err))
      );
    }

    // Match exact siteIds stored on currentUser().siteIds in Firestore Security Rules
    const permittedSiteIds = Array.from(
      new Set(
        (profile.siteIds ?? [])
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => id.length > 0)
      )
    );

    if (permittedSiteIds.length === 0) {
      onClients([], { fromCache: false, hasPendingWrites: false });
      return () => {};
    }

    const q = query(
      collection(db, CLIENTS_COLLECTION),
      where('siteIds', 'array-contains-any', permittedSiteIds.slice(0, 30)),
      limit(150)
    );

    return onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        const items = snapshot.docs
          .map((d) =>
            normalizeClientRecord(d.id, d.data() as Record<string, unknown>, siteNamesById)
          )
          .sort((a, b) => a.clientName.localeCompare(b.clientName));
        onClients(items, {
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

export function subscribeClientAuditLogs(
  client: ClientRecord,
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
    const targetClientId = client.clientId ?? client.id;
    const targetCode = client.clientCode.trim().toUpperCase();

    let q;
    if (actor.role === 'Super Admin') {
      q = query(collection(db, AUDIT_LOGS_COLLECTION), orderBy('createdAt', 'desc'), limit(80));
    } else {
      const permittedSite =
        (client.siteIds ?? []).find((sid) => actor.siteIds.includes(sid)) ??
        actor.siteIds[0] ??
        'all';
      q = query(
        collection(db, AUDIT_LOGS_COLLECTION),
        where('siteId', '==', permittedSite),
        orderBy('createdAt', 'desc'),
        limit(50)
      );
    }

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
              module: typeof data.module === 'string' ? data.module : 'Client Management',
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
              log.module === 'Client Management' &&
              (log.targetUid === targetClientId ||
                log.recordRef.toUpperCase().includes(targetCode) ||
                log.recordRef.toLowerCase().includes(client.clientName.toLowerCase()))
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

export interface SaveClientParams {
  actor: FirestoreUserProfile;
  draft: ClientFormDraft;
  isEdit: boolean;
  previousClient?: ClientRecord | null;
  siteNamesById: Record<string, string>;
}

export async function saveClientWithAudit({
  actor,
  draft,
  isEdit,
  previousClient,
  siteNamesById,
}: SaveClientParams): Promise<ClientRecord> {
  const db = requireFirestore();
  const normalizedCode = draft.clientCode.trim().toUpperCase();
  const normalizedSiteIds = Array.from(
    new Set(
      (draft.siteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s) ?? s.trim())
        .filter((s) => Boolean(s))
    )
  );
  const targetClientId =
    isEdit && previousClient
      ? previousClient.clientId ?? previousClient.id
      : draft.clientId?.trim() || generateClientId(normalizedCode);

  const oldCode = previousClient?.clientCode.trim().toUpperCase();
  const clientRef = doc(db, CLIENTS_COLLECTION, targetClientId);
  const newCodeRef = doc(db, CLIENT_CODES_COLLECTION, normalizedCode);
  const oldCodeRef =
    oldCode && oldCode !== normalizedCode ? doc(db, CLIENT_CODES_COLLECTION, oldCode) : null;
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  const payload = {
    clientId: targetClientId,
    clientName: draft.clientName.trim(),
    legalName: sanitizeOptional(draft.legalName, 160),
    clientCode: normalizedCode,
    contactPerson: sanitizeOptional(draft.contactPerson, 120),
    mobileNumber: sanitizeOptional(draft.mobileNumber, 32),
    email: sanitizeOptional(draft.email, 254),
    billingEmail: sanitizeOptional(draft.billingEmail, 254),
    billingAddress: sanitizeOptional(draft.billingAddress, 300),
    city: sanitizeOptional(draft.city, 80),
    state: sanitizeOptional(draft.state, 80),
    country: draft.country.trim() || 'India',
    pincode: sanitizeOptional(draft.pincode, 16),
    gstNumber: sanitizeOptional(draft.gstNumber.toUpperCase(), 32),
    paymentTerms: sanitizeOptional(draft.paymentTerms, 120),
    siteId: normalizedSiteIds[0],
    siteIds: normalizedSiteIds,
    invoiceGroupingPreference:
      draft.invoiceGroupingPreference.trim() || 'Configurable — Pending Policy',
    groupBySite: draft.groupBySite,
    groupByBillingPeriod: draft.groupByBillingPeriod,
    billingContactName: sanitizeOptional(draft.billingContactName, 120),
    taxGstConfig: sanitizeOptional(draft.taxGstConfig, 160),
    invoiceNotes: sanitizeOptional(draft.invoiceNotes, 500),
    active: draft.active,
    createdBy: previousClient?.createdBy || actor.uid,
    createdAt:
      isEdit && previousClient?.createdAt ? previousClient.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(newCodeRef);
      if (codeSnap.exists() && codeSnap.data()?.clientId !== targetClientId) {
        throw new Error(
          `DUPLICATE_CLIENT_CODE: Client Code "${normalizedCode}" is already assigned to another client.`
        );
      }

      if (isEdit && previousClient) {
        const existingSnap = await tx.get(clientRef);
        if (!existingSnap.exists()) {
          throw new Error(`Client "${targetClientId}" does not exist in Firestore yet.`);
        }
        tx.update(clientRef, {
          clientName: payload.clientName,
          legalName: payload.legalName,
          clientCode: payload.clientCode,
          contactPerson: payload.contactPerson,
          mobileNumber: payload.mobileNumber,
          email: payload.email,
          billingEmail: payload.billingEmail,
          billingAddress: payload.billingAddress,
          city: payload.city,
          state: payload.state,
          country: payload.country,
          pincode: payload.pincode,
          gstNumber: payload.gstNumber,
          paymentTerms: payload.paymentTerms,
          siteId: payload.siteId,
          siteIds: payload.siteIds,
          invoiceGroupingPreference: payload.invoiceGroupingPreference,
          groupBySite: payload.groupBySite,
          groupByBillingPeriod: payload.groupByBillingPeriod,
          billingContactName: payload.billingContactName,
          taxGstConfig: payload.taxGstConfig,
          invoiceNotes: payload.invoiceNotes,
          active: payload.active,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(clientRef, payload);
      }

      tx.set(newCodeRef, {
        clientId: targetClientId,
        clientCode: normalizedCode,
        updatedAt: serverTimestamp(),
      });

      if (oldCodeRef) {
        tx.delete(oldCodeRef);
      }

      const siteNamesLabel =
        normalizedSiteIds.map((sid) => siteNamesById[sid] ?? sid).join(', ') || 'Unassigned';
      const beforeValue =
        isEdit && previousClient
          ? `name="${previousClient.clientName}"; code=${previousClient.clientCode}; sites=[${(
              previousClient.siteIds ?? []
            ).join(',')}]; active=${String(
              previousClient.active ?? previousClient.status === 'Active'
            )}`
          : '';
      const afterValue = `name="${payload.clientName}"; code=${normalizedCode}; sites=[${normalizedSiteIds.join(
        ','
      )}]; grouping="${payload.invoiceGroupingPreference}"; active=${String(payload.active)}`;

      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Client Management',
        action: isEdit ? 'Updated Client Profile' : 'Created Client',
        targetUid: targetClientId,
        recordRef: `${payload.clientName} (${normalizedCode})`,
        siteId: normalizedSiteIds[0],
        site: siteNamesLabel.slice(0, 180),
        beforeValue: beforeValue ? beforeValue.slice(0, 500) : null,
        afterValue: afterValue.slice(0, 500),
        summary: isEdit
          ? `Updated client ${payload.clientName} (${normalizedCode}) across ${normalizedSiteIds.length} site(s)`
          : `Registered client ${payload.clientName} (${normalizedCode}) linked to ${siteNamesLabel}`,
        createdAt: serverTimestamp(),
      });
    });

    return normalizeClientRecord(
      targetClientId,
      {
        ...payload,
        createdAt: previousClient?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      siteNamesById
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_CLIENT_CODE:')) {
      throw new Error(error.message.replace('DUPLICATE_CLIENT_CODE:', '').trim());
    }
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `${CLIENTS_COLLECTION}/${targetClientId}`
    );
  }
}

export async function toggleClientActiveWithAudit(
  actor: FirestoreUserProfile,
  client: ClientRecord,
  nextActive: boolean,
  siteNamesById: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const clientId = client.clientId ?? client.id;
  const clientRef = doc(db, CLIENTS_COLLECTION, clientId);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  batch.update(clientRef, {
    active: nextActive,
    updatedAt: serverTimestamp(),
  });

  const prevActive = client.active ?? client.status === 'Active';
  const siteId = client.siteId ?? client.siteIds?.[0] ?? 'all';
  const siteLabel =
    (client.siteIds ?? []).map((id) => siteNamesById[id] ?? id).join(', ') ||
    client.operatingSites.join(', ') ||
    'All Sites';

  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Client Management',
    action: nextActive ? 'Activated Client' : 'Deactivated Client',
    targetUid: clientId,
    recordRef: `${client.clientName} (${client.clientCode})`,
    siteId,
    site: siteLabel.slice(0, 180),
    beforeValue: `active=${String(prevActive)}`,
    afterValue: `active=${String(nextActive)}`,
    summary: `${nextActive ? 'Activated' : 'Deactivated'} client ${client.clientName} (${client.clientCode})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CLIENTS_COLLECTION}/${clientId}`);
  }
}

export async function checkClientLinkedRecords(
  client: ClientRecord,
  invoices: ClientInvoiceRecord[] = []
): Promise<ClientLinkedCounts> {
  const clientNameLower = client.clientName.trim().toLowerCase();
  const localTrips = DEMO_MASTER_TRIPS.filter(
    (t) => t.client.trim().toLowerCase() === clientNameLower
  ).length;
  const localInvoices = invoices.filter(
    (inv) => inv.clientName.trim().toLowerCase() === clientNameLower
  ).length;

  let fsInvoices = 0;
  if (firestoreServiceStatus.state === 'configured_initialized') {
    try {
      const db = requireFirestore();
      const invQ = query(
        collection(db, 'client_invoices'),
        where('clientName', '==', client.clientName.trim()),
        limit(20)
      );
      const invSnap = await getDocs(invQ);
      fsInvoices = invSnap.size;
    } catch {
      fsInvoices = 0;
    }
  }

  return {
    trips: localTrips,
    invoices: Math.max(localInvoices, fsInvoices),
  };
}

export function getLinkedClientSummary(counts: ClientLinkedCounts): string[] {
  const parts: string[] = [];
  if (counts.trips > 0) parts.push(`${counts.trips} trip(s)`);
  if (counts.invoices > 0) parts.push(`${counts.invoices} invoice(s)`);
  return parts;
}

export async function safeDeleteClientWithAudit(
  actor: FirestoreUserProfile,
  client: ClientRecord,
  counts: ClientLinkedCounts
): Promise<void> {
  const blockers = getLinkedClientSummary(counts);
  if (blockers.length > 0) {
    throw new Error(
      `Cannot delete "${client.clientName}" because it has historical records (${blockers.join(
        ', '
      )}). Deactivate the client instead.`
    );
  }

  const db = requireFirestore();
  const clientId = client.clientId ?? client.id;
  const clientRef = doc(db, CLIENTS_COLLECTION, clientId);
  const codeRef = doc(db, CLIENT_CODES_COLLECTION, client.clientCode.trim().toUpperCase());
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));

  try {
    await runTransaction(db, async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (codeSnap.exists() && codeSnap.data()?.clientId === clientId) {
        tx.delete(codeRef);
      }
      tx.delete(clientRef);
      tx.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Client Management',
        action: 'Deleted Unlinked Client',
        targetUid: clientId,
        recordRef: `${client.clientName} (${client.clientCode})`,
        siteId: client.siteId ?? client.siteIds?.[0] ?? 'all',
        site: client.operatingSites.join(', ') || 'All Sites',
        beforeValue: `name="${client.clientName}"; code=${client.clientCode}`,
        afterValue: 'Deleted (zero historical trips/invoices)',
        summary: `Deleted unlinked client ${client.clientName} (${client.clientCode})`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${CLIENTS_COLLECTION}/${clientId}`);
  }
}

export async function seedDefaultClientsToFirestore(
  actor: FirestoreUserProfile,
  demoClients: ClientRecord[],
  siteIdLookupByName: Record<string, string>
): Promise<void> {
  const db = requireFirestore();
  const batch = writeBatch(db);

  for (const c of demoClients) {
    const clientId = c.clientId ?? c.id;
    const code = c.clientCode.trim().toUpperCase();
    const mappedSiteIds = Array.from(
      new Set(
        c.operatingSites
          .map((name) => siteIdLookupByName[name] ?? resolveCanonicalSiteId(name))
          .filter((id): id is string => Boolean(id))
      )
    );
    const effectiveSiteIds = mappedSiteIds.length > 0 ? mappedSiteIds : ['site-1'];

    batch.set(doc(db, CLIENTS_COLLECTION, clientId), {
      clientId,
      clientName: c.clientName,
      legalName: null,
      clientCode: code,
      contactPerson: c.contactPerson || null,
      mobileNumber: c.phone || null,
      email: c.email || null,
      billingEmail: c.email || null,
      billingAddress: null,
      city: null,
      state: null,
      country: 'India',
      pincode: null,
      gstNumber: null,
      paymentTerms: c.billingCycle || null,
      siteId: effectiveSiteIds[0],
      siteIds: effectiveSiteIds,
      invoiceGroupingPreference: 'Configurable — Pending Policy',
      groupBySite: false,
      groupByBillingPeriod: false,
      billingContactName: c.contactPerson || null,
      taxGstConfig: null,
      invoiceNotes: null,
      active: c.status === 'Active',
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, CLIENT_CODES_COLLECTION, code), {
      clientId,
      clientCode: code,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(collection(db, AUDIT_LOGS_COLLECTION)), {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Client Management',
    action: 'Initialized Client Master Records',
    recordRef: `${demoClients.length} client records`,
    siteId: 'all',
    site: 'All Sites',
    beforeValue: 'Empty Firestore clients collection',
    afterValue: demoClients.map((c) => c.clientCode).join(', '),
    summary: `Initialized ${demoClients.length} default client master records in Firestore`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, CLIENTS_COLLECTION);
  }
}

export function getSeedSiteCatalogFallback(): { id: string; siteName: string; siteCode: string }[] {
  return [...SITE_CATALOG];
}
