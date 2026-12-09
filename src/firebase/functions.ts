import { Functions, getFunctions, httpsCallable } from 'firebase/functions';
import { ServiceInitState, firebaseApp, firebaseConfigStatus } from './firebaseConfig';

export interface FunctionsServiceStatus {
  state: ServiceInitState;
  error: string | null;
  region: string;
}

let functionsInstance: Functions | null = null;
let functionsError: string | null = null;

if (firebaseApp) {
  try {
    functionsInstance = getFunctions(firebaseApp, firebaseConfigStatus.functionsRegion);
  } catch (err) {
    functionsError =
      err instanceof Error ? err.message : 'Failed to initialize Firebase Cloud Functions.';
  }
}

export const firebaseFunctions: Functions | null = functionsInstance;

export const functionsServiceStatus: FunctionsServiceStatus = {
  state: !firebaseConfigStatus.isConfigured
    ? 'not_configured'
    : functionsError || !functionsInstance
      ? 'initialization_error'
      : 'configured_initialized',
  error:
    firebaseConfigStatus.validationError ?? firebaseConfigStatus.initError ?? functionsError,
  region: firebaseConfigStatus.functionsRegion,
};

function requireFunctions(): Functions {
  if (!functionsInstance) {
    throw new Error(
      functionsServiceStatus.error ??
        'Firebase Cloud Functions is not initialized. Check your .env configuration.'
    );
  }
  return functionsInstance;
}

/**
 * Reusable callable Cloud Function bridge.
 * Keeps future billing calculations, invoice locking, and Google Maps
 * route lookups securely on the server.
 */
export async function invokeCloudFunction<TRequest, TResponse>(
  functionName: string,
  payload: TRequest
): Promise<TResponse> {
  const functions = requireFunctions();
  const callable = httpsCallable<TRequest, TResponse>(functions, functionName);
  const result = await callable(payload);
  return result.data;
}

export const CLOUD_FUNCTION_NAMES = {
  calculateRouteDistance: 'calculateRouteDistance',
  processDailyRoster: 'processDailyRoster',
  generateClientInvoice: 'generateClientInvoice',
  finalizeMonthlySettlement: 'finalizeMonthlySettlement',
} as const;
