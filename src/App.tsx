import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { NAVIGATION_ITEMS } from './config/navigation';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BillingDataProvider } from './context/BillingDataContext';
import { INITIAL_NOTIFICATIONS } from './data/demoData';
import { AppNotification, NavPageId, ToastMessage } from './types/models';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import { ToastContainer } from './components/ui/ToastContainer';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { BillingInvoicesPage } from './pages/BillingInvoicesPage';
import { CabManagementPage } from './pages/CabManagementPage';
import { ClientManagementPage } from './pages/ClientManagementPage';
import { DailyCabExpensesPage } from './pages/DailyCabExpensesPage';
import { DailyRosterUploadPage } from './pages/DailyRosterUploadPage';
import { DashboardPage } from './pages/DashboardPage';
import { FinalTripSheetPage } from './pages/FinalTripSheetPage';
import { MasterTripSheetPage } from './pages/MasterTripSheetPage';
import { MonthlySettlementsPage } from './pages/MonthlySettlementsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SiteManagementPage } from './pages/SiteManagementPage';
import { SiteRateSlabsPage } from './pages/SiteRateSlabsPage';
import { SubVendorBillsPage } from './pages/SubVendorBillsPage';
import { SubVendorManagementPage } from './pages/SubVendorManagementPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { VendorManagementPage } from './pages/VendorManagementPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';

const VALID_PAGE_IDS = new Set<NavPageId>(NAVIGATION_ITEMS.map((item) => item.id));

function parseHashRoute(): { authView: 'login' | 'forgot-password'; pageId: NavPageId } {
  const hash = window.location.hash.replace(/^#\/?/, '').trim();
  if (hash === 'forgot-password') {
    return { authView: 'forgot-password', pageId: 'dashboard' };
  }
  if (hash === 'login' || !hash) {
    return { authView: 'login', pageId: 'dashboard' };
  }
  if (VALID_PAGE_IDS.has(hash as NavPageId)) {
    return { authView: 'login', pageId: hash as NavPageId };
  }
  return { authView: 'login', pageId: 'dashboard' };
}

function AppContent() {
  const { authStatus, userProfile, logout } = useAuth();
  const initialRoute = parseHashRoute();

  const [authView, setAuthView] = useState<'login' | 'forgot-password'>(initialRoute.authView);
  const [activePage, setActivePage] = useState<NavPageId>(initialRoute.pageId);
  const [intendedPage, setIntendedPage] = useState<NavPageId>(initialRoute.pageId);
  const [focusedCabId, setFocusedCabId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>(INITIAL_NOTIFICATIONS);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Synchronize protected/public route hashes with authentication state
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      const targetHash = authView === 'forgot-password' ? '#/forgot-password' : '#/login';
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    } else if (authStatus === 'authenticated') {
      const targetPage = intendedPage || activePage || 'dashboard';
      if (
        window.location.hash === '#/login' ||
        window.location.hash === '#/forgot-password' ||
        !window.location.hash
      ) {
        setActivePage(targetPage);
        window.location.hash = `#/${targetPage}`;
      }
    }
  }, [authStatus, authView, intendedPage, activePage]);

  // Listen to browser back/forward hash changes
  useEffect(() => {
    const handleHashChange = () => {
      const parsed = parseHashRoute();
      if (authStatus === 'unauthenticated') {
        setAuthView(parsed.authView);
        if (parsed.pageId !== 'dashboard' && window.location.hash !== '#/login' && window.location.hash !== '#/forgot-password') {
          setIntendedPage(parsed.pageId);
          window.location.hash = '#/login';
        }
      } else if (authStatus === 'authenticated') {
        setActivePage(parsed.pageId);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [authStatus]);

  const handleSelectPage = useCallback((page: NavPageId) => {
    setFocusedCabId(null);
    setActivePage(page);
    setIntendedPage(page);
    window.location.hash = `#/${page}`;
  }, []);

  const handleOpenCabProfile = useCallback((cabIdOrReg: string) => {
    setFocusedCabId(cabIdOrReg);
    setActivePage('cab-management');
    setIntendedPage('cab-management');
    window.location.hash = '#/cab-management';
  }, []);

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    pushToast({ type: 'info', title: 'All notifications marked as read' });
  };

  const handleSignOut = async () => {
    try {
      await logout();
      setAuthView('login');
      window.location.hash = '#/login';
      pushToast({ type: 'info', title: 'Signed out successfully' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Sign-out failed',
        message: err instanceof Error ? err.message : 'Unable to sign out.',
      });
    }
  };

  const activeNavConfig = NAVIGATION_ITEMS.find((i) => i.id === activePage);
  const canVisitActivePage = Boolean(
    userProfile &&
      userProfile.active &&
      activeNavConfig &&
      activeNavConfig.allowedRoles.includes(userProfile.role)
  );

  const renderPage = () => {
    if (!canVisitActivePage) {
      return (
        <div className="bg-white border border-slate-200 rounded-lg p-8 max-w-xl mx-auto mt-8 text-center">
          <h2 className="text-lg font-semibold text-slate-900">Access Denied (403)</h2>
          <p className="text-sm text-slate-600 mt-2">
            Your assigned role (<strong>{userProfile?.role}</strong>) does not have permission to
            access <strong>{activeNavConfig?.label ?? activePage}</strong>.
          </p>
          <button
            type="button"
            onClick={() => handleSelectPage('dashboard')}
            className="mt-5 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
          >
            Return to Dashboard
          </button>
        </div>
      );
    }

    switch (activePage) {
      case 'dashboard':
        return <DashboardPage onNavigate={handleSelectPage} />;
      case 'daily-roster-upload':
        return <DailyRosterUploadPage onToast={pushToast} />;
      case 'master-trip-sheet':
        return <MasterTripSheetPage onToast={pushToast} />;
      case 'final-trip-sheet':
        return <FinalTripSheetPage onToast={pushToast} />;
      case 'client-management':
        return <ClientManagementPage onToast={pushToast} />;
      case 'vendor-management':
        return <VendorManagementPage onToast={pushToast} onOpenCabProfile={handleOpenCabProfile} />;
      case 'sub-vendor-management':
        return <SubVendorManagementPage onToast={pushToast} onOpenCabProfile={handleOpenCabProfile} />;
      case 'cab-management':
        return (
          <CabManagementPage
            onToast={pushToast}
            initialCabId={focusedCabId}
            onClearInitialCab={() => setFocusedCabId(null)}
          />
        );
      case 'site-management':
        return <SiteManagementPage onToast={pushToast} />;
      case 'site-rate-slabs':
        return <SiteRateSlabsPage onToast={pushToast} />;
      case 'billing-invoices':
        return <BillingInvoicesPage onToast={pushToast} />;
      case 'sub-vendor-bills':
        return <SubVendorBillsPage onToast={pushToast} />;
      case 'daily-cab-expenses':
        return <DailyCabExpensesPage onToast={pushToast} />;
      case 'monthly-settlements':
        return <MonthlySettlementsPage onToast={pushToast} />;
      case 'reports':
        return <ReportsPage onToast={pushToast} />;
      case 'user-management':
        return <UserManagementPage onToast={pushToast} />;
      case 'settings':
        return <SettingsPage onToast={pushToast} />;
      case 'audit-logs':
        return <AuditLogsPage />;
      default:
        return <DashboardPage onNavigate={handleSelectPage} />;
    }
  };

  const unauthenticatedView =
    authView === 'forgot-password' ? (
      <ForgotPasswordPage
        onBackToLogin={() => {
          setAuthView('login');
          window.location.hash = '#/login';
        }}
      />
    ) : (
      <LoginPage
        onOpenForgotPassword={() => {
          setAuthView('forgot-password');
          window.location.hash = '#/forgot-password';
        }}
      />
    );

  return (
    <>
      <ProtectedRoute unauthenticatedFallback={unauthenticatedView}>
        {userProfile && (
          <AppShell
            activePage={activePage}
            onSelectPage={handleSelectPage}
            userProfile={userProfile}
            notifications={notifications}
            onMarkAllRead={handleMarkAllRead}
            onSignOut={handleSignOut}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activePage}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {renderPage()}
              </motion.div>
            </AnimatePresence>
          </AppShell>
        )}
      </ProtectedRoute>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <BillingDataProvider>
          <AppContent />
        </BillingDataProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
