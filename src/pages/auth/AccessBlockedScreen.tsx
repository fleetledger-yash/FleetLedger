import { useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, Check, Copy, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function AuthLoadingScreen() {
  return (
    <div className="min-h-screen portal-auth-bg flex flex-col items-center justify-center p-6">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-teal-600 to-teal-800 flex items-center justify-center text-white font-display font-bold text-sm shadow-sm">
          FL
        </div>
        <span className="font-display font-semibold text-base text-slate-900">FleetLedger</span>
      </div>
      <div className="flex items-center gap-2.5 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
        <span>Verifying session and role permissions...</span>
      </div>
    </div>
  );
}

interface AccessBlockedScreenProps {
  reason: 'inactive' | 'missing_profile';
}

export function AccessBlockedScreen({ reason }: AccessBlockedScreenProps) {
  const { firebaseUser, profileError, logout, retryProfileCheck } = useAuth();
  const [copiedUid, setCopiedUid] = useState(false);

  const uid = firebaseUser?.uid ?? '';
  const email = firebaseUser?.email ?? '';

  const handleCopyUid = async () => {
    if (!uid) return;
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="min-h-screen portal-auth-bg flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-xl w-full bg-white border border-slate-200 rounded-lg p-6 shadow-sm shadow-teal-950/5"
      >
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-md bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-slate-900">
              {reason === 'inactive'
                ? 'Account Deactivated'
                : 'Access Not Provisioned'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Signed in as {email || 'Unknown user'}
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed mb-4">
          {reason === 'inactive'
            ? 'Your account has been deactivated in Cloud Firestore. Access to all sites, records, and modules is blocked until an authorized Super Admin reactivates your profile.'
            : profileError
              ? `Unable to verify your user profile in Cloud Firestore: ${profileError}`
              : `Your Gmail sign-in succeeded, but no active role profile exists for your Firebase Auth UID (${uid}). Self-registration is disabled for security.`}
        </p>

        {reason === 'missing_profile' && uid && (
          <div className="mb-4 p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-700">Your Firebase Auth UID:</span>
              <button
                type="button"
                onClick={() => void handleCopyUid()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100"
              >
                {copiedUid ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy UID</span>
                  </>
                )}
              </button>
            </div>
            <code className="block font-mono text-[11px] text-slate-900 bg-white border border-slate-200 px-2.5 py-1.5 rounded break-all">
              {uid}
            </code>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Provide this UID and your Gmail address to an authorized <strong>Super Admin</strong> so
              they can assign your role and permitted sites in <strong>User Management</strong>.
            </p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={retryProfileCheck}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Verification</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
