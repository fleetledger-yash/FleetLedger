import { Unsubscribe, User } from 'firebase/auth';
import { FirestoreUserProfile, UserRole } from '../types/models';
import {
  firestoreServiceStatus,
  getDocumentById,
  getFriendlyFirestoreError,
  setDocument,
  subscribeDocument,
} from './firestore';

export const USERS_COLLECTION = 'users';
export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'uktradewithus@gmail.com';

const VALID_ROLES: UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
];

function normalizeUserProfile(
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
    vendorId: typeof raw.vendorId === 'string' ? raw.vendorId : null,
    subVendorId: typeof raw.subVendorId === 'string' ? raw.subVendorId : null,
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
 * Ensures that deactivating a user (`active: false`) or updating their role/sites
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
 * Automatically creates the initial Super Admin profile document when the verified
 * project owner email signs in for the first time and no users/{uid} doc exists yet.
 */
export async function ensureBootstrappedSuperAdminProfile(user: User): Promise<boolean> {
  if (
    !user.emailVerified ||
    user.email?.toLowerCase() !== BOOTSTRAPPED_SUPER_ADMIN_EMAIL
  ) {
    return false;
  }

  await setDocument(
    USERS_COLLECTION,
    user.uid,
    {
      uid: user.uid,
      fullName: user.displayName?.trim() || 'Super Admin',
      email: user.email,
      role: 'Super Admin',
      siteIds: [],
      active: true,
    },
    false
  );
  return true;
}
