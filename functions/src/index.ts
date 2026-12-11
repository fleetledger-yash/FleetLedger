import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  CanonicalRole,
  PermissionAction,
  PermissionModule,
  UserAccessProfile,
  authorizePrincipalAction,
  isValidCanonicalRole,
} from './rbac';

initializeApp();
const db = getFirestore();

async function loadVerifiedUserProfile(
  auth: { uid: string; token: { email_verified?: boolean } } | undefined
): Promise<UserAccessProfile> {
  if (!auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  if (auth.token?.email_verified !== true) {
    throw new HttpsError('permission-denied', 'A verified email account is required.');
  }

  const userSnap = await db.collection('users').doc(auth.uid).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'User profile not provisioned.');
  }

  const data = userSnap.data() as Partial<UserAccessProfile>;
  if (data.active !== true || !isValidCanonicalRole(data.role)) {
    throw new HttpsError('permission-denied', 'User account is deactivated or invalid.');
  }

  return {
    uid: auth.uid,
    fullName: String(data.fullName ?? 'Authorized User'),
    email: String(data.email ?? ''),
    role: data.role,
    siteIds: Array.isArray(data.siteIds) ? data.siteIds.filter((s): s is string => typeof s === 'string') : [],
    vendorId: typeof data.vendorId === 'string' ? data.vendorId : null,
    subVendorId: typeof data.subVendorId === 'string' ? data.subVendorId : null,
    active: true,
  };
}

/**
 * Trusted Super Admin-only endpoint to provision/update RBAC user roles, siteIds,
 * vendorId/subVendorId bindings, and active status with immutable audit logging.
 */
export const manageUserRoleAndAccess = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  if (actor.role !== 'Super Admin') {
    throw new HttpsError(
      'permission-denied',
      'Only an active Super Admin can assign or modify user roles.'
    );
  }

  const payload = (request.data ?? {}) as {
    uid?: unknown;
    fullName?: unknown;
    email?: unknown;
    role?: unknown;
    siteIds?: unknown;
    vendorId?: unknown;
    subVendorId?: unknown;
    active?: unknown;
  };

  const targetUid = typeof payload.uid === 'string' ? payload.uid.trim() : '';
  const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const role = payload.role;
  const siteIds = Array.isArray(payload.siteIds)
    ? Array.from(new Set(payload.siteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
    : [];
  const vendorId = typeof payload.vendorId === 'string' && payload.vendorId.trim() ? payload.vendorId.trim() : null;
  const subVendorId =
    typeof payload.subVendorId === 'string' && payload.subVendorId.trim() ? payload.subVendorId.trim() : null;
  const active = payload.active === true;

  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(targetUid)) {
    throw new HttpsError('invalid-argument', 'Invalid target Firebase Auth UID.');
  }
  if (fullName.length < 2 || fullName.length > 120 || !email.includes('@')) {
    throw new HttpsError('invalid-argument', 'Valid fullName and email are required.');
  }
  if (!isValidCanonicalRole(role)) {
    throw new HttpsError('invalid-argument', 'Invalid RBAC role.');
  }
  if (role !== 'Super Admin' && siteIds.length === 0) {
    throw new HttpsError('invalid-argument', 'Non-Super-Admin users require at least one assigned siteId.');
  }
  if (role === 'Vendor' && (!vendorId || subVendorId)) {
    throw new HttpsError('invalid-argument', 'Vendor users must map strictly to vendorId.');
  }
  if (role === 'Sub-Vendor' && (!subVendorId || vendorId)) {
    throw new HttpsError('invalid-argument', 'Sub-Vendor users must map strictly to subVendorId.');
  }
  if (targetUid === actor.uid && (role !== 'Super Admin' || !active)) {
    throw new HttpsError('failed-precondition', 'Super Admin cannot self-demote or self-deactivate.');
  }

  const targetRef = db.collection('users').doc(targetUid);
  const existingSnap = await targetRef.get();
  const isEdit = existingSnap.exists;

  // Prevent duplicate email across different UIDs
  const dupEmailSnap = await db.collection('users').where('email', '==', email).limit(5).get();
  if (dupEmailSnap.docs.some((d) => d.id !== targetUid)) {
    throw new HttpsError('already-exists', `Email ${email} is already bound to another user UID.`);
  }

  const auditRef = db.collection('audit_logs').doc();
  const batch = db.batch();

  if (isEdit) {
    const existingData = existingSnap.data() as UserAccessProfile;
    batch.update(targetRef, {
      fullName,
      role: role as CanonicalRole,
      siteIds: role === 'Super Admin' ? [] : siteIds,
      vendorId: role === 'Vendor' ? vendorId : null,
      subVendorId: role === 'Sub-Vendor' ? subVendorId : null,
      active,
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'User Management',
      action: 'Updated User Role & Access',
      targetUid,
      recordRef: existingData.email,
      siteId: siteIds[0] ?? 'all',
      site: role === 'Super Admin' ? 'All Sites' : siteIds.join(', '),
      summary: `Role ${existingData.role} -> ${role}; active=${String(active)}; sites=[${siteIds.join(', ')}]`,
      createdAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.set(targetRef, {
      uid: targetUid,
      fullName,
      email,
      role: role as CanonicalRole,
      siteIds: role === 'Super Admin' ? [] : siteIds,
      vendorId: role === 'Vendor' ? vendorId : null,
      subVendorId: role === 'Sub-Vendor' ? subVendorId : null,
      active,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'User Management',
      action: 'Provisioned User Profile',
      targetUid,
      recordRef: email,
      siteId: siteIds[0] ?? 'all',
      site: role === 'Super Admin' ? 'All Sites' : siteIds.join(', '),
      summary: `Provisioned ${email} as ${role}; sites=[${siteIds.join(', ')}]`,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();
  return { ok: true, uid: targetUid, role, active };
});

/**
 * Trusted backend authorization verification endpoint mirroring Firestore Security Rules.
 */
export const authorizeModuleAction = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const data = (request.data ?? {}) as {
    module?: PermissionModule;
    action?: PermissionAction;
    siteId?: string;
    vendorId?: string;
    subVendorId?: string;
    cabId?: string;
  };

  if (!data.module || !data.action) {
    throw new HttpsError('invalid-argument', 'module and action are required.');
  }

  let cabOwnerSubVendorId: string | null = null;
  let cabSiteIds: string[] | null = null;
  if (data.cabId) {
    const cabSnap = await db.collection('cabs').doc(data.cabId).get();
    if (!cabSnap.exists) {
      throw new HttpsError('not-found', 'Referenced cab record does not exist.');
    }
    const cab = cabSnap.data() ?? {};
    cabOwnerSubVendorId = typeof cab.subVendorId === 'string' ? cab.subVendorId : null;
    cabSiteIds = Array.isArray(cab.siteIds) ? cab.siteIds : null;
  }

  const verdict = authorizePrincipalAction(actor, {
    module: data.module,
    action: data.action,
    siteId: data.siteId ?? null,
    vendorId: data.vendorId ?? null,
    subVendorId: data.subVendorId ?? null,
    cabOwnerSubVendorId,
    cabSiteIds,
  });

  if (!verdict.allowed) {
    throw new HttpsError('permission-denied', verdict.reason ?? 'Forbidden action.');
  }

  return { allowed: true, role: actor.role };
});

/**
 * Trusted backend expense submission verifying Sub-Vendor cab ownership and site scope.
 */
export const submitCabExpenseSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const payload = (request.data ?? {}) as {
    cabId?: string;
    siteId?: string;
    expenseType?: string;
    amount?: number;
  };

  const cabId = typeof payload.cabId === 'string' ? payload.cabId.trim() : '';
  const siteId = typeof payload.siteId === 'string' ? payload.siteId.trim() : '';
  const expenseType = typeof payload.expenseType === 'string' ? payload.expenseType.trim() : '';
  const amount = Number(payload.amount);

  if (!cabId || !siteId || expenseType.length < 2 || !Number.isFinite(amount) || amount <= 0) {
    throw new HttpsError('invalid-argument', 'Valid cabId, siteId, expenseType, and positive amount are required.');
  }

  const cabSnap = await db.collection('cabs').doc(cabId).get();
  if (!cabSnap.exists) {
    throw new HttpsError('not-found', 'Cab does not exist.');
  }
  const cab = cabSnap.data() as {
    registrationNumber?: string;
    cabNumber?: string;
    vendorId?: string | null;
    subVendorId?: string | null;
    siteIds: string[];
    active: boolean;
  };
  const resolvedCabReg = cab.registrationNumber ?? cab.cabNumber ?? cabId;

  if (cab.active !== true) {
    throw new HttpsError('failed-precondition', 'Cannot log expense against an inactive cab.');
  }

  const verdict = authorizePrincipalAction(actor, {
    module: 'daily_expenses',
    action: 'create',
    siteId,
    vendorId: cab.vendorId ?? null,
    subVendorId: cab.subVendorId ?? null,
    cabOwnerSubVendorId: cab.subVendorId ?? null,
    cabSiteIds: cab.siteIds ?? [],
  });

  if (!verdict.allowed) {
    throw new HttpsError('permission-denied', verdict.reason ?? 'Expense submission denied.');
  }

  const expenseRef = db.collection('daily_cab_expenses').doc();
  const auditRef = db.collection('audit_logs').doc();
  const batch = db.batch();

  batch.set(expenseRef, {
    cabId,
    cabNumber: resolvedCabReg,
    siteId,
    vendorId: cab.vendorId ?? 'INDEPENDENT',
    subVendorId: cab.subVendorId ?? actor.subVendorId ?? cab.vendorId ?? 'DIRECT',
    expenseType,
    amount,
    status: 'Pending',
    submittedByUid: actor.uid,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: 'Daily Cab Expenses',
    action: 'Submitted Cab Expense',
    recordRef: `${resolvedCabReg} (${expenseType})`,
    siteId,
    site: siteId,
    summary: `Submitted ${expenseType} expense of INR ${amount} for cab ${resolvedCabReg}`,
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return { ok: true, expenseId: expenseRef.id, status: 'Pending' };
});

/**
 * Trusted backend financial document issuance enforcing site scope and terminal locking.
 */
export const issueFinancialDocumentSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const payload = (request.data ?? {}) as {
    collectionName?: 'client_invoices' | 'vendor_bills';
    docId?: string;
  };

  if (
    (payload.collectionName !== 'client_invoices' && payload.collectionName !== 'vendor_bills') ||
    typeof payload.docId !== 'string' ||
    !payload.docId.trim()
  ) {
    throw new HttpsError('invalid-argument', 'Valid collectionName and docId are required.');
  }

  const docRef = db.collection(payload.collectionName).doc(payload.docId.trim());
  const docSnap = await docRef.get();
  if (!docSnap.exists) {
    throw new HttpsError('not-found', 'Financial document not found.');
  }

  const docData = docSnap.data() as {
    siteId: string;
    vendorId?: string;
    subVendorId?: string;
    status: string;
    invoiceNumber?: string;
    billNumber?: string;
  };

  const targetModule: PermissionModule =
    payload.collectionName === 'client_invoices' ? 'client_invoices' : 'vendor_bills';

  const verdict = authorizePrincipalAction(actor, {
    module: targetModule,
    action: 'issue',
    siteId: docData.siteId,
    vendorId: docData.vendorId ?? null,
    subVendorId: docData.subVendorId ?? null,
  });

  if (!verdict.allowed) {
    throw new HttpsError('permission-denied', verdict.reason ?? 'Not authorized to issue financial documents.');
  }

  if (docData.status === 'Issued (Locked)') {
    throw new HttpsError('failed-precondition', 'Document is already Issued (Locked).');
  }

  const auditRef = db.collection('audit_logs').doc();
  const batch = db.batch();
  batch.update(docRef, {
    status: 'Issued (Locked)',
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(auditRef, {
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role,
    module: payload.collectionName === 'client_invoices' ? 'Client Invoices' : 'Vendor & Sub-Vendor Bills',
    action: 'Issued & Locked Document',
    recordRef: docData.invoiceNumber ?? docData.billNumber ?? payload.docId,
    siteId: docData.siteId,
    site: docData.siteId,
    summary: `Issued and locked ${payload.collectionName}/${payload.docId}`,
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return { ok: true, status: 'Issued (Locked)' };
});

async function assertPermittedActiveSites(actor: UserAccessProfile, siteIds: string[]): Promise<void> {
  if (siteIds.length === 0) {
    throw new HttpsError('invalid-argument', 'At least one permitted operating site is required.');
  }
  for (const sid of siteIds) {
    if (actor.role !== 'Super Admin' && !actor.siteIds.includes(sid)) {
      throw new HttpsError('permission-denied', `Site "${sid}" is not assigned to your account.`);
    }
    const siteSnap = await db.collection('sites').doc(sid).get();
    if (siteSnap.exists && siteSnap.data()?.active === false) {
      throw new HttpsError('failed-precondition', `Site "${sid}" is inactive and cannot be newly assigned.`);
    }
  }
}

export const manageVendorSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const p = (request.data ?? {}) as Record<string, unknown>;
  const isEdit = p.isEdit === true;

  const permCheck = authorizePrincipalAction(actor, {
    module: 'vendors_sub_vendors',
    action: isEdit ? 'update' : 'create',
    siteId: actor.role === 'Super Admin' ? null : actor.siteIds[0],
  });
  if (!permCheck.allowed) {
    throw new HttpsError('permission-denied', permCheck.reason ?? 'Not authorized.');
  }

  const vendorName = typeof p.vendorName === 'string' ? p.vendorName.trim() : '';
  const vendorCode = typeof p.vendorCode === 'string' ? p.vendorCode.trim().toUpperCase() : '';
  const contactPerson = typeof p.contactPerson === 'string' ? p.contactPerson.trim() : '';
  const mobileNumber = typeof p.mobileNumber === 'string' ? p.mobileNumber.trim() : '';
  const permittedSiteIds = Array.isArray(p.permittedSiteIds)
    ? Array.from(new Set(p.permittedSiteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
    : [];

  if (vendorName.length < 2 || !/^[A-Z0-9_-]{2,32}$/.test(vendorCode) || contactPerson.length < 2 || mobileNumber.length < 6) {
    throw new HttpsError('invalid-argument', 'Vendor name, valid code, contact person, and mobile number are required.');
  }
  await assertPermittedActiveSites(actor, permittedSiteIds);

  const vendorId =
    typeof p.vendorId === 'string' && p.vendorId.trim()
      ? p.vendorId.trim()
      : db.collection('vendors').doc().id;

  const codeRef = db.collection('vendor_codes').doc(vendorCode);
  const vendorRef = db.collection('vendors').doc(vendorId);
  const auditRef = db.collection('audit_logs').doc();

  await db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(codeRef);
    if (codeSnap.exists && codeSnap.data()?.vendorId !== vendorId) {
      throw new HttpsError('already-exists', `Vendor code "${vendorCode}" already exists.`);
    }
    const existingSnap = await tx.get(vendorRef);
    if (isEdit && !existingSnap.exists) {
      throw new HttpsError('not-found', `Vendor ${vendorId} not found.`);
    }
    const baseData = {
      vendorId,
      vendorName,
      vendorCode,
      contactPerson,
      mobileNumber,
      permittedSiteIds,
      siteIds: permittedSiteIds,
      active: p.active !== false,
      updatedBy: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (isEdit) {
      tx.update(vendorRef, baseData);
    } else {
      tx.set(vendorRef, {
        ...baseData,
        createdBy: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    tx.set(codeRef, { vendorId, vendorCode, updatedAt: FieldValue.serverTimestamp() });
    tx.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'Vendor Management',
      action: isEdit ? 'Updated Vendor' : 'Created Vendor',
      targetUid: vendorId,
      recordRef: `${vendorCode} — ${vendorName}`,
      siteId: permittedSiteIds[0],
      site: permittedSiteIds.join(', '),
      summary: `${isEdit ? 'Updated' : 'Created'} vendor ${vendorName} across sites [${permittedSiteIds.join(', ')}]`,
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return { ok: true, vendorId, vendorCode };
});

export const manageSubVendorSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const p = (request.data ?? {}) as Record<string, unknown>;
  const isEdit = p.isEdit === true;

  const permCheck = authorizePrincipalAction(actor, {
    module: 'vendors_sub_vendors',
    action: isEdit ? 'update' : 'create',
    siteId: actor.role === 'Super Admin' ? null : actor.siteIds[0],
  });
  if (!permCheck.allowed) {
    throw new HttpsError('permission-denied', permCheck.reason ?? 'Not authorized.');
  }

  const subVendorName = typeof p.subVendorName === 'string' ? p.subVendorName.trim() : '';
  const subVendorCode = typeof p.subVendorCode === 'string' ? p.subVendorCode.trim().toUpperCase() : '';
  const ownershipType =
    p.ownershipType === 'MULTI_CAB_OWNER' ? 'MULTI_CAB_OWNER' : p.ownershipType === 'SINGLE_CAB_OWNER' ? 'SINGLE_CAB_OWNER' : null;
  const linkedVendorId =
    typeof p.linkedVendorId === 'string' && p.linkedVendorId.trim() ? p.linkedVendorId.trim() : null;
  const contactPerson = typeof p.contactPerson === 'string' ? p.contactPerson.trim() : '';
  const mobileNumber = typeof p.mobileNumber === 'string' ? p.mobileNumber.trim() : '';
  const permittedSiteIds = Array.isArray(p.permittedSiteIds)
    ? Array.from(new Set(p.permittedSiteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
    : [];

  if (!ownershipType || subVendorName.length < 2 || !/^[A-Z0-9_-]{2,32}$/.test(subVendorCode) || contactPerson.length < 2 || mobileNumber.length < 6) {
    throw new HttpsError('invalid-argument', 'Sub-vendor name, valid code, ownershipType, contactPerson, and mobileNumber are required.');
  }
  await assertPermittedActiveSites(actor, permittedSiteIds);

  const subVendorId =
    typeof p.subVendorId === 'string' && p.subVendorId.trim()
      ? p.subVendorId.trim()
      : db.collection('sub_vendors').doc().id;

  const codeRef = db.collection('sub_vendor_codes').doc(subVendorCode);
  const svRef = db.collection('sub_vendors').doc(subVendorId);
  const auditRef = db.collection('audit_logs').doc();

  await db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(codeRef);
    if (codeSnap.exists && codeSnap.data()?.subVendorId !== subVendorId) {
      throw new HttpsError('already-exists', `Sub-Vendor code "${subVendorCode}" already exists.`);
    }
    const existingSnap = await tx.get(svRef);
    if (isEdit && !existingSnap.exists) {
      throw new HttpsError('not-found', `Sub-Vendor ${subVendorId} not found.`);
    }
    const baseData = {
      subVendorId,
      subVendorName,
      subVendorCode,
      ownershipType,
      linkedVendorId,
      vendorId: linkedVendorId,
      contactPerson,
      mobileNumber,
      permittedSiteIds,
      siteIds: permittedSiteIds,
      active: p.active !== false,
      updatedBy: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (isEdit) {
      tx.update(svRef, baseData);
    } else {
      tx.set(svRef, {
        ...baseData,
        createdBy: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    tx.set(codeRef, { subVendorId, subVendorCode, updatedAt: FieldValue.serverTimestamp() });
    tx.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'Sub-Vendor Management',
      action: isEdit ? 'Updated Sub-Vendor' : 'Created Sub-Vendor',
      targetUid: subVendorId,
      recordRef: `${subVendorCode} — ${subVendorName}`,
      siteId: permittedSiteIds[0],
      site: permittedSiteIds.join(', '),
      summary: `${isEdit ? 'Updated' : 'Created'} sub-vendor (${ownershipType}, parent=${linkedVendorId ?? 'Independent'})`,
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return { ok: true, subVendorId, subVendorCode, ownershipType, linkedVendorId };
});

function normalizeCabOwnershipFunction(raw: unknown): 'COMPANY_OWNED' | 'VENDOR_OWNED' | 'SUBVENDOR_OWNED' | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (cleaned === 'COMPANY_OWNED' || cleaned === 'Company') return 'COMPANY_OWNED';
  if (cleaned === 'VENDOR_OWNED' || cleaned === 'OWNED_BY_VENDOR' || cleaned === 'Vendor') return 'VENDOR_OWNED';
  if (cleaned === 'SUBVENDOR_OWNED' || cleaned === 'OWNED_BY_SUBVENDOR' || cleaned === 'Sub-Vendor') return 'SUBVENDOR_OWNED';
  return null;
}

function isValidIsoCalendarDateServer(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const manageCabSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const p = (request.data ?? {}) as Record<string, unknown>;
  const isEdit = p.isEdit === true;

  const ownershipType = normalizeCabOwnershipFunction(p.ownershipType ?? p.ownerType);
  if (!ownershipType) {
    throw new HttpsError('invalid-argument', 'ownershipType must be COMPANY_OWNED, VENDOR_OWNED, or SUBVENDOR_OWNED.');
  }

  const rawVendorId = typeof p.vendorId === 'string' && p.vendorId.trim() ? p.vendorId.trim() : null;
  const rawSubVendorId = typeof p.subVendorId === 'string' && p.subVendorId.trim() ? p.subVendorId.trim() : null;
  const vendorAccessAuthorized = p.vendorAccessAuthorized === true;
  const permittedSiteIds = Array.isArray(p.permittedSiteIds)
    ? Array.from(new Set(p.permittedSiteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
    : Array.isArray(p.siteIds)
      ? Array.from(new Set(p.siteIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
      : [];

  if (ownershipType === 'COMPANY_OWNED' && (rawVendorId || rawSubVendorId)) {
    throw new HttpsError('invalid-argument', 'Company-owned cabs cannot be linked to a Vendor or Sub-Vendor.');
  }
  if (ownershipType === 'VENDOR_OWNED' && (!rawVendorId || rawSubVendorId)) {
    throw new HttpsError('invalid-argument', 'Vendor-owned cabs must link to a single valid vendorId.');
  }
  if (ownershipType === 'SUBVENDOR_OWNED' && !rawSubVendorId) {
    throw new HttpsError('invalid-argument', 'Sub-vendor-owned cabs must link to a valid subVendorId.');
  }

  const permCheck = authorizePrincipalAction(actor, {
    module: 'cabs',
    action: isEdit ? 'update' : 'create',
    siteId: permittedSiteIds[0] ?? null,
    vendorId: rawVendorId,
    subVendorId: rawSubVendorId,
    ownershipType,
    vendorAccessAuthorized,
  });
  if (!permCheck.allowed) {
    throw new HttpsError('permission-denied', permCheck.reason ?? 'Not authorized to manage this cab.');
  }

  const rawReg =
    typeof p.registrationNumber === 'string'
      ? p.registrationNumber
      : typeof p.cabNumber === 'string'
        ? p.cabNumber
        : '';
  const registrationNumber = rawReg.trim().replace(/\s+/g, ' ').toUpperCase();
  const regDocKey = registrationNumber.replace(/[^A-Z0-9_-]/g, '');
  if (registrationNumber.length < 4 || registrationNumber.length > 32 || regDocKey.length < 4) {
    throw new HttpsError('invalid-argument', 'Valid uppercase registrationNumber is required.');
  }

  const vehicleType =
    typeof p.vehicleType === 'string'
      ? p.vehicleType.trim()
      : typeof p.category === 'string'
        ? p.category.trim()
        : '';
  if (!vehicleType) {
    throw new HttpsError('invalid-argument', 'vehicleType is required.');
  }

  const seatingCapacity =
    p.seatingCapacity === undefined || p.seatingCapacity === null || String(p.seatingCapacity).trim() === ''
      ? null
      : Number(p.seatingCapacity);
  if (seatingCapacity !== null && (!Number.isInteger(seatingCapacity) || seatingCapacity <= 0 || seatingCapacity > 100)) {
    throw new HttpsError('invalid-argument', 'seatingCapacity must be a positive integer (1–100).');
  }

  const expiryFields = ['insuranceExpiryDate', 'permitExpiryDate', 'fitnessExpiryDate'] as const;
  for (const field of expiryFields) {
    const val = typeof p[field] === 'string' ? (p[field] as string).trim() : '';
    if (val && !isValidIsoCalendarDateServer(val)) {
      throw new HttpsError('invalid-argument', `${field} must be a valid YYYY-MM-DD calendar date.`);
    }
  }

  await assertPermittedActiveSites(actor, permittedSiteIds);

  const cabId =
    typeof p.cabId === 'string' && p.cabId.trim()
      ? p.cabId.trim()
      : db.collection('cabs').doc().id;

  let resolvedOwnerName = 'Company Fleet';
  let resolvedOwnerId = 'COMPANY';
  let resolvedVendorId: string | null = null;
  let resolvedSubVendorId: string | null = null;

  if (ownershipType === 'VENDOR_OWNED' && rawVendorId) {
    const vSnap = await db.collection('vendors').doc(rawVendorId).get();
    if (!vSnap.exists) {
      throw new HttpsError('not-found', `Referenced Vendor "${rawVendorId}" does not exist.`);
    }
    const vData = vSnap.data() ?? {};
    if (vData.active === false) {
      throw new HttpsError('failed-precondition', 'Referenced Vendor is inactive.');
    }
    const vendorSites = Array.isArray(vData.permittedSiteIds)
      ? vData.permittedSiteIds
      : Array.isArray(vData.siteIds)
        ? vData.siteIds
        : [];
    if (vendorSites.length > 0 && permittedSiteIds.some((s) => !vendorSites.includes(s))) {
      throw new HttpsError('invalid-argument', 'Selected sites exceed Vendor permitted sites.');
    }
    resolvedOwnerName = String(vData.vendorName ?? rawVendorId);
    resolvedOwnerId = rawVendorId;
    resolvedVendorId = rawVendorId;
  } else if (ownershipType === 'SUBVENDOR_OWNED' && rawSubVendorId) {
    const svSnap = await db.collection('sub_vendors').doc(rawSubVendorId).get();
    if (!svSnap.exists) {
      throw new HttpsError('not-found', `Referenced Sub-Vendor "${rawSubVendorId}" does not exist.`);
    }
    const svData = svSnap.data() ?? {};
    if (svData.active === false) {
      throw new HttpsError('failed-precondition', 'Referenced Sub-Vendor is inactive.');
    }
    const svSites = Array.isArray(svData.permittedSiteIds)
      ? svData.permittedSiteIds
      : Array.isArray(svData.siteIds)
        ? svData.siteIds
        : [];
    if (svSites.length > 0 && permittedSiteIds.some((s) => !svSites.includes(s))) {
      throw new HttpsError('invalid-argument', 'Selected sites exceed Sub-Vendor permitted sites.');
    }
    if (p.active !== false && svData.ownershipType === 'SINGLE_CAB_OWNER') {
      const existingCabsSnap = await db
        .collection('cabs')
        .where('subVendorId', '==', rawSubVendorId)
        .where('active', '==', true)
        .get();
      if (existingCabsSnap.docs.some((d) => d.id !== cabId)) {
        throw new HttpsError(
          'failed-precondition',
          'Single-Cab Owner sub-vendor cannot maintain more than one active cab.'
        );
      }
    }
    resolvedOwnerName = String(svData.subVendorName ?? rawSubVendorId);
    resolvedOwnerId = rawSubVendorId;
    resolvedSubVendorId = rawSubVendorId;
    const linkedParent =
      typeof svData.linkedVendorId === 'string' && svData.linkedVendorId.trim()
        ? svData.linkedVendorId.trim()
        : null;
    resolvedVendorId = vendorAccessAuthorized && linkedParent ? linkedParent : null;
  }

  const cabRef = db.collection('cabs').doc(cabId);
  const codeRef = db.collection('cab_codes').doc(regDocKey);
  const auditRef = db.collection('audit_logs').doc();
  const isAdmin = actor.role === 'Super Admin' || actor.role === 'Operations Admin';

  await db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(codeRef);
    if (codeSnap.exists && codeSnap.data()?.cabId !== cabId) {
      throw new HttpsError('already-exists', `Cab registration "${registrationNumber}" already exists.`);
    }

    const existingSnap = await tx.get(cabRef);
    if (isEdit && !existingSnap.exists) {
      throw new HttpsError('not-found', `Cab "${cabId}" not found.`);
    }

    const prevData = existingSnap.exists ? existingSnap.data() ?? {} : null;
    if (isEdit && prevData && !isAdmin) {
      const prevOwnerType = normalizeCabOwnershipFunction(prevData.ownershipType ?? prevData.ownerType);
      const prevSites = Array.isArray(prevData.siteIds) ? [...prevData.siteIds].sort() : [];
      const nextSites = [...permittedSiteIds].sort();
      const sitesChanged =
        prevSites.length !== nextSites.length || prevSites.some((s, i) => s !== nextSites[i]);
      if (
        prevOwnerType !== ownershipType ||
        (prevData.vendorId ?? null) !== resolvedVendorId ||
        (prevData.subVendorId ?? null) !== resolvedSubVendorId ||
        Boolean(prevData.vendorAccessAuthorized) !== vendorAccessAuthorized ||
        sitesChanged
      ) {
        throw new HttpsError(
          'permission-denied',
          'Only Super Admin or Operations Admin can modify cab ownership or permitted sites.'
        );
      }
    }

    if (isEdit && prevData) {
      const prevRegRaw = String(prevData.registrationNumber ?? prevData.cabNumber ?? '').trim().toUpperCase();
      const prevKey = prevRegRaw.replace(/[^A-Z0-9_-]/g, '');
      if (prevKey && prevKey !== regDocKey) {
        tx.delete(db.collection('cab_codes').doc(prevKey));
      }
    }

    const payload: Record<string, unknown> = {
      cabId,
      registrationNumber,
      vehicleMake: typeof p.vehicleMake === 'string' ? p.vehicleMake.trim() : '',
      vehicleModel: typeof p.vehicleModel === 'string' ? p.vehicleModel.trim() : '',
      vehicleType,
      vehicleCategory: typeof p.vehicleCategory === 'string' ? p.vehicleCategory.trim() : '',
      seatingCapacity,
      ownershipType,
      ownerId: resolvedOwnerId,
      vendorId: resolvedVendorId,
      subVendorId: resolvedSubVendorId,
      vendorAccessAuthorized: ownershipType === 'SUBVENDOR_OWNED' ? vendorAccessAuthorized : false,
      ownerName: resolvedOwnerName,
      driverName: typeof p.driverName === 'string' ? p.driverName.trim() : '',
      driverMobile:
        typeof p.driverMobile === 'string'
          ? p.driverMobile.trim()
          : typeof p.driverPhone === 'string'
            ? p.driverPhone.trim()
            : '',
      insuranceExpiryDate: typeof p.insuranceExpiryDate === 'string' ? p.insuranceExpiryDate.trim() : '',
      permitExpiryDate: typeof p.permitExpiryDate === 'string' ? p.permitExpiryDate.trim() : '',
      fitnessExpiryDate: typeof p.fitnessExpiryDate === 'string' ? p.fitnessExpiryDate.trim() : '',
      remarks: typeof p.remarks === 'string' ? p.remarks.trim() : '',
      siteIds: permittedSiteIds,
      permittedSiteIds,
      active: p.active !== false,
      updatedBy: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (isEdit) {
      tx.update(cabRef, payload);
    } else {
      tx.set(cabRef, { ...payload, createdBy: actor.uid, createdAt: FieldValue.serverTimestamp() });
    }

    tx.set(codeRef, { cabId, registrationNumber, updatedAt: FieldValue.serverTimestamp() });

    const prevOwnerSummary = prevData
      ? `${normalizeCabOwnershipFunction(prevData.ownershipType ?? prevData.ownerType) ?? 'UNKNOWN'}:${prevData.ownerId ?? prevData.subVendorId ?? prevData.vendorId ?? 'COMPANY'} | sites=[${(Array.isArray(prevData.siteIds) ? prevData.siteIds : []).join(', ')}]`
      : undefined;
    const nextOwnerSummary = `${ownershipType}:${resolvedOwnerId} | sites=[${permittedSiteIds.join(', ')}] | active=${String(p.active !== false)}`;

    tx.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'Cab Management',
      action: isEdit ? 'Updated Cab Master / Ownership' : 'Registered Cab',
      targetUid: cabId,
      recordRef: registrationNumber,
      siteId: permittedSiteIds[0],
      site: permittedSiteIds.join(', '),
      ...(prevOwnerSummary ? { beforeValue: prevOwnerSummary.slice(0, 500) } : {}),
      afterValue: nextOwnerSummary.slice(0, 500),
      summary: `${registrationNumber} (${ownershipType} -> ${resolvedOwnerName}) across sites [${permittedSiteIds.join(', ')}]`,
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return {
    ok: true,
    cabId,
    registrationNumber,
    ownershipType,
    ownerId: resolvedOwnerId,
  };
});

const RC_TYPES = ['CLIENT_BILLING', 'VENDOR_PAYABLE', 'SUBVENDOR_PAYABLE'] as const;
const RC_METHODS = ['FIXED_TRIP', 'PER_KM', 'SLAB_BASED', 'HOURLY', 'PACKAGE'] as const;
const RC_STATUSES = ['DRAFT', 'ACTIVE', 'EXPIRED', 'INACTIVE'] as const;
const RC_CODE_RE = /^[A-Z0-9_-]{2,36}$/;

function isValidIsoDateFn(dateStr: unknown): dateStr is string {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function windowsOverlapFn(fromA: string, toA: string, fromB: string, toB: string): boolean {
  const endA = toA.trim() ? toA.trim() : '9999-12-31';
  const endB = toB.trim() ? toB.trim() : '9999-12-31';
  return fromA.trim() <= endB && fromB.trim() <= endA;
}

function parseNumOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * Trusted Cloud Function to create, update, or activate/deactivate Rate Cards
 * with strict site isolation, separate Client/Vendor/Sub-Vendor enforcement,
 * slab overlap checks, Guard Route checks, and immutable version snapshots.
 */
export const manageRateCardSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const body = (request.data ?? {}) as { isEdit?: boolean; payload?: Record<string, unknown> };
  const p = body.payload;
  const isEdit = body.isEdit === true;

  if (!p || typeof p !== 'object') {
    throw new HttpsError('invalid-argument', 'Rate card payload is required.');
  }

  const rateCardId = typeof p.rateCardId === 'string' ? p.rateCardId.trim() : '';
  const rateCardName = typeof p.rateCardName === 'string' ? p.rateCardName.trim() : '';
  const rateCardCode = typeof p.rateCardCode === 'string' ? p.rateCardCode.trim().toUpperCase() : '';
  const siteId = typeof p.siteId === 'string' ? p.siteId.trim() : '';
  const rateType = typeof p.rateType === 'string' ? p.rateType.trim() : '';
  const targetStatus = RC_STATUSES.includes(p.status as (typeof RC_STATUSES)[number])
    ? (p.status as (typeof RC_STATUSES)[number])
    : 'DRAFT';

  const requiredAction: PermissionAction = targetStatus === 'ACTIVE' ? 'approve' : isEdit ? 'update' : 'create';
  const verdict = authorizePrincipalAction(actor, {
    module: 'rate_cards',
    action: requiredAction,
    siteId: siteId || null,
  });
  if (!verdict.allowed) {
    throw new HttpsError('permission-denied', verdict.reason);
  }

  if (!rateCardId || !/^[a-zA-Z0-9_-]{2,128}$/.test(rateCardId)) {
    throw new HttpsError('invalid-argument', 'Valid rateCardId is required.');
  }
  if (rateCardName.length < 2 || rateCardName.length > 140) {
    throw new HttpsError('invalid-argument', 'rateCardName must be 2–140 characters.');
  }
  if (!RC_CODE_RE.test(rateCardCode)) {
    throw new HttpsError('invalid-argument', 'rateCardCode must match ^[A-Z0-9_-]{2,36}$.');
  }
  if (!RC_TYPES.includes(rateType as (typeof RC_TYPES)[number])) {
    throw new HttpsError('invalid-argument', 'Invalid rateType.');
  }
  if (p.isDemoPlaceholder === true && targetStatus === 'ACTIVE') {
    throw new HttpsError('failed-precondition', 'Demo placeholder rate cards cannot be activated.');
  }

  const siteSnap = await db.collection('sites').doc(siteId).get();
  if (!siteSnap.exists || siteSnap.data()?.active === false) {
    throw new HttpsError('failed-precondition', `Active site "${siteId}" not found.`);
  }
  const siteName = String(siteSnap.data()?.siteName ?? siteId);

  const clientId = typeof p.clientId === 'string' && p.clientId.trim() ? p.clientId.trim() : null;
  const vendorId = typeof p.vendorId === 'string' && p.vendorId.trim() ? p.vendorId.trim() : null;
  const subVendorId = typeof p.subVendorId === 'string' && p.subVendorId.trim() ? p.subVendorId.trim() : null;
  let partyId = '';
  let partyName = '';

  if (rateType === 'CLIENT_BILLING') {
    if (!clientId || vendorId || subVendorId) {
      throw new HttpsError('invalid-argument', 'CLIENT_BILLING requires clientId only.');
    }
    const cSnap = await db.collection('clients').doc(clientId).get();
    if (!cSnap.exists || cSnap.data()?.active === false) {
      throw new HttpsError('failed-precondition', 'Linked client is missing or inactive.');
    }
    partyId = clientId;
    partyName = String(cSnap.data()?.clientName ?? clientId);
  } else if (rateType === 'VENDOR_PAYABLE') {
    if (!vendorId || clientId || subVendorId) {
      throw new HttpsError('invalid-argument', 'VENDOR_PAYABLE requires vendorId only.');
    }
    const vSnap = await db.collection('vendors').doc(vendorId).get();
    if (!vSnap.exists || vSnap.data()?.active === false) {
      throw new HttpsError('failed-precondition', 'Linked vendor is missing or inactive.');
    }
    partyId = vendorId;
    partyName = String(vSnap.data()?.vendorName ?? vendorId);
  } else {
    if (!subVendorId || clientId || vendorId) {
      throw new HttpsError('invalid-argument', 'SUBVENDOR_PAYABLE requires subVendorId only.');
    }
    const svSnap = await db.collection('sub_vendors').doc(subVendorId).get();
    if (!svSnap.exists || svSnap.data()?.active === false) {
      throw new HttpsError('failed-precondition', 'Linked sub-vendor is missing or inactive.');
    }
    partyId = subVendorId;
    partyName = String(svSnap.data()?.subVendorName ?? subVendorId);
  }

  const effectiveFrom = typeof p.effectiveFrom === 'string' ? p.effectiveFrom.trim() : '';
  const effectiveTo = typeof p.effectiveTo === 'string' ? p.effectiveTo.trim() : '';
  if (!isValidIsoDateFn(effectiveFrom) || (effectiveTo && !isValidIsoDateFn(effectiveTo))) {
    throw new HttpsError('invalid-argument', 'Effective dates must use YYYY-MM-DD format.');
  }
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new HttpsError('invalid-argument', 'effectiveTo cannot precede effectiveFrom.');
  }

  const guardRouteEnabled = p.guardRouteEnabled === true;
  const guardRouteAmount = parseNumOrNull(p.guardRouteAmount);
  if (Number.isNaN(guardRouteAmount) || (guardRouteAmount !== null && guardRouteAmount < 0)) {
    throw new HttpsError('invalid-argument', 'guardRouteAmount must be non-negative.');
  }
  if (guardRouteEnabled && targetStatus === 'ACTIVE' && guardRouteAmount === null) {
    throw new HttpsError('failed-precondition', 'Guard Route amount is required when enabled for ACTIVE card.');
  }

  const method = typeof p.calculationMethod === 'string' ? p.calculationMethod.trim() : '';
  if (targetStatus === 'ACTIVE' && !RC_METHODS.includes(method as (typeof RC_METHODS)[number])) {
    throw new HttpsError('failed-precondition', 'Calculation method must be configured before activation.');
  }

  const vehicleType = typeof p.vehicleType === 'string' ? p.vehicleType.trim().slice(0, 40) : '';
  const vehicleCategory = typeof p.vehicleCategory === 'string' ? p.vehicleCategory.trim().slice(0, 40) : '';

  if (targetStatus === 'ACTIVE') {
    const activeSnap = await db
      .collection('rate_cards')
      .where('siteId', '==', siteId)
      .where('rateType', '==', rateType)
      .where('status', '==', 'ACTIVE')
      .get();
    const conflict = activeSnap.docs.find((d) => {
      if (isEdit && d.id === rateCardId) return false;
      const dData = d.data();
      const dParty =
        rateType === 'CLIENT_BILLING'
          ? dData.clientId
          : rateType === 'VENDOR_PAYABLE'
            ? dData.vendorId
            : dData.subVendorId;
      if (dParty !== partyId) return false;
      if (String(dData.vehicleType ?? '').trim().toLowerCase() !== vehicleType.toLowerCase()) return false;
      if (String(dData.vehicleCategory ?? '').trim().toLowerCase() !== vehicleCategory.toLowerCase()) return false;
      return windowsOverlapFn(
        effectiveFrom,
        effectiveTo,
        String(dData.effectiveFrom ?? ''),
        String(dData.effectiveTo ?? '')
      );
    });
    if (conflict) {
      throw new HttpsError(
        'already-exists',
        `Overlapping ACTIVE rate card "${conflict.data().rateCardCode}" already covers this effective period.`
      );
    }
  }

  const cardRef = db.collection('rate_cards').doc(rateCardId);
  const codeRef = db.collection('rate_card_codes').doc(rateCardCode);
  const auditRef = db.collection('audit_logs').doc();

  let versionNumber = 1;
  await db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(codeRef);
    if (codeSnap.exists && codeSnap.data()?.rateCardId !== rateCardId) {
      throw new HttpsError('already-exists', `Duplicate Rate Card Code "${rateCardCode}".`);
    }

    const existingSnap = await tx.get(cardRef);
    if (isEdit && !existingSnap.exists) {
      throw new HttpsError('not-found', `Rate card "${rateCardId}" not found.`);
    }
    const prev = existingSnap.exists ? existingSnap.data() ?? {} : null;
    versionNumber = isEdit && prev ? Number(prev.versionNumber ?? 1) + 1 : 1;

    if (isEdit && prev && String(prev.rateCardCode ?? '').toUpperCase() !== rateCardCode) {
      const oldKey = String(prev.rateCardCode ?? '').trim().toUpperCase();
      if (oldKey) tx.delete(db.collection('rate_card_codes').doc(oldKey));
    }

    const slabs = Array.isArray(p.slabs) ? p.slabs.slice(0, 40) : [];
    const fixedTripRoutes = Array.isArray(p.fixedTripRoutes)
      ? p.fixedTripRoutes.slice(0, 80).map((r: unknown, idx: number) => {
          const row = (r ?? {}) as Record<string, unknown>;
          const fromPlace = typeof row.fromPlace === 'string' ? row.fromPlace.trim().slice(0, 80) : '';
          const toPlace = typeof row.toPlace === 'string' ? row.toPlace.trim().slice(0, 80) : '';
          const tripDirection = row.tripDirection === 'ONE_WAY' ? 'ONE_WAY' : 'TO_AND_FRO';
          const routeLabel =
            typeof row.routeLabel === 'string' && row.routeLabel.trim()
              ? row.routeLabel.trim().slice(0, 120)
              : fromPlace && toPlace
                ? `${fromPlace} - ${toPlace}`
                : '';
          return {
            routeId:
              typeof row.routeId === 'string' && row.routeId.trim()
                ? row.routeId.trim().slice(0, 64)
                : `route-${idx + 1}`,
            fromPlace,
            toPlace,
            tripDirection,
            routeLabel,
            fixedAmount: parseNumOrNull(row.fixedAmount),
            ...(typeof row.notes === 'string' && row.notes.trim()
              ? { notes: row.notes.trim().slice(0, 200) }
              : {}),
          };
        })
      : [];
    const writeDoc: Record<string, unknown> = {
      rateCardId,
      rateCardName: rateCardName.slice(0, 140),
      rateCardCode,
      siteId,
      siteName,
      rateType,
      clientId,
      vendorId,
      subVendorId,
      partyName,
      vehicleType,
      vehicleCategory,
      calculationMethod: method,
      fixedTripAmount: parseNumOrNull(p.fixedTripAmount),
      fixedTripRoutes,
      perKmRate: parseNumOrNull(p.perKmRate),
      kmCalculationBasis: typeof p.kmCalculationBasis === 'string' ? p.kmCalculationBasis : '',
      hourlyRate: parseNumOrNull(p.hourlyRate),
      minimumBillableHours: parseNumOrNull(p.minimumBillableHours),
      additionalHourRate: parseNumOrNull(p.additionalHourRate),
      packageAmount: parseNumOrNull(p.packageAmount),
      packageIncludedKm: parseNumOrNull(p.packageIncludedKm),
      packageIncludedHours: parseNumOrNull(p.packageIncludedHours),
      packageExtraKmRate: parseNumOrNull(p.packageExtraKmRate),
      packageExtraHourRate: parseNumOrNull(p.packageExtraHourRate),
      slabEvaluationMode: typeof p.slabEvaluationMode === 'string' ? p.slabEvaluationMode : '',
      slabs,
      guardRouteEnabled,
      guardRouteAmount: Number.isNaN(guardRouteAmount) ? null : guardRouteAmount,
      guardRouteNotes: typeof p.guardRouteNotes === 'string' ? p.guardRouteNotes.slice(0, 300) : '',
      effectiveFrom,
      effectiveTo,
      status: targetStatus,
      versionNumber,
      previousVersionId: typeof p.previousVersionId === 'string' ? p.previousVersionId : null,
      isDemoPlaceholder: p.isDemoPlaceholder === true,
      approvedByUid: targetStatus === 'ACTIVE' ? actor.uid : prev?.approvedByUid ?? null,
      approvedByName: targetStatus === 'ACTIVE' ? actor.fullName : prev?.approvedByName ?? null,
      activatedByUid: targetStatus === 'ACTIVE' ? actor.uid : prev?.activatedByUid ?? null,
      activatedByName: targetStatus === 'ACTIVE' ? actor.fullName : prev?.activatedByName ?? null,
      deactivatedByUid: targetStatus === 'INACTIVE' ? actor.uid : prev?.deactivatedByUid ?? null,
      deactivatedByName: targetStatus === 'INACTIVE' ? actor.fullName : prev?.deactivatedByName ?? null,
      updatedBy: actor.uid,
      updatedByName: actor.fullName,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (isEdit) {
      tx.update(cardRef, writeDoc);
    } else {
      tx.set(cardRef, {
        ...writeDoc,
        createdBy: actor.uid,
        createdByName: actor.fullName,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(codeRef, { rateCardId, rateCardCode, updatedAt: FieldValue.serverTimestamp() });

    const versionId = `${rateCardId}-v${versionNumber}-${Date.now().toString(36)}`;
    tx.set(db.collection('rate_card_versions').doc(versionId), {
      versionId,
      rateCardId,
      rateCardCode,
      rateCardName,
      versionNumber,
      siteId,
      siteName,
      rateType,
      partyId,
      partyName,
      vehicleType,
      vehicleCategory,
      calculationMethod: method,
      guardRouteAmount: Number.isNaN(guardRouteAmount) ? null : guardRouteAmount,
      effectiveFrom,
      effectiveTo,
      statusAtSnapshot: targetStatus,
      snapshotJson: JSON.stringify(writeDoc).slice(0, 23900),
      actionLabel: targetStatus === 'ACTIVE' ? 'Activated Rate Card' : isEdit ? 'Updated Rate Card' : 'Created Rate Card',
      actorUid: actor.uid,
      actorName: actor.fullName,
      createdAt: FieldValue.serverTimestamp(),
    });

    tx.set(auditRef, {
      actorUid: actor.uid,
      actorName: actor.fullName,
      actorRole: actor.role,
      module: 'Rate Cards & Slabs',
      action: targetStatus === 'ACTIVE' ? 'Activated Rate Card' : isEdit ? 'Updated Rate Card' : 'Created Rate Card',
      targetUid: rateCardId,
      recordRef: rateCardCode,
      siteId,
      site: siteName,
      afterValue: `${rateCardCode} v${versionNumber} (${targetStatus}) | guardRoute=${guardRouteEnabled ? String(guardRouteAmount ?? 0) : 'Off'}`,
      summary: `${rateCardCode} (${rateType} -> ${partyName}) v${versionNumber} -> ${targetStatus}`,
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return { ok: true, rateCardId, rateCardCode, versionNumber, status: targetStatus };
});

export const simulateRateCardCalculationSecure = onCall(async (request) => {
  const actor = await loadVerifiedUserProfile(request.auth);
  const data = (request.data ?? {}) as {
    siteId?: string;
    rateType?: string;
    partyId?: string;
    tripDate?: string;
  };
  const siteId = typeof data.siteId === 'string' ? data.siteId.trim() : '';
  const rbac = authorizePrincipalAction(actor, {
    module: 'rate_cards',
    action: 'read',
    siteId: siteId || null,
  });
  if (!rbac.allowed) {
    throw new HttpsError('permission-denied', rbac.reason);
  }

  const snap = await db
    .collection('rate_cards')
    .where('siteId', '==', siteId)
    .where('rateType', '==', String(data.rateType ?? ''))
    .where('status', '==', 'ACTIVE')
    .get();

  return {
    ok: true,
    isSimulation: true,
    candidateCount: snap.size,
  };
});
