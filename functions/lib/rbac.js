"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PERMISSION_MATRIX = void 0;
exports.isValidCanonicalRole = isValidCanonicalRole;
exports.authorizePrincipalAction = authorizePrincipalAction;
const ALL_ACTIONS = [
    'read',
    'create',
    'update',
    'delete',
    'approve',
    'issue',
    'export',
];
exports.PERMISSION_MATRIX = {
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
        rate_cards: ['read', 'create', 'update', 'export'],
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
function isValidCanonicalRole(role) {
    return typeof role === 'string' && Object.prototype.hasOwnProperty.call(exports.PERMISSION_MATRIX, role);
}
function authorizePrincipalAction(profile, target) {
    if (!profile) {
        return { allowed: false, reason: 'Unauthenticated or missing user profile.' };
    }
    if (profile.active !== true) {
        return { allowed: false, reason: 'User account is deactivated.' };
    }
    if (!isValidCanonicalRole(profile.role)) {
        return { allowed: false, reason: 'Unrecognized role.' };
    }
    const allowedActions = exports.PERMISSION_MATRIX[profile.role][target.module] ?? [];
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
    }
    else if (permittedSites.length === 0) {
        return { allowed: false, reason: 'User has no assigned sites.' };
    }
    if (profile.role === 'Vendor' && target.module !== 'organizations_sites') {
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
//# sourceMappingURL=rbac.js.map