import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.mjs';
import {
  checkCabDeleteSafety,
  evaluateRbacAuthorization,
  normalizeCabOwnershipType,
  validateCabPayload,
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
    siteIds: ['site-1', 'site-2'],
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
  subVendorSingle: {
    uid: 'sub-single-uid',
    fullName: 'Imran Shaikh',
    email: 'imran@fleetledger.example',
    emailVerified: true,
    role: 'Sub-Vendor',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: 'sub-single-1',
    active: true,
  },
  subVendorMulti: {
    uid: 'sub-multi-uid',
    fullName: 'Ramesh Transport Associates',
    email: 'ramesh@fleetledger.example',
    emailVerified: true,
    role: 'Sub-Vendor',
    siteIds: ['site-1', 'site-2'],
    vendorId: null,
    subVendorId: 'sub-multi-1',
    active: true,
  },
};

const ACTIVE_SITES = ['site-1', 'site-2', 'site-3'];

const VENDORS = [
  {
    id: 'ven-1',
    vendorId: 'ven-1',
    vendorName: 'Deccan Fleet Logistics',
    vendorCode: 'VN-DFL01',
    permittedSiteIds: ['site-1', 'site-2'],
    active: true,
  },
  {
    id: 'ven-inactive',
    vendorId: 'ven-inactive',
    vendorName: 'Dormant Vendor LLP',
    vendorCode: 'VN-DORM9',
    permittedSiteIds: ['site-1'],
    active: false,
  },
];

const SUB_VENDORS = [
  {
    id: 'sub-single-1',
    subVendorId: 'sub-single-1',
    subVendorName: 'Imran Shaikh',
    subVendorCode: 'SV-IMR01',
    ownershipType: 'SINGLE_CAB_OWNER',
    linkedVendorId: 'ven-1',
    vendorId: 'ven-1',
    permittedSiteIds: ['site-1'],
    active: true,
  },
  {
    id: 'sub-multi-1',
    subVendorId: 'sub-multi-1',
    subVendorName: 'Ramesh Transport Associates',
    subVendorCode: 'SV-RAM01',
    ownershipType: 'MULTI_CAB_OWNER',
    linkedVendorId: 'ven-1',
    vendorId: 'ven-1',
    permittedSiteIds: ['site-1', 'site-2'],
    active: true,
  },
  {
    id: 'sub-inactive',
    subVendorId: 'sub-inactive',
    subVendorName: 'Retired Transport',
    subVendorCode: 'SV-RET01',
    ownershipType: 'MULTI_CAB_OWNER',
    permittedSiteIds: ['site-1'],
    active: false,
  },
];

const EXISTING_CABS = [
  {
    id: 'cab-co-1',
    cabId: 'cab-co-1',
    registrationNumber: 'KA 01 AA 1001',
    cabNumber: 'KA 01 AA 1001',
    vehicleType: 'Sedan',
    ownershipType: 'COMPANY_OWNED',
    ownerId: 'COMPANY',
    vendorId: null,
    subVendorId: null,
    vendorAccessAuthorized: false,
    permittedSiteIds: ['site-1', 'site-2'],
    siteIds: ['site-1', 'site-2'],
    active: true,
  },
  {
    id: 'cab-sv-single-active',
    cabId: 'cab-sv-single-active',
    registrationNumber: 'KA 05 MN 5501',
    cabNumber: 'KA 05 MN 5501',
    vehicleType: 'Hatchback',
    ownershipType: 'SUBVENDOR_OWNED',
    ownerId: 'sub-single-1',
    vendorId: 'ven-1',
    subVendorId: 'sub-single-1',
    vendorAccessAuthorized: false,
    permittedSiteIds: ['site-1'],
    siteIds: ['site-1'],
    active: true,
  },
  {
    id: 'cab-sv-single-inactive',
    cabId: 'cab-sv-single-inactive',
    registrationNumber: 'KA 05 MN 5500',
    cabNumber: 'KA 05 MN 5500',
    vehicleType: 'Sedan',
    ownershipType: 'SUBVENDOR_OWNED',
    ownerId: 'sub-single-1',
    vendorId: 'ven-1',
    subVendorId: 'sub-single-1',
    vendorAccessAuthorized: false,
    permittedSiteIds: ['site-1'],
    siteIds: ['site-1'],
    active: false,
  },
  {
    id: 'cab-sv-multi-1',
    cabId: 'cab-sv-multi-1',
    registrationNumber: 'KA 03 RT 3301',
    cabNumber: 'KA 03 RT 3301',
    vehicleType: 'SUV',
    ownershipType: 'SUBVENDOR_OWNED',
    ownerId: 'sub-multi-1',
    vendorId: 'ven-1',
    subVendorId: 'sub-multi-1',
    vendorAccessAuthorized: false,
    permittedSiteIds: ['site-1'],
    siteIds: ['site-1'],
    active: true,
  },
];

let server;
let baseUrl = '';

async function apiJson(route, method = 'GET', tokenKey, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (tokenKey) headers.Authorization = `Bearer ${tokenKey}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Command 10 — Cab Master & Ownership Mapping Verification Suite', () => {
  before(async () => {
    const app = createApp({
      resolvePrincipal: async (req) => {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
          return { errorStatus: 401, errorMessage: 'Missing token' };
        }
        const key = authHeader.slice('Bearer '.length).trim();
        const profile = PROFILES[key];
        if (!profile) return { errorStatus: 403, errorMessage: 'Unknown principal' };
        return { principal: profile };
      },
    });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. Registers COMPANY_OWNED cab & rejects vendor/sub-vendor links on company fleet', async () => {
    const okRes = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        registrationNumber: '  ka 01 ab 9001  ',
        vehicleMake: 'Maruti Suzuki',
        vehicleModel: 'Dzire VXi',
        vehicleType: 'Sedan',
        vehicleCategory: 'Compact AC',
        seatingCapacity: 4,
        ownershipType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-1', 'site-3'],
        active: true,
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.normalizedRegistrationNumber, 'KA 01 AB 9001');
    assert.equal(okRes.data.normalizedOwnershipType, 'COMPANY_OWNED');
    assert.equal(okRes.data.ownerId, 'COMPANY');
    assert.deepEqual(okRes.data.normalizedSiteIds, ['site-1', 'site-3']);

    const badRes = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        registrationNumber: 'KA 01 AB 9002',
        ownershipType: 'COMPANY_OWNED',
        vendorId: 'ven-1',
        permittedSiteIds: ['site-1'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(badRes.status, 400);
    assert.match(badRes.data.error, /Company-owned cabs cannot be linked/i);
  });

  it('2. Registers VENDOR_OWNED cab & validates active vendor and permitted site subset', async () => {
    const okRes = await apiJson('/api/cabs/validate', 'POST', 'opsAdmin', {
      payload: {
        registrationNumber: 'KA 02 VN 4411',
        vehicleType: 'SUV',
        ownershipType: 'VENDOR_OWNED',
        vendorId: 'ven-1',
        permittedSiteIds: ['site-1', 'site-2'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.ownerId, 'ven-1');

    // Vendor is only permitted on site-1 & site-2; requesting site-3 must fail
    const outsideSiteRes = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        registrationNumber: 'KA 02 VN 4412',
        ownershipType: 'VENDOR_OWNED',
        vendorId: 'ven-1',
        permittedSiteIds: ['site-3'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(outsideSiteRes.status, 400);
    assert.match(outsideSiteRes.data.error, /exceed permitted sites/i);

    // Inactive vendor must fail
    const inactiveVendorRes = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        registrationNumber: 'KA 02 VN 4413',
        ownershipType: 'VENDOR_OWNED',
        vendorId: 'ven-inactive',
        permittedSiteIds: ['site-1'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(inactiveVendorRes.status, 400);
    assert.match(inactiveVendorRes.data.error, /inactive/i);
  });

  it('3. Registers multiple active cabs for MULTI_CAB_OWNER sub-vendor cleanly', async () => {
    const res = await apiJson('/api/cabs/validate', 'POST', 'subVendorMulti', {
      payload: {
        registrationNumber: 'KA 03 RT 3302',
        vehicleType: 'SUV',
        ownershipType: 'SUBVENDOR_OWNED',
        vendorId: 'ven-1',
        subVendorId: 'sub-multi-1',
        vendorAccessAuthorized: false,
        permittedSiteIds: ['site-1', 'site-2'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.ownerId, 'sub-multi-1');
  });

  it('4. Enforces SINGLE_CAB_OWNER 1-active-cab cap (409 on 2nd active cab; inactive cabs excluded)', () => {
    const blocked = validateCabPayload(
      PROFILES.superAdmin,
      {
        registrationNumber: 'KA 05 MN 5502',
        ownershipType: 'SUBVENDOR_OWNED',
        subVendorId: 'sub-single-1',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      false,
      VENDORS
    );
    assert.equal(blocked.valid, false);
    assert.equal(blocked.status, 409);
    assert.match(blocked.error, /SINGLE_CAB_OWNER/);

    // When only inactive cabs exist for that sub-vendor, 1 new active cab is allowed
    const onlyInactiveCabs = EXISTING_CABS.filter((c) => c.id !== 'cab-sv-single-active');
    const replacement = validateCabPayload(
      PROFILES.superAdmin,
      {
        registrationNumber: 'KA 05 MN 5502',
        ownershipType: 'SUBVENDOR_OWNED',
        subVendorId: 'sub-single-1',
        permittedSiteIds: ['site-1'],
        active: true,
      },
      onlyInactiveCabs,
      SUB_VENDORS,
      ACTIVE_SITES,
      false,
      VENDORS
    );
    assert.equal(replacement.valid, true);
  });

  it('5. Isolates unshared Sub-Vendor cabs from parent Vendor unless vendorAccessAuthorized=true', () => {
    const privateDeny = evaluateRbacAuthorization(PROFILES.vendorA, {
      module: 'cabs',
      action: 'read',
      siteId: 'site-1',
      vendorId: 'ven-1',
      ownershipType: 'SUBVENDOR_OWNED',
      vendorAccessAuthorized: false,
    });
    assert.equal(privateDeny.allowed, false);
    assert.equal(privateDeny.status, 403);

    const sharedAllow = evaluateRbacAuthorization(PROFILES.vendorA, {
      module: 'cabs',
      action: 'read',
      siteId: 'site-1',
      vendorId: 'ven-1',
      ownershipType: 'SUBVENDOR_OWNED',
      vendorAccessAuthorized: true,
    });
    assert.equal(sharedAllow.allowed, true);
  });

  it('6. Prevents duplicate cab registrationNumber across case & whitespace (409)', async () => {
    const dupRes = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        registrationNumber: 'ka01aa1001',
        ownershipType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-1'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(dupRes.status, 409);
    assert.match(dupRes.data.error, /Duplicate Cab Registration Number/i);

    // Editing the same cab with its own registration number is permitted
    const sameCabEdit = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        cabId: 'cab-co-1',
        registrationNumber: 'KA 01 AA 1001',
        ownershipType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-1', 'site-2'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: true,
    });
    assert.equal(sameCabEdit.status, 200);
  });

  it('7. Rejects inactive sites (400) & enforces Operations Admin assigned site scope (403)', async () => {
    const inactiveSiteRes = await apiJson('/api/cabs/validate', 'POST', 'superAdmin', {
      payload: {
        registrationNumber: 'KA 01 ZZ 7001',
        ownershipType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-1', 'site-archived'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(inactiveSiteRes.status, 400);
    assert.match(inactiveSiteRes.data.error, /inactive or unknown site/i);

    const unassignedSiteRes = await apiJson('/api/cabs/validate', 'POST', 'opsAdmin', {
      payload: {
        registrationNumber: 'KA 01 ZZ 7002',
        ownershipType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-3'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(unassignedSiteRes.status, 403);
  });

  it('8. Blocks deleting cabs linked to trips or expenses (409) & guides deactivation instead', async () => {
    const blockedRes = await apiJson('/api/cabs/check-delete', 'POST', 'superAdmin', {
      cabId: 'cab-co-1',
      linkedCounts: { trips: 4, dailyExpenses: 2 },
    });
    assert.equal(blockedRes.status, 409);
    assert.match(blockedRes.data.error, /Deactivate the cab instead/i);

    const allowedRes = await apiJson('/api/cabs/check-delete', 'POST', 'superAdmin', {
      cabId: 'cab-new-unused',
      linkedCounts: { trips: 0, dailyExpenses: 0, bills: 0 },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.data.allowed, true);

    const nonSuperDeny = checkCabDeleteSafety(PROFILES.opsAdmin, 'cab-new-unused', { trips: 0 });
    assert.equal(nonSuperDeny.allowed, false);
    assert.equal(nonSuperDeny.status, 403);
  });

  it('9. Validates seatingCapacity, driverMobile, calendar expiry dates & emits expiry warnings', () => {
    const badSeat = validateCabPayload(
      PROFILES.superAdmin,
      {
        registrationNumber: 'KA 01 ZZ 7010',
        ownershipType: 'COMPANY_OWNED',
        seatingCapacity: 0,
        permittedSiteIds: ['site-1'],
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      false,
      VENDORS
    );
    assert.equal(badSeat.valid, false);
    assert.equal(badSeat.status, 400);

    const badMobile = validateCabPayload(
      PROFILES.superAdmin,
      {
        registrationNumber: 'KA 01 ZZ 7011',
        ownershipType: 'COMPANY_OWNED',
        driverMobile: 'abc',
        permittedSiteIds: ['site-1'],
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      false,
      VENDORS
    );
    assert.equal(badMobile.valid, false);
    assert.equal(badMobile.status, 400);

    const badDate = validateCabPayload(
      PROFILES.superAdmin,
      {
        registrationNumber: 'KA 01 ZZ 7012',
        ownershipType: 'COMPANY_OWNED',
        insuranceExpiryDate: '2026-02-31',
        permittedSiteIds: ['site-1'],
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      false,
      VENDORS
    );
    assert.equal(badDate.valid, false);
    assert.equal(badDate.status, 400);

    const soonDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const expiredOk = validateCabPayload(
      PROFILES.superAdmin,
      {
        registrationNumber: 'KA 01 ZZ 7013',
        ownershipType: 'COMPANY_OWNED',
        insuranceExpiryDate: '2020-01-15',
        permitExpiryDate: soonDate,
        fitnessExpiryDate: '2099-12-31',
        permittedSiteIds: ['site-1'],
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      false,
      VENDORS
    );
    assert.equal(expiredOk.valid, true);
    assert.equal(expiredOk.expiryWarnings.length, 2);
  });

  it('10. Blocks Sub-Vendor from modifying ownership or permittedSiteIds on edit while allowing operational fields', () => {
    const lockedSiteChange = validateCabPayload(
      PROFILES.subVendorMulti,
      {
        cabId: 'cab-sv-multi-1',
        registrationNumber: 'KA 03 RT 3301',
        ownershipType: 'SUBVENDOR_OWNED',
        vendorId: 'ven-1',
        subVendorId: 'sub-multi-1',
        vendorAccessAuthorized: false,
        permittedSiteIds: ['site-1', 'site-2'],
        driverName: 'Mahesh K',
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      true,
      VENDORS
    );
    assert.equal(lockedSiteChange.valid, false);
    assert.equal(lockedSiteChange.status, 403);

    const operationalEditOk = validateCabPayload(
      PROFILES.subVendorMulti,
      {
        cabId: 'cab-sv-multi-1',
        registrationNumber: 'KA 03 RT 3301',
        ownershipType: 'SUBVENDOR_OWNED',
        vendorId: 'ven-1',
        subVendorId: 'sub-multi-1',
        vendorAccessAuthorized: false,
        permittedSiteIds: ['site-1'],
        driverName: 'Mahesh K',
        driverMobile: '+91 98450 98765',
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      true,
      VENDORS
    );
    assert.equal(operationalEditOk.valid, true);
  });

  it('11. Allows Super Admin & Operations Admin to update ownership, sharing, and permitted sites cleanly', () => {
    assert.equal(normalizeCabOwnershipType('OWNED_BY_VENDOR'), 'VENDOR_OWNED');
    assert.equal(normalizeCabOwnershipType('OWNED_BY_SUBVENDOR'), 'SUBVENDOR_OWNED');

    const adminTransfer = validateCabPayload(
      PROFILES.superAdmin,
      {
        cabId: 'cab-sv-multi-1',
        registrationNumber: 'KA 03 RT 3301',
        ownershipType: 'VENDOR_OWNED',
        vendorId: 'ven-1',
        vendorAccessAuthorized: true,
        permittedSiteIds: ['site-1', 'site-2'],
      },
      EXISTING_CABS,
      SUB_VENDORS,
      ACTIVE_SITES,
      true,
      VENDORS
    );
    assert.equal(adminTransfer.valid, true);
    assert.equal(adminTransfer.normalizedOwnershipType, 'VENDOR_OWNED');
    assert.equal(adminTransfer.ownerId, 'ven-1');
  });

  it('12. Enforces RBAC write restrictions & Command 10 UI/Rules parity (5-tab profile, Site Rate Slabs, zero cab rates)', async () => {
    // Site Manager cannot create cabs
    const mgrDenied = await apiJson('/api/cabs/validate', 'POST', 'siteManager', {
      payload: {
        registrationNumber: 'KA 01 SM 1111',
        ownershipType: 'COMPANY_OWNED',
        permittedSiteIds: ['site-1'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(mgrDenied.status, 403);

    // Sub-Vendor cannot register a cab under another Sub-Vendor
    const svSpoofDenied = await apiJson('/api/cabs/validate', 'POST', 'subVendorMulti', {
      payload: {
        registrationNumber: 'KA 01 SM 2222',
        ownershipType: 'SUBVENDOR_OWNED',
        subVendorId: 'sub-single-1',
        permittedSiteIds: ['site-1'],
      },
      existingCabs: EXISTING_CABS,
      subVendors: SUB_VENDORS,
      vendors: VENDORS,
      activeSiteIds: ACTIVE_SITES,
      isEdit: false,
    });
    assert.equal(svSpoofDenied.status, 403);

    const cabPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/CabManagementPage.tsx'), 'utf8');
    const vendorPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/VendorManagementPage.tsx'), 'utf8');
    const subVendorPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/SubVendorManagementPage.tsx'), 'utf8');
    const vendorSvcSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/vendorService.ts'), 'utf8');
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const indexesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8');
    const fnSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/src/index.ts'), 'utf8');

    // Dedicated Cab Profile 5 tabs & Compliance evaluation
    for (const tabLabel of [
      'Overview & Ownership',
      'Permitted Sites',
      'Documents & Compliance',
      'Related Trips',
      'Activity History',
    ]) {
      assert.ok(cabPageSrc.includes(tabLabel), `CabManagementPage missing profile tab: ${tabLabel}`);
    }
    assert.ok(cabPageSrc.includes('evaluateCabDocumentExpiry'));
    assert.ok(cabPageSrc.includes('Deactivate Cab Instead'));
    assert.ok(cabPageSrc.includes('Site Rate Slabs'));

    // Vendor & Sub-Vendor Fleet links + Vendor privacy isolation
    assert.ok(vendorPageSrc.includes('onOpenCabProfile'));
    assert.ok(vendorPageSrc.includes('vendorAccessAuthorized'));
    assert.ok(subVendorPageSrc.includes('onOpenCabProfile'));

    // Atomic cab_codes + rules + composite indexes + Cloud Functions
    assert.ok(vendorSvcSrc.includes('CAB_CODES_COLLECTION'));
    assert.ok(vendorSvcSrc.includes('safeDeleteCabWithAudit'));
    assert.ok(rulesSrc.includes('match /cab_codes/{codeId}'));
    assert.ok(rulesSrc.includes('effectiveCabOwnership'));
    assert.ok(indexesSrc.includes('"collectionGroup": "cabs"'));
    assert.ok(fnSrc.includes('manageCabSecure'));
  });
});
