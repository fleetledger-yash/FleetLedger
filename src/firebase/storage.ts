import {
  FirebaseStorage,
  StorageReference,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { ServiceInitState, firebaseApp, firebaseConfigStatus } from './firebaseConfig';

export interface StorageServiceStatus {
  state: ServiceInitState;
  error: string | null;
}

let storageInstance: FirebaseStorage | null = null;
let storageError: string | null = null;

if (firebaseApp) {
  try {
    storageInstance = getStorage(firebaseApp);
  } catch (err) {
    storageError = err instanceof Error ? err.message : 'Failed to initialize Firebase Storage.';
  }
}

export const firebaseStorage: FirebaseStorage | null = storageInstance;

export const storageServiceStatus: StorageServiceStatus = {
  state: !firebaseConfigStatus.isConfigured
    ? 'not_configured'
    : storageError || !storageInstance
      ? 'initialization_error'
      : 'configured_initialized',
  error: firebaseConfigStatus.validationError ?? firebaseConfigStatus.initError ?? storageError,
};

function requireStorage(): FirebaseStorage {
  if (!storageInstance) {
    throw new Error(
      storageServiceStatus.error ??
        'Firebase Storage is not initialized. Check your .env configuration.'
    );
  }
  return storageInstance;
}

export function buildRosterStoragePath(
  siteCode: string,
  rosterDate: string,
  fileName: string,
  isFinalSheet = false
): string {
  const folder = isFinalSheet ? 'rosters/final' : 'rosters/daily';
  const sanitizedFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${folder}/${siteCode}/${rosterDate}/${Date.now()}_${sanitizedFileName}`;
}

export function getStorageRef(storagePath: string): StorageReference {
  return ref(requireStorage(), storagePath);
}

export interface FileUploadResult {
  storagePath: string;
  downloadUrl: string;
  sizeBytes: number;
  contentType: string;
}

export function uploadFileToStorage(
  storagePath: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<FileUploadResult> {
  const fileRef = getStorageRef(storagePath);
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, file);
    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => reject(error),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({
            storagePath,
            downloadUrl,
            sizeBytes: file.size,
            contentType: file.type || 'application/octet-stream',
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function getFileDownloadUrl(storagePath: string): Promise<string> {
  return getDownloadURL(getStorageRef(storagePath));
}
