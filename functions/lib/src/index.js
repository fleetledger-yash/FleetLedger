"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.manageCabSecure = exports.manageSubVendorSecure = exports.manageVendorSecure = exports.issueFinancialDocumentSecure = exports.submitCabExpenseSecure = exports.authorizeModuleAction = exports.manageUserRoleAndAccess = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const rbac_1 = require("./rbac");
(0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)();
async function loadVerifiedUserProfile(auth) {
    if (!auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication is required.');
    }
    if (auth.token?.email_verified !== true) {
        throw new https_1.HttpsError('permission-denied', 'A verified email account is required.');
    }
    const userSnap = await db.collection('users').doc(auth.uid).get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'User profile not provisioned.');
    }
    const data = userSnap.data();
    if (data.active !== true || !(0, rbac_1.isValidCanonicalRole)(data.role)) {
        throw new https_1.HttpsError('permission-denied', 'User account is deactivated or invalid.');
    }
    return {
        uid: auth.uid,
        fullName: String(data.fullName ?? 'Authorized User'),
        email: String(data.email ?? ''),
        role: data.role,
        siteIds: Array.isArray(data.siteIds) ? data.siteIds.filter((s) => typeof s === 'string') : [],
        vendorId: typeof data.vendorId === 'string' ? data.vendorId : null,
        subVendorId: typeof data.subVendorId === 'string' ? data.subVendorId : null,
        active: true,
    };
}
/**
 * Trusted Super Admin-only endpoint to provision/update RBAC user roles, siteIds,
 * vendorId/subVendorId bindings, and active status with immutable audit logging.
 */
exports.manageUserRoleAndAccess = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    if (actor.role !== 'Super Admin') {
        throw new https_1.HttpsError('permission-denied', 'Only an active Super Admin can assign or modify user roles.');
    }
    const payload = (request.data ?? {});
    const targetUid = typeof payload.uid === 'string' ? payload.uid.trim() : '';
    const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const role = payload.role;
    const siteIds = Array.isArray(payload.siteIds)
        ? Array.from(new Set(payload.siteIds.filter((s) => typeof s === 'string' && s.trim().length > 0)))
        : [];
    const vendorId = typeof payload.vendorId === 'string' && payload.vendorId.trim() ? payload.vendorId.trim() : null;
    const subVendorId = typeof payload.subVendorId === 'string' && payload.subVendorId.trim() ? payload.subVendorId.trim() : null;
    const active = payload.active === true;
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(targetUid)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid target Firebase Auth UID.');
    }
    if (fullName.length < 2 || fullName.length > 120 || !email.includes('@')) {
        throw new https_1.HttpsError('invalid-argument', 'Valid fullName and email are required.');
    }
    if (!(0, rbac_1.isValidCanonicalRole)(role)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid RBAC role.');
    }
    if (role !== 'Super Admin' && siteIds.length === 0) {
        throw new https_1.HttpsError('invalid-argument', 'Non-Super-Admin users require at least one assigned siteId.');
    }
    if (role === 'Vendor' && (!vendorId || subVendorId)) {
        throw new https_1.HttpsError('invalid-argument', 'Vendor users must map strictly to vendorId.');
    }
    if (role === 'Sub-Vendor' && (!subVendorId || vendorId)) {
        throw new https_1.HttpsError('invalid-argument', 'Sub-Vendor users must map strictly to subVendorId.');
    }
    if (targetUid === actor.uid && (role !== 'Super Admin' || !active)) {
        throw new https_1.HttpsError('failed-precondition', 'Super Admin cannot self-demote or self-deactivate.');
    }
    const targetRef = db.collection('users').doc(targetUid);
    const existingSnap = await targetRef.get();
    const isEdit = existingSnap.exists;
    // Prevent duplicate email across different UIDs
    const dupEmailSnap = await db.collection('users').where('email', '==', email).limit(5).get();
    if (dupEmailSnap.docs.some((d) => d.id !== targetUid)) {
        throw new https_1.HttpsError('already-exists', `Email ${email} is already bound to another user UID.`);
    }
    const auditRef = db.collection('audit_logs').doc();
    const batch = db.batch();
    if (isEdit) {
        const existingData = existingSnap.data();
        batch.update(targetRef, {
            fullName,
            role: role,
            siteIds: role === 'Super Admin' ? [] : siteIds,
            vendorId: role === 'Vendor' ? vendorId : null,
            subVendorId: role === 'Sub-Vendor' ? subVendorId : null,
            active,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
    }
    else {
        batch.set(targetRef, {
            uid: targetUid,
            fullName,
            email,
            role: role,
            siteIds: role === 'Super Admin' ? [] : siteIds,
            vendorId: role === 'Vendor' ? vendorId : null,
            subVendorId: role === 'Sub-Vendor' ? subVendorId : null,
            active,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
    }
    await batch.commit();
    return { ok: true, uid: targetUid, role, active };
});
/**
 * Trusted backend authorization verification endpoint mirroring Firestore Security Rules.
 */
exports.authorizeModuleAction = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    const data = (request.data ?? {});
    if (!data.module || !data.action) {
        throw new https_1.HttpsError('invalid-argument', 'module and action are required.');
    }
    let cabOwnerSubVendorId = null;
    let cabSiteIds = null;
    if (data.cabId) {
        const cabSnap = await db.collection('cabs').doc(data.cabId).get();
        if (!cabSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Referenced cab record does not exist.');
        }
        const cab = cabSnap.data() ?? {};
        cabOwnerSubVendorId = typeof cab.subVendorId === 'string' ? cab.subVendorId : null;
        cabSiteIds = Array.isArray(cab.siteIds) ? cab.siteIds : null;
    }
    const verdict = (0, rbac_1.authorizePrincipalAction)(actor, {
        module: data.module,
        action: data.action,
        siteId: data.siteId ?? null,
        vendorId: data.vendorId ?? null,
        subVendorId: data.subVendorId ?? null,
        cabOwnerSubVendorId,
        cabSiteIds,
    });
    if (!verdict.allowed) {
        throw new https_1.HttpsError('permission-denied', verdict.reason ?? 'Forbidden action.');
    }
    return { allowed: true, role: actor.role };
});
/**
 * Trusted backend expense submission verifying Sub-Vendor cab ownership and site scope.
 */
exports.submitCabExpenseSecure = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    const payload = (request.data ?? {});
    const cabId = typeof payload.cabId === 'string' ? payload.cabId.trim() : '';
    const siteId = typeof payload.siteId === 'string' ? payload.siteId.trim() : '';
    const expenseType = typeof payload.expenseType === 'string' ? payload.expenseType.trim() : '';
    const amount = Number(payload.amount);
    if (!cabId || !siteId || expenseType.length < 2 || !Number.isFinite(amount) || amount <= 0) {
        throw new https_1.HttpsError('invalid-argument', 'Valid cabId, siteId, expenseType, and positive amount are required.');
    }
    const cabSnap = await db.collection('cabs').doc(cabId).get();
    if (!cabSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Cab does not exist.');
    }
    const cab = cabSnap.data();
    if (cab.active !== true) {
        throw new https_1.HttpsError('failed-precondition', 'Cannot log expense against an inactive cab.');
    }
    const verdict = (0, rbac_1.authorizePrincipalAction)(actor, {
        module: 'daily_expenses',
        action: 'create',
        siteId,
        vendorId: cab.vendorId ?? null,
        subVendorId: cab.subVendorId ?? null,
        cabOwnerSubVendorId: cab.subVendorId ?? null,
        cabSiteIds: cab.siteIds ?? [],
    });
    if (!verdict.allowed) {
        throw new https_1.HttpsError('permission-denied', verdict.reason ?? 'Expense submission denied.');
    }
    const expenseRef = db.collection('daily_cab_expenses').doc();
    const auditRef = db.collection('audit_logs').doc();
    const batch = db.batch();
    batch.set(expenseRef, {
        cabId,
        cabNumber: cab.cabNumber,
        siteId,
        vendorId: cab.vendorId ?? 'INDEPENDENT',
        subVendorId: cab.subVendorId ?? actor.subVendorId ?? cab.vendorId ?? 'DIRECT',
        expenseType,
        amount,
        status: 'Pending',
        submittedByUid: actor.uid,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    batch.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Daily Cab Expenses',
        action: 'Submitted Cab Expense',
        recordRef: `${cab.cabNumber} (${expenseType})`,
        siteId,
        site: siteId,
        summary: `Submitted ${expenseType} expense of INR ${amount} for cab ${cab.cabNumber}`,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { ok: true, expenseId: expenseRef.id, status: 'Pending' };
});
/**
 * Trusted backend financial document issuance enforcing site scope and terminal locking.
 */
exports.issueFinancialDocumentSecure = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    const payload = (request.data ?? {});
    if ((payload.collectionName !== 'client_invoices' && payload.collectionName !== 'vendor_bills') ||
        typeof payload.docId !== 'string' ||
        !payload.docId.trim()) {
        throw new https_1.HttpsError('invalid-argument', 'Valid collectionName and docId are required.');
    }
    const docRef = db.collection(payload.collectionName).doc(payload.docId.trim());
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Financial document not found.');
    }
    const docData = docSnap.data();
    const targetModule = payload.collectionName === 'client_invoices' ? 'client_invoices' : 'vendor_bills';
    const verdict = (0, rbac_1.authorizePrincipalAction)(actor, {
        module: targetModule,
        action: 'issue',
        siteId: docData.siteId,
        vendorId: docData.vendorId ?? null,
        subVendorId: docData.subVendorId ?? null,
    });
    if (!verdict.allowed) {
        throw new https_1.HttpsError('permission-denied', verdict.reason ?? 'Not authorized to issue financial documents.');
    }
    if (docData.status === 'Issued (Locked)') {
        throw new https_1.HttpsError('failed-precondition', 'Document is already Issued (Locked).');
    }
    const auditRef = db.collection('audit_logs').doc();
    const batch = db.batch();
    batch.update(docRef, {
        status: 'Issued (Locked)',
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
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
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { ok: true, status: 'Issued (Locked)' };
});
async function assertPermittedActiveSites(actor, siteIds) {
    if (siteIds.length === 0) {
        throw new https_1.HttpsError('invalid-argument', 'At least one permitted operating site is required.');
    }
    for (const sid of siteIds) {
        if (actor.role !== 'Super Admin' && !actor.siteIds.includes(sid)) {
            throw new https_1.HttpsError('permission-denied', `Site "${sid}" is not assigned to your account.`);
        }
        const siteSnap = await db.collection('sites').doc(sid).get();
        if (siteSnap.exists && siteSnap.data()?.active === false) {
            throw new https_1.HttpsError('failed-precondition', `Site "${sid}" is inactive and cannot be newly assigned.`);
        }
    }
}
exports.manageVendorSecure = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    const p = (request.data ?? {});
    const isEdit = p.isEdit === true;
    const permCheck = (0, rbac_1.authorizePrincipalAction)(actor, {
        module: 'vendors_sub_vendors',
        action: isEdit ? 'update' : 'create',
        siteId: actor.role === 'Super Admin' ? null : actor.siteIds[0],
    });
    if (!permCheck.allowed) {
        throw new https_1.HttpsError('permission-denied', permCheck.reason ?? 'Not authorized.');
    }
    const vendorName = typeof p.vendorName === 'string' ? p.vendorName.trim() : '';
    const vendorCode = typeof p.vendorCode === 'string' ? p.vendorCode.trim().toUpperCase() : '';
    const contactPerson = typeof p.contactPerson === 'string' ? p.contactPerson.trim() : '';
    const mobileNumber = typeof p.mobileNumber === 'string' ? p.mobileNumber.trim() : '';
    const permittedSiteIds = Array.isArray(p.permittedSiteIds)
        ? Array.from(new Set(p.permittedSiteIds.filter((s) => typeof s === 'string' && s.trim().length > 0)))
        : [];
    if (vendorName.length < 2 || !/^[A-Z0-9_-]{2,32}$/.test(vendorCode) || contactPerson.length < 2 || mobileNumber.length < 6) {
        throw new https_1.HttpsError('invalid-argument', 'Vendor name, valid code, contact person, and mobile number are required.');
    }
    await assertPermittedActiveSites(actor, permittedSiteIds);
    const vendorId = typeof p.vendorId === 'string' && p.vendorId.trim()
        ? p.vendorId.trim()
        : db.collection('vendors').doc().id;
    const codeRef = db.collection('vendor_codes').doc(vendorCode);
    const vendorRef = db.collection('vendors').doc(vendorId);
    const auditRef = db.collection('audit_logs').doc();
    await db.runTransaction(async (tx) => {
        const codeSnap = await tx.get(codeRef);
        if (codeSnap.exists && codeSnap.data()?.vendorId !== vendorId) {
            throw new https_1.HttpsError('already-exists', `Vendor code "${vendorCode}" already exists.`);
        }
        const existingSnap = await tx.get(vendorRef);
        if (isEdit && !existingSnap.exists) {
            throw new https_1.HttpsError('not-found', `Vendor ${vendorId} not found.`);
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
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        };
        if (isEdit) {
            tx.update(vendorRef, baseData);
        }
        else {
            tx.set(vendorRef, {
                ...baseData,
                createdBy: actor.uid,
                createdAt: firestore_1.FieldValue.serverTimestamp(),
            });
        }
        tx.set(codeRef, { vendorId, vendorCode, updatedAt: firestore_1.FieldValue.serverTimestamp() });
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
    });
    return { ok: true, vendorId, vendorCode };
});
exports.manageSubVendorSecure = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    const p = (request.data ?? {});
    const isEdit = p.isEdit === true;
    const permCheck = (0, rbac_1.authorizePrincipalAction)(actor, {
        module: 'vendors_sub_vendors',
        action: isEdit ? 'update' : 'create',
        siteId: actor.role === 'Super Admin' ? null : actor.siteIds[0],
    });
    if (!permCheck.allowed) {
        throw new https_1.HttpsError('permission-denied', permCheck.reason ?? 'Not authorized.');
    }
    const subVendorName = typeof p.subVendorName === 'string' ? p.subVendorName.trim() : '';
    const subVendorCode = typeof p.subVendorCode === 'string' ? p.subVendorCode.trim().toUpperCase() : '';
    const ownershipType = p.ownershipType === 'MULTI_CAB_OWNER' ? 'MULTI_CAB_OWNER' : p.ownershipType === 'SINGLE_CAB_OWNER' ? 'SINGLE_CAB_OWNER' : null;
    const linkedVendorId = typeof p.linkedVendorId === 'string' && p.linkedVendorId.trim() ? p.linkedVendorId.trim() : null;
    const contactPerson = typeof p.contactPerson === 'string' ? p.contactPerson.trim() : '';
    const mobileNumber = typeof p.mobileNumber === 'string' ? p.mobileNumber.trim() : '';
    const permittedSiteIds = Array.isArray(p.permittedSiteIds)
        ? Array.from(new Set(p.permittedSiteIds.filter((s) => typeof s === 'string' && s.trim().length > 0)))
        : [];
    if (!ownershipType || subVendorName.length < 2 || !/^[A-Z0-9_-]{2,32}$/.test(subVendorCode) || contactPerson.length < 2 || mobileNumber.length < 6) {
        throw new https_1.HttpsError('invalid-argument', 'Sub-vendor name, valid code, ownershipType, contactPerson, and mobileNumber are required.');
    }
    await assertPermittedActiveSites(actor, permittedSiteIds);
    const subVendorId = typeof p.subVendorId === 'string' && p.subVendorId.trim()
        ? p.subVendorId.trim()
        : db.collection('sub_vendors').doc().id;
    const codeRef = db.collection('sub_vendor_codes').doc(subVendorCode);
    const svRef = db.collection('sub_vendors').doc(subVendorId);
    const auditRef = db.collection('audit_logs').doc();
    await db.runTransaction(async (tx) => {
        const codeSnap = await tx.get(codeRef);
        if (codeSnap.exists && codeSnap.data()?.subVendorId !== subVendorId) {
            throw new https_1.HttpsError('already-exists', `Sub-Vendor code "${subVendorCode}" already exists.`);
        }
        const existingSnap = await tx.get(svRef);
        if (isEdit && !existingSnap.exists) {
            throw new https_1.HttpsError('not-found', `Sub-Vendor ${subVendorId} not found.`);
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
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        };
        if (isEdit) {
            tx.update(svRef, baseData);
        }
        else {
            tx.set(svRef, {
                ...baseData,
                createdBy: actor.uid,
                createdAt: firestore_1.FieldValue.serverTimestamp(),
            });
        }
        tx.set(codeRef, { subVendorId, subVendorCode, updatedAt: firestore_1.FieldValue.serverTimestamp() });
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
    });
    return { ok: true, subVendorId, subVendorCode, ownershipType, linkedVendorId };
});
exports.manageCabSecure = (0, https_1.onCall)(async (request) => {
    const actor = await loadVerifiedUserProfile(request.auth);
    const p = (request.data ?? {});
    const isEdit = p.isEdit === true;
    const ownerType = typeof p.ownerType === 'string' ? p.ownerType.trim() : '';
    const vendorId = typeof p.vendorId === 'string' && p.vendorId.trim() ? p.vendorId.trim() : null;
    const subVendorId = typeof p.subVendorId === 'string' && p.subVendorId.trim() ? p.subVendorId.trim() : null;
    const permittedSiteIds = Array.isArray(p.permittedSiteIds)
        ? Array.from(new Set(p.permittedSiteIds.filter((s) => typeof s === 'string' && s.trim().length > 0)))
        : [];
    const permCheck = (0, rbac_1.authorizePrincipalAction)(actor, {
        module: 'cabs',
        action: isEdit ? 'update' : 'create',
        siteId: permittedSiteIds[0] ?? null,
        vendorId,
        subVendorId,
    });
    if (!permCheck.allowed) {
        throw new https_1.HttpsError('permission-denied', permCheck.reason ?? 'Not authorized to manage this cab.');
    }
    const cabNumber = typeof p.cabNumber === 'string' ? p.cabNumber.trim().toUpperCase() : '';
    const category = typeof p.category === 'string' ? p.category.trim() : '';
    if (cabNumber.length < 4 || !category) {
        throw new https_1.HttpsError('invalid-argument', 'Valid cabNumber and category are required.');
    }
    await assertPermittedActiveSites(actor, permittedSiteIds);
    const cabId = typeof p.cabId === 'string' && p.cabId.trim()
        ? p.cabId.trim()
        : db.collection('cabs').doc().id;
    const isSubOwned = ownerType === 'OWNED_BY_SUBVENDOR' || ownerType === 'Sub-Vendor';
    if (isSubOwned && subVendorId && p.active !== false) {
        const svSnap = await db.collection('sub_vendors').doc(subVendorId).get();
        if (svSnap.exists && svSnap.data()?.ownershipType === 'SINGLE_CAB_OWNER') {
            const existingCabsSnap = await db
                .collection('cabs')
                .where('subVendorId', '==', subVendorId)
                .where('active', '==', true)
                .get();
            if (existingCabsSnap.docs.some((d) => d.id !== cabId)) {
                throw new https_1.HttpsError('failed-precondition', 'Single-Cab Owner sub-vendor cannot maintain more than one active cab.');
            }
        }
    }
    const cabRef = db.collection('cabs').doc(cabId);
    const auditRef = db.collection('audit_logs').doc();
    const batch = db.batch();
    const payload = {
        cabId,
        cabNumber,
        category,
        ownerType,
        vendorId: ownerType === 'COMPANY_OWNED' ? null : vendorId,
        subVendorId: isSubOwned ? subVendorId : null,
        siteIds: permittedSiteIds,
        permittedSiteIds,
        active: p.active !== false,
        updatedBy: actor.uid,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    };
    if (isEdit) {
        batch.update(cabRef, payload);
    }
    else {
        batch.set(cabRef, { ...payload, createdBy: actor.uid, createdAt: firestore_1.FieldValue.serverTimestamp() });
    }
    batch.set(auditRef, {
        actorUid: actor.uid,
        actorName: actor.fullName,
        actorRole: actor.role,
        module: 'Cab Management',
        action: isEdit ? 'Updated Cab Ownership / Record' : 'Registered Cab',
        targetUid: cabId,
        recordRef: cabNumber,
        siteId: permittedSiteIds[0],
        site: permittedSiteIds.join(', '),
        summary: `${cabNumber} (${ownerType}) across sites [${permittedSiteIds.join(', ')}]`,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { ok: true, cabId, cabNumber };
});
//# sourceMappingURL=index.js.map