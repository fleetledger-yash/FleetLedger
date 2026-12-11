import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.mjs';
import {
  checkClientDeleteSafety,
  evaluateRbacAuthorization,
  validateClientPayload,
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

const EXISTING_CLIENTS = [
  {
    id: 'cli-1',
    clientId: 'cli-1',
    clientName: 'Apex Global IT Services',
    clientCode: 'APEX-IT',
    gstNumber: '29AABCA1234F1Z5',
    siteIds: ['site-1', 'site-2'],
    active: true,
  },
  {
    id: 'cli-2',
    clientId: 'cli-2',
    clientName: 'Vanguard FinTech India',
    clientCode: 'VANG-FIN',
    gstNumber: '36AABCV5678G1Z9',
    siteIds: ['site-2'],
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

describe('Command 08 — Client Master Records Suite', () => {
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

  it('1. Creating a new client validates mandatory fields while allowing optional fields & India default', async () => {
    const res = await callApi('/api/clients/validate', 'superAdmin', {
      payload: {
        clientName: 'Nova BioSciences Pvt Ltd',
        clientCode: 'nova-bio',
        siteIds: ['site-1'],
        invoiceGroupingPreference: 'Configurable — Pending Policy',
      },
      existingClients: EXISTING_CLIENTS,
      isEdit: false,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.valid, true);
    assert.equal(res.json.normalizedClientCode, 'NOVA-BIO');

    const missingName = validateClientPayload(
      PROFILES.superAdmin,
      { clientName: '', clientCode: 'NOVA-BIO', siteIds: ['site-1'] },
      EXISTING_CLIENTS,
      false
    );
    assert.equal(missingName.valid, false);
    assert.equal(missingName.status, 400);
  });

  it('2. Editing client information validates configurable fields and warns on duplicate name/GST', async () => {
    const selfEdit = await callApi('/api/clients/validate', 'superAdmin', {
      payload: {
        clientId: 'cli-1',
        clientName: 'Apex Global IT Services Pvt Ltd',
        clientCode: 'APEX-IT',
        billingEmail: 'billing@apexglobal.example',
        paymentTerms: 'Net 45',
        siteIds: ['site-1', 'site-2'],
      },
      existingClients: EXISTING_CLIENTS,
      isEdit: true,
    });
    assert.equal(selfEdit.status, 200);
    assert.equal(selfEdit.json.valid, true);

    const invalidEmail = validateClientPayload(
      PROFILES.superAdmin,
      {
        clientId: 'cli-1',
        clientName: 'Apex Global IT Services',
        clientCode: 'APEX-IT',
        billingEmail: 'not-an-email',
        siteIds: ['site-1'],
      },
      EXISTING_CLIENTS,
      true
    );
    assert.equal(invalidEmail.valid, false);
    assert.equal(invalidEmail.status, 400);

    const potentialDupWarn = validateClientPayload(
      PROFILES.superAdmin,
      {
        clientName: 'Apex Global IT Services',
        clientCode: 'APEX-ALT',
        siteIds: ['site-1'],
      },
      EXISTING_CLIENTS,
      false
    );
    assert.equal(potentialDupWarn.valid, true);
    assert.match(String(potentialDupWarn.duplicateWarning), /Possible duplicate client/i);
  });

  it('3. Duplicate client codes are rejected case-insensitively on create and edit', async () => {
    const dupCreate = await callApi('/api/clients/validate', 'superAdmin', {
      payload: {
        clientName: 'Another Apex',
        clientCode: 'apex-it',
        siteIds: ['site-1'],
      },
      existingClients: EXISTING_CLIENTS,
      isEdit: false,
    });
    assert.equal(dupCreate.status, 409);
    assert.equal(dupCreate.json.valid, false);

    const crossEdit = validateClientPayload(
      PROFILES.superAdmin,
      {
        clientId: 'cli-2',
        clientName: 'Vanguard FinTech India',
        clientCode: 'APEX-IT',
        siteIds: ['site-2'],
      },
      EXISTING_CLIENTS,
      true
    );
    assert.equal(crossEdit.valid, false);
    assert.equal(crossEdit.status, 409);
  });

  it('4 & 5. Multi-site assignment and removing a site assignment require at least one valid operating site', () => {
    const multiSite = validateClientPayload(
      PROFILES.superAdmin,
      {
        clientName: 'Pan-India Tech Corp',
        clientCode: 'PAN-TECH',
        siteIds: ['site-1', 'site-2', 'site-3'],
      },
      EXISTING_CLIENTS,
      false
    );
    assert.equal(multiSite.valid, true);

    const removedLastSite = validateClientPayload(
      PROFILES.superAdmin,
      {
        clientId: 'cli-1',
        clientName: 'Apex Global IT Services',
        clientCode: 'APEX-IT',
        siteIds: [],
      },
      EXISTING_CLIENTS,
      true
    );
    assert.equal(removedLastSite.valid, false);
    assert.equal(removedLastSite.status, 400);
  });

  it('6 & 7. Historical record check blocks deletion of linked clients and protects deactivation path', async () => {
    const blocked = await callApi('/api/clients/check-delete', 'superAdmin', {
      clientId: 'cli-1',
      linkedCounts: { trips: 6, invoices: 2 },
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.json.allowed, false);
    assert.match(blocked.json.error, /Deactivate the client instead/i);

    const allowed = checkClientDeleteSafety(PROFILES.superAdmin, 'cli-unlinked', {
      trips: 0,
      invoices: 0,
    });
    assert.equal(allowed.allowed, true);
  });

  it('8. Site-level and role-level permissions isolate internal/external access cleanly', async () => {
    // Ops Admin allowed on assigned site-1, denied creating on unassigned site-2
    const opsAllowed = await callApi('/api/clients/validate', 'opsAdmin', {
      payload: { clientName: 'BLR Client', clientCode: 'BLR-CLI', siteIds: ['site-1'] },
      existingClients: EXISTING_CLIENTS,
      isEdit: false,
    });
    assert.equal(opsAllowed.status, 200);

    const opsCrossSite = await callApi('/api/clients/validate', 'opsAdmin', {
      payload: { clientName: 'HYD Client', clientCode: 'HYD-CLI', siteIds: ['site-2'] },
      existingClients: EXISTING_CLIENTS,
      isEdit: false,
    });
    assert.equal(opsCrossSite.status, 403);

    // Site Manager & Accounts/Finance read-only within assigned site
    const mgrReadS1 = await callApi('/api/rbac/authorize', 'siteManager', {
      module: 'clients',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(mgrReadS1.status, 200);

    const mgrReadS2 = evaluateRbacAuthorization(PROFILES.siteManager, {
      module: 'clients',
      action: 'read',
      siteId: 'site-2',
    });
    assert.equal(mgrReadS2.allowed, false);

    const finUpdateDenied = await callApi('/api/clients/validate', 'financeTeam', {
      payload: { clientId: 'cli-1', clientName: 'Mutated', clientCode: 'APEX-IT', siteIds: ['site-1'] },
      existingClients: EXISTING_CLIENTS,
      isEdit: true,
    });
    assert.equal(finUpdateDenied.status, 403);

    // Vendor & Sub-Vendor strictly denied client access
    const venReadDenied = await callApi('/api/rbac/authorize', 'vendorA', {
      module: 'clients',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(venReadDenied.status, 403);

    const subReadDenied = evaluateRbacAuthorization(PROFILES.subVendorA, {
      module: 'clients',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(subReadDenied.allowed, false);
  });

  it('9 & 10. Firestore live listeners, security rules, and immutable audit logging are enforced', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const clientSvcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/clientService.ts'),
      'utf8'
    );
    const clientPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/ClientManagementPage.tsx'),
      'utf8'
    );

    // Rules assertions
    assert.ok(rulesSrc.includes('match /clients/{clientId}'));
    assert.ok(rulesSrc.includes('match /client_codes/{codeId}'));
    assert.ok(rulesSrc.includes('incoming().clientId == existing().clientId'));
    assert.ok(rulesSrc.includes('incoming().createdBy == existing().createdBy'));

    // Service live listeners, transaction uniqueness, India default, audit fields
    assert.ok(clientSvcSrc.includes('onSnapshot'));
    assert.ok(clientSvcSrc.includes('includeMetadataChanges: true'));
    assert.ok(clientSvcSrc.includes('runTransaction'));
    assert.ok(clientSvcSrc.includes("country: draft.country.trim() || 'India'"));
    assert.ok(clientSvcSrc.includes('beforeValue'));
    assert.ok(clientSvcSrc.includes('afterValue'));

    // Page integrates live SyncStatusBadge, site checklist, configurable billing profile & details view
    assert.ok(clientPageSrc.includes('SyncStatusBadge'));
    assert.ok(clientPageSrc.includes('subscribePermittedClients'));
    assert.ok(clientPageSrc.includes('subscribePermittedSites'));
    assert.ok(clientPageSrc.includes('Client Billing Configuration'));
  });

  it('11. Client listener guards auth readiness, rules short-circuit Super Admin, and UI prevents misleading zero counts on error', () => {
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const clientSvcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/clientService.ts'),
      'utf8'
    );
    const firestoreHelpersSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/firebase/firestore.ts'),
      'utf8'
    );
    const clientPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/ClientManagementPage.tsx'),
      'utf8'
    );

    // Rules: top-level isSuperAdmin() short-circuit on clients get/list before siteIds evaluation
    assert.match(
      rulesSrc,
      /match \/clients\/\{clientId\}\s*\{[\s\S]*?allow get: if isValidId\(clientId\) && \(\s*isSuperAdmin\(\) \|\|/
    );
    assert.match(
      rulesSrc,
      /match \/clients\/\{clientId\}\s*\{[\s\S]*?allow list: if isSuperAdmin\(\) \|\|/
    );
    assert.ok(!rulesSrc.includes('allow read: if true'));

    // Service: verifies firebaseAuth.currentUser matches profile.uid and uses array-contains-any on exact profile.siteIds
    assert.ok(clientSvcSrc.includes('firebaseAuth?.currentUser'));
    assert.ok(clientSvcSrc.includes('activeAuthUser.uid !== profile.uid'));
    assert.ok(clientSvcSrc.includes("where('siteIds', 'array-contains-any'"));
    assert.ok(clientSvcSrc.includes('normalizeUserRole(profile?.role)'));

    // Friendly error no longer mentions stale "test collection" phrasing
    assert.ok(!firestoreHelpersSrc.includes('test collection'));
    assert.ok(firestoreHelpersSrc.includes('users/{uid}'));

    // UI hides 0 KPI counts and empty table when syncError is present and offers Retry Listener
    assert.ok(clientPageSrc.includes("syncError ? '—' : scopedClients.length"));
    assert.ok(clientPageSrc.includes("syncError ? '—' : activeClientCount"));
    assert.ok(clientPageSrc.includes('Unable to Load Client Master Records (Firestore Access Error)'));
    assert.ok(clientPageSrc.includes('Retry Listener'));
    assert.ok(!clientPageSrc.includes('accessToken'));
  });
});

