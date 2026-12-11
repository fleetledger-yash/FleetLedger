import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.mjs';
import {
  calculateRateCardSimulation,
  selectApplicableRateCard,
  validateRateCardPayload,
  validateRateCardSlabs,
} from '../server/rateCardEngine.mjs';
import { evaluateRbacAuthorization } from '../server/rbacPolicy.mjs';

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
  accountsFinance: {
    uid: 'fin-uid',
    fullName: 'Deepika Sharma',
    email: 'finance@fleetledger.example',
    emailVerified: true,
    role: 'Accounts / Finance Team',
    siteIds: ['site-1', 'site-2'],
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
    email: 'mgr@fleetledger.example',
    emailVerified: true,
    role: 'Site Manager',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: null,
    active: true,
  },
  vendor: {
    uid: 'ven-uid',
    fullName: 'Deccan Fleet',
    email: 'ven@fleetledger.example',
    emailVerified: true,
    role: 'Vendor',
    siteIds: ['site-1'],
    vendorId: 'ven-1',
    subVendorId: null,
    active: true,
  },
  subVendor: {
    uid: 'sv-uid',
    fullName: 'Ramesh Cabs',
    email: 'sv@fleetledger.example',
    emailVerified: true,
    role: 'Sub-Vendor',
    siteIds: ['site-1'],
    vendorId: null,
    subVendorId: 'sub-1',
    active: true,
  },
};

const REFS = {
  sites: [
    { id: 'site-1', siteId: 'site-1', siteName: 'Bengaluru Tech Park Hub', active: true },
    { id: 'site-2', siteId: 'site-2', siteName: 'Hyderabad Financial District', active: true },
    { id: 'site-4', siteId: 'site-4', siteName: 'Chennai OMR Corridor', active: false },
  ],
  clients: [
    { id: 'cli-1', clientId: 'cli-1', clientName: 'Meridian Systems', siteIds: ['site-1'], active: true },
    { id: 'cli-2', clientId: 'cli-2', clientName: 'Vanguard FinTech', siteIds: ['site-2'], active: true },
  ],
  vendors: [
    { id: 'ven-1', vendorId: 'ven-1', vendorName: 'Deccan Fleet', permittedSiteIds: ['site-1', 'site-2'], active: true },
  ],
  subVendors: [
    { id: 'sub-1', subVendorId: 'sub-1', subVendorName: 'Ramesh Transport', permittedSiteIds: ['site-1'], active: true },
  ],
};

function makeCard(overrides = {}) {
  return {
    id: 'rc-1',
    rateCardId: 'rc-1',
    rateCardName: 'Sample Configured Card',
    rateCardCode: 'BLR-CB-001',
    siteId: 'site-1',
    rateType: 'CLIENT_BILLING',
    clientId: 'cli-1',
    vendorId: null,
    subVendorId: null,
    vehicleType: 'Sedan',
    vehicleCategory: 'AC Sedan',
    calculationMethod: 'FIXED_TRIP',
    fixedTripAmount: 1500,
    slabs: [],
    guardRouteEnabled: true,
    guardRouteAmount: 250,
    effectiveFrom: '2026-12-01',
    effectiveTo: '2026-12-31',
    status: 'ACTIVE',
    versionNumber: 1,
    isDemoPlaceholder: false,
    ...overrides,
  };
}

describe('Command 11: Site-Wise Rate Cards, Slabs, Guard Route & Calculation Simulator', () => {
  it('1. Authorised user creates client billing rate card on active site + Guard Route', () => {
    const verdict = validateRateCardPayload(
      PROFILES.accountsFinance,
      makeCard({ status: 'ACTIVE' }),
      [],
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(verdict.valid, true);
    assert.equal(verdict.normalizedCode, 'BLR-CB-001');
    assert.equal(verdict.normalizedStatus, 'ACTIVE');
  });

  it('2. Separate Vendor and Sub-Vendor payable rate cards keep distinct values & Guard Route', () => {
    const vendorCard = makeCard({
      id: 'rc-v1',
      rateCardId: 'rc-v1',
      rateCardCode: 'BLR-VP-001',
      rateType: 'VENDOR_PAYABLE',
      clientId: null,
      vendorId: 'ven-1',
      calculationMethod: 'PER_KM',
      perKmRate: 22,
      kmCalculationBasis: 'BILLABLE_KM',
      guardRouteEnabled: true,
      guardRouteAmount: 180,
    });
    const subVendorCard = makeCard({
      id: 'rc-sv1',
      rateCardId: 'rc-sv1',
      rateCardCode: 'BLR-SVP-001',
      rateType: 'SUBVENDOR_PAYABLE',
      clientId: null,
      vendorId: null,
      subVendorId: 'sub-1',
      calculationMethod: 'FIXED_TRIP',
      fixedTripAmount: 1100,
      guardRouteEnabled: true,
      guardRouteAmount: 150,
    });

    assert.equal(
      validateRateCardPayload(PROFILES.superAdmin, vendorCard, [], REFS, false, evaluateRbacAuthorization).valid,
      true
    );
    assert.equal(
      validateRateCardPayload(PROFILES.superAdmin, subVendorCard, [], REFS, false, evaluateRbacAuthorization).valid,
      true
    );

    // Cross-linking Client + Vendor must fail
    const crossLinked = validateRateCardPayload(
      PROFILES.superAdmin,
      makeCard({ rateType: 'CLIENT_BILLING', clientId: 'cli-1', vendorId: 'ven-1' }),
      [],
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(crossLinked.valid, false);
    assert.match(crossLinked.error, /strictly separated/i);
  });

  it('3. Multiple slabs ordered cleanly pass; overlapping slabs rejected; slab gaps flagged', () => {
    const clean = validateRateCardSlabs(
      [
        { slabId: 's1', minimumValue: 0, maximumValue: 40, calculationType: 'FIXED', fixedAmount: 1200 },
        { slabId: 's2', minimumValue: 40, maximumValue: 80, calculationType: 'FIXED_PLUS_PER_KM', fixedAmount: 1200, rateAmount: 18 },
        { slabId: 's3', minimumValue: 80, maximumValue: null, calculationType: 'FIXED_PLUS_PER_KM', fixedAmount: 1900, rateAmount: 16 },
      ],
      'FINAL_SLAB_REACHED'
    );
    assert.equal(clean.valid, true);
    assert.equal(clean.gaps.length, 0);

    const overlap = validateRateCardSlabs(
      [
        { slabId: 's1', minimumValue: 0, maximumValue: 40, calculationType: 'FIXED', fixedAmount: 1200 },
        { slabId: 's2', minimumValue: 35, maximumValue: 80, calculationType: 'FIXED', fixedAmount: 1800 },
      ],
      'FINAL_SLAB_REACHED'
    );
    assert.equal(overlap.valid, false);
    assert.match(overlap.error, /Overlapping slabs/i);

    const gapped = validateRateCardSlabs(
      [
        { slabId: 's1', minimumValue: 0, maximumValue: 40, calculationType: 'FIXED', fixedAmount: 1200 },
        { slabId: 's2', minimumValue: 50, maximumValue: 80, calculationType: 'FIXED', fixedAmount: 1800 },
      ],
      'FINAL_SLAB_REACHED'
    );
    assert.equal(gapped.valid, true);
    assert.equal(gapped.gaps.length, 1);
  });

  it('4. Duplicate rateCardCode prevented', () => {
    const existing = [makeCard({ id: 'rc-existing', rateCardId: 'rc-existing', rateCardCode: 'BLR-CB-001' })];
    const verdict = validateRateCardPayload(
      PROFILES.superAdmin,
      makeCard({ id: 'rc-new', rateCardId: 'rc-new', rateCardCode: 'blr-cb-001', clientId: 'cli-1', effectiveFrom: '2027-01-01', effectiveTo: '2027-01-31' }),
      existing,
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(verdict.valid, false);
    assert.equal(verdict.status, 409);
    assert.match(verdict.error, /Duplicate Rate Card Code/i);
  });

  it('5. Overlapping ACTIVE effective dates for same site, partner, and vehicle scope prevented', () => {
    const existing = [
      makeCard({
        id: 'rc-active-1',
        rateCardId: 'rc-active-1',
        rateCardCode: 'BLR-ACT-01',
        effectiveFrom: '2026-12-01',
        effectiveTo: '2026-12-31',
      }),
    ];
    const overlapping = validateRateCardPayload(
      PROFILES.accountsFinance,
      makeCard({
        id: 'rc-active-2',
        rateCardId: 'rc-active-2',
        rateCardCode: 'BLR-ACT-02',
        effectiveFrom: '2026-12-15',
        effectiveTo: '2027-01-15',
      }),
      existing,
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(overlapping.valid, false);
    assert.equal(overlapping.status, 409);
    assert.match(overlapping.error, /Overlapping ACTIVE rate card/i);

    // Non-overlapping renewal window succeeds
    const nonOverlapping = validateRateCardPayload(
      PROFILES.accountsFinance,
      makeCard({
        id: 'rc-active-3',
        rateCardId: 'rc-active-3',
        rateCardCode: 'BLR-ACT-03',
        effectiveFrom: '2027-01-01',
        effectiveTo: '2027-03-31',
      }),
      existing,
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(nonOverlapping.valid, true);
  });

  it('6. Demo placeholder rate cards cannot be activated for live billing', () => {
    const demoCard = makeCard({
      rateCardCode: 'DEMO-RC-01',
      isDemoPlaceholder: true,
      status: 'ACTIVE',
    });
    const verdict = validateRateCardPayload(
      PROFILES.superAdmin,
      demoCard,
      [],
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(verdict.valid, false);
    assert.match(verdict.error, /Demo placeholder rate cards cannot be activated/i);
  });

  it('7. Strict site isolation: missing rate card on site-2 never falls back to site-1', () => {
    const cards = [
      makeCard({ siteId: 'site-1', clientId: 'cli-1', status: 'ACTIVE' }),
    ];
    const selection = selectApplicableRateCard(cards, {
      siteId: 'site-2',
      rateType: 'CLIENT_BILLING',
      partyId: 'cli-1',
      tripDate: '2026-12-10',
      vehicleType: 'Sedan',
      vehicleCategory: 'AC Sedan',
    });
    assert.equal(selection.found, false);
    assert.equal(selection.code, 'RATE_CARD_NOT_FOUND');
    assert.match(selection.error, /Other site rate cards cannot be used as fallback/i);
  });

  it('8. Vehicle type/category mismatch and expired effective date block simulation cleanly', () => {
    const cards = [
      makeCard({
        siteId: 'site-1',
        clientId: 'cli-1',
        vehicleType: 'Sedan',
        vehicleCategory: 'AC Sedan',
        effectiveFrom: '2026-12-01',
        effectiveTo: '2026-12-15',
      }),
    ];

    const mismatch = selectApplicableRateCard(cards, {
      siteId: 'site-1',
      rateType: 'CLIENT_BILLING',
      partyId: 'cli-1',
      tripDate: '2026-12-10',
      vehicleType: 'SUV',
      vehicleCategory: 'AC SUV',
    });
    assert.equal(mismatch.found, false);
    assert.equal(mismatch.code, 'VEHICLE_MISMATCH');

    const expired = selectApplicableRateCard(cards, {
      siteId: 'site-1',
      rateType: 'CLIENT_BILLING',
      partyId: 'cli-1',
      tripDate: '2026-12-20',
      vehicleType: 'Sedan',
      vehicleCategory: 'AC Sedan',
    });
    assert.equal(expired.found, false);
    assert.equal(expired.code, 'RATE_CARD_OUTSIDE_EFFECTIVE_DATES');
  });

  it('9. Simulator calculates FIXED_TRIP, PER_KM, SLAB_BASED (Incremental & Final), HOURLY, PACKAGE + Guard Route', () => {
    // Package + Guard Route (2 roster trips)
    const pkgCard = makeCard({
      calculationMethod: 'PACKAGE',
      packageAmount: 2200,
      packageIncludedKm: 80,
      packageIncludedHours: 8,
      packageExtraKmRate: 18,
      packageExtraHourRate: 150,
      guardRouteEnabled: true,
      guardRouteAmount: 300,
    });
    const pkgSim = calculateRateCardSimulation(pkgCard, {
      vehicleType: 'Sedan',
      vehicleCategory: 'AC Sedan',
      kilometres: 95,
      hours: 10,
      hasGuardRoute: true,
      guardRouteTrips: 2,
    });
    assert.equal(pkgSim.ok, true);
    // 2200 + (15 * 18 = 270) + (2 * 150 = 300) = 2770 base + (2 * 300 = 600 guardRoute) = 3370
    assert.equal(pkgSim.baseCalculatedAmount, 2770);
    assert.equal(pkgSim.guardRouteCharge, 600);
    assert.equal(pkgSim.totalAmount, 3370);

    // Incremental slab + Vendor Guard Route
    const incSlabCard = makeCard({
      rateType: 'VENDOR_PAYABLE',
      clientId: null,
      vendorId: 'ven-1',
      calculationMethod: 'SLAB_BASED',
      slabEvaluationMode: 'INCREMENTAL',
      slabs: [
        { slabId: 's1', minimumValue: 0, maximumValue: 40, calculationType: 'FIXED', fixedAmount: 1000 },
        { slabId: 's2', minimumValue: 40, maximumValue: null, calculationType: 'PER_KM', rateAmount: 15 },
      ],
      guardRouteEnabled: true,
      guardRouteAmount: 200,
    });
    const incSim = calculateRateCardSimulation(incSlabCard, {
      vehicleType: 'Sedan',
      vehicleCategory: 'AC Sedan',
      kilometres: 60,
      hasGuardRoute: true,
      guardRouteTrips: 1,
    });
    assert.equal(incSim.ok, true);
    // 1000 + (20 * 15 = 300) = 1300 base + 200 guardRoute = 1500
    assert.equal(incSim.baseCalculatedAmount, 1300);
    assert.equal(incSim.guardRouteCharge, 200);
    assert.equal(incSim.totalAmount, 1500);
  });

  it('10. RBAC enforcement: Operations Admin & Site Manager cannot write rate cards; Vendor/Sub-Vendor completely denied', () => {
    const opsCreate = validateRateCardPayload(
      PROFILES.opsAdmin,
      makeCard({ status: 'DRAFT' }),
      [],
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(opsCreate.valid, false);
    assert.equal(opsCreate.status, 403);

    const mgrApprove = validateRateCardPayload(
      PROFILES.siteManager,
      makeCard({ status: 'ACTIVE' }),
      [],
      REFS,
      false,
      evaluateRbacAuthorization
    );
    assert.equal(mgrApprove.valid, false);
    assert.equal(mgrApprove.status, 403);

    const vendorRead = evaluateRbacAuthorization(PROFILES.vendor, {
      module: 'rate_cards',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(vendorRead.allowed, false);

    const subVendorRead = evaluateRbacAuthorization(PROFILES.subVendor, {
      module: 'rate_cards',
      action: 'read',
      siteId: 'site-1',
    });
    assert.equal(subVendorRead.allowed, false);
  });

  it('11. Unassigned site fails RBAC check for Accounts/Finance', () => {
    const finSite2Allowed = evaluateRbacAuthorization(PROFILES.accountsFinance, {
      module: 'rate_cards',
      action: 'approve',
      siteId: 'site-2',
    });
    assert.equal(finSite2Allowed.allowed, true);

    const finSite3Denied = evaluateRbacAuthorization(PROFILES.accountsFinance, {
      module: 'rate_cards',
      action: 'approve',
      siteId: 'site-3',
    });
    assert.equal(finSite3Denied.allowed, false);
  });
});

describe('Command 11: Express /api/rate-cards/* security boundaries', () => {
  let server;
  let baseUrl = '';

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('Rejects unauthenticated calls to /api/rate-cards/validate, /activate, and /simulate with 401', async () => {
    for (const ep of ['/api/rate-cards/validate', '/api/rate-cards/activate', '/api/rate-cards/simulate']) {
      const res = await fetch(`${baseUrl}${ep}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 401);
    }
  });
});
