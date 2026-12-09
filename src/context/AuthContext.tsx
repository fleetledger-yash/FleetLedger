import { ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  authServiceStatus,
  ensureBootstrappedSuperAdminProfile,
  firebaseConfigStatus,
  getFriendlyAuthError,
  getFriendlyFirestoreError,
  requestPasswordReset,
  setAuthSessionPersistence,
  signInWithEmail,
  signInWithGoogle,
  signOutCurrentUser,
  subscribeToAuthState,
  subscribeUserProfile,
} from '../firebase';
import { FirestoreUserProfile } from '../types/models';

export type AuthGateStatus =
  | 'loading'
  | 'unauthenticated'
  | 'inactive'
  | 'missing_profile'
  | 'authenticated';

interface AuthContextValue {
  firebaseUser: User | null;
  userProfile: FirestoreUserProfile | null;
  authStatus: AuthGateStatus;
  profileError: string | null;
  login: (email: string, password: string, rememberSession: boolean) => Promise<void>;
  loginWithGoogle: (rememberSession: boolean) => Promise<void>;
  logout: () => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  retryProfileCheck: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<FirestoreUserProfile | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileResolved, setProfileResolved] = useState<boolean>(false);
  const [profileCheckNonce, setProfileCheckNonce] = useState<number>(0);
  const bootstrapAttemptedRef = useRef<Set<string>>(new Set());

  // Step 1: Monitor Firebase Authentication state
  useEffect(() => {
    if (
      !firebaseConfigStatus.isConfigured ||
      authServiceStatus.state !== 'configured_initialized'
    ) {
      setFirebaseUser(null);
      setUserProfile(null);
      setAuthReady(true);
      setProfileLoading(false);
      setProfileResolved(true);
      return;
    }

    const unsubscribe = subscribeToAuthState((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setUserProfile(null);
        setProfileError(null);
        setProfileLoading(false);
        setProfileResolved(true);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Step 2: Subscribe to Firestore users/{uid} profile whenever a user is authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    setProfileLoading(true);
    setProfileResolved(false);
    setProfileError(null);

    const unsubscribeProfile = subscribeUserProfile(
      firebaseUser.uid,
      (profile) => {
        if (
          !profile &&
          firebaseUser.emailVerified &&
          firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL &&
          !bootstrapAttemptedRef.current.has(firebaseUser.uid)
        ) {
          bootstrapAttemptedRef.current.add(firebaseUser.uid);
          void ensureBootstrappedSuperAdminProfile(firebaseUser).catch((err) => {
            setProfileError(getFriendlyFirestoreError(err));
            setProfileLoading(false);
            setProfileResolved(true);
          });
          return;
        }
        setUserProfile(profile);
        setProfileLoading(false);
        setProfileResolved(true);
        setProfileError(null);
      },
      (errMessage) => {
        setUserProfile(null);
        setProfileLoading(false);
        setProfileResolved(true);
        setProfileError(errMessage);
      }
    );

    return () => {
      unsubscribeProfile();
    };
  }, [authReady, firebaseUser, profileCheckNonce]);

  const login = useCallback(
    async (email: string, password: string, rememberSession: boolean) => {
      try {
        await signInWithEmail(email, password, rememberSession);
      } catch (err) {
        throw new Error(getFriendlyAuthError(err));
      }
    },
    []
  );

  const loginWithGoogle = useCallback(async (rememberSession: boolean) => {
    try {
      // Trigger popup synchronously inside the click handler before any await
      const popupPromise = signInWithGoogle();
      await popupPromise;
      if (!rememberSession) {
        await setAuthSessionPersistence(false);
      }
    } catch (err) {
      throw new Error(getFriendlyAuthError(err));
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await signOutCurrentUser();
    } catch (err) {
      throw new Error(getFriendlyAuthError(err));
    }
  }, []);

  const sendResetEmail = useCallback(async (email: string) => {
    try {
      await requestPasswordReset(email);
    } catch (err) {
      throw new Error(getFriendlyAuthError(err));
    }
  }, []);

  const retryProfileCheck = useCallback(() => {
    if (firebaseUser) {
      bootstrapAttemptedRef.current.delete(firebaseUser.uid);
    }
    setProfileCheckNonce((prev) => prev + 1);
  }, [firebaseUser]);

  let authStatus: AuthGateStatus = 'loading';
  if (!authReady || (firebaseUser && (profileLoading || !profileResolved))) {
    authStatus = 'loading';
  } else if (!firebaseUser) {
    authStatus = 'unauthenticated';
  } else if (!userProfile) {
    authStatus = 'missing_profile';
  } else if (!userProfile.active) {
    authStatus = 'inactive';
  } else {
    authStatus = 'authenticated';
  }

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        userProfile,
        authStatus,
        profileError,
        login,
        loginWithGoogle,
        logout,
        sendResetEmail,
        retryProfileCheck,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
