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

declare global {
  interface Window {
    __APP_ENV__?: Record<string, string | undefined>;
  }
}

function cleanEnvValue(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const cleaned = val.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return cleaned || undefined;
}

function readEnv(key: string): string | undefined {
  const buildVal = cleanEnvValue((import.meta.env as Record<string, string | undefined>)[key]);
  if (buildVal && !isPlaceholderOrEmpty(buildVal)) {
    return buildVal;
  }
  if (typeof window !== 'undefined') {
    const runtimeVal = cleanEnvValue(window.__APP_ENV__?.[key]);
    if (runtimeVal) {
      return runtimeVal;
    }
  }
  return buildVal;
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
    value: readEnv('VITE_FIREBASE_API_KEY'),
  },
  {
    envKey: 'VITE_FIREBASE_AUTH_DOMAIN',
    configKey: 'authDomain',
    value: readEnv('VITE_FIREBASE_AUTH_DOMAIN'),
  },
  {
    envKey: 'VITE_FIREBASE_PROJECT_ID',
    configKey: 'projectId',
    value: readEnv('VITE_FIREBASE_PROJECT_ID'),
  },
  {
    envKey: 'VITE_FIREBASE_STORAGE_BUCKET',
    configKey: 'storageBucket',
    value: readEnv('VITE_FIREBASE_STORAGE_BUCKET'),
  },
  {
    envKey: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
    configKey: 'messagingSenderId',
    value: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  },
  {
    envKey: 'VITE_FIREBASE_APP_ID',
    configKey: 'appId',
    value: readEnv('VITE_FIREBASE_APP_ID'),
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

const optionalDatabaseId = readEnv('VITE_FIREBASE_DATABASE_ID') || null;
const functionsRegion = readEnv('VITE_FIREBASE_FUNCTIONS_REGION') || 'asia-south1';

let firebaseAppInstance: FirebaseApp | null = null;
let initError: string | null = null;

if (isConfigured) {
  try {
    const measurementId = readEnv('VITE_FIREBASE_MEASUREMENT_ID');
    const firebaseConfig: FirebaseOptions = {
      apiKey: readEnv('VITE_FIREBASE_API_KEY')!,
      authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN')!,
      projectId: readEnv('VITE_FIREBASE_PROJECT_ID')!,
      storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET')!,
      messagingSenderId: readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID')!,
      appId: readEnv('VITE_FIREBASE_APP_ID')!,
      ...(measurementId ? { measurementId } : {}),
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
  projectId: isConfigured ? readEnv('VITE_FIREBASE_PROJECT_ID') ?? null : null,
  databaseId: optionalDatabaseId,
  functionsRegion,
};
