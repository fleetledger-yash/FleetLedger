import { FormEvent, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, Check, Copy, Eye, EyeOff, Loader2, Lock, Mail, Settings } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { firebaseConfigStatus } from '../../firebase';
import { FirebaseConnectionStatus } from '../../components/firebase/FirebaseConnectionStatus';
import { Modal } from '../../components/ui/Modal';
import { SuperAdminBootstrapModal } from './SuperAdminBootstrapModal';

interface LoginPageProps {
  onOpenForgotPassword: () => void;
}

export function LoginPage({ onOpenForgotPassword }: LoginPageProps) {
  const { login, loginWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showBootstrapModal, setShowBootstrapModal] = useState(false);

  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname : '';

  const handleCopyHostname = async () => {
    if (!currentHostname) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const validate = (): string | null => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return 'Please enter your email address.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return 'Please enter a valid email address.';
    }
    if (!password) return 'Please enter your password.';
    if (password.length < 6) return 'Password must be at least 6 characters.';
    return null;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const validationError = validate();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);
    try {
      await login(email, password, rememberSession);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setGoogleSubmitting(true);
    try {
      await loginWithGoogle(rememberSession);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen portal-auth-bg flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="sm:mx-auto sm:w-full sm:max-w-md"
      >
        {/* Brand & Logo Mark */}
        <div className="flex items-center justify-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-teal-600 to-teal-800 flex items-center justify-center text-white font-display font-bold text-base shadow-sm shadow-teal-900/20">
            FL
          </div>
          <div>
            <h1 className="text-xl font-display font-bold text-slate-900 tracking-tight leading-none">
              FleetLedger
            </h1>
            <p className="text-xs text-slate-500 mt-1">Car Rental Billing &amp; Operations</p>
          </div>
        </div>

        {/* Main Card */}
        <div className="bg-white border border-slate-200/90 rounded-lg p-6 sm:p-8 shadow-sm shadow-teal-950/5">
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-slate-900">Sign in to your account</h2>
            <p className="text-xs text-slate-500 mt-1">
              Enter your registered email and password to access your workspace.
            </p>
          </div>

          {!firebaseConfigStatus.isConfigured && (
            <div className="mb-5 p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Firebase Project Not Configured</p>
              <p>{firebaseConfigStatus.validationError}</p>
              <button
                type="button"
                onClick={() => setShowConfigModal(true)}
                className="font-medium text-amber-950 underline hover:no-underline"
              >
                Inspect Firebase diagnostics
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-5 p-3.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-900 space-y-2"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              {errorMsg.includes('Authorized domains') && currentHostname && (
                <div className="pl-6 flex items-center justify-between gap-2 pt-1">
                  <code className="font-mono text-[11px] bg-white/80 border border-red-200 px-2 py-0.5 rounded truncate">
                    {currentHostname}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyHostname()}
                    className="inline-flex items-center gap-1 shrink-0 px-2 py-1 text-[11px] font-medium bg-white border border-red-200 rounded hover:bg-red-100/50"
                  >
                    {copiedHost ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-700" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Domain</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="mb-5">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting || googleSubmitting}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-teal-50/50 hover:border-teal-300 disabled:bg-slate-100 disabled:text-slate-400 border border-slate-300 rounded-md shadow-xs transition-all duration-150"
            >
              {googleSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
              )}
              <span>{googleSubmitting ? 'Signing in with Google...' : 'Continue with Google (Gmail)'}</span>
            </button>
            <p className="mt-2 text-[11px] text-slate-500 text-center">
              Sign in securely using your Gmail address and Google password via Google&apos;s sign-in window.
            </p>
          </div>

          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center" aria-hidden="true">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
              <span className="bg-white px-2.5 text-slate-400 font-medium">
                Or staff email &amp; app password
              </span>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={onOpenForgotPassword}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700 transition-colors"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-9 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-teal-700 rounded transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberSession}
                  onChange={(e) => setRememberSession(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600"
                />
                <span>Remember this session</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting || googleSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400 rounded-md shadow-xs transition-colors"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => setShowBootstrapModal(true)}
              className="hover:text-teal-700 underline transition-colors"
            >
              Super Admin setup guide
            </button>
            <button
              type="button"
              onClick={() => setShowConfigModal(true)}
              className="inline-flex items-center gap-1 hover:text-teal-700 transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Firebase Status</span>
            </button>
          </div>
        </div>
      </motion.div>

      <Modal
        open={showConfigModal}
        title="Firebase Configuration Diagnostics"
        onClose={() => setShowConfigModal(false)}
        maxWidthClass="max-w-lg"
      >
        <FirebaseConnectionStatus />
      </Modal>

      <SuperAdminBootstrapModal
        open={showBootstrapModal}
        onClose={() => setShowBootstrapModal(false)}
      />
    </div>
  );
}
