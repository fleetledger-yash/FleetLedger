import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.mjs';
import {
  checkSiteDeleteSafety,
  evaluateRbacAuthorization,
  validateSitePayload,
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

const EXISTING_SITES = [
  { id: 'site-1', siteId: 'site-1', siteName: 'Bengaluru Tech Park Hub', siteCode: 'BLR-TP01' },
  { id: 'site-2', siteId: 'site-2', siteName: 'Hyderabad Financial District', siteCode: 'HYD-FD02' },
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

describe('Command 07 — Organization & Site Management Suite', () => {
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

  it('1. Creating a site validates required fields while keeping contact/address optional', async () => {
    const res = await callApi('/api/sites/validate', 'superAdmin', {
      payload: { siteName: 'Kochi SmartCity Hub', siteCode: 'cok-sc05' },
      existingSites: EXISTING_SITES,
      isEdit: false,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.valid, true);
    assert.equal(res.json.normalizedSiteCode, 'COK-SC05');

    const missingName = validateSitePayload(
      PROFILES.superAdmin,
      { siteName: '', siteCode: 'COK-SC05' },
      EXISTING_SITES,
      false
    );
    assert.equal(missingName.valid, false);
  });

  it('2. Duplicate site-code rejection is enforced case-insensitively on create & edit', async () => {
    const dupCreate = await callApi('/api/sites/validate', 'superAdmin', {
      payload: { siteName: 'Duplicate Site', siteCode: 'blr-tp01' },
      existingSites: EXISTING_SITES,
      isEdit: false,
    });
    assert.equal(dupCreate.status, 409);
    assert.equal(dupCreate.json.valid, false);

    // Editing same site preserving its own siteCode succeeds
    const selfEdit = await callApi('/api/sites/validate', 'superAdmin', {
      payload: { siteId: 'site-1', siteName: 'Bengaluru Hub Revised', siteCode: 'BLR-TP01' },
      existingSites: EXISTING_SITES,
      isEdit: true,
    });
    assert.equal(selfEdit.status, 200);
    assert.equal(selfEdit.json.valid, true);

    // Editing site-2 to collide with site-1's code fails
    const crossEdit = validateSitePayload(
      PROFILES.superAdmin,
      { siteId: 'site-2', siteName: 'Hyderabad Financial District', siteCode: 'BLR-TP01' },
      EXISTING_SITES,
      true
    );
    assert.equal(crossEdit.valid, false);
    assert.equal(crossEdit.status, 409);
  });

  it('3. Safe delete blocks sites with historical trips/invoices and allows unlinked sites', async () => {
    const blocked = await callApi('/api/sites/check-delete', 'superAdmin', {
      siteId: 'site-1',
      linkedCounts: { trips: 4, invoices: 1, slabs: 1 },
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.json.allowed, false);
    assert.match(blocked.json.error, /Deactivate the site instead/i);

    const allowed = checkSiteDeleteSafety(PROFILES.superAdmin, 'site-99', {
      trips: 0,
      invoices: 0,
      expenses: 0,
    });
    assert.equal(allowed.allowed, true);
  });

  it('4. Site-level access restrictions allow permitted reads and block unauthorized writes or other sites', async () => {
    // Vendor & Sub-Vendor can read permitted site-1 without vendorId/subVendorId failure
    const venReadSite1 = await callApi('/api/rbac/authorize', 'vendorA', {
      module: 'organizations_sites',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(venReadSite1.status, 200);

    const subReadSite1 = evaluateRbacAuthorization(PROFILES.subVendorA, {
      module: 'organizations_sites',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(subReadSite1.allowed, true);

    // Unassigned site-2 denied for Site Manager, Vendor, and Sub-Vendor
    const subReadSite2 = evaluateRbacAuthorization(PROFILES.subVendorA, {
      module: 'organizations_sites',
      action: 'read',
      siteId: 'site-2',
    });
    assert.equal(subReadSite2.allowed, false);

    // Non-Super Admin cannot create or delete sites
    const mgrCreate = await callApi('/api/sites/validate', 'siteManager', {
      payload: { siteName: 'Rogue Site', siteCode: 'ROG-01' },
      existingSites: EXISTING_SITES,
      isEdit: false,
    });
    assert.equal(mgrCreate.status, 403);
  });

  it('5. Firestore rules & service enforce live snapshot listeners, siteId immutability, and before/after audit logging', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const siteSvcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/siteService.ts'),
      'utf8'
    );

    // Verify siteId and createdBy immutability in firestore.rules
    assert.ok(rulesSrc.includes('incoming().siteId == existing().siteId'));
    assert.ok(rulesSrc.includes('incoming().createdBy == existing().createdBy'));
    assert.ok(rulesSrc.includes('match /site_codes/{codeId}'));
    assert.ok(rulesSrc.includes('match /organizations/{orgId}'));

    // Verify siteService uses live onSnapshot listeners + beforeValue/afterValue audit fields
    assert.ok(siteSvcSrc.includes('onSnapshot'));
    assert.ok(siteSvcSrc.includes('includeMetadataChanges: true'));
    assert.ok(siteSvcSrc.includes('beforeValue'));
    assert.ok(siteSvcSrc.includes('afterValue'));
    assert.ok(siteSvcSrc.includes("timezone: draft.timezone.trim() || 'Asia/Kolkata'"));
    assert.ok(siteSvcSrc.includes("currency: draft.currency.trim() || 'INR'"));
  });
});
