import { ShieldAlert } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';

interface SuperAdminBootstrapModalProps {
  open: boolean;
  onClose: () => void;
}

export function SuperAdminBootstrapModal({ open, onClose }: SuperAdminBootstrapModalProps) {
  return (
    <Modal
      open={open}
      title="Initial Super Admin Setup Procedure"
      subtitle="Safe administrative bootstrap — public role self-selection is disabled"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4 text-sm text-slate-700">
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2.5 text-xs text-amber-900">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <p>
            For security, FleetLedger does not offer public registration or self-assigned admin
            roles. The first <strong>Super Admin</strong> account must be created directly through
            the Firebase Console or a trusted server-side Admin script.
          </p>
        </div>

        <ol className="list-decimal list-inside space-y-2.5 text-xs leading-relaxed">
          <li>
            In <strong>Firebase Console → Authentication → Sign-in method</strong>, enable{' '}
            <strong>Google</strong> (for Gmail login) and/or <strong>Email/Password</strong>. If
            using Google Sign-In, ensure your app domain is listed under{' '}
            <strong>Authentication → Settings → Authorized domains</strong>.
          </li>
          <li>
            Either sign in once with <strong>Continue with Google (Gmail)</strong> on the login page
            (your <strong>User UID</strong> will be shown automatically), or open{' '}
            <strong>Authentication → Users → Add user</strong> to create an Email/Password user and
            copy its <strong>User UID</strong>.
          </li>
          <li>
            Open <strong>Cloud Firestore → Data</strong>, select (or create) the{' '}
            <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">users</code> collection,
            and create a document whose <strong>Document ID</strong> equals that exact{' '}
            <strong>User UID</strong>.
          </li>
          <li>
            Add these fields to <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">users/{'{uid}'}</code>:
            <pre className="mt-2 p-3 bg-teal-950 text-teal-50 rounded-md font-mono text-[11px] overflow-x-auto">
{`{
  "uid": "<USER_UID>",
  "fullName": "Your Name",
  "email": "admin@yourcompany.com",
  "role": "Super Admin",
  "siteIds": [],
  "active": true,
  "createdAt": <Server Timestamp>,
  "updatedAt": <Server Timestamp>
}`}
            </pre>
          </li>
          <li>
            Return to this login page, sign in with that email and password, and then invite
            Operations Admins, Site Managers, Finance, Vendors, and Sub-Vendors from{' '}
            <strong>User Management</strong>.
          </li>
        </ol>

        <div className="pt-3 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
          >
            Close Guide
          </button>
        </div>
      </div>
    </Modal>
  );
}
