import { useMemo, useState } from 'react';
import { Timestamp, orderBy } from 'firebase/firestore';
import { Plus, RefreshCw, Search, Trash2, UploadCloud } from 'lucide-react';
import {
  SyncStatus,
  createDocument,
  firebaseConfigStatus,
  getDocumentById,
  getFriendlyFirestoreError,
  patchDocument,
  removeDocument,
  useFirestoreCollection,
  useFirestoreDocument,
} from '../../firebase';
import { ToastMessage } from '../../types/models';
import { formatFirestoreTimestampIST } from '../../utils/formatters';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SyncStatusBadge } from './SyncStatusBadge';

const TEST_COLLECTION = 'system_connection_tests';

interface SystemConnectionTestDoc {
  title: string;
  message: string;
  counter: number;
  sourceLabel: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface FirestoreLiveTestPanelProps {
  onToast?: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function FirestoreLiveTestPanel({ onToast }: FirestoreLiveTestPanelProps) {
  const [listenerEnabled, setListenerEnabled] = useState(true);
  const [activeDocId, setActiveDocId] = useState<string>('live-sync-demo-doc');
  const [docIdInput, setDocIdInput] = useState<string>('live-sync-demo-doc');

  const [titleInput, setTitleInput] = useState('Cross-Browser Sync Check');
  const [messageInput, setMessageInput] = useState('Initial connection test payload');
  const [sourceLabel, setSourceLabel] = useState('Browser 1');

  const [writeState, setWriteState] = useState<SyncStatus>('idle');
  const [writeError, setWriteError] = useState<string | null>(null);
  const [manualReadSnapshot, setManualReadSnapshot] = useState<
    (SystemConnectionTestDoc & { id: string }) | null
  >(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  // Real-time listener for the single active test document
  const liveDoc = useFirestoreDocument<SystemConnectionTestDoc>(
    TEST_COLLECTION,
    activeDocId.trim() || null,
    listenerEnabled
  );

  // Real-time listener for the test collection (bounded to latest 15 test docs)
  const collectionConstraints = useMemo(() => [orderBy('updatedAt', 'desc')], []);
  const liveCollection = useFirestoreCollection<SystemConnectionTestDoc>(
    TEST_COLLECTION,
    collectionConstraints,
    listenerEnabled,
    15,
    'updatedAt_desc'
  );

  // Effective sync status prioritizes explicit in-flight write state, then live listener state
  const effectiveSyncStatus: SyncStatus =
    writeState === 'saving'
      ? 'saving'
      : writeState === 'error'
        ? 'error'
        : liveDoc.error || liveCollection.error
          ? 'error'
          : liveDoc.syncStatus !== 'idle'
            ? liveDoc.syncStatus
            : liveCollection.syncStatus;

  const combinedError = writeError ?? liveDoc.error ?? liveCollection.error;

  const handleCreateTestDoc = async () => {
    setWriteState('saving');
    setWriteError(null);
    try {
      const createdId = await createDocument<SystemConnectionTestDoc>(TEST_COLLECTION, {
        title: titleInput.trim() || 'Cross-Browser Sync Check',
        message: messageInput.trim() || 'Test document created',
        counter: 1,
        sourceLabel: sourceLabel.trim() || 'Browser 1',
      });
      setActiveDocId(createdId);
      setDocIdInput(createdId);
      setWriteState('synced');
      onToast?.({
        type: 'success',
        title: 'Test document created in Firestore',
        message: `Document ID: ${createdId}`,
      });
    } catch (err) {
      const friendly = getFriendlyFirestoreError(err);
      setWriteState('error');
      setWriteError(friendly);
      onToast?.({ type: 'error', title: 'Create failed', message: friendly });
    }
  };

  const handleManualRead = async () => {
    const targetId = docIdInput.trim();
    if (!targetId) return;
    setWriteError(null);
    try {
      const docData = await getDocumentById<SystemConnectionTestDoc>(TEST_COLLECTION, targetId);
      setManualReadSnapshot(docData);
      setActiveDocId(targetId);
      onToast?.({
        type: docData ? 'success' : 'info',
        title: docData ? 'Document read from Firestore' : 'Document does not exist yet',
        message: docData ? `Loaded ${docData.id}` : `No record at ${TEST_COLLECTION}/${targetId}`,
      });
    } catch (err) {
      const friendly = getFriendlyFirestoreError(err);
      setWriteState('error');
      setWriteError(friendly);
      onToast?.({ type: 'error', title: 'Read failed', message: friendly });
    }
  };

  const handleUpdateTestDoc = async () => {
    const targetId = activeDocId.trim();
    if (!targetId) return;
    setWriteState('saving');
    setWriteError(null);
    try {
      const nextCounter = (liveDoc.data?.counter ?? 0) + 1;
      await patchDocument<SystemConnectionTestDoc>(TEST_COLLECTION, targetId, {
        title: titleInput.trim() || 'Cross-Browser Sync Check',
        message: messageInput.trim() || `Updated at counter #${nextCounter}`,
        counter: nextCounter,
        sourceLabel: sourceLabel.trim() || 'Browser 1',
      });
      setWriteState('synced');
      onToast?.({
        type: 'success',
        title: 'Test document updated',
        message: `Counter incremented to ${nextCounter} with serverTimestamp().`,
      });
    } catch (err) {
      const friendly = getFriendlyFirestoreError(err);
      setWriteState('error');
      setWriteError(friendly);
      onToast?.({ type: 'error', title: 'Update failed', message: friendly });
    }
  };

  const handleDeleteTestDoc = async () => {
    const targetId = activeDocId.trim();
    if (!targetId) return;
    setWriteState('saving');
    setWriteError(null);
    try {
      await removeDocument(TEST_COLLECTION, targetId);
      setManualReadSnapshot(null);
      setWriteState('synced');
      onToast?.({ type: 'info', title: 'Test document deleted', message: `Removed ${targetId}` });
    } catch (err) {
      const friendly = getFriendlyFirestoreError(err);
      setWriteState('error');
      setWriteError(friendly);
      onToast?.({ type: 'error', title: 'Delete failed', message: friendly });
    } finally {
      setDeleteConfirmOpen(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Firestore Real-Time Sync Verification ({TEST_COLLECTION})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Isolated test collection for verifying create, read, update, server timestamps, and
            live onSnapshot updates across browsers.
          </p>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <SyncStatusBadge status={effectiveSyncStatus} errorMessage={combinedError} />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={listenerEnabled}
              onChange={(e) => setListenerEnabled(e.target.checked)}
              className="rounded border-slate-300 text-teal-600"
            />
            <span>Live Listener Active</span>
          </label>
        </div>
      </div>

      {/* Understandable Error Message when Firestore is unconfigured or unavailable */}
      {(!firebaseConfigStatus.isConfigured || combinedError) && (
        <div className="mt-4 p-3.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
          <p className="font-semibold">Firestore Unavailable or Access Error</p>
          <p className="mt-1">
            {combinedError ??
              'Firebase environment variables are not configured yet. Add VITE_FIREBASE_* keys in .env to run live Firestore reads and writes.'}
          </p>
        </div>
      )}

      {/* Controls Form */}
      <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Active Test Document ID
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={docIdInput}
              onChange={(e) => setDocIdInput(e.target.value)}
              placeholder="Document ID"
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
            <button
              type="button"
              onClick={handleManualRead}
              disabled={!firebaseConfigStatus.isConfigured}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Read</span>
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Test Title</label>
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Browser Label</label>
          <input
            type="text"
            value={sourceLabel}
            onChange={(e) => setSourceLabel(e.target.value)}
            placeholder="e.g. Browser 1"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
      </div>

      <div className="mt-4">
        <label className="block text-xs font-medium text-slate-700 mb-1">Test Message</label>
        <input
          type="text"
          value={messageInput}
          onChange={(e) => setMessageInput(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
        />
      </div>

      {/* Action Buttons */}
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={handleCreateTestDoc}
          disabled={!firebaseConfigStatus.isConfigured || writeState === 'saving'}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 disabled:text-slate-500 rounded-md transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Create Test Document</span>
        </button>

        <button
          type="button"
          onClick={handleUpdateTestDoc}
          disabled={!firebaseConfigStatus.isConfigured || !liveDoc.data || writeState === 'saving'}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors"
        >
          <UploadCloud className="w-3.5 h-3.5" />
          <span>Update Active Document (+1)</span>
        </button>

        <button
          type="button"
          onClick={() => setDeleteConfirmOpen(true)}
          disabled={!firebaseConfigStatus.isConfigured || !liveDoc.data || writeState === 'saving'}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-md transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete Test Document</span>
        </button>
      </div>

      {/* Current Live Document & Collection Stream */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="border border-slate-200 rounded-md p-4 bg-slate-50/70">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Live Document Snapshot ({activeDocId || 'None'})
            </h3>
            {liveDoc.loading && <RefreshCw className="w-3.5 h-3.5 text-slate-400 animate-spin" />}
          </div>

          {liveDoc.data ? (
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Document ID</dt>
                <dd className="font-mono text-slate-900">{liveDoc.data.id}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Title</dt>
                <dd className="font-medium text-slate-900">{liveDoc.data.title}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Message</dt>
                <dd className="text-slate-800 text-right">{liveDoc.data.message}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Sync Counter</dt>
                <dd className="font-mono font-semibold tabular-nums text-slate-900">
                  {liveDoc.data.counter}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Source Label</dt>
                <dd className="text-slate-800">{liveDoc.data.sourceLabel}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">createdAt (Server IST)</dt>
                <dd className="tabular-nums text-slate-700">
                  {formatFirestoreTimestampIST(liveDoc.data.createdAt)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">updatedAt (Server IST)</dt>
                <dd className="tabular-nums text-slate-700">
                  {formatFirestoreTimestampIST(liveDoc.data.updatedAt)}
                </dd>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between gap-2 text-[11px] text-slate-500">
                <span>From Cache: {liveDoc.metadata.fromCache ? 'Yes' : 'No'}</span>
                <span>Pending Writes: {liveDoc.metadata.hasPendingWrites ? 'Yes' : 'No'}</span>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-slate-500 py-4">
              {manualReadSnapshot
                ? `Last manual read: ${manualReadSnapshot.id}`
                : 'No active document found at this ID. Click "Create Test Document" or click any item from the live collection list.'}
            </p>
          )}
        </div>

        <div className="border border-slate-200 rounded-md p-4 bg-slate-50/70">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Live Collection Stream ({liveCollection.items.length})
            </h3>
            <SyncStatusBadge status={liveCollection.syncStatus} errorMessage={liveCollection.error} />
          </div>

          {liveCollection.items.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No documents in <code className="font-mono">{TEST_COLLECTION}</code> yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded">
              {liveCollection.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveDocId(item.id);
                    setDocIdInput(item.id);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors ${
                    item.id === activeDocId ? 'bg-teal-50/70' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{item.title}</p>
                    <p className="font-mono text-[11px] text-slate-500 truncate">
                      {item.id} · #{item.counter} · {item.sourceLabel}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                    {formatFirestoreTimestampIST(item.updatedAt)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Delete Firestore Test Document?"
        description={`Delete test document "${activeDocId}" from ${TEST_COLLECTION}?`}
        confirmLabel="Delete Test Document"
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteTestDoc}
      />
    </section>
  );
}
