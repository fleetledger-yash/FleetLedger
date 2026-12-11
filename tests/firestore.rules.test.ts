import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'fleetledger-rbac-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

let testEnv: RulesTestEnvironment;

async function seedTestData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = serverTimestamp();

    await setDoc(doc(db, 'users', 'super-uid'), {
      uid: 'super-uid',
      fullName: 'Vikramaditya Rao',
      email: 'uktradewithus@gmail.com',
      role: 'Super Admin',
      siteIds: [],
      vendorId: null,
      subVendorId: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users', 'ops-uid'), {
      uid: 'ops-uid',
      fullName: 'Ops Admin',
      email: 'ops@fleetledger.example',
      role: 'Operations Admin',
      siteIds: ['site-1'],
      vendorId: null,
      subVendorId: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users', 'mgr-site1-uid'), {
      uid: 'mgr-site1-uid',
      fullName: 'Arjun Mehta',
      email: 'arjun.blr@fleetledger.example',
      role: 'Site Manager',
      siteIds: ['site-1'],
      vendorId: null,
      subVendorId: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users', 'fin-site1-uid'), {
      uid: 'fin-site1-uid',
      fullName: 'Deepika Sharma',
      email: 'finance@fleetledger.example',
      role: 'Accounts / Finance Team',
      siteIds: ['site-1'],
      vendorId: null,
      subVendorId: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users', 'vendor-a-uid'), {
      uid: 'vendor-a-uid',
      fullName: 'Deccan Fleet',
      email: 'vendora@fleetledger.example',
      role: 'Vendor',
      siteIds: ['site-1'],
      vendorId: 'ven-1',
      subVendorId: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users', 'subvendor-a-uid'), {
      uid: 'subvendor-a-uid',
      fullName: 'Ramesh Transport',
      email: 'suba@fleetledger.example',
      role: 'Sub-Vendor',
      siteIds: ['site-1'],
      vendorId: null,
      subVendorId: 'sub-1',
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'users', 'deactivated-uid'), {
      uid: 'deactivated-uid',
      fullName: 'Disabled User',
      email: 'disabled@fleetledger.example',
      role: 'Site Manager',
      siteIds: ['site-1'],
      vendorId: null,
      subVendorId: null,
      active: false,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'sites', 'site-1'), {
      siteId: 'site-1',
      siteName: 'Bengaluru Tech Park Hub',
      siteCode: 'BLR-TP01',
      city: 'Bengaluru',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      active: true,
      createdBy: 'super-uid',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'sites', 'site-2'), {
      siteId: 'site-2',
      siteName: 'Hyderabad Financial District',
      siteCode: 'HYD-FD02',
      city: 'Hyderabad',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      active: true,
      createdBy: 'super-uid',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'cabs', 'cab-sub-1'), {
      cabNumber: 'KA-01-AB-1234',
      category: 'Sedan',
      ownerType: 'Sub-Vendor',
      vendorId: 'ven-1',
      subVendorId: 'sub-1',
      siteIds: ['site-1'],
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'cabs', 'cab-sub-2'), {
      cabNumber: 'MH-12-PQ-3456',
      category: 'Sedan',
      ownerType: 'Sub-Vendor',
      vendorId: 'ven-2',
      subVendorId: 'sub-2',
      siteIds: ['site-1'],
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'master_trips', 'trip-site1'), {
      tripRef: 'TRP-001',
      siteId: 'site-1',
      cabId: 'cab-sub-1',
      vendorId: 'ven-1',
      subVendorId: 'sub-1',
      kmValue: 48,
      tollCharges: 120,
      status: 'Open',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'master_trips', 'trip-site2'), {
      tripRef: 'TRP-002',
      siteId: 'site-2',
      cabId: 'cab-sub-2',
      vendorId: 'ven-2',
      subVendorId: 'sub-2',
      kmValue: 55,
      tollCharges: 90,
      status: 'Open',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'vendor_bills', 'bill-ven-1'), {
      billNumber: 'BILL-V1',
      siteId: 'site-1',
      vendorId: 'ven-1',
      subVendorId: 'sub-1',
      amount: 15000,
      status: 'Draft',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'vendor_bills', 'bill-ven-2'), {
      billNumber: 'BILL-V2',
      siteId: 'site-1',
      vendorId: 'ven-2',
      subVendorId: 'sub-2',
      amount: 19000,
      status: 'Draft',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'client_invoices', 'inv-site2'), {
      invoiceNumber: 'INV-002',
      siteId: 'site-2',
      clientName: 'Vanguard FinTech',
      amount: 42000,
      status: 'Draft',
      createdByUid: 'super-uid',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'daily_cab_expenses', 'exp-sub-2'), {
      cabId: 'cab-sub-2',
      cabNumber: 'MH-12-PQ-3456',
      siteId: 'site-1',
      vendorId: 'ven-2',
      subVendorId: 'sub-2',
      expenseType: 'Fuel',
      amount: 1800,
      status: 'Pending',
      submittedByUid: 'super-uid',
      createdAt: now,
      updatedAt: now,
    });

    await setDoc(doc(db, 'audit_logs', 'aud-1'), {
      actorUid: 'super-uid',
      actorName: 'Vikramaditya Rao',
      actorRole: 'Super Admin',
      module: 'User Management',
      action: 'Provisioned Account',
      recordRef: 'arjun.blr@fleetledger.example',
      siteId: 'site-1',
      site: 'Bengaluru Tech Park Hub',
      summary: 'Seeded Super Admin audit test record',
      createdAt: now,
    });
  });
}

describe('Firestore Security Rules — RBAC & Site Isolation Suite', () => {
  before(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedTestData();
  });

  after(async () => {
    await testEnv.cleanup();
  });

  it('1. Super Admin can access all authorised records across sites', async () => {
    const db = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'sites', 'site-2')));
    await assertSucceeds(getDoc(doc(db, 'client_invoices', 'inv-site2')));
    await assertSucceeds(getDoc(doc(db, 'vendor_bills', 'bill-ven-2')));
    await assertSucceeds(getDoc(doc(db, 'audit_logs', 'aud-1')));
  });

  it('2. Site Manager cannot access an unassigned site or modify document IDs across sites', async () => {
    const db = testEnv.authenticatedContext('mgr-site1-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'master_trips', 'trip-site1')));
    await assertFails(getDoc(doc(db, 'master_trips', 'trip-site2')));
    await assertFails(getDoc(doc(db, 'sites', 'site-2')));
  });

  it('3. Operations/Admin cannot modify Super Admin permissions or provision users', async () => {
    const db = testEnv.authenticatedContext('ops-uid', { email_verified: true }).firestore();
    await assertFails(
      updateDoc(doc(db, 'users', 'super-uid'), {
        active: false,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(db, 'users', 'new-usr'), {
        uid: 'new-usr',
        fullName: 'Rogue User',
        email: 'rogue@example.com',
        role: 'Operations Admin',
        siteIds: ['site-1'],
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('4. Accounts/Finance cannot access or create invoices on unauthorised sites', async () => {
    const db = testEnv.authenticatedContext('fin-site1-uid', { email_verified: true }).firestore();
    await assertFails(getDoc(doc(db, 'client_invoices', 'inv-site2')));
    await assertFails(
      setDoc(doc(db, 'client_invoices', 'inv-forged-site2'), {
        invoiceNumber: 'INV-999',
        siteId: 'site-2',
        clientName: 'Vanguard FinTech',
        amount: 50000,
        status: 'Draft',
        createdByUid: 'fin-site1-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('5. Vendor A cannot view Vendor B records', async () => {
    const db = testEnv.authenticatedContext('vendor-a-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'vendor_bills', 'bill-ven-1')));
    await assertFails(getDoc(doc(db, 'vendor_bills', 'bill-ven-2')));
    await assertFails(getDoc(doc(db, 'cabs', 'cab-sub-2')));
  });

  it('6. Sub-Vendor A cannot view Sub-Vendor B cabs or expenses', async () => {
    const db = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'cabs', 'cab-sub-1')));
    await assertFails(getDoc(doc(db, 'cabs', 'cab-sub-2')));
    await assertFails(getDoc(doc(db, 'daily_cab_expenses', 'exp-sub-2')));
  });

  it('7. Sub-Vendor cannot submit an expense against another person cab or self-approve', async () => {
    const db = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();
    // Allowed: own cab, permitted site, Pending status
    await assertSucceeds(
      setDoc(doc(db, 'daily_cab_expenses', 'exp-valid-own'), {
        cabId: 'cab-sub-1',
        cabNumber: 'KA-01-AB-1234',
        siteId: 'site-1',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        expenseType: 'Fuel',
        amount: 1200,
        status: 'Pending',
        submittedByUid: 'subvendor-a-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    // Denied: spoofing subVendorId='sub-1' while referencing cab-sub-2 (owned by sub-2)
    await assertFails(
      setDoc(doc(db, 'daily_cab_expenses', 'exp-cross-cab'), {
        cabId: 'cab-sub-2',
        cabNumber: 'MH-12-PQ-3456',
        siteId: 'site-1',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        expenseType: 'Fuel',
        amount: 1200,
        status: 'Pending',
        submittedByUid: 'subvendor-a-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    // Denied: trying to mark own expense Approved directly
    await assertFails(
      setDoc(doc(db, 'daily_cab_expenses', 'exp-self-approved'), {
        cabId: 'cab-sub-1',
        cabNumber: 'KA-01-AB-1234',
        siteId: 'site-1',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        expenseType: 'Fuel',
        amount: 1200,
        status: 'Approved',
        submittedByUid: 'subvendor-a-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('8. Deactivated users cannot access protected data', async () => {
    const db = testEnv.authenticatedContext('deactivated-uid', { email_verified: true }).firestore();
    await assertFails(getDoc(doc(db, 'master_trips', 'trip-site1')));
    await assertFails(getDoc(doc(db, 'sites', 'site-1')));
  });

  it('9. Unauthenticated users cannot access protected data', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users', 'super-uid')));
    await assertFails(getDoc(doc(db, 'master_trips', 'trip-site1')));
    await assertFails(getDoc(doc(db, 'client_invoices', 'inv-site2')));
  });

  it('10. Ordinary users cannot promote themselves to Super Admin or public-register', async () => {
    const mgrDb = testEnv.authenticatedContext('mgr-site1-uid', { email_verified: true }).firestore();
    await assertFails(
      updateDoc(doc(mgrDb, 'users', 'mgr-site1-uid'), {
        role: 'Super Admin',
        updatedAt: serverTimestamp(),
      })
    );

    const outsiderDb = testEnv
      .authenticatedContext('unprovisioned-uid', {
        email: 'attacker@gmail.com',
        email_verified: true,
      })
      .firestore();
    await assertFails(
      setDoc(doc(outsiderDb, 'users', 'unprovisioned-uid'), {
        uid: 'unprovisioned-uid',
        fullName: 'Attacker',
        email: 'attacker@gmail.com',
        role: 'Super Admin',
        siteIds: [],
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('11. Audit logs are immutable even for Super Admin and shadow fields are blocked', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    await assertFails(
      updateDoc(doc(superDb, 'audit_logs', 'aud-1'), {
        summary: 'Tampered summary',
      })
    );
    await assertFails(deleteDoc(doc(superDb, 'audit_logs', 'aud-1')));

    const finDb = testEnv.authenticatedContext('fin-site1-uid', { email_verified: true }).firestore();
    await assertFails(
      setDoc(doc(finDb, 'client_invoices', 'inv-shadow'), {
        invoiceNumber: 'INV-SHADOW',
        siteId: 'site-1',
        clientName: 'Meridian Systems',
        amount: 22000,
        status: 'Draft',
        createdByUid: 'fin-site1-uid',
        ghostOverride: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('12. Email spoofing without email_verified=true is rejected', async () => {
    const spoofedDb = testEnv
      .authenticatedContext('super-uid', {
        email: 'uktradewithus@gmail.com',
        email_verified: false,
      })
      .firestore();
    await assertFails(getDoc(doc(spoofedDb, 'sites', 'site-1')));
    assert.ok(fs.existsSync(RULES_PATH));
  });

  it('13. Super Admin can create/edit sites preserving siteId and manage Organization Settings', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    await assertSucceeds(
      setDoc(doc(superDb, 'sites', 'site-5'), {
        siteId: 'site-5',
        siteName: 'Chennai Airport Cargo Hub',
        siteCode: 'MAA-AIR5',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
        active: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(superDb, 'sites', 'site-1'), {
        siteId: 'tampered-id',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(superDb, 'organizations', 'default'), {
        organizationName: 'FleetLedger Mobility Pvt Ltd',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        googleMapsBufferKm: 9,
        preventDuplicateRosters: true,
        lockIssuedInvoices: true,
        updatedByUid: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('14. Vendors and Sub-Vendors can read permitted sites only and cannot edit sites', async () => {
    const venDb = testEnv.authenticatedContext('vendor-a-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(venDb, 'sites', 'site-1')));
    await assertFails(getDoc(doc(venDb, 'sites', 'site-2')));
    await assertFails(
      updateDoc(doc(venDb, 'sites', 'site-1'), {
        siteName: 'Tampered Site',
        updatedAt: serverTimestamp(),
      })
    );

    const subDb = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(subDb, 'sites', 'site-1')));
    await assertFails(getDoc(doc(subDb, 'sites', 'site-2')));
  });

  it('15. Super Admin & Operations Admin can manage clients within permitted site boundaries', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    await assertSucceeds(
      setDoc(doc(superDb, 'clients', 'cli-apex'), {
        clientId: 'cli-apex',
        clientName: 'Apex Global IT Services',
        clientCode: 'APEX-IT',
        country: 'India',
        siteId: 'site-1',
        siteIds: ['site-1', 'site-2'],
        invoiceGroupingPreference: 'Group by Site',
        groupBySite: true,
        groupByBillingPeriod: false,
        active: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Super Admin exact client list query succeeds across all sites even with siteIds: []
    await assertSucceeds(getDocs(query(collection(superDb, 'clients'), limit(200))));

    // Ops Admin (site-1 only) succeeds creating a client on site-1
    const opsDb = testEnv.authenticatedContext('ops-uid', { email_verified: true }).firestore();
    await assertSucceeds(
      setDoc(doc(opsDb, 'clients', 'cli-ops-s1'), {
        clientId: 'cli-ops-s1',
        clientName: 'Site One Logistics',
        clientCode: 'S1-LOG',
        country: 'India',
        siteId: 'site-1',
        siteIds: ['site-1'],
        invoiceGroupingPreference: 'Configurable — Pending Policy',
        active: true,
        createdBy: 'ops-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Ops Admin succeeds site-scoped list query and fails unscoped full collection query
    await assertSucceeds(
      getDocs(
        query(
          collection(opsDb, 'clients'),
          where('siteIds', 'array-contains-any', ['site-1']),
          limit(150)
        )
      )
    );
    await assertFails(getDocs(query(collection(opsDb, 'clients'), limit(200))));

    // Ops Admin (site-1 only) denied creating a client on unassigned site-2
    await assertFails(
      setDoc(doc(opsDb, 'clients', 'cli-ops-s2'), {
        clientId: 'cli-ops-s2',
        clientName: 'Unauthorized Site Two Corp',
        clientCode: 'S2-BAD',
        country: 'India',
        siteId: 'site-2',
        siteIds: ['site-2'],
        invoiceGroupingPreference: 'Configurable — Pending Policy',
        active: true,
        createdBy: 'ops-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // clientId and createdBy remain immutable on edit even by Super Admin
    await assertFails(
      updateDoc(doc(superDb, 'clients', 'cli-apex'), {
        clientId: 'cli-hijacked',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(superDb, 'clients', 'cli-apex'), {
        createdBy: 'ops-uid',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('16. Site Manager & Accounts/Finance read permitted clients only; Vendor & Sub-Vendor denied client access', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'clients', 'cli-s1'), {
        clientId: 'cli-s1',
        clientName: 'Site 1 Client',
        clientCode: 'C-S1',
        country: 'India',
        siteId: 'site-1',
        siteIds: ['site-1'],
        invoiceGroupingPreference: 'Configurable — Pending Policy',
        active: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'clients', 'cli-s2'), {
        clientId: 'cli-s2',
        clientName: 'Site 2 Client',
        clientCode: 'C-S2',
        country: 'India',
        siteId: 'site-2',
        siteIds: ['site-2'],
        invoiceGroupingPreference: 'Configurable — Pending Policy',
        active: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const mgrDb = testEnv.authenticatedContext('mgr-site1-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(mgrDb, 'clients', 'cli-s1')));
    await assertFails(getDoc(doc(mgrDb, 'clients', 'cli-s2')));
    await assertSucceeds(
      getDocs(
        query(
          collection(mgrDb, 'clients'),
          where('siteIds', 'array-contains-any', ['site-1']),
          limit(150)
        )
      )
    );
    await assertFails(getDocs(query(collection(mgrDb, 'clients'), limit(200))));
    await assertFails(
      updateDoc(doc(mgrDb, 'clients', 'cli-s1'), {
        clientName: 'Mgr Mutated',
        updatedAt: serverTimestamp(),
      })
    );

    const finDb = testEnv.authenticatedContext('fin-site1-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(finDb, 'clients', 'cli-s1')));
    await assertFails(getDoc(doc(finDb, 'clients', 'cli-s2')));
    await assertSucceeds(
      getDocs(
        query(
          collection(finDb, 'clients'),
          where('siteIds', 'array-contains-any', ['site-1']),
          limit(150)
        )
      )
    );

    const venDb = testEnv.authenticatedContext('vendor-a-uid', { email_verified: true }).firestore();
    await assertFails(getDoc(doc(venDb, 'clients', 'cli-s1')));
    await assertFails(
      getDocs(
        query(
          collection(venDb, 'clients'),
          where('siteIds', 'array-contains-any', ['site-1']),
          limit(150)
        )
      )
    );

    const subDb = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();
    await assertFails(getDoc(doc(subDb, 'clients', 'cli-s1')));
    await assertFails(getDocs(query(collection(subDb, 'clients'), limit(200))));
  });

  it('17. Inactive and unauthenticated clients queries fail; Super Admin without siteIds field still succeeds', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = serverTimestamp();
      await setDoc(doc(db, 'users', 'super-omitted-sites'), {
        uid: 'super-omitted-sites',
        fullName: 'Bootstrap Super Admin',
        email: 'bootstrap@fleetledger.example',
        role: 'Super Admin',
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'clients', 'cli-s1'), {
        clientId: 'cli-s1',
        clientName: 'Site 1 Client',
        clientCode: 'C-S1',
        country: 'India',
        siteId: 'site-1',
        siteIds: ['site-1'],
        invoiceGroupingPreference: 'Configurable — Pending Policy',
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
    });

    const superOmittedDb = testEnv
      .authenticatedContext('super-omitted-sites', { email_verified: true })
      .firestore();
    await assertSucceeds(getDocs(query(collection(superOmittedDb, 'clients'), limit(200))));
    await assertSucceeds(getDoc(doc(superOmittedDb, 'clients', 'cli-s1')));

    const inactiveDb = testEnv
      .authenticatedContext('deactivated-uid', { email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(inactiveDb, 'clients', 'cli-s1')));
    await assertFails(getDocs(query(collection(inactiveDb, 'clients'), limit(200))));

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, 'clients', 'cli-s1')));
    await assertFails(getDocs(query(collection(unauthDb, 'clients'), limit(200))));
  });

  it('18. Command 09: Vendors & Sub-Vendors support site-scoped creation, independent sub-vendors, and immutable IDs', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    const now = serverTimestamp();

    await assertSucceeds(
      setDoc(doc(superDb, 'vendors', 'ven-1'), {
        vendorId: 'ven-1',
        vendorName: 'Deccan Fleet Logistics',
        vendorCode: 'VN-DFL01',
        contactPerson: 'Mahesh Gowda',
        mobileNumber: '+91 99001 44556',
        permittedSiteIds: ['site-1', 'site-2'],
        siteIds: ['site-1', 'site-2'],
        active: true,
        createdBy: 'super-uid',
        updatedBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      })
    );

    // Linked sub-vendor + Independent sub-vendor (linkedVendorId: null)
    await assertSucceeds(
      setDoc(doc(superDb, 'sub_vendors', 'sub-1'), {
        subVendorId: 'sub-1',
        subVendorName: 'Ramesh Transport Associates',
        subVendorCode: 'SV-RAM01',
        ownershipType: 'MULTI_CAB_OWNER',
        linkedVendorId: 'ven-1',
        vendorId: 'ven-1',
        contactPerson: 'Ramesh Kumar',
        mobileNumber: '+91 98451 22001',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        updatedBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      })
    );

    await assertSucceeds(
      setDoc(doc(superDb, 'sub_vendors', 'sub-indep'), {
        subVendorId: 'sub-indep',
        subVendorName: 'Kiran Independent Cabs',
        subVendorCode: 'SV-IND09',
        ownershipType: 'SINGLE_CAB_OWNER',
        linkedVendorId: null,
        vendorId: null,
        contactPerson: 'Kiran Reddy',
        mobileNumber: '+91 98800 12345',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        updatedBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      })
    );

    // Ops Admin (site-1 only) denied creating vendor on unassigned site-2
    const opsDb = testEnv.authenticatedContext('ops-uid', { email_verified: true }).firestore();
    await assertFails(
      setDoc(doc(opsDb, 'vendors', 'ven-bad-site'), {
        vendorId: 'ven-bad-site',
        vendorName: 'Cross Site Vendor',
        vendorCode: 'VN-BAD2',
        contactPerson: 'Tester',
        mobileNumber: '+91 99999 00001',
        permittedSiteIds: ['site-2'],
        siteIds: ['site-2'],
        active: true,
        createdBy: 'ops-uid',
        updatedBy: 'ops-uid',
        createdAt: now,
        updatedAt: now,
      })
    );

    // Immutable vendorId & createdBy enforced
    await assertFails(
      updateDoc(doc(superDb, 'vendors', 'ven-1'), {
        vendorId: 'ven-tampered',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('19. Command 09: Sub-Vendor manages own cabs only and cannot view other sub-vendors or alter own profile', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = serverTimestamp();
      await setDoc(doc(db, 'sub_vendors', 'sub-1'), {
        subVendorId: 'sub-1',
        subVendorName: 'Ramesh Transport Associates',
        subVendorCode: 'SV-RAM01',
        ownershipType: 'MULTI_CAB_OWNER',
        linkedVendorId: 'ven-1',
        vendorId: 'ven-1',
        contactPerson: 'Ramesh Kumar',
        mobileNumber: '+91 98451 22001',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'sub_vendors', 'sub-2'), {
        subVendorId: 'sub-2',
        subVendorName: 'Imran Shaikh',
        subVendorCode: 'SV-IMR02',
        ownershipType: 'SINGLE_CAB_OWNER',
        linkedVendorId: 'ven-2',
        vendorId: 'ven-2',
        contactPerson: 'Imran Shaikh',
        mobileNumber: '+91 98231 66778',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
    });

    const subDb = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();
    // Can read own profile; denied reading sub-2
    await assertSucceeds(getDoc(doc(subDb, 'sub_vendors', 'sub-1')));
    await assertFails(getDoc(doc(subDb, 'sub_vendors', 'sub-2')));
    // Cannot self-modify own sub_vendor ownership or permitted sites
    await assertFails(
      updateDoc(doc(subDb, 'sub_vendors', 'sub-1'), {
        ownershipType: 'SINGLE_CAB_OWNER',
        updatedAt: serverTimestamp(),
      })
    );

    // Allowed creating own OWNED_BY_SUBVENDOR cab on permitted site-1
    await assertSucceeds(
      setDoc(doc(subDb, 'cabs', 'cab-own-new'), {
        cabId: 'cab-own-new',
        cabNumber: 'KA-01-ZZ-7788',
        category: 'Sedan',
        ownerType: 'OWNED_BY_SUBVENDOR',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'subvendor-a-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Denied creating cab under another Sub-Vendor ID or unassigned site-2
    await assertFails(
      setDoc(doc(subDb, 'cabs', 'cab-spoof-sv2'), {
        cabId: 'cab-spoof-sv2',
        cabNumber: 'KA-01-ZZ-9999',
        category: 'Sedan',
        ownerType: 'OWNED_BY_SUBVENDOR',
        vendorId: 'ven-2',
        subVendorId: 'sub-2',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'subvendor-a-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(subDb, 'cabs', 'cab-spoof-site2'), {
        cabId: 'cab-spoof-site2',
        cabNumber: 'KA-01-ZZ-8888',
        category: 'Sedan',
        ownerType: 'OWNED_BY_SUBVENDOR',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        permittedSiteIds: ['site-2'],
        siteIds: ['site-2'],
        active: true,
        createdBy: 'subvendor-a-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('20. Command 09: Vendor reads own vendor record and linked sub-vendors only', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = serverTimestamp();
      await setDoc(doc(db, 'vendors', 'ven-1'), {
        vendorId: 'ven-1',
        vendorName: 'Deccan Fleet Logistics',
        vendorCode: 'VN-DFL01',
        contactPerson: 'Mahesh Gowda',
        mobileNumber: '+91 99001 44556',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'vendors', 'ven-2'), {
        vendorId: 'ven-2',
        vendorName: 'Sahyadri Mobility Partners',
        vendorCode: 'VN-SMP02',
        contactPerson: 'Vikram Joshi',
        mobileNumber: '+91 98230 55667',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'sub_vendors', 'sub-1'), {
        subVendorId: 'sub-1',
        subVendorName: 'Ramesh Transport Associates',
        subVendorCode: 'SV-RAM01',
        ownershipType: 'MULTI_CAB_OWNER',
        linkedVendorId: 'ven-1',
        vendorId: 'ven-1',
        contactPerson: 'Ramesh Kumar',
        mobileNumber: '+91 98451 22001',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'sub_vendors', 'sub-2'), {
        subVendorId: 'sub-2',
        subVendorName: 'Imran Shaikh',
        subVendorCode: 'SV-IMR02',
        ownershipType: 'SINGLE_CAB_OWNER',
        linkedVendorId: 'ven-2',
        vendorId: 'ven-2',
        contactPerson: 'Imran Shaikh',
        mobileNumber: '+91 98231 66778',
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
    });

    const venDb = testEnv.authenticatedContext('vendor-a-uid', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(venDb, 'vendors', 'ven-1')));
    await assertFails(getDoc(doc(venDb, 'vendors', 'ven-2')));
    await assertSucceeds(getDoc(doc(venDb, 'sub_vendors', 'sub-1')));
    await assertFails(getDoc(doc(venDb, 'sub_vendors', 'sub-2')));
  });

  it('21. Command 10: Cab Master enforces COMPANY/VENDOR/SUBVENDOR ownership invariants & Vendor isolation', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    const opsDb = testEnv.authenticatedContext('ops-uid', { email_verified: true }).firestore();
    const venDb = testEnv.authenticatedContext('vendor-a-uid', { email_verified: true }).firestore();
    const subDb = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();

    // COMPANY_OWNED succeeds with ownerId 'COMPANY' and null vendorId/subVendorId
    await assertSucceeds(
      setDoc(doc(superDb, 'cabs', 'cab-co-10'), {
        cabId: 'cab-co-10',
        registrationNumber: 'KA 01 CO 1010',
        cabNumber: 'KA 01 CO 1010',
        vehicleType: 'Sedan',
        ownershipType: 'COMPANY_OWNED',
        ownerId: 'COMPANY',
        vendorId: null,
        subVendorId: null,
        vendorAccessAuthorized: false,
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        updatedBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // COMPANY_OWNED fails if vendorId is set
    await assertFails(
      setDoc(doc(superDb, 'cabs', 'cab-co-bad'), {
        cabId: 'cab-co-bad',
        registrationNumber: 'KA 01 CO 1011',
        vehicleType: 'Sedan',
        ownershipType: 'COMPANY_OWNED',
        ownerId: 'COMPANY',
        vendorId: 'ven-1',
        subVendorId: null,
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // VENDOR_OWNED succeeds for Ops Admin on permitted site-1 & readable by ven-1
    await assertSucceeds(
      setDoc(doc(opsDb, 'cabs', 'cab-ven-10'), {
        cabId: 'cab-ven-10',
        registrationNumber: 'KA 01 VN 2020',
        cabNumber: 'KA 01 VN 2020',
        vehicleType: 'SUV',
        ownershipType: 'VENDOR_OWNED',
        ownerId: 'ven-1',
        vendorId: 'ven-1',
        subVendorId: null,
        vendorAccessAuthorized: true,
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'ops-uid',
        updatedBy: 'ops-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(venDb, 'cabs', 'cab-ven-10')));

    // VENDOR_OWNED cab belonging to ven-2 is denied to vendor-a-uid (ven-1)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = serverTimestamp();
      await setDoc(doc(db, 'cabs', 'cab-ven-other'), {
        cabId: 'cab-ven-other',
        registrationNumber: 'KA 01 VN 9999',
        vehicleType: 'SUV',
        ownershipType: 'VENDOR_OWNED',
        ownerId: 'ven-2',
        vendorId: 'ven-2',
        subVendorId: null,
        vendorAccessAuthorized: true,
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: now,
        updatedAt: now,
      });
    });
    await assertFails(getDoc(doc(venDb, 'cabs', 'cab-ven-other')));

    // Private SUBVENDOR_OWNED cab (vendorAccessAuthorized: false) denied to Vendor even if vendorId attached
    await assertSucceeds(
      setDoc(doc(opsDb, 'cabs', 'cab-sv-priv'), {
        cabId: 'cab-sv-priv',
        registrationNumber: 'KA 01 SV 3030',
        cabNumber: 'KA 01 SV 3030',
        vehicleType: 'Hatchback',
        ownershipType: 'SUBVENDOR_OWNED',
        ownerId: 'sub-1',
        vendorId: 'ven-1',
        subVendorId: 'sub-1',
        vendorAccessAuthorized: false,
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'ops-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(subDb, 'cabs', 'cab-sv-priv')));
    await assertFails(getDoc(doc(venDb, 'cabs', 'cab-sv-priv')));

    // When Super Admin sets vendorAccessAuthorized: true, Vendor can read it
    await assertSucceeds(
      updateDoc(doc(superDb, 'cabs', 'cab-sv-priv'), {
        vendorAccessAuthorized: true,
        updatedBy: 'super-uid',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(venDb, 'cabs', 'cab-sv-priv')));
  });

  it('22. Command 10: Sub-Vendor operational updates allowed while ownership/sites are locked & cab_codes protected', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    const subDb = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();

    await assertSucceeds(
      setDoc(doc(superDb, 'cabs', 'cab-sv-edit'), {
        cabId: 'cab-sv-edit',
        registrationNumber: 'KA 01 SV 4040',
        cabNumber: 'KA 01 SV 4040',
        vehicleType: 'Sedan',
        ownershipType: 'SUBVENDOR_OWNED',
        ownerId: 'sub-1',
        vendorId: null,
        subVendorId: 'sub-1',
        vendorAccessAuthorized: false,
        permittedSiteIds: ['site-1'],
        siteIds: ['site-1'],
        active: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Allowed: Sub-Vendor updates driver & compliance details on own cab
    await assertSucceeds(
      updateDoc(doc(subDb, 'cabs', 'cab-sv-edit'), {
        driverName: 'Suresh Nair',
        driverMobile: '+91 98450 11223',
        insuranceExpiryDate: '2027-06-30',
        remarks: 'Updated PUC and insurance',
        updatedBy: 'subvendor-a-uid',
        updatedAt: serverTimestamp(),
      })
    );

    // Denied: Sub-Vendor attempts to alter ownershipType or permittedSiteIds
    await assertFails(
      updateDoc(doc(subDb, 'cabs', 'cab-sv-edit'), {
        ownershipType: 'COMPANY_OWNED',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(subDb, 'cabs', 'cab-sv-edit'), {
        permittedSiteIds: ['site-1', 'site-2'],
        siteIds: ['site-1', 'site-2'],
        updatedAt: serverTimestamp(),
      })
    );

    // cab_codes uniqueness reservation: Sub-Vendor can reserve new reg code, cannot hijack another cab's code
    await assertSucceeds(
      setDoc(doc(subDb, 'cab_codes', 'KA01SV4040'), {
        cabId: 'cab-sv-edit',
        registrationNumber: 'KA 01 SV 4040',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(subDb, 'cab_codes', 'KA01SV4040'), {
        cabId: 'cab-other-999',
        registrationNumber: 'KA 01 SV 4040',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('23. Command 11: Rate Cards enforce separate Client/Vendor/Sub-Vendor structures, Guard Route, site isolation, and demo activation block', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    const finDb = testEnv.authenticatedContext('fin-site1-uid', { email_verified: true }).firestore();
    const opsDb = testEnv.authenticatedContext('ops-uid', { email_verified: true }).firestore();
    const venDb = testEnv.authenticatedContext('vendor-a-uid', { email_verified: true }).firestore();
    const subDb = testEnv.authenticatedContext('subvendor-a-uid', { email_verified: true }).firestore();

    // Super Admin creates site-1 CLIENT_BILLING card with Guard Route enabled
    await assertSucceeds(
      setDoc(doc(superDb, 'rate_cards', 'rc-cli-1'), {
        rateCardId: 'rc-cli-1',
        rateCardName: 'Acme Corp BLR Sedan Slab + Guard Route',
        rateCardCode: 'RC_ACME_BLR_01',
        siteId: 'site-1',
        siteName: 'Bengaluru Hub',
        rateType: 'CLIENT_BILLING',
        clientId: 'cli-1',
        vendorId: null,
        subVendorId: null,
        partyName: 'Acme Corp',
        vehicleType: 'Sedan',
        calculationMethod: 'SLAB_BASED',
        slabEvaluationMode: 'INCREMENTAL',
        slabs: [
          { slabId: 's1', fromKm: 0, toKm: 40, calculationType: 'FLAT_AMOUNT', amount: 1450 },
        ],
        guardRouteEnabled: true,
        guardRouteAmount: 350,
        effectiveFrom: '2026-04-01',
        effectiveTo: '',
        status: 'ACTIVE',
        versionNumber: 1,
        isDemoPlaceholder: false,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Finance user on site-1 creates site-1 VENDOR_PAYABLE and SUBVENDOR_PAYABLE cards independently
    await assertSucceeds(
      setDoc(doc(finDb, 'rate_cards', 'rc-ven-1'), {
        rateCardId: 'rc-ven-1',
        rateCardName: 'Deccan Fleet BLR Payable',
        rateCardCode: 'RC_DECCAN_BLR_01',
        siteId: 'site-1',
        rateType: 'VENDOR_PAYABLE',
        clientId: null,
        vendorId: 'ven-1',
        subVendorId: null,
        calculationMethod: 'FIXED_TRIP',
        fixedTripAmount: 1100,
        slabs: [],
        guardRouteEnabled: true,
        guardRouteAmount: 250,
        effectiveFrom: '2026-04-01',
        status: 'ACTIVE',
        versionNumber: 1,
        isDemoPlaceholder: false,
        createdBy: 'fin-site1-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      setDoc(doc(finDb, 'rate_cards', 'rc-sv-1'), {
        rateCardId: 'rc-sv-1',
        rateCardName: 'Ramesh Transport Sub-Vendor Payable',
        rateCardCode: 'RC_RAMESH_BLR_01',
        siteId: 'site-1',
        rateType: 'SUBVENDOR_PAYABLE',
        clientId: null,
        vendorId: null,
        subVendorId: 'sub-1',
        calculationMethod: 'PER_KM',
        perKmRate: 14,
        kmCalculationBasis: 'BILLABLE_KM',
        slabs: [],
        guardRouteEnabled: true,
        guardRouteAmount: 200,
        effectiveFrom: '2026-04-01',
        status: 'ACTIVE',
        versionNumber: 1,
        isDemoPlaceholder: false,
        createdBy: 'fin-site1-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Denied: Finance user cannot create rate card for unassigned site-2
    await assertFails(
      setDoc(doc(finDb, 'rate_cards', 'rc-cli-site2'), {
        rateCardId: 'rc-cli-site2',
        rateCardName: 'Unauthorized Site-2 Card',
        rateCardCode: 'RC_SITE2_UNAUTH',
        siteId: 'site-2',
        rateType: 'CLIENT_BILLING',
        clientId: 'cli-2',
        slabs: [],
        guardRouteEnabled: false,
        effectiveFrom: '2026-04-01',
        status: 'DRAFT',
        versionNumber: 1,
        isDemoPlaceholder: false,
        createdBy: 'fin-site1-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Denied: Demo placeholder card cannot be created/updated with ACTIVE status
    await assertFails(
      setDoc(doc(superDb, 'rate_cards', 'rc-demo-active'), {
        rateCardId: 'rc-demo-active',
        rateCardName: 'Demo Placeholder Active',
        rateCardCode: 'RC_DEMO_ACTIVE',
        siteId: 'site-1',
        rateType: 'CLIENT_BILLING',
        clientId: 'cli-1',
        slabs: [],
        guardRouteEnabled: true,
        guardRouteAmount: 100,
        effectiveFrom: '2026-04-01',
        status: 'ACTIVE',
        versionNumber: 1,
        isDemoPlaceholder: true,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Denied: Cross-linked Client + Vendor card is rejected (must remain strictly separate)
    await assertFails(
      setDoc(doc(superDb, 'rate_cards', 'rc-cross-linked'), {
        rateCardId: 'rc-cross-linked',
        rateCardName: 'Invalid Mixed Card',
        rateCardCode: 'RC_INVALID_MIX',
        siteId: 'site-1',
        rateType: 'CLIENT_BILLING',
        clientId: 'cli-1',
        vendorId: 'ven-1',
        slabs: [],
        guardRouteEnabled: false,
        effectiveFrom: '2026-04-01',
        status: 'DRAFT',
        versionNumber: 1,
        isDemoPlaceholder: false,
        createdBy: 'super-uid',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Operations Admin on site-1 can read rate_cards but cannot create/modify them
    await assertSucceeds(getDoc(doc(opsDb, 'rate_cards', 'rc-cli-1')));
    await assertFails(
      updateDoc(doc(opsDb, 'rate_cards', 'rc-cli-1'), {
        guardRouteAmount: 999,
        updatedBy: 'ops-uid',
        updatedAt: serverTimestamp(),
      })
    );

    // External Vendor and Sub-Vendor accounts cannot read internal rate cards
    await assertFails(getDoc(doc(venDb, 'rate_cards', 'rc-cli-1')));
    await assertFails(getDoc(doc(venDb, 'rate_cards', 'rc-ven-1')));
    await assertFails(getDoc(doc(subDb, 'rate_cards', 'rc-sv-1')));
  });

  it('24. Command 11: rate_card_versions are immutable append-only snapshots & rate_card_codes enforce code matching', async () => {
    const superDb = testEnv.authenticatedContext('super-uid', { email_verified: true }).firestore();
    const opsDb = testEnv.authenticatedContext('ops-uid', { email_verified: true }).firestore();

    await assertSucceeds(
      setDoc(doc(superDb, 'rate_card_codes', 'RC_ACME_BLR_01'), {
        rateCardId: 'rc-cli-1',
        rateCardCode: 'RC_ACME_BLR_01',
        updatedAt: serverTimestamp(),
      })
    );

    // Denied: Document ID must match normalized rateCardCode
    await assertFails(
      setDoc(doc(superDb, 'rate_card_codes', 'MISMATCH_DOC_ID'), {
        rateCardId: 'rc-cli-1',
        rateCardCode: 'RC_ACME_BLR_01',
        updatedAt: serverTimestamp(),
      })
    );

    // Create append-only version snapshot on site-1
    await assertSucceeds(
      setDoc(doc(superDb, 'rate_card_versions', 'ver-rc-cli-1-v1'), {
        versionId: 'ver-rc-cli-1-v1',
        rateCardId: 'rc-cli-1',
        rateCardCode: 'RC_ACME_BLR_01',
        rateCardName: 'Acme Corp BLR Sedan Slab + Guard Route',
        versionNumber: 1,
        siteId: 'site-1',
        siteName: 'Bengaluru Hub',
        rateType: 'CLIENT_BILLING',
        partyId: 'cli-1',
        partyName: 'Acme Corp',
        vehicleType: 'Sedan',
        calculationMethod: 'SLAB_BASED',
        guardRouteAmount: 350,
        effectiveFrom: '2026-04-01',
        statusAtSnapshot: 'ACTIVE',
        snapshotJson: JSON.stringify({ rateCardId: 'rc-cli-1', versionNumber: 1, guardRouteAmount: 350 }),
        actionLabel: 'Created & Activated v1',
        actorUid: 'super-uid',
        actorName: 'Vikramaditya Rao',
        createdAt: serverTimestamp(),
      })
    );

    // Ops Admin on site-1 can read version history
    await assertSucceeds(getDoc(doc(opsDb, 'rate_card_versions', 'ver-rc-cli-1-v1')));

    // Even Super Admin cannot mutate or delete historical rate card version snapshots
    await assertFails(
      updateDoc(doc(superDb, 'rate_card_versions', 'ver-rc-cli-1-v1'), {
        guardRouteAmount: 999,
      })
    );
    await assertFails(deleteDoc(doc(superDb, 'rate_card_versions', 'ver-rc-cli-1-v1')));
  });
});


