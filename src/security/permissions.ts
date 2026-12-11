import { FirestoreUserProfile, NavPageId, UserRole } from '../types/models';

export const ALL_USER_ROLES: readonly UserRole[] = [
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
] as const;

export const ROLE_DISPLAY_LABELS: Record<UserRole, string> = {
  'Super Admin': 'Super Admin',
  'Operations Admin': 'Operations / Admin',
  'Site Manager': 'Site Manager',
  'Accounts / Finance Team': 'Accounts / Finance',
  Vendor: 'Vendor',
  'Sub-Vendor': 'Sub-Vendor',
};

export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'issue'
  | 'export';

export const ALL_PERMISSION_ACTIONS: readonly PermissionAction[] = [
  'read',
  'create',
  'update',
  'delete',
  'approve',
  'issue',
  'export',
] as const;

export type PermissionModule =
  | 'organizations_sites'
  | 'clients'
  | 'vendors_sub_vendors'
  | 'cabs'
  | 'daily_rosters'
  | 'master_trips'
  | 'km_calculations'
  | 'toll_entries'
  | 'rate_cards'
  | 'client_invoices'
  | 'vendor_bills'
  | 'daily_expenses'
  | 'monthly_settlements'
  | 'dashboard_reports'
  | 'user_management'
  | 'settings'
  | 'audit_logs';

export interface PermissionModuleMeta {
  id: PermissionModule;
  label: string;
  scopeDescription: string;
}

export const PERMISSION_MODULES: readonly PermissionModuleMeta[] = [
  {
    id: 'organizations_sites',
    label: 'Organization & Site Management',
    scopeDescription: 'Sites, site codes, and local hub parameters',
  },
  {
    id: 'clients',
    label: 'Client Management',
    scopeDescription: 'Corporate clients and operating site contracts',
  },
  {
    id: 'vendors_sub_vendors',
    label: 'Vendor & Sub-Vendor Management',
    scopeDescription: 'Master vendors, sub-vendors, and permitted site links',
  },
  {
    id: 'cabs',
    label: 'Cab Management',
    scopeDescription: 'Fleet registry, driver mapping, and site authorizations',
  },
  {
    id: 'daily_rosters',
    label: 'Daily Roster Uploads',
    scopeDescription: 'Daily roster imports and staging validation',
  },
  {
    id: 'master_trips',
    label: 'Master Trip Sheets',
    scopeDescription: 'Daily trip logs, cab assignments, and odometer KM',
  },
  {
    id: 'km_calculations',
    label: 'Google Maps KM Calculations',
    scopeDescription: 'Route KM calculation, extra KM buffer, and trip verification',
  },
  {
    id: 'toll_entries',
    label: 'Toll Entries',
    scopeDescription: 'Manual toll charges on final trip sheets',
  },
  {
    id: 'rate_cards',
    label: 'Site-Wise Rate Cards',
    scopeDescription: 'Client, Vendor, and Sub-Vendor slab rate matrices',
  },
  {
    id: 'client_invoices',
    label: 'Client Invoices',
    scopeDescription: 'Client billing batches, drafts, and locked issuance',
  },
  {
    id: 'vendor_bills',
    label: 'Vendor & Sub-Vendor Bills',
    scopeDescription: 'Cab-level earnings and vendor/sub-vendor payable statements',
  },
  {
    id: 'daily_expenses',
    label: 'Daily Cab Expenses',
    scopeDescription: 'Cab-isolated fuel, maintenance, and advance entries',
  },
  {
    id: 'monthly_settlements',
    label: 'Monthly Settlements',
    scopeDescription: 'Monthly gross billing, approved deductions, and net payouts',
  },
  {
    id: 'dashboard_reports',
    label: 'Dashboard & Financial Reports',
    scopeDescription: 'Operational KPIs, site summaries, and exportable reports',
  },
  {
    id: 'user_management',
    label: 'User Management & RBAC',
    scopeDescription: 'User accounts, 6-role assignments, and site scoping',
  },
  {
    id: 'settings',
    label: 'System Settings',
    scopeDescription: 'Currency, timezone, KM buffer defaults, and invoice locks',
  },
  {
    id: 'audit_logs',
    label: 'Audit Logs',
    scopeDescription: 'Immutable history of role changes, edits, and approvals',
  },
] as const;

export const PAGE_TO_MODULE: Record<NavPageId, PermissionModule> = {
  dashboard: 'dashboard_reports',
  'daily-roster-upload': 'daily_rosters',
  'master-trip-sheet': 'master_trips',
  'final-trip-sheet': 'km_calculations',
  'client-management': 'clients',
  'vendor-management': 'vendors_sub_vendors',
  'sub-vendor-management': 'vendors_sub_vendors',
  'cab-management': 'cabs',
  'site-management': 'organizations_sites',
  'site-rate-slabs': 'rate_cards',
  'billing-invoices': 'client_invoices',
  'sub-vendor-bills': 'vendor_bills',
  'daily-cab-expenses': 'daily_expenses',
  'monthly-settlements': 'monthly_settlements',
  reports: 'dashboard_reports',
  'user-management': 'user_management',
  settings: 'settings',
  'audit-logs': 'audit_logs',
};

const ALL_ACTIONS: PermissionAction[] = [
  'read',
  'create',
  'update',
  'delete',
  'approve',
  'issue',
  'export',
];

/**
 * Central Least-Privilege Permission Matrix (6 Roles x 17 Modules x 7 Actions).
 * Mirrored identically in `server/rbacPolicy.mjs`, `functions/src/rbac.ts`, and `firestore.rules`.
 */
export const PERMISSION_MATRIX: Record<UserRole, Record<PermissionModule, PermissionAction[]>> = {
  'Super Admin': {
    organizations_sites: ALL_ACTIONS,
    clients: ALL_ACTIONS,
    vendors_sub_vendors: ALL_ACTIONS,
    cabs: ALL_ACTIONS,
    daily_rosters: ALL_ACTIONS,
    master_trips: ALL_ACTIONS,
    km_calculations: ALL_ACTIONS,
    toll_entries: ALL_ACTIONS,
    rate_cards: ALL_ACTIONS,
    client_invoices: ALL_ACTIONS,
    vendor_bills: ALL_ACTIONS,
    daily_expenses: ALL_ACTIONS,
    monthly_settlements: ALL_ACTIONS,
    dashboard_reports: ALL_ACTIONS,
    user_management: ALL_ACTIONS,
    settings: ALL_ACTIONS,
    // Audit logs are immutable: even Super Admin cannot modify or delete audit entries
    audit_logs: ['read', 'create', 'export'],
  },
  'Operations Admin': {
    organizations_sites: ['read'],
    clients: ['read', 'create', 'update'],
    vendors_sub_vendors: ['read', 'create', 'update'],
    cabs: ['read', 'create', 'update'],
    daily_rosters: ['read', 'create', 'update', 'export'],
    master_trips: ['read', 'create', 'update', 'export'],
    km_calculations: ['read', 'create', 'update', 'approve', 'export'],
    toll_entries: ['read', 'create', 'update', 'export'],
    rate_cards: ['read'],
    client_invoices: [],
    vendor_bills: [],
    daily_expenses: ['read', 'create', 'update'],
    monthly_settlements: [],
    dashboard_reports: ['read', 'export'],
    user_management: [],
    settings: [],
    audit_logs: [],
  },
  'Site Manager': {
    organizations_sites: ['read'],
    clients: ['read'],
    vendors_sub_vendors: ['read'],
    cabs: ['read'],
    daily_rosters: ['read', 'create', 'update', 'approve', 'export'],
    master_trips: ['read', 'create', 'update', 'approve', 'export'],
    km_calculations: ['read', 'create', 'update', 'approve', 'export'],
    toll_entries: ['read', 'create', 'update', 'approve', 'export'],
    rate_cards: ['read'],
    client_invoices: [],
    vendor_bills: [],
    daily_expenses: ['read', 'approve'],
    monthly_settlements: [],
    dashboard_reports: ['read', 'export'],
    user_management: [],
    settings: [],
    audit_logs: [],
  },
  'Accounts / Finance Team': {
    organizations_sites: ['read'],
    clients: ['read'],
    vendors_sub_vendors: ['read'],
    cabs: ['read'],
    daily_rosters: [],
    master_trips: ['read', 'export'],
    km_calculations: ['read', 'export'],
    toll_entries: ['read', 'update', 'export'],
    rate_cards: ['read', 'create', 'update', 'approve', 'export'],
    client_invoices: ['read', 'create', 'update', 'approve', 'issue', 'export'],
    vendor_bills: ['read', 'create', 'update', 'approve', 'issue', 'export'],
    daily_expenses: ['read', 'approve', 'export'],
    monthly_settlements: ['read', 'create', 'update', 'approve', 'issue', 'export'],
    dashboard_reports: ['read', 'export'],
    user_management: [],
    settings: [],
    audit_logs: ['read'],
  },
  Vendor: {
    organizations_sites: ['read'],
    clients: [],
    vendors_sub_vendors: ['read'],
    cabs: ['read'],
    daily_rosters: [],
    master_trips: ['read'],
    km_calculations: [],
    toll_entries: [],
    rate_cards: [],
    client_invoices: [],
    vendor_bills: ['read', 'export'],
    daily_expenses: [],
    monthly_settlements: ['read', 'export'],
    dashboard_reports: ['read'],
    user_management: [],
    settings: [],
    audit_logs: [],
  },
  'Sub-Vendor': {
    organizations_sites: ['read'],
    clients: [],
    vendors_sub_vendors: ['read'],
    cabs: ['read', 'create', 'update'],
    daily_rosters: [],
    master_trips: ['read'],
    km_calculations: [],
    toll_entries: [],
    rate_cards: [],
    client_invoices: [],
    vendor_bills: ['read', 'export'],
    daily_expenses: ['read', 'create'],
    monthly_settlements: ['read', 'export'],
    dashboard_reports: ['read'],
    user_management: [],
    settings: [],
    audit_logs: [],
  },
};

export interface SiteCatalogEntry {
  id: string;
  siteName: string;
  siteCode: string;
}

export const SITE_CATALOG: readonly SiteCatalogEntry[] = [
  { id: 'site-1', siteName: 'Bengaluru Tech Park Hub', siteCode: 'BLR-TP01' },
  { id: 'site-2', siteName: 'Hyderabad Financial District', siteCode: 'HYD-FD02' },
  { id: 'site-3', siteName: 'Pune Hinjewadi Phase II', siteCode: 'PNQ-HW03' },
  { id: 'site-4', siteName: 'Chennai OMR Corridor', siteCode: 'MAA-OMR4' },
] as const;

export const ENTITY_VENDOR_CATALOG = [
  { id: 'ven-1', name: 'Deccan Fleet Logistics' },
  { id: 'ven-2', name: 'Sahyadri Mobility Partners' },
  { id: 'ven-3', name: 'Coromandel Cab Services' },
] as const;

export const ENTITY_SUB_VENDOR_CATALOG = [
  { id: 'sub-1', name: 'Ramesh Transport Associates', parentVendorId: 'ven-1', parentVendorName: 'Deccan Fleet Logistics' },
  { id: 'sub-2', name: 'Imran Shaikh (Individual Owner)', parentVendorId: 'ven-2', parentVendorName: 'Sahyadri Mobility Partners' },
  { id: 'sub-3', name: 'Sri Sai Fleet Owners', parentVendorId: 'ven-1', parentVendorName: 'Deccan Fleet Logistics' },
] as const;

export function normalizeUserRole(rawRole: string | undefined | null): UserRole | null {
  if (!rawRole) return null;
  const cleaned = rawRole.trim();
  if ((ALL_USER_ROLES as readonly string[]).includes(cleaned)) {
    return cleaned as UserRole;
  }
  const lower = cleaned.toLowerCase();
  if (lower === 'operations/admin' || lower === 'operations / admin') return 'Operations Admin';
  if (lower === 'accounts/finance' || lower === 'accounts / finance') return 'Accounts / Finance Team';
  return null;
}

export function resolveCanonicalSiteId(siteIdOrName: string | undefined | null): string | null {
  if (!siteIdOrName) return null;
  const trimmed = siteIdOrName.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'all' || lower === 'all sites') return null;

  const found = SITE_CATALOG.find(
    (s) =>
      s.id.toLowerCase() === lower ||
      s.siteName.toLowerCase() === lower ||
      s.siteCode.toLowerCase() === lower
  );
  return found ? found.id : trimmed;
}

export function resolveSiteDisplayName(siteIdOrName: string): string {
  const canonical = resolveCanonicalSiteId(siteIdOrName);
  const found = SITE_CATALOG.find((s) => s.id === canonical);
  return found ? found.siteName : siteIdOrName;
}

export function resolveVendorMatchTokens(vendorIdOrName: string | undefined | null): string[] {
  if (!vendorIdOrName) return [];
  const trimmed = vendorIdOrName.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const match = ENTITY_VENDOR_CATALOG.find(
    (v) => v.id.toLowerCase() === lower || v.name.toLowerCase() === lower
  );
  return match ? [match.id.toLowerCase(), match.name.toLowerCase()] : [lower];
}

export function resolveSubVendorMatchTokens(subVendorIdOrName: string | undefined | null): string[] {
  if (!subVendorIdOrName) return [];
  const trimmed = subVendorIdOrName.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const match = ENTITY_SUB_VENDOR_CATALOG.find(
    (sv) => sv.id.toLowerCase() === lower || sv.name.toLowerCase() === lower
  );
  return match ? [match.id.toLowerCase(), match.name.toLowerCase()] : [lower];
}

export function isProfileActive(profile: FirestoreUserProfile | null | undefined): boolean {
  return Boolean(profile && profile.active === true && normalizeUserRole(profile.role) !== null);
}

export function hasPermission(
  profile: FirestoreUserProfile | null | undefined,
  module: PermissionModule,
  action: PermissionAction
): boolean {
  if (!isProfileActive(profile) || !profile) return false;
  const role = normalizeUserRole(profile.role);
  if (!role) return false;
  return PERMISSION_MATRIX[role][module].includes(action);
}

export function canAccessPage(
  profile: FirestoreUserProfile | null | undefined,
  pageId: NavPageId
): boolean {
  if (!isProfileActive(profile) || !profile) return false;
  const role = normalizeUserRole(profile.role);
  if (!role) return false;
  const module = PAGE_TO_MODULE[pageId];
  if (!module) return false;
  return PERMISSION_MATRIX[role][module].includes('read');
}

export function canAccessSite(
  profile: FirestoreUserProfile | null | undefined,
  siteIdOrName: string | undefined | null
): boolean {
  if (!isProfileActive(profile) || !profile) return false;
  const role = normalizeUserRole(profile.role);
  if (!role) return false;
  if (role === 'Super Admin') return true;

  const targetSiteId = resolveCanonicalSiteId(siteIdOrName);
  if (!targetSiteId) return false;

  const permittedSiteIds = (profile.siteIds ?? [])
    .map((id) => resolveCanonicalSiteId(id))
    .filter((id): id is string => Boolean(id));

  return permittedSiteIds.includes(targetSiteId);
}

export function canAccessAnySite(
  profile: FirestoreUserProfile | null | undefined,
  siteIdsOrNames: (string | undefined | null)[]
): boolean {
  if (!isProfileActive(profile) || !profile) return false;
  if (normalizeUserRole(profile.role) === 'Super Admin') return true;
  return siteIdsOrNames.some((s) => canAccessSite(profile, s));
}

export function canAccessVendorOwnership(
  profile: FirestoreUserProfile | null | undefined,
  recordVendorIdOrName: string | undefined | null
): boolean {
  if (!isProfileActive(profile) || !profile) return false;
  const role = normalizeUserRole(profile.role);
  if (role !== 'Vendor') return true;
  if (!profile.vendorId || !recordVendorIdOrName) return false;
  const userTokens = resolveVendorMatchTokens(profile.vendorId);
  const recordTokens = resolveVendorMatchTokens(recordVendorIdOrName);
  return userTokens.some((t) => recordTokens.includes(t));
}

export function canAccessSubVendorOwnership(
  profile: FirestoreUserProfile | null | undefined,
  recordSubVendorIdOrName: string | undefined | null
): boolean {
  if (!isProfileActive(profile) || !profile) return false;
  const role = normalizeUserRole(profile.role);
  if (role !== 'Sub-Vendor') return true;
  if (!profile.subVendorId || !recordSubVendorIdOrName) return false;
  const userTokens = resolveSubVendorMatchTokens(profile.subVendorId);
  const recordTokens = resolveSubVendorMatchTokens(recordSubVendorIdOrName);
  return userTokens.some((t) => recordTokens.includes(t));
}

export interface RecordAccessScope {
  siteIdOrName?: string | null;
  siteIdsOrNames?: (string | null | undefined)[];
  vendorIdOrName?: string | null;
  subVendorIdOrName?: string | null;
  ownershipType?:
    | 'COMPANY_OWNED'
    | 'VENDOR_OWNED'
    | 'SUBVENDOR_OWNED'
    | 'OWNED_BY_VENDOR'
    | 'OWNED_BY_SUBVENDOR'
    | 'Vendor'
    | 'Sub-Vendor'
    | 'Company'
    | null;
  ownerType?:
    | 'COMPANY_OWNED'
    | 'VENDOR_OWNED'
    | 'SUBVENDOR_OWNED'
    | 'OWNED_BY_VENDOR'
    | 'OWNED_BY_SUBVENDOR'
    | 'Vendor'
    | 'Sub-Vendor'
    | 'Company';
  vendorAccessAuthorized?: boolean;
  ownerName?: string | null;
}

export function canAccessRecord(
  profile: FirestoreUserProfile | null | undefined,
  module: PermissionModule,
  action: PermissionAction,
  scope: RecordAccessScope
): boolean {
  if (!hasPermission(profile, module, action) || !profile) return false;
  const role = normalizeUserRole(profile.role);
  if (!role) return false;
  if (role === 'Super Admin') return true;

  // Site boundary validation
  if (scope.siteIdsOrNames && scope.siteIdsOrNames.length > 0) {
    if (!canAccessAnySite(profile, scope.siteIdsOrNames)) {
      return false;
    }
  } else if (scope.siteIdOrName) {
    if (!canAccessSite(profile, scope.siteIdOrName)) {
      return false;
    }
  } else if (role !== 'Vendor' && role !== 'Sub-Vendor') {
    // Internal non-Super-Admin roles require explicit site scope
    if ((profile.siteIds ?? []).length === 0) return false;
  }

  const resolvedOwnerType = scope.ownershipType ?? scope.ownerType;
  const isSubOwned =
    resolvedOwnerType === 'SUBVENDOR_OWNED' ||
    resolvedOwnerType === 'OWNED_BY_SUBVENDOR' ||
    resolvedOwnerType === 'Sub-Vendor';
  const isVendorOwned =
    resolvedOwnerType === 'VENDOR_OWNED' ||
    resolvedOwnerType === 'OWNED_BY_VENDOR' ||
    resolvedOwnerType === 'Vendor';

  // Vendor isolation (sites do not carry vendorId ownership)
  // Vendors do NOT automatically access sub-vendor private cabs unless explicitly authorized
  if (role === 'Vendor' && module !== 'organizations_sites') {
    if (module === 'cabs' && isSubOwned && scope.vendorAccessAuthorized !== true) {
      return false;
    }
    const candidateVendor = scope.vendorIdOrName ?? (isVendorOwned ? scope.ownerName : null);
    if (!canAccessVendorOwnership(profile, candidateVendor)) {
      return false;
    }
  }

  // Sub-Vendor isolation (sites do not carry subVendorId ownership)
  if (role === 'Sub-Vendor' && module !== 'organizations_sites') {
    if (module === 'cabs' && !isSubOwned && Boolean(resolvedOwnerType)) {
      return false;
    }
    const candidateSubVendor = scope.subVendorIdOrName ?? (isSubOwned ? scope.ownerName : null);
    if (!canAccessSubVendorOwnership(profile, candidateSubVendor)) {
      return false;
    }
  }

  return true;
}

export function getAllowedModuleRoles(module: PermissionModule): UserRole[] {
  return ALL_USER_ROLES.filter((role) => PERMISSION_MATRIX[role][module].includes('read'));
}

export interface UserAssignmentDraft {
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  siteIds: string[];
  vendorId?: string | null;
  subVendorId?: string | null;
  active: boolean;
}

export interface UserValidationResult {
  valid: boolean;
  error?: string;
}

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateUserAssignment(
  actorProfile: FirestoreUserProfile | null | undefined,
  draft: UserAssignmentDraft,
  existingProfiles: FirestoreUserProfile[],
  isEdit: boolean
): UserValidationResult {
  if (!isProfileActive(actorProfile) || normalizeUserRole(actorProfile?.role) !== 'Super Admin') {
    return { valid: false, error: 'Only an active Super Admin can create or modify user permissions.' };
  }

  const uid = draft.uid.trim();
  const fullName = draft.fullName.trim();
  const email = draft.email.trim().toLowerCase();

  if (!VALID_UID_REGEX.test(uid)) {
    return {
      valid: false,
      error: 'Firebase Auth UID must be 4–128 characters using letters, numbers, underscores, or hyphens.',
    };
  }
  if (fullName.length < 2 || fullName.length > 120) {
    return { valid: false, error: 'Full name must be between 2 and 120 characters.' };
  }
  if (!VALID_EMAIL_REGEX.test(email)) {
    return { valid: false, error: 'Enter a valid Gmail / email address.' };
  }

  const role = normalizeUserRole(draft.role);
  if (!role) {
    return { valid: false, error: 'Select one of the 6 valid application roles.' };
  }

  // Prevent duplicate profiles by UID or Email
  if (!isEdit && existingProfiles.some((u) => u.uid === uid)) {
    return { valid: false, error: `A user profile already exists for UID "${uid}".` };
  }
  if (
    existingProfiles.some(
      (u) => u.email.trim().toLowerCase() === email && (!isEdit || u.uid !== uid)
    )
  ) {
    return { valid: false, error: `Email "${email}" is already assigned to another user profile.` };
  }

  // Protect Super Admin against accidental self-demotion or self-deactivation
  if (actorProfile && uid === actorProfile.uid) {
    if (role !== 'Super Admin') {
      return { valid: false, error: 'You cannot demote your own active Super Admin role.' };
    }
    if (!draft.active) {
      return { valid: false, error: 'You cannot deactivate your own active Super Admin account.' };
    }
  }

  const normalizedSites = Array.from(
    new Set(
      (draft.siteIds ?? [])
        .map((s) => resolveCanonicalSiteId(s))
        .filter((s): s is string => Boolean(s))
    )
  );

  if (role !== 'Super Admin' && normalizedSites.length === 0) {
    return {
      valid: false,
      error: `Assign at least one permitted site for role "${role}".`,
    };
  }

  if (role === 'Vendor') {
    if (!draft.vendorId?.trim()) {
      return { valid: false, error: 'Vendor users must be linked to a valid Vendor account.' };
    }
    if (draft.subVendorId?.trim()) {
      return { valid: false, error: 'Vendor users cannot also be mapped to a Sub-Vendor ID.' };
    }
  }

  if (role === 'Sub-Vendor') {
    if (!draft.subVendorId?.trim()) {
      return { valid: false, error: 'Sub-Vendor users must be linked to a valid Sub-Vendor account.' };
    }
    if (draft.vendorId?.trim()) {
      return { valid: false, error: 'Sub-Vendor users cannot also be mapped to a Vendor ID.' };
    }
  }

  if (role !== 'Vendor' && role !== 'Sub-Vendor' && (draft.vendorId?.trim() || draft.subVendorId?.trim())) {
    return {
      valid: false,
      error: 'Only Vendor and Sub-Vendor roles can carry vendorId or subVendorId account links.',
    };
  }

  return { valid: true };
}
