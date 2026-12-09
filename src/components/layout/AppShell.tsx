import { ReactNode, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeIndianRupee,
  BarChart3,
  Bell,
  Building2,
  Car,
  Check,
  ChevronDown,
  ClipboardList,
  FileCheck2,
  FileSpreadsheet,
  Fuel,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  ReceiptText,
  Settings,
  ShieldCheck,
  Truck,
  UserCog,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import { NAVIGATION_ITEMS, NavItemConfig } from '../../config/navigation';
import { AppNotification, FirestoreUserProfile, NavPageId } from '../../types/models';

const ICON_MAP: Record<NavItemConfig['iconName'], typeof LayoutDashboard> = {
  LayoutDashboard,
  FileSpreadsheet,
  ClipboardList,
  FileCheck2,
  Building2,
  Truck,
  UsersRound,
  Car,
  MapPin,
  BadgeIndianRupee,
  ReceiptText,
  Wallet,
  Fuel,
  Landmark,
  BarChart3,
  UserCog,
  Settings,
  History,
};

interface AppShellProps {
  activePage: NavPageId;
  onSelectPage: (page: NavPageId) => void;
  userProfile: FirestoreUserProfile;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

function getInitials(name: string, email: string): string {
  const cleaned = name.trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
  }
  return (email.slice(0, 2) || 'FL').toUpperCase();
}

export function AppShell({
  activePage,
  onSelectPage,
  userProfile,
  notifications,
  onMarkAllRead,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [openSection, setOpenSection] = useState<NavItemConfig['section'] | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeNavItem = NAVIGATION_ITEMS.find((i) => i.id === activePage) ?? NAVIGATION_ITEMS[0];
  const activeRole = userProfile.role;
  const initials = getInitials(userProfile.fullName, userProfile.email);

  const sections: NavItemConfig['section'][] = [
    'Overview',
    'Daily Operations',
    'Masters & Fleet',
    'Billing & Expenses',
    'Insights & Admin',
  ];

  const toggleSection = (section: NavItemConfig['section']) => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-2" aria-label="Main navigation">
      {sections.map((section) => {
        const items = NAVIGATION_ITEMS.filter((item) => item.section === section);
        const isExpanded = openSection === section;
        const containsActivePage = items.some((item) => item.id === activePage);

        return (
          <div key={section} className="rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection(section)}
              aria-expanded={isExpanded}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-xs font-semibold tracking-wide transition-colors text-left ${
                isExpanded
                  ? 'bg-teal-900/80 text-white'
                  : containsActivePage
                    ? 'bg-teal-900/45 text-teal-100 hover:bg-teal-900/75 hover:text-white'
                    : 'text-teal-200/85 hover:bg-teal-900/55 hover:text-white'
              }`}
            >
              <span className="truncate">{section}</span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-teal-300/80 transition-transform duration-200 ${
                  isExpanded ? 'rotate-180 text-white' : ''
                }`}
              />
            </button>

            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                  className="mt-1 pl-1 space-y-0.5"
                >
                  {items.map((item) => {
                    const Icon = ICON_MAP[item.iconName];
                    const isActive = item.id === activePage;
                    const rolePermitted = item.allowedRoles.includes(activeRole);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectPage(item.id);
                          if (isMobile) setMobileMenuOpen(false);
                        }}
                        className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-sm transition-all duration-150 text-left ${
                          isActive
                            ? 'text-white font-medium'
                            : rolePermitted
                              ? 'text-teal-100/80 hover:text-white hover:bg-teal-900/65 hover:translate-x-0.5'
                              : 'text-teal-400/50 hover:text-teal-200 hover:bg-teal-900/35'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId={isMobile ? 'mobileActiveNavPill' : 'desktopActiveNavPill'}
                            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                            className="absolute inset-0 rounded-md bg-teal-600 shadow-sm shadow-teal-950/40"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {!rolePermitted && (
                          <span className="relative z-10 text-[11px] text-teal-300/60 shrink-0">
                            Restricted
                          </span>
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-[264px] lg:flex-col lg:fixed lg:inset-y-0 bg-gradient-to-b from-teal-950 via-teal-950 to-teal-900 text-teal-50 border-r border-teal-900/80 z-30">
        <div className="h-16 px-5 flex items-center border-b border-teal-900/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-gradient-to-br from-teal-400 to-teal-600 flex items-center justify-center text-white font-display font-bold text-sm shadow-sm shadow-teal-950/40">
              FL
            </div>
            <span className="font-display font-semibold text-base tracking-tight text-white whitespace-nowrap">
              FleetLedger
            </span>
          </div>
        </div>
        {renderNavLinks(false)}
      </aside>

      {/* Mobile / Tablet Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 bg-teal-950/55 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: -288 }}
              animate={{ x: 0 }}
              exit={{ x: -288 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-72 max-w-[85vw] bg-gradient-to-b from-teal-950 via-teal-950 to-teal-900 text-teal-50 flex flex-col h-full z-10 shadow-2xl"
            >
              <div className="h-16 px-5 flex items-center justify-between border-b border-teal-900/80">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-md bg-gradient-to-br from-teal-400 to-teal-600 flex items-center justify-center text-white font-display font-bold text-sm shadow-sm">
                    FL
                  </div>
                  <span className="font-display font-semibold text-base text-white">FleetLedger</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-1.5 text-teal-300 hover:text-white rounded transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderNavLinks(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Column */}
      <div className="flex-1 lg:pl-[264px] flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline font-medium text-slate-500 whitespace-nowrap">
                FleetLedger
              </span>
              <span className="hidden sm:inline text-teal-400" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">{activeNavItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Notifications Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                aria-label="Open notifications"
                className="relative p-2 text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-teal-600" />
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg shadow-teal-950/5 z-40 overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900">
                        Notifications ({unreadCount})
                      </span>
                      <button
                        type="button"
                        onClick={onMarkAllRead}
                        className="text-xs font-medium text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Mark all read</span>
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {notifications.map((n) => (
                        <div key={n.id} className={`px-4 py-3 ${n.read ? 'bg-white' : 'bg-teal-50/45'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                            <span className="text-[11px] text-slate-400 whitespace-nowrap">{n.time}</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-md hover:bg-teal-50/70 transition-colors"
              >
                <div className="w-7 h-7 rounded-md bg-gradient-to-br from-teal-600 to-teal-800 text-white flex items-center justify-center text-xs font-semibold shadow-xs">
                  {initials}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-semibold text-slate-900 leading-none">
                    {userProfile.fullName}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-none">{activeRole}</p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-lg shadow-lg shadow-teal-950/5 z-40 overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-100">
                      <p className="text-xs font-semibold text-slate-900">{userProfile.fullName}</p>
                      <p className="text-xs text-slate-500 truncate">{userProfile.email}</p>
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-600">
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                        <span>Role: {activeRole}</span>
                      </div>
                      {userProfile.siteIds.length > 0 && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          Sites: {userProfile.siteIds.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onSelectPage('settings');
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-teal-50 hover:text-teal-800 rounded-md transition-colors"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Application Settings</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onSignOut();
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-600 hover:bg-red-50 rounded-md transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* Role Restriction Notice (Command 6 will enforce server-side rules) */}
        {!activeNavItem.allowedRoles.includes(activeRole) && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 text-xs text-amber-900">
            <span>
              <strong>Restricted Module:</strong> Your role (<strong>{activeRole}</strong>) does
              not normally permit access to <strong>{activeNavItem.label}</strong>. Server-side
              Firestore Security Rules will enforce full role &amp; site authorization in Command 6.
            </span>
          </div>
        )}

        {/* Viewport Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
