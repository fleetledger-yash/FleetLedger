import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.mjs';
import {
  checkSubVendorDeleteSafety,
  checkVendorDeleteSafety,
  evaluateRbacAuthorization,
  validateCabPayload,
  validateSubVendorPayload,
  validateVendorPayload,
} from '../server/rbacPolicy.mjs';

const PROFILES = {
  superAdmin: {
    uid: 'super-uid',
    fullName: 'Vikramaditya Rao',
    email: 'uktradewithus@gmail.com',
    emailVerified: true,
    role: 'Super Admin',
    siteIds: [],
    vendorId: null,
    subVendorId: null,
    active: true,
  },
  opsAdmin: {
    uid: 'ops-uid',
    fullName: 'Ops Admin',
    email: 'ops@fleetledger.example',
    emailVerified: true,
    role: 'Operations Admin',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: null,
    active: true,
  },
  siteManager: {
    uid: 'mgr-uid',
    fullName: 'Arjun Mehta',
    email: 'arjun.blr@fleetledger.example',
    emailVerified: true,
    role: 'Site Manager',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: null,
    active: true,
  },
  financeTeam: {
    uid: 'fin-uid',
    fullName: 'Deepika Sharma',
    email: 'finance@fleetledger.example',
    emailVerified: true,
    role: 'Accounts / Finance Team',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: null,
    active: true,
  },
  vendorA: {
    uid: 'ven-a-uid',
    fullName: 'Deccan Fleet',
    email: 'deccan@fleetledger.example',
    emailVerified: true,
    role: 'Vendor',
    siteIds: ['site-1'],
    vendorId: 'ven-1',
    subVendorId: null,
    active: true,
  },
  subVendorA: {
    uid: 'sub-a-uid',
    fullName: 'Ramesh Transport',
    email: 'ramesh@fleetledger.example',
    emailVerified: true,
    role: 'Sub-Vendor',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: 'sub-1',
    active: true,
  },
};

const ACTIVE_SITES = ['site-1', 'site-2', 'site-3'];

const EXISTING_VENDORS = [
  {
    id: 'ven-1',
    vendorId: 'ven-1',
    vendorName: 'Deccan Fleet Logistics',
    vendorCode: 'VN-DFL01',
    mobileNumber: '+91 99001 44556',
    permittedSiteIds: ['site-1', 'site-2'],
    active: true,
  },
];

const EXISTING_SUB_VENDORS = [
  {
    id: 'sub-1',
    subVendorId: 'sub-1',
    subVendorName: 'Ramesh Transport Associates',
    subVendorCode: 'SV-RAM01',
    ownershipType: 'MULTI_CAB_OWNER',
    linkedVendorId: 'ven-1',
    mobileNumber: '+91 98451 22001',
    permittedSiteIds: ['site-1', 'site-2'],
    active: true,
  },
  {
    id: 'sub-2',
    subVendorId: 'sub-2',
    subVendorName: 'Imran Shaikh (Individual Owner)',
    subVendorCode: 'SV-IMR02',
    ownershipType: 'SINGLE_CAB_OWNER',
    linkedVendorId: null,
    mobileNumber: '+91 98231 66778',
    permittedSiteIds: ['site-1'],
    active: true,
  },
];

const EXISTING_CABS = [
  {
    id: 'cab-1',
    cabId: 'cab-1',
    cabNumber: 'KA-01-AB-1234',
    ownerType: 'OWNED_BY_SUBVENDOR',
    vendorId: 'ven-1',
    subVendorId: 'sub-1',
    permittedSiteIds: ['site-1'],
    active: true,
  },
  {
    id: 'cab-3',
    cabId: 'cab-3',
    cabNumber: 'MH-12-PQ-3456',
    ownerType: 'OWNED_BY_SUBVENDOR',
    vendorId: null,
    subVendorId: 'sub-2',
    permittedSiteIds: ['site-1'],
    active: true,
  },
];

let server;
let baseUrl = '';

async function callApi(endpoint, tokenKey, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (tokenKey) headers.Authorization = `Bearer ${tokenKey}`;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, json };
}

describe('Command 09 — Vendor & Sub-Vendor Master Management Suite (All 10 Scenarios)', () => {
  before(async () => {
    const app = createApp({
      resolvePrincipal: async (req) => {
        const auth = req.headers.authorization;
        if (!auth || !auth.startsWith('Bearer ')) {
          return { errorStatus: 401, errorMessage: 'Missing token.' };
        }
        const profile = PROFILES[auth.slice('Bearer '.length).trim()];
        return profile
          ? { principal: profile }
          : { errorStatus: 403, errorMessage: 'Unknown principal.' };
      },
    });
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(() => resolve()));
  });

  it('1. Creates vendor with required fields and assigns 2 active sites', async () => {
    const res = await callApi('/api/vendors/validate', 'superAdmin', {
      payload: {
        vendorName: 'Sahyadri Mobility Partners',
        vendorCode: 'vn-smp02',
        contactPerson: 'Vikram Joshi',
        mobileNumber: '+91 98230 55667',
        email: 'billing@sahyadri.example',
        permittedSiteIds: ['site-1', 'site-3'],
        active: true,
      },
      existingVendors: EXISTING_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.valid, true);
    assert.equal(res.json.normalizedVendorCode, 'VN-SMP02');
    assert.deepEqual(res.json.normalizedSiteIds, ['site-1', 'site-3']);

    // Missing required contactPerson rejected
    const missingContact = validateVendorPayload(
      PROFILES.superAdmin,
      {
        vendorName: 'Valid Vendor',
        vendorCode: 'VN-NEW01',
        contactPerson: '',
        mobileNumber: '+91 98000 00001',
        permittedSiteIds: ['site-1'],
      },
      EXISTING_VENDORS,
      ACTIVE_SITES,
      false
    );
    assert.equal(missingContact.valid, false);
    assert.equal(missingContact.status, 400);
  });

  it('2 & 3. Supports single-cab, multi-cab, linked vendor, and independent sub-vendor (no parent vendor)', async () => {
    // Single cab owner linked to parent vendor
    const singleLinked = await callApi('/api/sub-vendors/validate', 'superAdmin', {
      payload: {
        subVendorName: 'Anil Single Cab',
        subVendorCode: 'sv-anl03',
        ownershipType: 'SINGLE_CAB_OWNER',
        linkedVendorId: 'ven-1',
        contactPerson: 'Anil Rao',
        mobileNumber: '+91 98111 22334',
        permittedSiteIds: ['site-1'],
      },
      existingSubVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(singleLinked.status, 200);
    assert.equal(singleLinked.json.normalizedSubVendorCode, 'SV-ANL03');

    // Multi-cab independent sub-vendor (linkedVendorId: null) across multiple sites
    const multiIndependent = await callApi('/api/sub-vendors/validate', 'superAdmin', {
      payload: {
        subVendorName: 'Sri Sai Independent Fleet',
        subVendorCode: 'sv-sai04',
        ownershipType: 'MULTI_CAB_OWNER',
        linkedVendorId: null,
        contactPerson: 'Venkatesh Rao',
        mobileNumber: '+91 97010 99887',
        permittedSiteIds: ['site-1', 'site-2'],
      },
      existingSubVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(multiIndependent.status, 200);
    assert.equal(multiIndependent.json.valid, true);
    assert.deepEqual(multiIndependent.json.normalizedSiteIds, ['site-1', 'site-2']);
  });

  it('4 & 5. Integrates cabs (Vendor / Sub-Vendor / Company) & enforces SINGLE_CAB_OWNER 1-active-cab cap', async () => {
    // 4a. Second active cab rejected for SINGLE_CAB_OWNER (sub-2 already has cab-3)
    const secondCabSingleOwner = await callApi('/api/cabs/validate', 'superAdmin', {
      payload: {
        cabNumber: 'MH-12-NEW-9999',
        category: 'Sedan',
        ownerType: 'OWNED_BY_SUBVENDOR',
        subVendorId: 'sub-2',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      existingCabs: EXISTING_CABS,
      subVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(secondCabSingleOwner.status, 409);
    assert.match(secondCabSingleOwner.json.error, /Single[- ]Cab Owner/i);

    // 4b. Additional cab allowed for MULTI_CAB_OWNER (sub-1)
    const secondCabMultiOwner = await callApi('/api/cabs/validate', 'superAdmin', {
      payload: {
        cabNumber: 'KA-01-CD-5678',
        category: 'SUV',
        ownerType: 'OWNED_BY_SUBVENDOR',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      existingCabs: EXISTING_CABS,
      subVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(secondCabMultiOwner.status, 200);

    // 4c. OWNED_BY_VENDOR and COMPANY_OWNED cabs allowed
    const vendorCab = validateCabPayload(
      PROFILES.superAdmin,
      {
        cabNumber: 'KA-01-VEN-1001',
        category: 'SUV',
        ownerType: 'OWNED_BY_VENDOR',
        vendorId: 'ven-1',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      EXISTING_CABS,
      EXISTING_SUB_VENDORS,
      ACTIVE_SITES,
      false
    );
    assert.equal(vendorCab.valid, true);

    const companyCab = validateCabPayload(
      PROFILES.superAdmin,
      {
        cabNumber: 'KA-01-CMP-2002',
        category: 'Sedan',
        ownerType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      EXISTING_CABS,
      EXISTING_SUB_VENDORS,
      ACTIVE_SITES,
      false
    );
    assert.equal(companyCab.valid, true);
  });

  it('5b. Sub-Vendor role can manage own cabs only and cannot manage another Sub-Vendor cabs or master vendor directory', async () => {
    const subOwnCab = await callApi('/api/cabs/validate', 'subVendorA', {
      payload: {
        cabNumber: 'KA-01-OWN-4455',
        category: 'Sedan',
        ownerType: 'OWNED_BY_SUBVENDOR',
        subVendorId: 'sub-1',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      existingCabs: EXISTING_CABS,
      subVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(subOwnCab.status, 200);

    const subOtherCab = await callApi('/api/cabs/validate', 'subVendorA', {
      payload: {
        cabNumber: 'MH-12-BAD-0001',
        category: 'Sedan',
        ownerType: 'OWNED_BY_SUBVENDOR',
        subVendorId: 'sub-2',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      existingCabs: EXISTING_CABS,
      subVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(subOtherCab.status, 403);

    const subCreateVendorDenied = await callApi('/api/vendors/validate', 'subVendorA', {
      payload: {
        vendorName: 'Unauthorized Vendor',
        vendorCode: 'VN-NOPE',
        contactPerson: 'Nope',
        mobileNumber: '+91 90000 00000',
        permittedSiteIds: ['site-1'],
      },
      existingVendors: EXISTING_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(subCreateVendorDenied.status, 403);
  });

  it('6. Rejects inactive sites and unassigned sites across Vendors, Sub-Vendors, and Cabs', async () => {
    // Inactive site-4 rejected even for Super Admin
    const inactiveSiteVendor = await callApi('/api/vendors/validate', 'superAdmin', {
      payload: {
        vendorName: 'Inactive Site Vendor',
        vendorCode: 'VN-INACT',
        contactPerson: 'Ravi',
        mobileNumber: '+91 98000 11111',
        permittedSiteIds: ['site-4'],
      },
      existingVendors: EXISTING_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(inactiveSiteVendor.status, 400);
    assert.match(inactiveSiteVendor.json.error, /inactive or (invalid|unknown) site/i);

    // Ops Admin (site-1 only) denied creating sub-vendor on unassigned site-2
    const opsUnassignedSite = await callApi('/api/sub-vendors/validate', 'opsAdmin', {
      payload: {
        subVendorName: 'Cross Site SV',
        subVendorCode: 'SV-CROSS2',
        ownershipType: 'SINGLE_CAB_OWNER',
        contactPerson: 'Suresh',
        mobileNumber: '+91 98111 00002',
        permittedSiteIds: ['site-2'],
      },
      existingSubVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(opsUnassignedSite.status, 403);
  });

  it('7. Rejects duplicate vendorCode / subVendorCode and emits duplicate warning on matching mobile/name', async () => {
    const dupVendorCode = await callApi('/api/vendors/validate', 'superAdmin', {
      payload: {
        vendorName: 'Different Name Logistics',
        vendorCode: 'vn-dfl01',
        contactPerson: 'Aarav',
        mobileNumber: '+91 98000 22222',
        permittedSiteIds: ['site-1'],
      },
      existingVendors: EXISTING_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(dupVendorCode.status, 409);

    const dupSubVendorCode = await callApi('/api/sub-vendors/validate', 'superAdmin', {
      payload: {
        subVendorName: 'Different Sub-Vendor',
        subVendorCode: 'sv-ram01',
        ownershipType: 'SINGLE_CAB_OWNER',
        contactPerson: 'Kumar',
        mobileNumber: '+91 98000 33333',
        permittedSiteIds: ['site-1'],
      },
      existingSubVendors: EXISTING_SUB_VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(dupSubVendorCode.status, 409);

    // Duplicate mobile triggers non-blocking duplicateWarning
    const mobileDupWarn = validateVendorPayload(
      PROFILES.superAdmin,
      {
        vendorName: 'Brand New Logistics',
        vendorCode: 'VN-UNIQUE9',
        contactPerson: 'Mahesh',
        mobileNumber: '9900144556',
        permittedSiteIds: ['site-1'],
      },
      EXISTING_VENDORS,
      ACTIVE_SITES,
      false
    );
    assert.equal(mobileDupWarn.valid, true);
    assert.match(String(mobileDupWarn.duplicateWarning), /Possible duplicate vendor/i);
  });

  it('8. Blocks deletion when linked sub-vendors, cabs, trips, or bills exist; allows unlinked delete', async () => {
    const vendorBlocked = await callApi('/api/vendors/check-delete', 'superAdmin', {
      vendorId: 'ven-1',
      linkedCounts: { subVendors: 2, cabs: 3, trips: 1, bills: 0 },
    });
    assert.equal(vendorBlocked.status, 409);
    assert.equal(vendorBlocked.json.allowed, false);
    assert.match(vendorBlocked.json.error, /Deactivate the vendor instead/i);

    const subVendorBlocked = await callApi('/api/sub-vendors/check-delete', 'superAdmin', {
      subVendorId: 'sub-1',
      linkedCounts: { cabs: 1, trips: 0, bills: 1 },
    });
    assert.equal(subVendorBlocked.status, 409);
    assert.equal(subVendorBlocked.json.allowed, false);
    assert.match(subVendorBlocked.json.error, /Deactivate the sub-vendor instead/i);

    assert.equal(
      checkVendorDeleteSafety(PROFILES.superAdmin, 'ven-clean', {
        subVendors: 0,
        cabs: 0,
        trips: 0,
        bills: 0,
      }).allowed,
      true
    );
    assert.equal(
      checkSubVendorDeleteSafety(PROFILES.superAdmin, 'sub-clean', {
        cabs: 0,
        trips: 0,
        bills: 0,
      }).allowed,
      true
    );
  });

  it('9. Enforces role permissions across Site Manager, Accounts/Finance, Vendor, and Sub-Vendor', () => {
    assert.equal(
      evaluateRbacAuthorization(PROFILES.siteManager, {
        module: 'vendors_sub_vendors',
        action: 'read',
        siteId: 'site-1',
      }).allowed,
      true
    );
    assert.equal(
      evaluateRbacAuthorization(PROFILES.siteManager, {
        module: 'vendors_sub_vendors',
        action: 'create',
        siteId: 'site-1',
      }).allowed,
      false
    );
    assert.equal(
      evaluateRbacAuthorization(PROFILES.financeTeam, {
        module: 'vendors_sub_vendors',
        action: 'update',
        siteId: 'site-1',
      }).allowed,
      false
    );
    assert.equal(
      evaluateRbacAuthorization(PROFILES.vendorA, {
        module: 'vendors_sub_vendors',
        action: 'read',
        siteId: 'site-1',
        vendorId: 'ven-1',
      }).allowed,
      true
    );
    assert.equal(
      evaluateRbacAuthorization(PROFILES.vendorA, {
        module: 'vendors_sub_vendors',
        action: 'read',
        siteId: 'site-1',
        vendorId: 'ven-2',
      }).allowed,
      false
    );
  });

  it('10. Frontend & Firestore parity: 8-section profiles, no default paymentTerms, live listeners, and error-safe UI', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const vendorSvcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/vendorService.ts'),
      'utf8'
    );
    const vendorPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/VendorManagementPage.tsx'),
      'utf8'
    );
    const subVendorPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/SubVendorManagementPage.tsx'),
      'utf8'
    );
    const cabPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/CabManagementPage.tsx'),
      'utf8'
    );

    // 8 profile sections present on both Vendor & Sub-Vendor Profile pages
    const requiredSections = [
      'Basic Information',
      'Contact Information',
      'Assigned Sites',
      'Linked Cabs',
      'Related Trips',
      'Payment Information',
      'Account Status',
      'Activity History',
    ];
    for (const section of requiredSections) {
      assert.ok(vendorPageSrc.includes(section), `VendorManagementPage missing section: ${section}`);
      assert.ok(
        subVendorPageSrc.includes(section),
        `SubVendorManagementPage missing section: ${section}`
      );
    }

    // No default payment terms assumed
    assert.ok(vendorPageSrc.includes('paymentTerms: \'\''));
    assert.ok(subVendorPageSrc.includes('paymentTerms: \'\''));
    assert.ok(vendorPageSrc.includes('No Default Assumed'));
    assert.ok(subVendorPageSrc.includes('No Default Assumed'));

    // Live listeners & transactions in vendorService.ts
    assert.ok(vendorSvcSrc.includes('onSnapshot'));
    assert.ok(vendorSvcSrc.includes('includeMetadataChanges: true'));
    assert.ok(vendorSvcSrc.includes('runTransaction'));
    assert.ok(vendorSvcSrc.includes('SINGLE_CAB_OWNER'));
    assert.ok(vendorSvcSrc.includes('OWNED_BY_VENDOR'));
    assert.ok(vendorSvcSrc.includes('OWNED_BY_SUBVENDOR'));
    assert.ok(vendorSvcSrc.includes('COMPANY_OWNED'));

    // Cab page integrates all 3 owner types cleanly
    assert.ok(cabPageSrc.includes('VENDOR_OWNED'));
    assert.ok(cabPageSrc.includes('SUBVENDOR_OWNED'));
    assert.ok(cabPageSrc.includes('COMPANY_OWNED'));
    assert.ok(cabPageSrc.includes('subscribePermittedCabs'));

    // Non-misleading error KPI state
    assert.ok(vendorPageSrc.includes("syncError ? '—' : scopedVendors.length"));
    assert.ok(subVendorPageSrc.includes("syncError ? '—' : scopedSubVendors.length"));
    assert.ok(cabPageSrc.includes("syncError ? '—' : scopedCabs.length"));

    // Firestore rules Super Admin short-circuit & optional linkedVendorId
    assert.match(
      rulesSrc,
      /match \/vendors\/\{vendorId\}\s*\{[\s\S]*?allow get: if isValidId\(vendorId\) && \(\s*isSuperAdmin\(\) \|\|/
    );
    assert.match(
      rulesSrc,
      /match \/sub_vendors\/\{subVendorId\}\s*\{[\s\S]*?allow get: if isValidId\(subVendorId\) && \(\s*isSuperAdmin\(\) \|\|/
    );
    assert.ok(rulesSrc.includes("isOptionalId(data, 'linkedVendorId')"));
  });
});
