/**
 * Server-side least-privilege RBAC Policy Engine mirroring src/security/permissions.ts,
 * functions/src/rbac.ts, and firestore.rules.
 */

export const ALL_ROLES = Object.freeze([
  'Super Admin',
  'Operations Admin',
  'Site Manager',
  'Accounts / Finance Team',
  'Vendor',
  'Sub-Vendor',
]);

const ALL_ACTIONS = ['read', 'create', 'update', 'delete', 'approve', 'issue', 'export'];

export const PERMISSION_MATRIX = Object.freeze({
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
});

export function normalizeRole(rawRole) {
  if (typeof rawRole !== 'string') return null;
  const trimmed = rawRole.trim();
  if (Object.prototype.hasOwnProperty.call(PERMISSION_MATRIX, trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'operations/admin' || lower === 'operations / admin') return 'Operations Admin';
  if (lower === 'accounts/finance' || lower === 'accounts / finance') return 'Accounts / Finance Team';
  return null;
}

export function evaluateRbacAuthorization(principal, target) {
  if (!principal || !principal.uid) {
    return { allowed: false, status: 401, reason: 'Authentication required.' };
  }
  if (principal.emailVerified !== true) {
    return { allowed: false, status: 403, reason: 'Verified Gmail / email required.' };
  }
  if (principal.active !== true) {
    return { allowed: false, status: 403, reason: 'User account is deactivated.' };
  }

  const role = normalizeRole(principal.role);
  if (!role) {
    return { allowed: false, status: 403, reason: 'Invalid user role.' };
  }

  const moduleName = target?.module;
  const action = target?.action;
  if (!moduleName || !action || !Object.prototype.hasOwnProperty.call(PERMISSION_MATRIX[role], moduleName)) {
    return { allowed: false, status: 400, reason: 'Unknown RBAC module or action.' };
  }

  const allowedActions = PERMISSION_MATRIX[role][moduleName];
  if (!allowedActions.includes(action)) {
    return {
      allowed: false,
      status: 403,
      reason: `Role "${role}" is not permitted to "${action}" on "${moduleName}".`,
    };
  }

  if (role === 'Super Admin') {
    return { allowed: true, status: 200, role };
  }

  const permittedSites = Array.isArray(principal.siteIds) ? principal.siteIds : [];
  if (target.siteId) {
    if (!permittedSites.includes(target.siteId)) {
      return {
        allowed: false,
        status: 403,
        reason: `Site access denied for "${target.siteId}".`,
      };
    }
  } else if (target.siteIds && Array.isArray(target.siteIds)) {
    if (!target.siteIds.some((id) => permittedSites.includes(id))) {
      return {
        allowed: false,
        status: 403,
        reason: 'User is not assigned to any matching site on this record.',
      };
    }
  } else if (permittedSites.length === 0) {
    return {
      allowed: false,
      status: 403,
      reason: 'User has no assigned site permissions.',
    };
  }

  if (role === 'Vendor' && moduleName !== 'organizations_sites') {
    const targetOwnerType = normalizeCabOwnershipType(target.ownershipType ?? target.ownerType);
    if (moduleName === 'cabs' && targetOwnerType === 'SUBVENDOR_OWNED' && target.vendorAccessAuthorized !== true) {
      return {
        allowed: false,
        status: 403,
        reason: 'Vendor cannot access private sub-vendor cabs unless explicitly authorized.',
      };
    }
    if (!principal.vendorId || !target.vendorId || principal.vendorId !== target.vendorId) {
      return {
        allowed: false,
        status: 403,
        reason: 'Vendor isolation denied access to non-owned vendor record.',
      };
    }
  }

  if (role === 'Sub-Vendor' && moduleName !== 'organizations_sites') {
    if (!principal.subVendorId || !target.subVendorId || principal.subVendorId !== target.subVendorId) {
      return {
        allowed: false,
        status: 403,
        reason: 'Sub-Vendor isolation denied access to non-owned sub-vendor record.',
      };
    }
    if (moduleName === 'daily_expenses' && action === 'create') {
      if (!target.cabOwnerSubVendorId || target.cabOwnerSubVendorId !== principal.subVendorId) {
        return {
          allowed: false,
          status: 403,
          reason: 'Sub-Vendor cannot submit expenses against another operator cab.',
        };
      }
      if (target.siteId && Array.isArray(target.cabSiteIds) && !target.cabSiteIds.includes(target.siteId)) {
        return {
          allowed: false,
          status: 403,
          reason: 'Cab is not permitted for the selected site.',
        };
      }
    }
  }

  return { allowed: true, status: 200, role };
}

export function validateRoleAssignmentRequest(actorProfile, targetProfile) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { allowed: false, status: 403, reason: 'Only an active Super Admin can modify user permissions.' };
  }

  const nextRole = normalizeRole(targetProfile?.role);
  if (!nextRole) {
    return { allowed: false, status: 400, reason: 'Invalid role assignment.' };
  }

  if (targetProfile.uid === actorProfile.uid && (nextRole !== 'Super Admin' || targetProfile.active !== true)) {
    return { allowed: false, status: 403, reason: 'Cannot self-demote or self-deactivate Super Admin.' };
  }

  if (nextRole !== 'Super Admin' && (!Array.isArray(targetProfile.siteIds) || targetProfile.siteIds.length === 0)) {
    return { allowed: false, status: 400, reason: 'Assign at least one siteId for non-Super-Admin roles.' };
  }

  if (nextRole === 'Vendor' && (!targetProfile.vendorId || targetProfile.subVendorId)) {
    return { allowed: false, status: 400, reason: 'Vendor accounts require vendorId only.' };
  }
  if (nextRole === 'Sub-Vendor' && (!targetProfile.subVendorId || targetProfile.vendorId)) {
    return { allowed: false, status: 400, reason: 'Sub-Vendor accounts require subVendorId only.' };
  }

  return { allowed: true, status: 200 };
}

export function validateSitePayload(actorProfile, payload, existingSites = [], isEdit = false) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { valid: false, status: 403, error: 'Only an active Super Admin can manage operating sites.' };
  }

  const siteName = typeof payload?.siteName === 'string' ? payload.siteName.trim() : '';
  const siteCode = typeof payload?.siteCode === 'string' ? payload.siteCode.trim().toUpperCase() : '';
  const siteId = typeof payload?.siteId === 'string' ? payload.siteId.trim() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim() : '';

  if (siteName.length < 2 || siteName.length > 120) {
    return { valid: false, status: 400, error: 'Site Name must be between 2 and 120 characters.' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(siteCode)) {
    return {
      valid: false,
      status: 400,
      error: 'Site Code must be 2–32 characters using uppercase letters, numbers, hyphens, or underscores.',
    };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, status: 400, error: 'Enter a valid site contact email address.' };
  }

  const dup = existingSites.find(
    (s) =>
      String(s.siteCode ?? '').trim().toUpperCase() === siteCode &&
      (!isEdit || (s.id !== siteId && s.siteId !== siteId))
  );
  if (dup) {
    return {
      valid: false,
      status: 409,
      error: `Duplicate Site Code "${siteCode}" is already assigned to "${dup.siteName}".`,
    };
  }

  return { valid: true, status: 200, normalizedSiteCode: siteCode };
}

export function checkSiteDeleteSafety(actorProfile, siteId, linkedCounts = {}) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { allowed: false, status: 403, reason: 'Only an active Super Admin can delete a site.' };
  }
  if (!siteId) {
    return { allowed: false, status: 400, reason: 'Missing siteId.' };
  }
  const blockingEntries = Object.entries(linkedCounts).filter(([, count]) => Number(count) > 0);
  if (blockingEntries.length > 0) {
    const summary = blockingEntries.map(([label, count]) => `${count} ${label}`).join(', ');
    return {
      allowed: false,
      status: 409,
      reason: `Cannot delete site linked to historical records (${summary}). Deactivate the site instead.`,
    };
  }
  return { allowed: true, status: 200 };
}

export function validateClientPayload(actorProfile, payload, existingClients = [], isEdit = false) {
  if (!actorProfile || actorProfile.active !== true) {
    return { valid: false, status: 403, error: 'Active authenticated account is required.' };
  }
  const role = normalizeRole(actorProfile.role);
  if (!role) {
    return { valid: false, status: 403, error: 'Invalid user role.' };
  }
  const requiredAction = isEdit ? 'update' : 'create';
  if (!PERMISSION_MATRIX[role].clients.includes(requiredAction)) {
    return {
      valid: false,
      status: 403,
      error: `Role "${role}" is not authorized to ${requiredAction} client master records.`,
    };
  }

  const clientId = typeof payload?.clientId === 'string' ? payload.clientId.trim() : '';
  const clientName = typeof payload?.clientName === 'string' ? payload.clientName.trim() : '';
  const clientCode =
    typeof payload?.clientCode === 'string' ? payload.clientCode.trim().toUpperCase() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim() : '';
  const billingEmail = typeof payload?.billingEmail === 'string' ? payload.billingEmail.trim() : '';
  const mobileNumber = typeof payload?.mobileNumber === 'string' ? payload.mobileNumber.trim() : '';
  const pincode = typeof payload?.pincode === 'string' ? payload.pincode.trim() : '';
  const siteIds = Array.isArray(payload?.siteIds)
    ? Array.from(new Set(payload.siteIds.filter((s) => typeof s === 'string' && s.trim().length > 0)))
    : [];

  if (clientName.length < 2 || clientName.length > 140) {
    return { valid: false, status: 400, error: 'Client Name is required (2–140 characters).' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(clientCode)) {
    return {
      valid: false,
      status: 400,
      error: 'Client Code must be 2–32 characters using uppercase letters, numbers, hyphens, or underscores.',
    };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, status: 400, error: 'Primary email address format is invalid.' };
  }
  if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) {
    return { valid: false, status: 400, error: 'Billing email address format is invalid.' };
  }
  if (mobileNumber && !/^[+0-9()\s-]{6,24}$/.test(mobileNumber)) {
    return { valid: false, status: 400, error: 'Mobile number format is invalid.' };
  }
  if (pincode && !/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    return { valid: false, status: 400, error: 'Pincode / postal code format is invalid.' };
  }
  if (siteIds.length === 0) {
    return { valid: false, status: 400, error: 'Select at least one linked operating site.' };
  }

  // Operations Admin site scope enforcement
  if (role !== 'Super Admin') {
    const actorSites = Array.isArray(actorProfile.siteIds) ? actorProfile.siteIds : [];
    const unauthorizedSites = siteIds.filter((sid) => !actorSites.includes(sid));
    if (!isEdit && unauthorizedSites.length > 0) {
      return {
        valid: false,
        status: 403,
        error: `Cannot assign client to unauthorized site(s): ${unauthorizedSites.join(', ')}.`,
      };
    }
    if (!siteIds.some((sid) => actorSites.includes(sid))) {
      return {
        valid: false,
        status: 403,
        error: 'Client must include at least one site assigned to your profile.',
      };
    }
  }

  const dupCode = existingClients.find(
    (c) =>
      String(c.clientCode ?? '').trim().toUpperCase() === clientCode &&
      (!isEdit || (c.id !== clientId && c.clientId !== clientId))
  );
  if (dupCode) {
    return {
      valid: false,
      status: 409,
      error: `Duplicate Client Code "${clientCode}" already belongs to "${dupCode.clientName}".`,
    };
  }

  const normalizedName = clientName.toLowerCase();
  const normalizedGst =
    typeof payload?.gstNumber === 'string' ? payload.gstNumber.trim().toUpperCase() : '';
  const potentialDuplicate = existingClients.find((c) => {
    if (isEdit && (c.id === clientId || c.clientId === clientId)) return false;
    const sameName = String(c.clientName ?? '').trim().toLowerCase() === normalizedName;
    const sameGst =
      normalizedGst &&
      String(c.gstNumber ?? '').trim().toUpperCase() === normalizedGst;
    return sameName || sameGst;
  });

  return {
    valid: true,
    status: 200,
    normalizedClientCode: clientCode,
    duplicateWarning: potentialDuplicate
      ? `Possible duplicate client: "${potentialDuplicate.clientName}" (${potentialDuplicate.clientCode}).`
      : null,
  };
}

export function checkClientDeleteSafety(actorProfile, clientId, linkedCounts = {}) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { allowed: false, status: 403, reason: 'Only an active Super Admin can delete a client.' };
  }
  if (!clientId) {
    return { allowed: false, status: 400, reason: 'Missing clientId.' };
  }
  const blockers = Object.entries(linkedCounts).filter(([, count]) => Number(count) > 0);
  if (blockers.length > 0) {
    const summary = blockers.map(([label, count]) => `${count} ${label}`).join(', ');
    return {
      allowed: false,
      status: 409,
      reason: `Cannot delete client linked to historical records (${summary}). Deactivate the client instead.`,
    };
  }
  return { allowed: true, status: 200 };
}

function validateSiteAssignmentList(actorProfile, siteIds, activeSiteIds, isEdit) {
  const cleaned = Array.isArray(siteIds)
    ? Array.from(new Set(siteIds.filter((s) => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim())))
    : [];
  if (cleaned.length === 0) {
    return { valid: false, status: 400, error: 'Select at least one permitted operating site.' };
  }

  if (Array.isArray(activeSiteIds) && activeSiteIds.length > 0) {
    const inactiveOrUnknown = cleaned.filter((sid) => !activeSiteIds.includes(sid));
    if (inactiveOrUnknown.length > 0) {
      return {
        valid: false,
        status: 400,
        error: `Cannot assign inactive or unknown site(s): ${inactiveOrUnknown.join(', ')}.`,
      };
    }
  }

  const role = normalizeRole(actorProfile.role);
  if (role !== 'Super Admin') {
    const actorSites = Array.isArray(actorProfile.siteIds) ? actorProfile.siteIds : [];
    const unauthorized = cleaned.filter((sid) => !actorSites.includes(sid));
    if (!isEdit && unauthorized.length > 0) {
      return {
        valid: false,
        status: 403,
        error: `Cannot assign unauthorized site(s): ${unauthorized.join(', ')}.`,
      };
    }
    if (!cleaned.some((sid) => actorSites.includes(sid))) {
      return {
        valid: false,
        status: 403,
        error: 'Assignment must include at least one site permitted for your profile.',
      };
    }
  }

  return { valid: true, normalizedSiteIds: cleaned };
}

export function validateVendorPayload(
  actorProfile,
  payload,
  existingVendors = [],
  activeSiteIds = [],
  isEdit = false
) {
  if (!actorProfile || actorProfile.active !== true) {
    return { valid: false, status: 403, error: 'Active authenticated account is required.' };
  }
  const role = normalizeRole(actorProfile.role);
  if (!role || !PERMISSION_MATRIX[role].vendors_sub_vendors.includes(isEdit ? 'update' : 'create')) {
    return {
      valid: false,
      status: 403,
      error: `Role "${role ?? 'unknown'}" is not authorized to ${isEdit ? 'update' : 'create'} vendor master records.`,
    };
  }

  const vendorId = typeof payload?.vendorId === 'string' ? payload.vendorId.trim() : '';
  const vendorName = typeof payload?.vendorName === 'string' ? payload.vendorName.trim() : '';
  const vendorCode =
    typeof payload?.vendorCode === 'string' ? payload.vendorCode.trim().toUpperCase() : '';
  const contactPerson =
    typeof payload?.contactPerson === 'string' ? payload.contactPerson.trim() : '';
  const mobileNumber =
    typeof payload?.mobileNumber === 'string' ? payload.mobileNumber.trim() : '';
  const alternateMobile =
    typeof payload?.alternateMobile === 'string' ? payload.alternateMobile.trim() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim() : '';
  const pincode = typeof payload?.pincode === 'string' ? payload.pincode.trim() : '';

  if (vendorName.length < 2 || vendorName.length > 140) {
    return { valid: false, status: 400, error: 'Vendor Name is required (2–140 characters).' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(vendorCode)) {
    return {
      valid: false,
      status: 400,
      error: 'Vendor Code is required (2–32 uppercase letters, numbers, hyphens, or underscores).',
    };
  }
  if (contactPerson.length < 2 || contactPerson.length > 120) {
    return { valid: false, status: 400, error: 'Contact Person is required (2–120 characters).' };
  }
  if (!/^[+0-9()\s-]{6,24}$/.test(mobileNumber)) {
    return { valid: false, status: 400, error: 'Valid Mobile Number is required (6–24 characters).' };
  }
  if (alternateMobile && !/^[+0-9()\s-]{6,24}$/.test(alternateMobile)) {
    return { valid: false, status: 400, error: 'Alternate mobile number format is invalid.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, status: 400, error: 'Email address format is invalid.' };
  }
  if (pincode && !/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    return { valid: false, status: 400, error: 'Pincode format is invalid.' };
  }

  const siteCheck = validateSiteAssignmentList(
    actorProfile,
    payload?.permittedSiteIds ?? payload?.siteIds,
    activeSiteIds,
    isEdit
  );
  if (!siteCheck.valid) {
    return { valid: false, status: siteCheck.status, error: siteCheck.error };
  }

  const dupCode = existingVendors.find(
    (v) =>
      String(v.vendorCode ?? '').trim().toUpperCase() === vendorCode &&
      (!isEdit || (v.id !== vendorId && v.vendorId !== vendorId))
  );
  if (dupCode) {
    return {
      valid: false,
      status: 409,
      error: `Duplicate Vendor Code "${vendorCode}" already belongs to "${dupCode.vendorName}".`,
    };
  }

  const normalizedName = vendorName.toLowerCase();
  const normalizedPhone = mobileNumber.replace(/\D/g, '');
  const potentialDup = existingVendors.find((v) => {
    if (isEdit && (v.id === vendorId || v.vendorId === vendorId)) return false;
    const sameName = String(v.vendorName ?? '').trim().toLowerCase() === normalizedName;
    const vPhone = String(v.mobileNumber ?? v.phone ?? '').replace(/\D/g, '');
    const samePhone = Boolean(
      normalizedPhone &&
        vPhone &&
        (normalizedPhone === vPhone ||
          (normalizedPhone.length >= 10 &&
            vPhone.length >= 10 &&
            normalizedPhone.slice(-10) === vPhone.slice(-10)))
    );
    return sameName || samePhone;
  });

  return {
    valid: true,
    status: 200,
    normalizedVendorCode: vendorCode,
    normalizedSiteIds: siteCheck.normalizedSiteIds,
    duplicateWarning: potentialDup
      ? `Possible duplicate vendor detected: "${potentialDup.vendorName}" (${potentialDup.vendorCode}).`
      : null,
  };
}

export function checkVendorDeleteSafety(actorProfile, vendorId, linkedCounts = {}) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { allowed: false, status: 403, reason: 'Only an active Super Admin can delete a vendor.' };
  }
  if (!vendorId) {
    return { allowed: false, status: 400, reason: 'Missing vendorId.' };
  }
  const blockers = Object.entries(linkedCounts).filter(([, count]) => Number(count) > 0);
  if (blockers.length > 0) {
    const summary = blockers.map(([label, count]) => `${count} ${label}`).join(', ');
    return {
      allowed: false,
      status: 409,
      reason: `Cannot delete vendor linked to historical records (${summary}). Deactivate the vendor instead.`,
    };
  }
  return { allowed: true, status: 200 };
}

export function normalizeOwnershipEnum(rawType) {
  if (rawType === 'SINGLE_CAB_OWNER' || rawType === 'Single Cab Owner') return 'SINGLE_CAB_OWNER';
  if (rawType === 'MULTI_CAB_OWNER' || rawType === 'Multi-Cab Owner') return 'MULTI_CAB_OWNER';
  return null;
}

export function validateSubVendorPayload(
  actorProfile,
  payload,
  existingSubVendors = [],
  activeSiteIds = [],
  isEdit = false
) {
  if (!actorProfile || actorProfile.active !== true) {
    return { valid: false, status: 403, error: 'Active authenticated account is required.' };
  }
  const role = normalizeRole(actorProfile.role);
  if (!role || !PERMISSION_MATRIX[role].vendors_sub_vendors.includes(isEdit ? 'update' : 'create')) {
    return {
      valid: false,
      status: 403,
      error: `Role "${role ?? 'unknown'}" is not authorized to ${isEdit ? 'update' : 'create'} sub-vendor master records.`,
    };
  }

  const subVendorId = typeof payload?.subVendorId === 'string' ? payload.subVendorId.trim() : '';
  const subVendorName =
    typeof payload?.subVendorName === 'string' ? payload.subVendorName.trim() : '';
  const subVendorCode =
    typeof payload?.subVendorCode === 'string' ? payload.subVendorCode.trim().toUpperCase() : '';
  const ownershipType = normalizeOwnershipEnum(payload?.ownershipType);
  const contactPerson =
    typeof payload?.contactPerson === 'string'
      ? payload.contactPerson.trim()
      : typeof payload?.contactName === 'string'
        ? payload.contactName.trim()
        : '';
  const mobileNumber =
    typeof payload?.mobileNumber === 'string'
      ? payload.mobileNumber.trim()
      : typeof payload?.phone === 'string'
        ? payload.phone.trim()
        : '';
  const alternateMobile =
    typeof payload?.alternateMobile === 'string' ? payload.alternateMobile.trim() : '';
  const email = typeof payload?.email === 'string' ? payload.email.trim() : '';
  const pincode = typeof payload?.pincode === 'string' ? payload.pincode.trim() : '';

  if (subVendorName.length < 2 || subVendorName.length > 140) {
    return { valid: false, status: 400, error: 'Sub-Vendor Name is required (2–140 characters).' };
  }
  if (!/^[A-Z0-9_-]{2,32}$/.test(subVendorCode)) {
    return {
      valid: false,
      status: 400,
      error: 'Sub-Vendor Code is required (2–32 uppercase letters, numbers, hyphens, or underscores).',
    };
  }
  if (!ownershipType) {
    return {
      valid: false,
      status: 400,
      error: 'Ownership Type must be SINGLE_CAB_OWNER or MULTI_CAB_OWNER.',
    };
  }
  if (contactPerson.length < 2 || contactPerson.length > 120) {
    return { valid: false, status: 400, error: 'Contact Person is required (2–120 characters).' };
  }
  if (!/^[+0-9()\s-]{6,24}$/.test(mobileNumber)) {
    return { valid: false, status: 400, error: 'Valid Mobile Number is required (6–24 characters).' };
  }
  if (alternateMobile && !/^[+0-9()\s-]{6,24}$/.test(alternateMobile)) {
    return { valid: false, status: 400, error: 'Alternate mobile number format is invalid.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, status: 400, error: 'Email address format is invalid.' };
  }
  if (pincode && !/^[A-Za-z0-9\s-]{4,12}$/.test(pincode)) {
    return { valid: false, status: 400, error: 'Pincode format is invalid.' };
  }

  const siteCheck = validateSiteAssignmentList(
    actorProfile,
    payload?.permittedSiteIds ?? payload?.siteIds,
    activeSiteIds,
    isEdit
  );
  if (!siteCheck.valid) {
    return { valid: false, status: siteCheck.status, error: siteCheck.error };
  }

  const dupCode = existingSubVendors.find(
    (sv) =>
      String(sv.subVendorCode ?? '').trim().toUpperCase() === subVendorCode &&
      (!isEdit || (sv.id !== subVendorId && sv.subVendorId !== subVendorId))
  );
  if (dupCode) {
    return {
      valid: false,
      status: 409,
      error: `Duplicate Sub-Vendor Code "${subVendorCode}" already belongs to "${dupCode.subVendorName}".`,
    };
  }

  const normalizedName = subVendorName.toLowerCase();
  const normalizedPhone = mobileNumber.replace(/\D/g, '');
  const potentialDup = existingSubVendors.find((sv) => {
    if (isEdit && (sv.id === subVendorId || sv.subVendorId === subVendorId)) return false;
    const sameName = String(sv.subVendorName ?? '').trim().toLowerCase() === normalizedName;
    const svPhone = String(sv.mobileNumber ?? sv.phone ?? '').replace(/\D/g, '');
    const samePhone = Boolean(
      normalizedPhone &&
        svPhone &&
        (normalizedPhone === svPhone ||
          (normalizedPhone.length >= 10 &&
            svPhone.length >= 10 &&
            normalizedPhone.slice(-10) === svPhone.slice(-10)))
    );
    return sameName || samePhone;
  });

  return {
    valid: true,
    status: 200,
    normalizedSubVendorCode: subVendorCode,
    normalizedOwnershipType: ownershipType,
    normalizedSiteIds: siteCheck.normalizedSiteIds,
    duplicateWarning: potentialDup
      ? `Possible duplicate sub-vendor detected: "${potentialDup.subVendorName}" (${potentialDup.subVendorCode ?? potentialDup.id}).`
      : null,
  };
}

export function checkSubVendorDeleteSafety(actorProfile, subVendorId, linkedCounts = {}) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { allowed: false, status: 403, reason: 'Only an active Super Admin can delete a sub-vendor.' };
  }
  if (!subVendorId) {
    return { allowed: false, status: 400, reason: 'Missing subVendorId.' };
  }
  const blockers = Object.entries(linkedCounts).filter(([, count]) => Number(count) > 0);
  if (blockers.length > 0) {
    const summary = blockers.map(([label, count]) => `${count} ${label}`).join(', ');
    return {
      allowed: false,
      status: 409,
      reason: `Cannot delete sub-vendor linked to historical records (${summary}). Deactivate the sub-vendor instead.`,
    };
  }
  return { allowed: true, status: 200 };
}

export function normalizeCabOwnershipType(rawType) {
  if (typeof rawType !== 'string') return null;
  const cleaned = rawType.trim();
  if (cleaned === 'COMPANY_OWNED' || cleaned === 'Company') return 'COMPANY_OWNED';
  if (cleaned === 'VENDOR_OWNED' || cleaned === 'OWNED_BY_VENDOR' || cleaned === 'Vendor') {
    return 'VENDOR_OWNED';
  }
  if (cleaned === 'SUBVENDOR_OWNED' || cleaned === 'OWNED_BY_SUBVENDOR' || cleaned === 'Sub-Vendor') {
    return 'SUBVENDOR_OWNED';
  }
  return null;
}

function isValidIsoCalendarDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function validateCabPayload(
  actorProfile,
  payload,
  existingCabs = [],
  subVendors = [],
  activeSiteIds = [],
  isEdit = false,
  vendors = []
) {
  if (!actorProfile || actorProfile.active !== true) {
    return { valid: false, status: 403, error: 'Active authenticated account is required.' };
  }
  const role = normalizeRole(actorProfile.role);
  if (!role || !PERMISSION_MATRIX[role].cabs.includes(isEdit ? 'update' : 'create')) {
    return {
      valid: false,
      status: 403,
      error: `Role "${role ?? 'unknown'}" is not authorized to ${isEdit ? 'update' : 'create'} cab records.`,
    };
  }

  const cabId = typeof payload?.cabId === 'string' ? payload.cabId.trim() : '';
  const rawReg =
    typeof payload?.registrationNumber === 'string'
      ? payload.registrationNumber
      : typeof payload?.cabNumber === 'string'
        ? payload.cabNumber
        : '';
  const registrationNumber = rawReg.trim().replace(/\s+/g, ' ').toUpperCase();
  const ownershipType = normalizeCabOwnershipType(payload?.ownershipType ?? payload?.ownerType);
  const vendorId = typeof payload?.vendorId === 'string' ? payload.vendorId.trim() : '';
  const subVendorId = typeof payload?.subVendorId === 'string' ? payload.subVendorId.trim() : '';
  const vendorAccessAuthorized = payload?.vendorAccessAuthorized === true;

  if (registrationNumber.length < 4 || registrationNumber.length > 32 || !/^[A-Z0-9 -]{4,32}$/.test(registrationNumber)) {
    return {
      valid: false,
      status: 400,
      error: 'Cab registration number is required (4–32 letters, digits, spaces, or hyphens).',
    };
  }

  if (!ownershipType) {
    return {
      valid: false,
      status: 400,
      error: 'Cab ownershipType must be COMPANY_OWNED, VENDOR_OWNED, or SUBVENDOR_OWNED.',
    };
  }

  if (ownershipType === 'COMPANY_OWNED' && (vendorId || subVendorId)) {
    return {
      valid: false,
      status: 400,
      error: 'Company-owned cabs cannot be linked to a Vendor or Sub-Vendor.',
    };
  }

  if (ownershipType === 'VENDOR_OWNED') {
    if (!vendorId) {
      return { valid: false, status: 400, error: 'Vendor-owned cabs must link to a valid active vendorId.' };
    }
    if (subVendorId) {
      return { valid: false, status: 400, error: 'Vendor-owned cabs cannot also reference a subVendorId.' };
    }
  }

  if (ownershipType === 'SUBVENDOR_OWNED' && !subVendorId) {
    return { valid: false, status: 400, error: 'Sub-vendor-owned cabs must link to a valid active subVendorId.' };
  }

  if (role === 'Sub-Vendor') {
    if (ownershipType !== 'SUBVENDOR_OWNED' || !actorProfile.subVendorId || subVendorId !== actorProfile.subVendorId) {
      return {
        valid: false,
        status: 403,
        error: 'Sub-Vendor users can only register or edit cabs owned by their own subVendorId.',
      };
    }
  }

  const siteCheck = validateSiteAssignmentList(
    actorProfile,
    payload?.permittedSiteIds ?? payload?.siteIds,
    activeSiteIds,
    isEdit
  );
  if (!siteCheck.valid) {
    return { valid: false, status: siteCheck.status, error: siteCheck.error };
  }

  const isAdmin = role === 'Super Admin' || role === 'Operations Admin';
  const existingRecord = isEdit
    ? existingCabs.find((c) => c.id === cabId || c.cabId === cabId)
    : null;

  if (isEdit && existingRecord && !isAdmin) {
    const prevOwnership = normalizeCabOwnershipType(existingRecord.ownershipType ?? existingRecord.ownerType);
    const prevVendorId = String(existingRecord.vendorId ?? '').trim();
    const prevSubVendorId = String(existingRecord.subVendorId ?? '').trim();
    const prevSites = Array.from(
      new Set((existingRecord.permittedSiteIds ?? existingRecord.siteIds ?? []).filter(Boolean))
    ).sort();
    const nextSites = [...siteCheck.normalizedSiteIds].sort();
    const sitesChanged =
      prevSites.length !== nextSites.length || prevSites.some((s, idx) => s !== nextSites[idx]);

    if (
      prevOwnership !== ownershipType ||
      prevVendorId !== vendorId ||
      prevSubVendorId !== subVendorId ||
      Boolean(existingRecord.vendorAccessAuthorized) !== vendorAccessAuthorized ||
      sitesChanged
    ) {
      return {
        valid: false,
        status: 403,
        error: 'Only Super Admin or Operations Admin can modify cab ownership or permitted sites.',
      };
    }
  }

  // Seating capacity validation
  if (
    payload?.seatingCapacity !== undefined &&
    payload?.seatingCapacity !== null &&
    String(payload.seatingCapacity).trim() !== ''
  ) {
    const cap = Number(payload.seatingCapacity);
    if (!Number.isFinite(cap) || !Number.isInteger(cap) || cap <= 0 || cap > 100) {
      return {
        valid: false,
        status: 400,
        error: 'Seating capacity must be a positive whole number (1–100).',
      };
    }
  }

  // Driver mobile validation
  const driverMobile =
    typeof payload?.driverMobile === 'string'
      ? payload.driverMobile.trim()
      : typeof payload?.driverPhone === 'string'
        ? payload.driverPhone.trim()
        : '';
  if (driverMobile && !/^[+0-9()\s-]{6,24}$/.test(driverMobile)) {
    return { valid: false, status: 400, error: 'Driver mobile number format is invalid.' };
  }

  // Document expiry date format validation & 30-day warnings
  const expiryFields = [
    ['insuranceExpiryDate', 'Insurance expiry date'],
    ['permitExpiryDate', 'Permit expiry date'],
    ['fitnessExpiryDate', 'Fitness expiry date'],
  ];
  const expiryWarnings = [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonCutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  for (const [key, label] of expiryFields) {
    const val = typeof payload?.[key] === 'string' ? payload[key].trim() : '';
    if (!val) continue;
    if (!isValidIsoCalendarDate(val)) {
      return {
        valid: false,
        status: 400,
        error: `${label} must be a valid calendar date in YYYY-MM-DD format.`,
      };
    }
    if (val < todayStr) {
      expiryWarnings.push(`${label} (${val}) has expired.`);
    } else if (val <= soonCutoff) {
      expiryWarnings.push(`${label} (${val}) expires within 30 days.`);
    }
  }

  // Duplicate registration number check (case-insensitive)
  const regKey = registrationNumber.replace(/\s+/g, '');
  const dupCab = existingCabs.find((c) => {
    const cReg = String(c.registrationNumber ?? c.cabNumber ?? '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    return cReg === regKey && (!isEdit || (c.id !== cabId && c.cabId !== cabId));
  });
  if (dupCab) {
    return {
      valid: false,
      status: 409,
      error: `Duplicate Cab Registration Number "${registrationNumber}" is already registered.`,
    };
  }

  // Owner existence, active status, and permitted site validation
  let resolvedOwnerId = 'COMPANY';
  if (ownershipType === 'VENDOR_OWNED') {
    resolvedOwnerId = vendorId;
    if (Array.isArray(vendors) && vendors.length > 0) {
      const matchedVendor = vendors.find((v) => v.id === vendorId || v.vendorId === vendorId);
      if (!matchedVendor) {
        return { valid: false, status: 400, error: `Referenced Vendor "${vendorId}" does not exist.` };
      }
      if (matchedVendor.active === false || matchedVendor.status === 'Inactive') {
        return {
          valid: false,
          status: 400,
          error: `Vendor "${matchedVendor.vendorName}" is inactive and cannot receive cab assignments.`,
        };
      }
      const vendorSites = matchedVendor.permittedSiteIds ?? matchedVendor.siteIds ?? [];
      if (Array.isArray(vendorSites) && vendorSites.length > 0) {
        const outsideSites = siteCheck.normalizedSiteIds.filter((s) => !vendorSites.includes(s));
        if (outsideSites.length > 0) {
          return {
            valid: false,
            status: 400,
            error: `Selected site(s) exceed permitted sites for Vendor "${matchedVendor.vendorName}".`,
          };
        }
      }
    }
  } else if (ownershipType === 'SUBVENDOR_OWNED') {
    resolvedOwnerId = subVendorId;
    if (Array.isArray(subVendors) && subVendors.length > 0) {
      const matchedSub = subVendors.find((sv) => sv.id === subVendorId || sv.subVendorId === subVendorId);
      if (!matchedSub) {
        return { valid: false, status: 400, error: `Referenced Sub-Vendor "${subVendorId}" does not exist.` };
      }
      if (matchedSub.active === false || matchedSub.status === 'Inactive') {
        return {
          valid: false,
          status: 400,
          error: `Sub-Vendor "${matchedSub.subVendorName}" is inactive and cannot receive cab assignments.`,
        };
      }
      const subSites = matchedSub.permittedSiteIds ?? matchedSub.siteIds ?? [];
      if (Array.isArray(subSites) && subSites.length > 0) {
        const outsideSites = siteCheck.normalizedSiteIds.filter((s) => !subSites.includes(s));
        if (outsideSites.length > 0) {
          return {
            valid: false,
            status: 400,
            error: `Selected site(s) exceed permitted sites for Sub-Vendor "${matchedSub.subVendorName}".`,
          };
        }
      }

      const cabIsActive = payload?.active !== false && payload?.status !== 'Inactive';
      const normalizedSubOwnership = normalizeOwnershipEnum(matchedSub.ownershipType);
      if (cabIsActive && normalizedSubOwnership === 'SINGLE_CAB_OWNER') {
        const otherActiveCount = existingCabs.filter(
          (c) =>
            (c.subVendorId === subVendorId || c.ownerName === matchedSub.subVendorName) &&
            (c.active ?? c.status === 'Active') &&
            (!isEdit || (c.id !== cabId && c.cabId !== cabId))
        ).length;
        if (otherActiveCount >= 1) {
          return {
            valid: false,
            status: 409,
            error: `Sub-Vendor "${matchedSub.subVendorName ?? subVendorId}" is configured as Single-Cab Owner (SINGLE_CAB_OWNER). Switch ownershipType to MULTI_CAB_OWNER to register multiple active cabs.`,
          };
        }
      }
    }
  }

  return {
    valid: true,
    status: 200,
    normalizedCabNumber: registrationNumber,
    normalizedRegistrationNumber: registrationNumber,
    normalizedOwnershipType: ownershipType,
    ownerId: resolvedOwnerId,
    normalizedSiteIds: siteCheck.normalizedSiteIds,
    expiryWarnings,
  };
}

export function checkCabDeleteSafety(actorProfile, cabId, linkedCounts = {}) {
  if (!actorProfile || actorProfile.active !== true || normalizeRole(actorProfile.role) !== 'Super Admin') {
    return { allowed: false, status: 403, reason: 'Only an active Super Admin can delete a cab.' };
  }
  if (!cabId) {
    return { allowed: false, status: 400, reason: 'Missing cabId.' };
  }
  const blockers = Object.entries(linkedCounts).filter(([, count]) => Number(count) > 0);
  if (blockers.length > 0) {
    const summary = blockers.map(([label, count]) => `${count} ${label}`).join(', ');
    return {
      allowed: false,
      status: 409,
      reason: `Cannot delete cab linked to historical records (${summary}). Deactivate the cab instead.`,
    };
  }
  return { allowed: true, status: 200 };
}



