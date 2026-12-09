import { useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, Check, Copy, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const RECOMMENDED_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_-]+$');
    }
    function incoming() { return request.resource.data; }
    function existing() { return resource.data; }
    function isSignedIn() { return request.auth != null; }
    function isVerifiedUser() { return isSignedIn() && request.auth.token.email_verified == true; }
    function isBootstrappedSuperAdmin() {
      return isVerifiedUser() && request.auth.token.email == 'uktradewithus@gmail.com';
    }
    function isSuperAdmin() {
      return isBootstrappedSuperAdmin() || (
        isVerifiedUser() &&
        exists(/databases/$(database)/documents/users/$(request.auth.uid)) &&
        get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'Super Admin' &&
        get(/databases/$(database)/documents/users/$(request.auth.uid)).data.active == true
      );
    }
    function isActiveUser() {
      return isBootstrappedSuperAdmin() || (
        isVerifiedUser() &&
        exists(/databases/$(database)/documents/users/$(request.auth.uid)) &&
        get(/databases/$(database)/documents/users/$(request.auth.uid)).data.active == true
      );
    }

    function isValidUserProfile(data) {
      return data.keys().hasAll(['uid', 'fullName', 'email', 'role', 'siteIds', 'active', 'createdAt', 'updatedAt'])
        && data.keys().hasOnly(['uid', 'fullName', 'email', 'role', 'siteIds', 'vendorId', 'subVendorId', 'active', 'createdAt', 'updatedAt'])
        && isValidId(data.uid)
        && data.fullName is string && data.fullName.size() >= 1 && data.fullName.size() <= 120
        && data.email is string && data.email.size() >= 3 && data.email.size() <= 254
        && data.role in ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor']
        && data.siteIds is list && data.siteIds.size() <= 100
        && (data.siteIds.size() == 0 || data.siteIds[0] is string)
        && (!('vendorId' in data) || data.vendorId == null || isValidId(data.vendorId))
        && (!('subVendorId' in data) || data.subVendorId == null || isValidId(data.subVendorId))
        && data.active is bool;
    }

    function isValidConnectionTest(data) {
      return data.keys().hasAll(['title', 'message', 'counter', 'sourceLabel', 'createdAt', 'updatedAt'])
        && data.keys().hasOnly(['title', 'message', 'counter', 'sourceLabel', 'createdAt', 'updatedAt'])
        && data.title is string && data.title.size() >= 1 && data.title.size() <= 140
        && data.message is string && data.message.size() >= 1 && data.message.size() <= 500
        && data.counter is int && data.counter >= 1 && data.counter <= 100000
        && data.sourceLabel is string && data.sourceLabel.size() >= 1 && data.sourceLabel.size() <= 80;
    }

    match /users/{userId} {
      allow get: if isSignedIn() && isValidId(userId) && (request.auth.uid == userId || isSuperAdmin());
      allow list: if isSuperAdmin();
      allow create: if isVerifiedUser() && isValidId(userId) && isValidUserProfile(incoming())
        && incoming().uid == userId && incoming().createdAt == request.time && incoming().updatedAt == request.time
        && (isSuperAdmin() || (request.auth.uid == userId && isBootstrappedSuperAdmin() && incoming().role == 'Super Admin' && incoming().active == true));
      allow update: if isVerifiedUser() && isValidId(userId) && isValidUserProfile(incoming())
        && incoming().uid == existing().uid && incoming().createdAt == existing().createdAt && incoming().updatedAt == request.time && isSuperAdmin();
      allow delete: if isSuperAdmin() && isValidId(userId) && request.auth.uid != userId;
    }

    match /system_connection_tests/{docId} {
      allow get: if isActiveUser() && isValidId(docId);
      allow list: if isActiveUser() && resource.data.counter is int;
      allow create: if isActiveUser() && isValidId(docId) && isValidConnectionTest(incoming())
        && incoming().createdAt == request.time && incoming().updatedAt == request.time;
      allow update: if isActiveUser() && isValidId(docId) && isValidConnectionTest(incoming())
        && incoming().createdAt == existing().createdAt && incoming().updatedAt == request.time
        && incoming().diff(existing()).affectedKeys().hasOnly(['title', 'message', 'counter', 'sourceLabel', 'updatedAt']);
      allow delete: if isActiveUser() && isValidId(docId);
    }
  }
}`;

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
        <span>Verifying session and user profile...</span>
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
  const [copiedRules, setCopiedRules] = useState(false);

  const uid = firebaseUser?.uid ?? '';
  const email = firebaseUser?.email ?? '';
  const displayName = firebaseUser?.displayName || 'Authorized User';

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

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(RECOMMENDED_FIRESTORE_RULES);
      setCopiedRules(true);
      window.setTimeout(() => setCopiedRules(false), 2500);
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
                ? 'Account Inactive'
                : 'User Profile Not Provisioned'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Signed in as {email || 'Unknown user'}
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed mb-4">
          {reason === 'inactive'
            ? 'Your account has been marked inactive in Cloud Firestore. Access to FleetLedger operations and billing modules is blocked until a Super Admin reactivates your profile.'
            : profileError
              ? `Unable to verify your user profile in Cloud Firestore: ${profileError}`
              : `Your Google/Firebase sign-in succeeded, but no matching profile exists in Cloud Firestore at users/${uid}.`}
        </p>

        {reason === 'missing_profile' && uid && (
          <div className="mb-4 p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-700">Your User UID:</span>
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

            {profileError ? (
              <div className="space-y-2 text-[11px] text-slate-600 leading-relaxed">
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p>
                    Open <strong>Firebase Console → Firestore Database → Rules</strong>, paste these
                    rules, click <strong>Publish</strong>, and then click{' '}
                    <strong>Retry Verification</strong> below:
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyRules()}
                    className="inline-flex items-center gap-1 shrink-0 px-2.5 py-1 text-[11px] font-medium text-white bg-teal-600 hover:bg-teal-700 rounded transition-colors"
                  >
                    {copiedRules ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Rules Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Rules</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-2.5 bg-teal-950 text-teal-50 rounded font-mono text-[11px] leading-relaxed overflow-x-auto max-h-52">
                  {RECOMMENDED_FIRESTORE_RULES}
                </pre>
              </div>
            ) : (
              <>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Ask your Super Admin to provision your account—or if this is your initial Super
                  Admin setup, create document <code className="font-mono">users/{uid}</code> in
                  Cloud Firestore:
                </p>
                <pre className="p-2.5 bg-teal-950 text-teal-50 rounded font-mono text-[11px] overflow-x-auto">
{`{
  "uid": "${uid}",
  "fullName": "${displayName}",
  "email": "${email}",
  "role": "Super Admin",
  "siteIds": [],
  "active": true
}`}
                </pre>
              </>
            )}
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
