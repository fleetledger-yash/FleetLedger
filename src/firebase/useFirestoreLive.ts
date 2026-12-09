import { useEffect, useState } from 'react';
import { DocumentData, QueryConstraint } from 'firebase/firestore';
import {
  SnapshotMetadataInfo,
  firestoreServiceStatus,
  getFriendlyFirestoreError,
  subscribeCollection,
  subscribeDocument,
} from './firestore';

export type SyncStatus = 'idle' | 'saving' | 'synced' | 'offline' | 'error';

export interface LiveDocResult<T> {
  data: (T & { id: string }) | null;
  loading: boolean;
  syncStatus: SyncStatus;
  error: string | null;
  metadata: SnapshotMetadataInfo;
}

export interface LiveCollectionResult<T> {
  items: (T & { id: string })[];
  loading: boolean;
  syncStatus: SyncStatus;
  error: string | null;
  metadata: SnapshotMetadataInfo;
}

function useBrowserOnline(): boolean {
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return online;
}

function deriveSyncStatus(
  isBrowserOnline: boolean,
  error: string | null,
  meta: SnapshotMetadataInfo,
  hasLoadedOnce: boolean
): SyncStatus {
  if (error) return 'error';
  if (!isBrowserOnline) return 'offline';
  if (meta.hasPendingWrites) return 'saving';
  if (meta.fromCache && !hasLoadedOnce) return 'offline';
  if (meta.fromCache) return 'offline';
  return hasLoadedOnce ? 'synced' : 'idle';
}

/**
 * Reusable real-time hook for subscribing to a single Firestore document.
 * Automatically unsubscribes on unmount or when docId/enabled changes,
 * preventing duplicate or leaked listeners.
 */
export function useFirestoreDocument<T = DocumentData>(
  collectionPath: string,
  docId: string | null,
  enabled = true
): LiveDocResult<T> {
  const isBrowserOnline = useBrowserOnline();
  const [data, setData] = useState<(T & { id: string }) | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [metadata, setMetadata] = useState<SnapshotMetadataInfo>({
    fromCache: false,
    hasPendingWrites: false,
  });

  useEffect(() => {
    if (!enabled || !docId) {
      setData(null);
      setLoading(false);
      setError(null);
      setHasLoadedOnce(false);
      return;
    }

    if (firestoreServiceStatus.state !== 'configured_initialized') {
      setLoading(false);
      setError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
      setHasLoadedOnce(false);
      return;
    }

    setLoading(true);
    setError(null);

    const unsubscribe = subscribeDocument<T>(
      collectionPath,
      docId,
      (record, meta) => {
        setData(record);
        setMetadata(meta);
        setLoading(false);
        setError(null);
        setHasLoadedOnce(true);
      },
      (err) => {
        setLoading(false);
        setError(getFriendlyFirestoreError(err));
      }
    );

    return () => {
      unsubscribe();
    };
  }, [collectionPath, docId, enabled]);

  return {
    data,
    loading,
    syncStatus: deriveSyncStatus(isBrowserOnline, error, metadata, hasLoadedOnce),
    error,
    metadata,
  };
}

/**
 * Reusable real-time hook for subscribing to a Firestore collection.
 * Enforces query limit and cleans up onSnapshot on unmount.
 */
export function useFirestoreCollection<T = DocumentData>(
  collectionPath: string,
  constraints: QueryConstraint[] = [],
  enabled = true,
  maxResults = 50,
  constraintsKey = ''
): LiveCollectionResult<T> {
  const isBrowserOnline = useBrowserOnline();
  const [items, setItems] = useState<(T & { id: string })[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [metadata, setMetadata] = useState<SnapshotMetadataInfo>({
    fromCache: false,
    hasPendingWrites: false,
  });

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setLoading(false);
      setError(null);
      setHasLoadedOnce(false);
      return;
    }

    if (firestoreServiceStatus.state !== 'configured_initialized') {
      setLoading(false);
      setError(firestoreServiceStatus.error ?? 'Cloud Firestore is not configured.');
      setHasLoadedOnce(false);
      return;
    }

    setLoading(true);
    setError(null);

    const unsubscribe = subscribeCollection<T>(
      collectionPath,
      constraints,
      (rows, meta) => {
        setItems(rows);
        setMetadata(meta);
        setLoading(false);
        setError(null);
        setHasLoadedOnce(true);
      },
      (err) => {
        setLoading(false);
        setError(getFriendlyFirestoreError(err));
      },
      maxResults
    );

    return () => {
      unsubscribe();
    };
    // constraintsKey prevents unnecessary re-subscriptions when constraints array reference changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionPath, enabled, maxResults, constraintsKey]);

  return {
    items,
    loading,
    syncStatus: deriveSyncStatus(isBrowserOnline, error, metadata, hasLoadedOnce),
    error,
    metadata,
  };
}
