import { FirebaseApp, FirebaseOptions, getApp, getApps, initializeApp } from 'firebase/app';

export type ServiceInitState =
  | 'configured_initialized'
  | 'not_configured'
  | 'initialization_error';

export interface FirebaseConfigValidation {
  isConfigured: boolean;
  missingEnvVars: string[];
  validationError: string | null;
  initError: string | null;
  state: ServiceInitState;
  projectId: string | null;
  databaseId: string | null;
  functionsRegion: string;
}

interface RequiredEnvMapping {
  envKey: string;
  configKey: keyof FirebaseOptions;
  value: string | undefined;
}

const REQUIRED_ENV_VARS: RequiredEnvMapping[] = [
  {
    envKey: 'VITE_FIREBASE_API_KEY',
    configKey: 'apiKey',
    value: import.meta.env.VITE_FIREBASE_API_KEY,
  },
  {
    envKey: 'VITE_FIREBASE_AUTH_DOMAIN',
    configKey: 'authDomain',
    value: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  },
  {
    envKey: 'VITE_FIREBASE_PROJECT_ID',
    configKey: 'projectId',
    value: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  },
  {
    envKey: 'VITE_FIREBASE_STORAGE_BUCKET',
    configKey: 'storageBucket',
    value: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  },
  {
    envKey: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
    configKey: 'messagingSenderId',
    value: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  },
  {
    envKey: 'VITE_FIREBASE_APP_ID',
    configKey: 'appId',
    value: import.meta.env.VITE_FIREBASE_APP_ID,
  },
];

function isPlaceholderOrEmpty(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  return (
    trimmed.startsWith('YOUR_') ||
    trimmed.startsWith('MY_') ||
    trimmed === 'undefined' ||
    trimmed === 'null'
  );
}

const missingEnvVars = REQUIRED_ENV_VARS.filter((item) => isPlaceholderOrEmpty(item.value)).map(
  (item) => item.envKey
);

const isConfigured = missingEnvVars.length === 0;
const validationError = isConfigured
  ? null
  : `Firebase is not configured. Missing required environment variables: ${missingEnvVars.join(', ')}.`;

const optionalDatabaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim() || null;
const functionsRegion = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION?.trim() || 'asia-south1';

let firebaseAppInstance: FirebaseApp | null = null;
let initError: string | null = null;

if (isConfigured) {
  try {
    const firebaseConfig: FirebaseOptions = {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY!.trim(),
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN!.trim(),
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID!.trim(),
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET!.trim(),
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID!.trim(),
      appId: import.meta.env.VITE_FIREBASE_APP_ID!.trim(),
      ...(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim()
        ? { measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID.trim() }
        : {}),
    };

    // Prevent duplicate Firebase app initialization across HMR / re-renders
    firebaseAppInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Failed to initialize Firebase App.';
  }
}

export const firebaseApp: FirebaseApp | null = firebaseAppInstance;

export const firebaseConfigStatus: FirebaseConfigValidation = {
  isConfigured,
  missingEnvVars,
  validationError,
  initError,
  state: !isConfigured
    ? 'not_configured'
    : initError || !firebaseAppInstance
      ? 'initialization_error'
      : 'configured_initialized',
  projectId: isConfigured ? import.meta.env.VITE_FIREBASE_PROJECT_ID!.trim() : null,
  databaseId: optionalDatabaseId,
  functionsRegion,
};
