import { Unsubscribe } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch } from 'firebase/firestore';
import { resolveCanonicalSiteId, resolveSiteDisplayName } from '../security/permissions';
import { AuditLogRecord, FirestoreUserProfile, UserRole } from '../types/models';
import {
  OperationType,
  firestoreServiceStatus,
  getDocumentById,
  getFriendlyFirestoreError,
  handleFirestoreError,
  requireFirestore,
  subscribeDocument,
} from './firestore';

export const USERS_COLLECTION = 'users';
export const AUDIT_LOGS_COLLECTION = 'audit_logs';

const VALID_ROLES: UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
];

export function normalizeUserProfile(
  uid: string,
  raw: Record<string, unknown>
): FirestoreUserProfile {
  const rawRole = String(raw.role ?? '');
  const role: UserRole = VALID_ROLES.includes(rawRole as UserRole)
    ? (rawRole as UserRole)
    : 'Sub-Vendor';

  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : uid,
    fullName: typeof raw.fullName === 'string' ? raw.fullName : 'Authorized User',
    email: typeof raw.email === 'string' ? raw.email : '',
    role,
    siteIds: Array.isArray(raw.siteIds)
      ? raw.siteIds.filter((s): s is string => typeof s === 'string')
      : [],
    vendorId: typeof raw.vendorId === 'string' && raw.vendorId.trim() ? raw.vendorId.trim() : null,
    subVendorId:
      typeof raw.subVendorId === 'string' && raw.subVendorId.trim() ? raw.subVendorId.trim() : null,
    active: raw.active === true,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
  };
}

export async function fetchUserProfile(uid: string): Promise<FirestoreUserProfile | null> {
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    throw new Error(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
  }
  const docData = await getDocumentById<Record<string, unknown>>(USERS_COLLECTION, uid);
  if (!docData) return null;
  return normalizeUserProfile(uid, docData);
}

/**
 * Subscribes to the authenticated user's profile in Cloud Firestore (`users/{uid}`).
 * Ensures that deactivating a user (`active: false`) or revoking site/role access
 * takes effect immediately without requiring a manual page reload.
 */
export function subscribeUserProfile(
  uid: string,
  onProfile: (profile: FirestoreUserProfile | null) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }

  return subscribeDocument<Record<string, unknown>>(
    USERS_COLLECTION,
    uid,
    (record) => {
      if (!record) {
        onProfile(null);
        return;
      }
      onProfile(normalizeUserProfile(uid, record));
    },
    (err) => {
      onError(getFriendlyFirestoreError(err));
    }
  );
}

/**
 * Subscribes to all user profiles (`users` collection).
 * Allowed only for active Super Admins under Firestore Security Rules.
 */
export function subscribeAllUserProfiles(
  onUsers: (profiles: FirestoreUserProfile[]) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    const q = query(collection(db, USERS_COLLECTION), limit(200));
    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) =>
          normalizeUserProfile(d.id, d.data() as Record<string, unknown>)
        );
        onUsers(items);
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

export interface SaveUserProfileInput {
  actor: FirestoreUserProfile;
  target: {
    uid: string;
    fullName: string;
    email: string;
    role: UserRole;
    siteIds: string[];
    vendorId: string | null;
    subVendorId: string | null;
    active: boolean;
  };
  isEdit: boolean;
  previousProfile?: FirestoreUserProfile | null;
}

/**
 * Atomically creates/updates a user profile and records an immutable audit_logs entry
 * using a Firestore writeBatch. Strictly verified server-side by firestore.rules.
 */
export async function saveUserProfileWithAudit({
  actor,
  target,
  isEdit,
  previousProfile,
}: SaveUserProfileInput): Promise<void> {
  const db = requireFirestore();
  const normalizedSiteIds = Array.from(
    new Set(
      target.siteIds
        .map((id) => resolveCanonicalSiteId(id))
        .filter((id): id is string => Boolean(id))
    )
  );

  const userRef = doc(db, USERS_COLLECTION, target.uid.trim());
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  if (isEdit && previousProfile) {
    batch.update(userRef, {
      uid: previousProfile.uid,
      fullName: target.fullName.trim(),
      email: previousProfile.email,
      role: target.role,
      siteIds: normalizedSiteIds,
      vendorId: target.role === 'Vendor' ? target.vendorId : null,
      subVendorId: target.role === 'Sub-Vendor' ? target.subVendorId : null,
      active: target.active,
      createdAt: previousProfile.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid: target.uid.trim(),
      fullName: target.fullName.trim(),
      email: target.email.trim().toLowerCase(),
      role: target.role,
      siteIds: normalizedSiteIds,
      vendorId: target.role === 'Vendor' ? target.vendorId : null,
      subVendorId: target.role === 'Sub-Vendor' ? target.subVendorId : null,
      active: target.active,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const siteLabel =
    target.role === 'Super Admin'
      ? 'All Sites'
      : normalizedSiteIds.map((id) => resolveSiteDisplayName(id)).join(', ') || 'No Sites';

  const summary = isEdit && previousProfile
    ? `Updated ${target.email}: role ${previousProfile.role} -> ${target.role}; active=${String(target.active)}; sites=[${siteLabel}]`
    : `Provisioned ${target.email} (${target.uid}) as ${target.role}; sites=[${siteLabel}]`;

  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'User Management',
    action: isEdit ? 'Updated User Role & Access' : 'Provisioned User Profile',
    targetUid: target.uid.trim(),
    recordRef: target.email.trim().toLowerCase(),
    siteId: normalizedSiteIds[0] ?? 'all',
    site: siteLabel,
    summary,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${USERS_COLLECTION}/${target.uid}`);
  }
}

export async function toggleUserActiveWithAudit(
  actor: FirestoreUserProfile,
  target: FirestoreUserProfile,
  nextActive: boolean
): Promise<void> {
  const db = requireFirestore();
  const userRef = doc(db, USERS_COLLECTION, target.uid);
  const auditRef = doc(collection(db, AUDIT_LOGS_COLLECTION));
  const batch = writeBatch(db);

  batch.update(userRef, {
    active: nextActive,
    updatedAt: serverTimestamp(),
  });

  const siteLabel =
    target.role === 'Super Admin'
      ? 'All Sites'
      : target.siteIds.map((id) => resolveSiteDisplayName(id)).join(', ') || 'No Sites';

  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'User Management',
    action: nextActive ? 'Activated User Account' : 'Deactivated User Account',
    targetUid: target.uid,
    recordRef: target.email,
    siteId: target.siteIds[0] ?? 'all',
    site: siteLabel,
    summary: `${nextActive ? 'Activated' : 'Deactivated'} ${target.email} (${target.role})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${USERS_COLLECTION}/${target.uid}`);
  }
}

export function subscribeAuditLogs(
  onLogs: (logs: AuditLogRecord[]) => void,
  onError: (friendlyError: string) => void
): Unsubscribe {
  if (firestoreServiceStatus.state !== 'configured_initialized') {
    onError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
    return () => {};
  }

  try {
    const db = requireFirestore();
    const q = query(
      collection(db, AUDIT_LOGS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const logs: AuditLogRecord[] = snapshot.docs.map((d) => {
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
            module: typeof data.module === 'string' ? data.module : 'RBAC',
            action: typeof data.action === 'string' ? data.action : 'Updated',
            recordRef: typeof data.recordRef === 'string' ? data.recordRef : d.id,
            targetUid: typeof data.targetUid === 'string' ? data.targetUid : undefined,
            siteId: typeof data.siteId === 'string' ? data.siteId : undefined,
            site: typeof data.site === 'string' ? data.site : 'All Sites',
            summary: typeof data.summary === 'string' ? data.summary : '',
          };
        });
        onLogs(logs);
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
