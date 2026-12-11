export type CanonicalRole =
  | 'Super Admin'
  | 'Operations Admin'
  | 'Site Manager'
  | 'Accounts / Finance Team'
  | 'Vendor'
  | 'Sub-Vendor';

export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'issue'
  | 'export';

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

export interface UserAccessProfile {
  uid: string;
  fullName: string;
  email: string;
  role: CanonicalRole;
  siteIds: string[];
  vendorId?: string | null;
  subVendorId?: string | null;
  active: boolean;
}

export interface AuthorizationTarget {
  module: PermissionModule;
  action: PermissionAction;
  siteId?: string | null;
  vendorId?: string | null;
  subVendorId?: string | null;
  ownershipType?: string | null;
  vendorAccessAuthorized?: boolean;
  cabOwnerSubVendorId?: string | null;
  cabSiteIds?: string[] | null;
}

const ALL_ACTIONS: PermissionAction[] = [
  'read',
  'create',
  'update',
  'delete',
  'approve',
  'issue',
  'export',
];

export const PERMISSION_MATRIX: Record<CanonicalRole, Record<PermissionModule, PermissionAction[]>> = {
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

export function isValidCanonicalRole(role: unknown): role is CanonicalRole {
  return typeof role === 'string' && Object.prototype.hasOwnProperty.call(PERMISSION_MATRIX, role);
}

export function authorizePrincipalAction(
  profile: UserAccessProfile | null | undefined,
  target: AuthorizationTarget
): { allowed: boolean; reason?: string } {
  if (!profile) {
    return { allowed: false, reason: 'Unauthenticated or missing user profile.' };
  }
  if (profile.active !== true) {
    return { allowed: false, reason: 'User account is deactivated.' };
  }
  if (!isValidCanonicalRole(profile.role)) {
    return { allowed: false, reason: 'Unrecognized role.' };
  }

  const allowedActions = PERMISSION_MATRIX[profile.role][target.module] ?? [];
  if (!allowedActions.includes(target.action)) {
    return {
      allowed: false,
      reason: `Role "${profile.role}" lacks "${target.action}" permission on "${target.module}".`,
    };
  }

  if (profile.role === 'Super Admin') {
    return { allowed: true };
  }

  const permittedSites = Array.isArray(profile.siteIds) ? profile.siteIds : [];
  if (target.siteId) {
    if (!permittedSites.includes(target.siteId)) {
      return {
        allowed: false,
        reason: `Access denied for unassigned site "${target.siteId}".`,
      };
    }
  } else if (permittedSites.length === 0) {
    return { allowed: false, reason: 'User has no assigned sites.' };
  }

  if (profile.role === 'Vendor' && target.module !== 'organizations_sites') {
    const isSubOwned =
      target.ownershipType === 'SUBVENDOR_OWNED' ||
      target.ownershipType === 'OWNED_BY_SUBVENDOR' ||
      target.ownershipType === 'Sub-Vendor';
    if (target.module === 'cabs' && isSubOwned && target.vendorAccessAuthorized !== true) {
      return {
        allowed: false,
        reason: 'Vendor cannot access private sub-vendor cabs unless explicitly authorized.',
      };
    }
    if (!profile.vendorId || !target.vendorId || profile.vendorId !== target.vendorId) {
      return { allowed: false, reason: 'Vendor access denied for non-owned vendorId.' };
    }
  }

  if (profile.role === 'Sub-Vendor' && target.module !== 'organizations_sites') {
    if (!profile.subVendorId || !target.subVendorId || profile.subVendorId !== target.subVendorId) {
      return { allowed: false, reason: 'Sub-Vendor access denied for non-owned subVendorId.' };
    }
    if (target.module === 'daily_expenses' && target.action === 'create') {
      if (!target.cabOwnerSubVendorId || target.cabOwnerSubVendorId !== profile.subVendorId) {
        return {
          allowed: false,
          reason: 'Sub-Vendor cannot submit expenses for a cab owned by another operator.',
        };
      }
      if (target.siteId && Array.isArray(target.cabSiteIds) && !target.cabSiteIds.includes(target.siteId)) {
        return {
          allowed: false,
          reason: 'Cab is not authorized for the target operating site.',
        };
      }
    }
  }

  return { allowed: true };
}
