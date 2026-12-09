import {
  Auth,
  GoogleAuthProvider,
  User,
  UserCredential,
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { ServiceInitState, firebaseApp, firebaseConfigStatus } from './firebaseConfig';

export interface AuthServiceStatus {
  state: ServiceInitState;
  error: string | null;
}

let authInstance: Auth | null = null;
let authError: string | null = null;

if (firebaseApp) {
  try {
    authInstance = getAuth(firebaseApp);
  } catch (err) {
    authError =
      err instanceof Error ? err.message : 'Failed to initialize Firebase Authentication.';
  }
}

export const firebaseAuth: Auth | null = authInstance;

export const authServiceStatus: AuthServiceStatus = {
  state: !firebaseConfigStatus.isConfigured
    ? 'not_configured'
    : authError || !authInstance
      ? 'initialization_error'
      : 'configured_initialized',
  error: firebaseConfigStatus.validationError ?? firebaseConfigStatus.initError ?? authError,
};

function requireAuth(): Auth {
  if (!authInstance) {
    throw new Error(
      authServiceStatus.error ??
        'Firebase Authentication is not initialized. Verify your .env configuration.'
    );
  }
  return authInstance;
}

export function getFriendlyAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  const msg = error instanceof Error ? error.message : String(error);

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact your Super Admin.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes before trying again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting authentication servers. Check your internet connection.';
    case 'auth/user-token-expired':
    case 'auth/requires-recent-login':
      return 'Your session has expired. Please sign in again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing login. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'Another Google sign-in window is already open. Please complete or close it and try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain': {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this app domain';
      return `Domain "${host}" is not authorized in Firebase Console → Authentication → Settings → Authorized domains. Add "${host}" there and try again.`;
    }
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Authentication Console. Enable Google or Email/Password under Authentication → Sign-in method.';
    case 'auth/internal-error':
      return 'Firebase Authentication encountered an internal error. Verify Google Sign-In is enabled and this domain is listed under Authorized domains in Firebase Console.';
    default:
      if (msg.toLowerCase().includes('not configured') || msg.toLowerCase().includes('not initialized')) {
        return 'Firebase Authentication is not configured. Add VITE_FIREBASE_* keys to .env.';
      }
      return code ? `${msg || 'Authentication failed.'} (${code})` : msg || 'Authentication failed. Please try again.';
  }
}

export function getCurrentAuthUser(): User | null {
  return authInstance?.currentUser ?? null;
}

export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  if (!authInstance) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(authInstance, callback);
}

export async function setAuthSessionPersistence(rememberSession: boolean): Promise<void> {
  if (!authInstance) return;
  await setPersistence(
    authInstance,
    rememberSession ? browserLocalPersistence : browserSessionPersistence
  );
}

/**
 * Signs in with email and password, configuring local vs session persistence
 * based on the user's "Remember session" choice.
 */
export async function signInWithEmail(
  email: string,
  password: string,
  rememberSession = true
): Promise<UserCredential> {
  const auth = requireAuth();
  await setPersistence(
    auth,
    rememberSession ? browserLocalPersistence : browserSessionPersistence
  );
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

/**
 * Signs in with a Google / Gmail account via Google's official sign-in popup.
 * Must invoke signInWithPopup synchronously within the user click call stack
 * (no preceding await) so browsers/iframes do not block the popup.
 */
export function signInWithGoogle(): Promise<UserCredential> {
  const auth = requireAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

/**
 * Requests a password reset email from Firebase Authentication.
 * Swallows auth/user-not-found so the caller never reveals whether
 * an email address exists in the system.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const auth = requireAuth();
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'auth/user-not-found') {
      return;
    }
    throw error;
  }
}

export async function signOutCurrentUser(): Promise<void> {
  const auth = requireAuth();
  await signOut(auth);
}
