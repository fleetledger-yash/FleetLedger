import {
  DocumentData,
  DocumentReference,
  FieldValue,
  Firestore,
  QueryConstraint,
  Timestamp,
  Unsubscribe,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { firebaseAuth } from './auth';
import { ServiceInitState, firebaseApp, firebaseConfigStatus } from './firebaseConfig';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface FirestoreServiceStatus {
  state: ServiceInitState;
  error: string | null;
  databaseId: string;
}

export interface SnapshotMetadataInfo {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export interface WithServerTimestamps {
  createdAt?: Timestamp | FieldValue | null;
  updatedAt?: Timestamp | FieldValue | null;
}

export interface WithUploadTimestamp {
  uploadedAt?: Timestamp | FieldValue | null;
}

let dbInstance: Firestore | null = null;
let dbError: string | null = null;

if (firebaseApp) {
  try {
    dbInstance = firebaseConfigStatus.databaseId
      ? getFirestore(firebaseApp, firebaseConfigStatus.databaseId)
      : getFirestore(firebaseApp);
  } catch (err) {
    dbError = err instanceof Error ? err.message : 'Failed to initialize Cloud Firestore.';
  }
}

export const firestoreDb: Firestore | null = dbInstance;

export const firestoreServiceStatus: FirestoreServiceStatus = {
  state: !firebaseConfigStatus.isConfigured
    ? 'not_configured'
    : dbError || !dbInstance
      ? 'initialization_error'
      : 'configured_initialized',
  error: firebaseConfigStatus.validationError ?? firebaseConfigStatus.initError ?? dbError,
  databaseId: firebaseConfigStatus.databaseId ?? '(default)',
};

export function requireFirestore(): Firestore {
  if (!dbInstance) {
    throw new Error(
      firestoreServiceStatus.error ??
        'Cloud Firestore is not initialized. Verify your .env Firebase configuration.'
    );
  }
  return dbInstance;
}

export function getServerTime(): FieldValue {
  return serverTimestamp();
}

export function getFriendlyFirestoreError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('not configured') || lower.includes('not initialized')) {
    return 'Firestore is not configured yet. Add your Firebase project keys to .env first.';
  }
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'Permission denied by Firestore Security Rules. Verify your active verified users/{uid} profile and ensure the latest firestore.rules are deployed to this Firebase project.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Firestore is currently unreachable or your browser is offline.';
  }
  if (lower.includes('failed-precondition') && lower.includes('index')) {
    return 'A Firestore composite index is required for this query.';
  }
  return raw;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = firebaseAuth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getDocRef(collectionPath: string, docId: string): DocumentReference<DocumentData> {
  return doc(requireFirestore(), collectionPath, docId);
}

/**
 * Create a new document with automatic server-generated createdAt & updatedAt timestamps.
 */
export async function createDocument<T extends DocumentData>(
  collectionPath: string,
  data: T
): Promise<string> {
  try {
    const db = requireFirestore();
    const payload = {
      ...data,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const ref = await addDoc(collection(db, collectionPath), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, collectionPath);
  }
}

/**
 * Create or overwrite a document with an explicit ID and server timestamps.
 */
export async function setDocument<T extends DocumentData>(
  collectionPath: string,
  docId: string,
  data: T,
  merge = true
): Promise<void> {
  const path = `${collectionPath}/${docId}`;
  try {
    const payload = {
      ...data,
      updatedAt: serverTimestamp(),
      ...(merge ? {} : { createdAt: serverTimestamp() }),
    };
    await setDoc(getDocRef(collectionPath, docId), payload, { merge });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Read a single document once by collection path and document ID.
 */
export async function getDocumentById<T = DocumentData>(
  collectionPath: string,
  docId: string
): Promise<(T & { id: string }) | null> {
  const path = `${collectionPath}/${docId}`;
  try {
    const snap = await getDoc(getDocRef(collectionPath, docId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as T) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Read a collection once with optional query constraints and safety limit.
 */
export async function fetchCollectionDocs<T = DocumentData>(
  collectionPath: string,
  constraints: QueryConstraint[] = [],
  maxResults = 100
): Promise<(T & { id: string })[]> {
  try {
    const db = requireFirestore();
    const q = query(collection(db, collectionPath), ...constraints, limit(maxResults));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath);
  }
}

/**
 * Update specific fields on an existing document and stamp updatedAt on the server.
 */
export async function patchDocument<T extends DocumentData = DocumentData>(
  collectionPath: string,
  docId: string,
  partialData: Partial<T> & DocumentData
): Promise<void> {
  const path = `${collectionPath}/${docId}`;
  try {
    await updateDoc(getDocRef(collectionPath, docId), {
      ...partialData,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Delete a document by ID.
 */
export async function removeDocument(collectionPath: string, docId: string): Promise<void> {
  const path = `${collectionPath}/${docId}`;
  try {
    await deleteDoc(getDocRef(collectionPath, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Real-time listener for a single document using onSnapshot (including metadata changes).
 * Always returns the unsubscribe function for cleanup on unmount.
 */
export function subscribeDocument<T = DocumentData>(
  collectionPath: string,
  docId: string,
  onData: (record: (T & { id: string }) | null, meta: SnapshotMetadataInfo) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ref = getDocRef(collectionPath, docId);
  return onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snapshot) => {
      const meta: SnapshotMetadataInfo = {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      };
      if (!snapshot.exists()) {
        onData(null, meta);
        return;
      }
      onData({ id: snapshot.id, ...(snapshot.data() as T) }, meta);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, `${collectionPath}/${docId}`);
      }
    }
  );
}

/**
 * Real-time listener for a collection query using onSnapshot (bounded by limit).
 * Always returns the unsubscribe function for cleanup on unmount.
 */
export function subscribeCollection<T = DocumentData>(
  collectionPath: string,
  constraints: QueryConstraint[],
  onData: (rows: (T & { id: string })[], meta: SnapshotMetadataInfo) => void,
  onError?: (err: Error) => void,
  maxResults = 100
): Unsubscribe {
  const db = requireFirestore();
  const q = query(collection(db, collectionPath), ...constraints, limit(maxResults));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const meta: SnapshotMetadataInfo = {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      };
      const items = snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
      onData(items, meta);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      }
    }
  );
}

export interface ConnectionTestResult {
  verified: boolean;
  message: string;
  checkedAt: string;
}

/**
 * Performs an explicit server check against Firestore (never reads from local cache).
 */
export async function verifyFirestoreConnection(): Promise<ConnectionTestResult> {
  const checkedAt = new Date().toISOString();
  if (!dbInstance) {
    return {
      verified: false,
      message:
        firestoreServiceStatus.error ??
        'Cloud Firestore is not configured. Add VITE_FIREBASE_* environment variables first.',
      checkedAt,
    };
  }

  try {
    await getDocFromServer(doc(dbInstance, 'system_connection_tests', '_ping'));
    return {
      verified: true,
      message: 'Live Firestore server connection verified.',
      checkedAt,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (
      msg.toLowerCase().includes('permission-denied') ||
      msg.toLowerCase().includes('insufficient permissions')
    ) {
      return {
        verified: true,
        message:
          'Reached Firestore server (security rules actively protecting unauthenticated reads).',
        checkedAt,
      };
    }
    return {
      verified: false,
      message: getFriendlyFirestoreError(error),
      checkedAt,
    };
  }
}
