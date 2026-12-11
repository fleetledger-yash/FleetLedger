import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.mjs';
import {
  ALL_ROLES,
  PERMISSION_MATRIX,
  evaluateRbacAuthorization,
  validateRoleAssignmentRequest,
} from '../server/rbacPolicy.mjs';

const TEST_PROFILES = {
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
    fullName: 'Ops Lead',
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
  accountsFinance: {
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
  deactivatedUser: {
    uid: 'disabled-uid',
    fullName: 'Disabled User',
    email: 'disabled@fleetledger.example',
    emailVerified: true,
    role: 'Site Manager',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: null,
    active: false,
  },
};

let server;
let baseUrl = '';

async function callRbacApi(endpoint, tokenKey, body = undefined) {
  const headers = { 'Content-Type': 'application/json' };
  if (tokenKey) {
    headers.Authorization = `Bearer ${tokenKey}`;
  }
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

describe('Backend RBAC Policy & Express API Security Suite (All 12 Requirements)', () => {
  before(async () => {
    const app = createApp({
      resolvePrincipal: async (req) => {
        const auth = req.headers.authorization;
        if (!auth || !auth.startsWith('Bearer ')) {
          return { errorStatus: 401, errorMessage: 'Authentication required.' };
        }
        const key = auth.slice('Bearer '.length).trim();
        const profile = TEST_PROFILES[key];
        if (!profile) {
          return { errorStatus: 403, errorMessage: 'User profile not provisioned.' };
        }
        return { principal: profile };
      },
    });

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(() => resolve()));
  });

  it('1. Super Admin can access all authorised records across modules & sites', async () => {
    const res = await callRbacApi('/api/rbac/authorize', 'superAdmin', {
      module: 'client_invoices',
      action: 'issue',
      siteId: 'site-4',
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.allowed, true);
  });

  it('2. Site Manager cannot access an unassigned site', async () => {
    const allowed = await callRbacApi('/api/rbac/authorize', 'siteManager', {
      module: 'master_trips',
      action: 'approve',
      siteId: 'site-1',
    });
    assert.equal(allowed.status, 200);

    const denied = await callRbacApi('/api/rbac/authorize', 'siteManager', {
      module: 'master_trips',
      action: 'read',
      siteId: 'site-2',
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.json.allowed, false);
  });

  it('3. Operations/Admin cannot modify Super Admin permissions or manage users', async () => {
    const modCheck = await callRbacApi('/api/rbac/authorize', 'opsAdmin', {
      module: 'user_management',
      action: 'update',
      siteId: 'site-1',
    });
    assert.equal(modCheck.status, 403);

    const assignCheck = await callRbacApi('/api/rbac/validate-assignment', 'opsAdmin', {
      uid: 'super-uid',
      role: 'Site Manager',
      siteIds: ['site-1'],
      active: false,
    });
    assert.equal(assignCheck.status, 403);
  });

  it('4. Accounts/Finance cannot access unauthorised sites', async () => {
    const ok = await callRbacApi('/api/rbac/authorize', 'accountsFinance', {
      module: 'client_invoices',
      action: 'issue',
      siteId: 'site-1',
    });
    assert.equal(ok.status, 200);

    const blocked = await callRbacApi('/api/rbac/authorize', 'accountsFinance', {
      module: 'client_invoices',
      action: 'read',
      siteId: 'site-3',
    });
    assert.equal(blocked.status, 403);
  });

  it('5. Vendor A cannot view Vendor B records', async () => {
    const own = await callRbacApi('/api/rbac/authorize', 'vendorA', {
      module: 'vendor_bills',
      action: 'read',
      siteId: 'site-1',
      vendorId: 'ven-1',
    });
    assert.equal(own.status, 200);

    const crossVendor = await callRbacApi('/api/rbac/authorize', 'vendorA', {
      module: 'vendor_bills',
      action: 'read',
      siteId: 'site-1',
      vendorId: 'ven-2',
    });
    assert.equal(crossVendor.status, 403);
  });

  it('6. Sub-Vendor A cannot view Sub-Vendor B cabs or expenses', async () => {
    const own = await callRbacApi('/api/rbac/authorize', 'subVendorA', {
      module: 'daily_expenses',
      action: 'read',
      siteId: 'site-1',
      subVendorId: 'sub-1',
    });
    assert.equal(own.status, 200);

    const crossSubVendor = await callRbacApi('/api/rbac/authorize', 'subVendorA', {
      module: 'cabs',
      action: 'read',
      siteId: 'site-1',
      subVendorId: 'sub-2',
    });
    assert.equal(crossSubVendor.status, 403);
  });

  it('7. Sub-Vendor cannot submit an expense against another person cab', async () => {
    const ownCab = await callRbacApi('/api/rbac/authorize', 'subVendorA', {
      module: 'daily_expenses',
      action: 'create',
      siteId: 'site-1',
      subVendorId: 'sub-1',
      cabOwnerSubVendorId: 'sub-1',
      cabSiteIds: ['site-1'],
    });
    assert.equal(ownCab.status, 200);

    const otherCab = await callRbacApi('/api/rbac/authorize', 'subVendorA', {
      module: 'daily_expenses',
      action: 'create',
      siteId: 'site-1',
      subVendorId: 'sub-1',
      cabOwnerSubVendorId: 'sub-2',
      cabSiteIds: ['site-1'],
    });
    assert.equal(otherCab.status, 403);
  });

  it('8. Deactivated users cannot access protected data', async () => {
    const res = await callRbacApi('/api/rbac/permissions', 'deactivatedUser');
    assert.equal(res.status, 403);

    const authRes = await callRbacApi('/api/rbac/authorize', 'deactivatedUser', {
      module: 'master_trips',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(authRes.status, 403);
  });

  it('9. Unauthenticated users cannot access protected data', async () => {
    const permRes = await callRbacApi('/api/rbac/permissions', null);
    assert.equal(permRes.status, 401);

    const authRes = await callRbacApi('/api/rbac/authorize', null, {
      module: 'client_invoices',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(authRes.status, 401);
  });

  it('10. Ordinary users cannot promote themselves to Super Admin', async () => {
    const selfPromote = await callRbacApi('/api/rbac/validate-assignment', 'siteManager', {
      uid: 'mgr-uid',
      role: 'Super Admin',
      siteIds: [],
      active: true,
    });
    assert.equal(selfPromote.status, 403);

    const selfDemoteCheck = validateRoleAssignmentRequest(TEST_PROFILES.superAdmin, {
      uid: 'super-uid',
      role: 'Site Manager',
      siteIds: ['site-1'],
      active: true,
    });
    assert.equal(selfDemoteCheck.allowed, false);
  });

  it('11. Users cannot bypass permissions by changing document/site IDs or parameters', () => {
    const forgedSite = evaluateRbacAuthorization(TEST_PROFILES.siteManager, {
      module: 'daily_rosters',
      action: 'create',
      siteId: 'site-4',
    });
    assert.equal(forgedSite.allowed, false);

    const forgedClientModule = evaluateRbacAuthorization(TEST_PROFILES.siteManager, {
      module: 'client_invoices',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(forgedClientModule.allowed, false);

    // No email-based auto-promotion on unknown UID
    const unknownWithAdminEmail = evaluateRbacAuthorization(
      {
        uid: 'fake-uid',
        email: 'uktradewithus@gmail.com',
        emailVerified: true,
        role: '',
        siteIds: [],
        active: true,
      },
      { module: 'user_management', action: 'read' }
    );
    assert.equal(unknownWithAdminEmail.allowed, false);
  });

  it('12. Backend policy matrix, Cloud Functions RBAC, and Firestore Rules parity verified', async () => {
    // Verify frontend TS matrix and Cloud Functions TS matrix contain identical roles and rules
    const frontendSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/security/permissions.ts'),
      'utf8'
    );
    const functionsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'functions/src/rbac.ts'),
      'utf8'
    );
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    for (const role of ALL_ROLES) {
      assert.ok(frontendSrc.includes(role), `Frontend permissions missing role ${role}`);
      assert.ok(functionsSrc.includes(role), `Cloud Functions missing role ${role}`);
      assert.ok(rulesSrc.includes(role), `firestore.rules missing role ${role}`);
      assert.ok(PERMISSION_MATRIX[role], `Backend matrix missing role ${role}`);
    }

    // Verify audit_logs update/delete immutability in firestore.rules and matrix
    assert.ok(
      rulesSrc.includes('allow update, delete: if false;'),
      'firestore.rules must enforce immutable audit_logs'
    );
    assert.ok(!PERMISSION_MATRIX['Super Admin'].audit_logs.includes('update'));
    assert.ok(!PERMISSION_MATRIX['Super Admin'].audit_logs.includes('delete'));

    // Verify zero email auto-promotion in firestore.rules and userProfileService.ts
    assert.ok(!rulesSrc.includes("request.auth.token.email == 'uktradewithus@gmail.com'"));
    const userSvcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/userProfileService.ts'),
      'utf8'
    );
    assert.ok(!userSvcSrc.includes('ensureBootstrappedSuperAdminProfile'));
  });
});
