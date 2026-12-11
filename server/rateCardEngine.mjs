export const RATE_CARD_TYPES = ['CLIENT_BILLING', 'VENDOR_PAYABLE', 'SUBVENDOR_PAYABLE'];
export const RATE_CALCULATION_METHODS = ['FIXED_TRIP', 'PER_KM', 'SLAB_BASED', 'HOURLY', 'PACKAGE'];
export const RATE_CARD_STATUSES = ['DRAFT', 'ACTIVE', 'EXPIRED', 'INACTIVE'];
export const KM_CALCULATION_BASES = ['BILLABLE_KM', 'BASE_KM'];
export const SLAB_EVALUATION_MODES = ['INCREMENTAL', 'FINAL_SLAB_REACHED'];
export const SLAB_CALCULATION_TYPES = ['FIXED', 'PER_KM', 'PER_HOUR', 'FIXED_PLUS_PER_KM'];
export const FIXED_TRIP_DIRECTIONS = ['TO_AND_FRO', 'ONE_WAY'];

const CODE_REGEX = /^[A-Z0-9_-]{2,36}$/;

export function isValidIsoCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseOptionalNonNegNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return Number.NaN;
  return n;
}

function normalizeScopeToken(val) {
  return typeof val === 'string' ? val.trim().toLowerCase() : '';
}

export function effectiveWindowsOverlap(fromA, toA, fromB, toB) {
  const endA = toA && String(toA).trim() ? String(toA).trim() : '9999-12-31';
  const endB = toB && String(toB).trim() ? String(toB).trim() : '9999-12-31';
  return String(fromA).trim() <= endB && String(fromB).trim() <= endA;
}

export function validateRateCardSlabs(slabs = [], slabEvaluationMode = '') {
  if (!Array.isArray(slabs) || slabs.length === 0) {
    return {
      valid: false,
      error: 'At least one rate slab row is required for SLAB_BASED calculation.',
      gaps: [],
      normalizedSlabs: [],
    };
  }

  const normalized = [];
  for (let i = 0; i < slabs.length; i += 1) {
    const s = slabs[i] ?? {};
    const slabId =
      typeof s.slabId === 'string' && s.slabId.trim() ? s.slabId.trim() : `slab-row-${i + 1}`;
    const min = Number(s.minimumValue);
    const maxRaw =
      s.maximumValue === null || s.maximumValue === undefined || s.maximumValue === ''
        ? null
        : Number(s.maximumValue);
    const rateAmount = parseOptionalNonNegNumber(s.rateAmount);
    const fixedAmount = parseOptionalNonNegNumber(s.fixedAmount);
    const calcType = SLAB_CALCULATION_TYPES.includes(s.calculationType) ? s.calculationType : null;

    if (!Number.isFinite(min) || min < 0) {
      return {
        valid: false,
        error: `Slab "${slabId}": minimumValue must be a finite number >= 0.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (maxRaw !== null && (!Number.isFinite(maxRaw) || maxRaw <= min)) {
      return {
        valid: false,
        error: `Slab "${slabId}": maximumValue (${maxRaw}) must be strictly greater than minimumValue (${min}).`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (Number.isNaN(rateAmount) || Number.isNaN(fixedAmount)) {
      return {
        valid: false,
        error: `Slab "${slabId}": rateAmount and fixedAmount must be valid numbers.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if ((rateAmount !== null && rateAmount < 0) || (fixedAmount !== null && fixedAmount < 0)) {
      return {
        valid: false,
        error: `Slab "${slabId}": slab rates cannot be negative.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (!calcType) {
      return {
        valid: false,
        error: `Slab "${slabId}": calculationType must be FIXED, PER_KM, PER_HOUR, or FIXED_PLUS_PER_KM.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (calcType === 'FIXED' && fixedAmount === null && rateAmount === null) {
      return {
        valid: false,
        error: `Slab "${slabId}": configure fixedAmount (or rateAmount) for FIXED slab.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if ((calcType === 'PER_KM' || calcType === 'PER_HOUR') && rateAmount === null) {
      return {
        valid: false,
        error: `Slab "${slabId}": configure rateAmount for ${calcType} slab.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (calcType === 'FIXED_PLUS_PER_KM' && (fixedAmount === null || rateAmount === null)) {
      return {
        valid: false,
        error: `Slab "${slabId}": configure both fixedAmount and rateAmount for FIXED_PLUS_PER_KM slab.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }

    normalized.push({
      slabId,
      label: typeof s.label === 'string' ? s.label.trim() : '',
      minimumValue: min,
      maximumValue: maxRaw,
      rateAmount,
      fixedAmount,
      calculationType: calcType,
      additionalRules: typeof s.additionalRules === 'string' ? s.additionalRules.trim() : '',
    });
  }

  const sorted = [...normalized].sort((a, b) => {
    if (a.minimumValue !== b.minimumValue) return a.minimumValue - b.minimumValue;
    const aMax = a.maximumValue ?? Number.POSITIVE_INFINITY;
    const bMax = b.maximumValue ?? Number.POSITIVE_INFINITY;
    return aMax - bMax;
  });

  const gaps = [];
  if (sorted[0].minimumValue > 0) {
    gaps.push(`Range 0 to ${sorted[0].minimumValue} is not covered by any slab.`);
  }

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev.maximumValue === null) {
      return {
        valid: false,
        error: `Overlapping slabs: open-ended slab "${prev.slabId}" (${prev.minimumValue}+) overlaps "${curr.slabId}".`,
        gaps,
        normalizedSlabs: [],
      };
    }
    if (curr.minimumValue < prev.maximumValue) {
      return {
        valid: false,
        error: `Overlapping slabs detected between "${prev.slabId}" (${prev.minimumValue}–${prev.maximumValue}) and "${curr.slabId}" (${curr.minimumValue}–${curr.maximumValue ?? '∞'}).`,
        gaps,
        normalizedSlabs: [],
      };
    }
    if (curr.minimumValue > prev.maximumValue) {
      gaps.push(`Gap detected between ${prev.maximumValue} and ${curr.minimumValue}.`);
    }
  }

  if (slabEvaluationMode && !SLAB_EVALUATION_MODES.includes(slabEvaluationMode)) {
    return {
      valid: false,
      error: 'Slab evaluation mode must be INCREMENTAL or FINAL_SLAB_REACHED.',
      gaps,
      normalizedSlabs: [],
    };
  }

  return {
    valid: true,
    gaps,
    normalizedSlabs: sorted,
  };
}

function normalizePlaceToken(val) {
  return typeof val === 'string' ? val.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function splitRouteString(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\((to\s*&\s*fro|one-way)\)/gi, '').trim();
  const parts = cleaned.split(/\s*(?:<->|↔|->|→|-)\s*/).filter(Boolean);
  if (parts.length >= 2) {
    return { from: normalizePlaceToken(parts[0]), to: normalizePlaceToken(parts.slice(1).join(' - ')) };
  }
  return null;
}

export function validateFixedTripRoutes(routes = [], requireAmounts = false) {
  if (!Array.isArray(routes) || routes.length === 0) {
    return { valid: true, normalizedRoutes: [] };
  }
  if (routes.length > 80) {
    return {
      valid: false,
      error: 'A single rate card supports up to 80 Fixed Trip place/route rows.',
      normalizedRoutes: [],
    };
  }

  const normalizedRoutes = [];
  const seenKeys = new Set();

  for (let i = 0; i < routes.length; i += 1) {
    const r = routes[i] ?? {};
    const routeId =
      typeof r.routeId === 'string' && r.routeId.trim()
        ? r.routeId.trim().slice(0, 64)
        : `route-${i + 1}`;
    const fromPlace = typeof r.fromPlace === 'string' ? r.fromPlace.trim().slice(0, 80) : '';
    const toPlace = typeof r.toPlace === 'string' ? r.toPlace.trim().slice(0, 80) : '';
    const tripDirection = r.tripDirection === 'ONE_WAY' ? 'ONE_WAY' : 'TO_AND_FRO';
    const fixedAmount = parseOptionalNonNegNumber(r.fixedAmount);

    if (!fromPlace || !toPlace) {
      return {
        valid: false,
        error: `Route row #${i + 1}: Enter both "From Place" and "To Place" (e.g. Delhi and GGN).`,
        normalizedRoutes: [],
      };
    }
    if (Number.isNaN(fixedAmount) || (fixedAmount !== null && fixedAmount < 0)) {
      return {
        valid: false,
        error: `Route "${fromPlace} - ${toPlace}": Fixed rate must be a valid non-negative number.`,
        normalizedRoutes: [],
      };
    }
    if (requireAmounts && fixedAmount === null) {
      return {
        valid: false,
        error: `Route "${fromPlace} - ${toPlace}": Enter a Fixed Rate (₹) before activating this rate card.`,
        normalizedRoutes: [],
      };
    }

    const fromTok = normalizePlaceToken(fromPlace);
    const toTok = normalizePlaceToken(toPlace);
    const pairKey =
      tripDirection === 'TO_AND_FRO'
        ? ['TO_AND_FRO', ...[fromTok, toTok].sort()].join('|')
        : ['ONE_WAY', fromTok, toTok].join('|');

    if (seenKeys.has(pairKey)) {
      return {
        valid: false,
        error: `Duplicate Fixed Trip route "${fromPlace} - ${toPlace}" (${tripDirection === 'TO_AND_FRO' ? 'To & Fro' : 'One-Way'}).`,
        normalizedRoutes: [],
      };
    }
    seenKeys.add(pairKey);

    const routeLabel =
      typeof r.routeLabel === 'string' && r.routeLabel.trim()
        ? r.routeLabel.trim().slice(0, 120)
        : `${fromPlace} - ${toPlace}`;

    normalizedRoutes.push({
      routeId,
      fromPlace,
      toPlace,
      tripDirection,
      routeLabel,
      fixedAmount,
      ...(typeof r.notes === 'string' && r.notes.trim()
        ? { notes: r.notes.trim().slice(0, 200) }
        : {}),
    });
  }

  return { valid: true, normalizedRoutes };
}

export function matchFixedTripRoute(rateCard, input = {}) {
  const routes = Array.isArray(rateCard?.fixedTripRoutes) ? rateCard.fixedTripRoutes : [];
  if (routes.length === 0) return null;

  const targetId = typeof input.routeId === 'string' ? input.routeId.trim() : '';
  if (targetId) {
    const byId = routes.find((r) => r.routeId === targetId);
    if (byId) return byId;
  }

  let fromTok = normalizePlaceToken(input.fromPlace);
  let toTok = normalizePlaceToken(input.toPlace);
  const routeNameTok = normalizePlaceToken(input.routeName);

  if ((!fromTok || !toTok) && routeNameTok) {
    const split = splitRouteString(input.routeName);
    if (split) {
      fromTok = fromTok || split.from;
      toTok = toTok || split.to;
    }
  }

  if (fromTok && toTok) {
    const exactForward = routes.find(
      (r) =>
        normalizePlaceToken(r.fromPlace) === fromTok &&
        normalizePlaceToken(r.toPlace) === toTok
    );
    if (exactForward) return exactForward;

    const toAndFroReverse = routes.find(
      (r) =>
        r.tripDirection !== 'ONE_WAY' &&
        normalizePlaceToken(r.fromPlace) === toTok &&
        normalizePlaceToken(r.toPlace) === fromTok
    );
    if (toAndFroReverse) return toAndFroReverse;
  }

  if (routeNameTok) {
    const byLabel = routes.find(
      (r) =>
        normalizePlaceToken(r.routeLabel) === routeNameTok ||
        normalizePlaceToken(`${r.fromPlace} - ${r.toPlace}`) === routeNameTok ||
        (r.tripDirection !== 'ONE_WAY' &&
          normalizePlaceToken(`${r.toPlace} - ${r.fromPlace}`) === routeNameTok)
    );
    if (byLabel) return byLabel;
  }

  return null;
}

export function validateRateCardMethodConfiguration(payload, targetStatus = 'DRAFT') {
  const method = typeof payload?.calculationMethod === 'string' ? payload.calculationMethod.trim() : '';
  const requiringCompleteConfig = targetStatus === 'ACTIVE';

  if (!method) {
    if (requiringCompleteConfig) {
      return {
        valid: false,
        error: 'Cannot activate rate card: select and configure a calculation method first.',
        gaps: [],
        normalizedSlabs: [],
      };
    }
    return { valid: true, gaps: [], normalizedSlabs: [] };
  }

  if (!RATE_CALCULATION_METHODS.includes(method)) {
    return {
      valid: false,
      error: `Unsupported calculationMethod "${method}".`,
      gaps: [],
      normalizedSlabs: [],
    };
  }

  const fixedTripAmount = parseOptionalNonNegNumber(payload?.fixedTripAmount);
  const perKmRate = parseOptionalNonNegNumber(payload?.perKmRate);
  const kmCalculationBasis =
    typeof payload?.kmCalculationBasis === 'string' ? payload.kmCalculationBasis.trim() : '';
  const hourlyRate = parseOptionalNonNegNumber(payload?.hourlyRate);
  const minimumBillableHours = parseOptionalNonNegNumber(payload?.minimumBillableHours);
  const additionalHourRate = parseOptionalNonNegNumber(payload?.additionalHourRate);
  const packageAmount = parseOptionalNonNegNumber(payload?.packageAmount);
  const packageIncludedKm = parseOptionalNonNegNumber(payload?.packageIncludedKm);
  const packageIncludedHours = parseOptionalNonNegNumber(payload?.packageIncludedHours);
  const packageExtraKmRate = parseOptionalNonNegNumber(payload?.packageExtraKmRate);
  const packageExtraHourRate = parseOptionalNonNegNumber(payload?.packageExtraHourRate);
  const slabEvaluationMode =
    typeof payload?.slabEvaluationMode === 'string' ? payload.slabEvaluationMode.trim() : '';

  const numericChecks = [
    ['fixedTripAmount', fixedTripAmount],
    ['perKmRate', perKmRate],
    ['hourlyRate', hourlyRate],
    ['minimumBillableHours', minimumBillableHours],
    ['additionalHourRate', additionalHourRate],
    ['packageAmount', packageAmount],
    ['packageIncludedKm', packageIncludedKm],
    ['packageIncludedHours', packageIncludedHours],
    ['packageExtraKmRate', packageExtraKmRate],
    ['packageExtraHourRate', packageExtraHourRate],
  ];
  for (const [label, num] of numericChecks) {
    if (Number.isNaN(num) || (num !== null && num < 0)) {
      return {
        valid: false,
        error: `${label} must be a non-negative number.`,
        gaps: [],
        normalizedSlabs: [],
      };
    }
  }

  if (method === 'FIXED_TRIP') {
    const routesArr = Array.isArray(payload?.fixedTripRoutes) ? payload.fixedTripRoutes : [];
    const routeCheck = validateFixedTripRoutes(routesArr, requiringCompleteConfig);
    if (!routeCheck.valid) {
      return {
        valid: false,
        error: routeCheck.error,
        gaps: [],
        normalizedSlabs: [],
        normalizedFixedTripRoutes: [],
      };
    }
    const hasConfiguredRoutes = routeCheck.normalizedRoutes.length > 0;
    if (requiringCompleteConfig && fixedTripAmount === null && !hasConfiguredRoutes) {
      return {
        valid: false,
        error:
          'Fixed Trip Rate requires either at least one Place/Route (To & Fro) rate or a default fixedTripAmount before activation.',
        gaps: [],
        normalizedSlabs: [],
        normalizedFixedTripRoutes: [],
      };
    }
    return {
      valid: true,
      gaps: [],
      normalizedSlabs: [],
      normalizedFixedTripRoutes: routeCheck.normalizedRoutes,
    };
  }

  if (method === 'PER_KM') {
    if (kmCalculationBasis && !KM_CALCULATION_BASES.includes(kmCalculationBasis)) {
      return {
        valid: false,
        error: 'kmCalculationBasis must be BILLABLE_KM or BASE_KM.',
        gaps: [],
        normalizedSlabs: [],
      };
    }
    if (requiringCompleteConfig && (perKmRate === null || !KM_CALCULATION_BASES.includes(kmCalculationBasis))) {
      return {
        valid: false,
        error: 'Per Kilometre rate card requires both perKmRate and kmCalculationBasis (BILLABLE_KM or BASE_KM) before activation.',
        gaps: [],
        normalizedSlabs: [],
      };
    }
    return { valid: true, gaps: [], normalizedSlabs: [] };
  }

  if (method === 'SLAB_BASED') {
    if (slabEvaluationMode && !SLAB_EVALUATION_MODES.includes(slabEvaluationMode)) {
      return {
        valid: false,
        error: 'slabEvaluationMode must be INCREMENTAL or FINAL_SLAB_REACHED.',
        gaps: [],
        normalizedSlabs: [],
      };
    }
    const slabsArr = Array.isArray(payload?.slabs) ? payload.slabs : [];
    if (slabsArr.length > 0 || requiringCompleteConfig) {
      const slabVerdict = validateRateCardSlabs(slabsArr, slabEvaluationMode);
      if (!slabVerdict.valid) {
        return slabVerdict;
      }
      if (requiringCompleteConfig && !SLAB_EVALUATION_MODES.includes(slabEvaluationMode)) {
        return {
          valid: false,
          error: 'Select slabEvaluationMode (INCREMENTAL or FINAL_SLAB_REACHED) before activation.',
          gaps: slabVerdict.gaps,
          normalizedSlabs: slabVerdict.normalizedSlabs,
        };
      }
      return slabVerdict;
    }
    return { valid: true, gaps: [], normalizedSlabs: [] };
  }

  if (method === 'HOURLY') {
    if (requiringCompleteConfig && (hourlyRate === null || minimumBillableHours === null)) {
      return {
        valid: false,
        error: 'Hourly rate card requires hourlyRate and minimumBillableHours before activation.',
        gaps: [],
        normalizedSlabs: [],
      };
    }
    return { valid: true, gaps: [], normalizedSlabs: [] };
  }

  if (method === 'PACKAGE') {
    const hasIncludedQuota =
      (packageIncludedKm !== null && packageIncludedKm > 0) ||
      (packageIncludedHours !== null && packageIncludedHours > 0);
    if (requiringCompleteConfig && (packageAmount === null || !hasIncludedQuota)) {
      return {
        valid: false,
        error: 'Package rate card requires packageAmount and included KM and/or included Hours before activation.',
        gaps: [],
        normalizedSlabs: [],
      };
    }
    return { valid: true, gaps: [], normalizedSlabs: [] };
  }

  return { valid: true, gaps: [], normalizedSlabs: [] };
}

export function validateRateCardPayload(
  actorProfile,
  payload,
  existingRateCards = [],
  refs = {},
  isEdit = false,
  permissionCheckFn = null
) {
  if (!actorProfile || actorProfile.active !== true) {
    return { valid: false, status: 403, error: 'Active authenticated account is required.' };
  }

  const targetStatus = RATE_CARD_STATUSES.includes(payload?.status) ? payload.status : 'DRAFT';
  const requiredAction = targetStatus === 'ACTIVE' ? 'approve' : isEdit ? 'update' : 'create';

  if (permissionCheckFn) {
    const verdict = permissionCheckFn(actorProfile, {
      module: 'rate_cards',
      action: requiredAction,
      siteId: payload?.siteId ?? null,
    });
    if (!verdict.allowed) {
      return { valid: false, status: verdict.status ?? 403, error: verdict.reason };
    }
  }

  const rateCardId = typeof payload?.rateCardId === 'string' ? payload.rateCardId.trim() : '';
  const rateCardName = typeof payload?.rateCardName === 'string' ? payload.rateCardName.trim() : '';
  const rateCardCode =
    typeof payload?.rateCardCode === 'string' ? payload.rateCardCode.trim().toUpperCase() : '';
  const siteId = typeof payload?.siteId === 'string' ? payload.siteId.trim() : '';
  const rateType = typeof payload?.rateType === 'string' ? payload.rateType.trim() : '';
  const clientId = typeof payload?.clientId === 'string' ? payload.clientId.trim() : '';
  const vendorId = typeof payload?.vendorId === 'string' ? payload.vendorId.trim() : '';
  const subVendorId = typeof payload?.subVendorId === 'string' ? payload.subVendorId.trim() : '';
  const vehicleType = typeof payload?.vehicleType === 'string' ? payload.vehicleType.trim() : '';
  const vehicleCategory =
    typeof payload?.vehicleCategory === 'string' ? payload.vehicleCategory.trim() : '';
  const effectiveFrom = typeof payload?.effectiveFrom === 'string' ? payload.effectiveFrom.trim() : '';
  const effectiveTo = typeof payload?.effectiveTo === 'string' ? payload.effectiveTo.trim() : '';

  if (rateCardName.length < 2 || rateCardName.length > 140) {
    return { valid: false, status: 400, error: 'Rate Card Name is required (2–140 characters).' };
  }
  if (!CODE_REGEX.test(rateCardCode)) {
    return {
      valid: false,
      status: 400,
      error: 'Rate Card Code is required (2–36 uppercase letters, numbers, hyphens, or underscores).',
    };
  }
  if (!siteId) {
    return { valid: false, status: 400, error: 'Operating Site is required.' };
  }
  if (!RATE_CARD_TYPES.includes(rateType)) {
    return {
      valid: false,
      status: 400,
      error: 'Rate Type must be CLIENT_BILLING, VENDOR_PAYABLE, or SUBVENDOR_PAYABLE.',
    };
  }

  if (payload?.isDemoPlaceholder === true && targetStatus === 'ACTIVE') {
    return {
      valid: false,
      status: 400,
      error: 'Demo placeholder rate cards cannot be activated for live billing. Create a configured business rate card instead.',
    };
  }

  // Separate Client vs Vendor vs Sub-Vendor linkage invariants
  if (rateType === 'CLIENT_BILLING') {
    if (!clientId) {
      return { valid: false, status: 400, error: 'Client is required for CLIENT_BILLING rate cards.' };
    }
    if (vendorId || subVendorId) {
      return {
        valid: false,
        status: 400,
        error: 'Client billing rate cards must be strictly separated from vendor or sub-vendor accounts.',
      };
    }
  } else if (rateType === 'VENDOR_PAYABLE') {
    if (!vendorId) {
      return { valid: false, status: 400, error: 'Vendor is required for VENDOR_PAYABLE rate cards.' };
    }
    if (clientId || subVendorId) {
      return {
        valid: false,
        status: 400,
        error: 'Vendor payable rate cards cannot link to a client or sub-vendor ID.',
      };
    }
  } else if (rateType === 'SUBVENDOR_PAYABLE') {
    if (!subVendorId) {
      return {
        valid: false,
        status: 400,
        error: 'Sub-Vendor is required for SUBVENDOR_PAYABLE rate cards.',
      };
    }
    if (clientId || vendorId) {
      return {
        valid: false,
        status: 400,
        error: 'Sub-Vendor payable rate cards cannot link to a client or master vendor ID.',
      };
    }
  }

  // Validate Site existence & active status
  const sites = Array.isArray(refs.sites) ? refs.sites : [];
  if (sites.length > 0) {
    const matchedSite = sites.find((s) => s.id === siteId || s.siteId === siteId);
    if (!matchedSite) {
      return { valid: false, status: 400, error: `Selected site "${siteId}" does not exist.` };
    }
    if (matchedSite.active === false || matchedSite.status === 'Inactive') {
      return {
        valid: false,
        status: 400,
        error: `Site "${matchedSite.siteName}" is inactive and cannot receive rate cards.`,
      };
    }
  }

  // Validate Target Party existence, active status, and site link
  const partyId =
    rateType === 'CLIENT_BILLING'
      ? clientId
      : rateType === 'VENDOR_PAYABLE'
        ? vendorId
        : subVendorId;

  if (rateType === 'CLIENT_BILLING' && Array.isArray(refs.clients) && refs.clients.length > 0) {
    const c = refs.clients.find((x) => x.id === clientId || x.clientId === clientId);
    if (!c) return { valid: false, status: 400, error: `Client "${clientId}" does not exist.` };
    if (c.active === false || c.status === 'Inactive') {
      return { valid: false, status: 400, error: `Client "${c.clientName}" is inactive.` };
    }
    const cSites = c.siteIds ?? (c.siteId ? [c.siteId] : []);
    if (Array.isArray(cSites) && cSites.length > 0 && !cSites.includes(siteId)) {
      return {
        valid: false,
        status: 400,
        error: `Client "${c.clientName}" is not assigned to the selected site.`,
      };
    }
  } else if (rateType === 'VENDOR_PAYABLE' && Array.isArray(refs.vendors) && refs.vendors.length > 0) {
    const v = refs.vendors.find((x) => x.id === vendorId || x.vendorId === vendorId);
    if (!v) return { valid: false, status: 400, error: `Vendor "${vendorId}" does not exist.` };
    if (v.active === false || v.status === 'Inactive') {
      return { valid: false, status: 400, error: `Vendor "${v.vendorName}" is inactive.` };
    }
    const vSites = v.permittedSiteIds ?? v.siteIds ?? [];
    if (Array.isArray(vSites) && vSites.length > 0 && !vSites.includes(siteId)) {
      return {
        valid: false,
        status: 400,
        error: `Vendor "${v.vendorName}" is not permitted on the selected site.`,
      };
    }
  } else if (
    rateType === 'SUBVENDOR_PAYABLE' &&
    Array.isArray(refs.subVendors) &&
    refs.subVendors.length > 0
  ) {
    const sv = refs.subVendors.find((x) => x.id === subVendorId || x.subVendorId === subVendorId);
    if (!sv) {
      return { valid: false, status: 400, error: `Sub-Vendor "${subVendorId}" does not exist.` };
    }
    if (sv.active === false || sv.status === 'Inactive') {
      return { valid: false, status: 400, error: `Sub-Vendor "${sv.subVendorName}" is inactive.` };
    }
    const svSites = sv.permittedSiteIds ?? sv.siteIds ?? [];
    if (Array.isArray(svSites) && svSites.length > 0 && !svSites.includes(siteId)) {
      return {
        valid: false,
        status: 400,
        error: `Sub-Vendor "${sv.subVendorName}" is not permitted on the selected site.`,
      };
    }
  }

  // Effective date validation
  if (!isValidIsoCalendarDate(effectiveFrom)) {
    return {
      valid: false,
      status: 400,
      error: 'effectiveFrom must be a valid calendar date (YYYY-MM-DD).',
    };
  }
  if (effectiveTo && !isValidIsoCalendarDate(effectiveTo)) {
    return {
      valid: false,
      status: 400,
      error: 'effectiveTo must be a valid calendar date (YYYY-MM-DD).',
    };
  }
  if (effectiveTo && effectiveTo < effectiveFrom) {
    return {
      valid: false,
      status: 400,
      error: 'effectiveTo cannot be earlier than effectiveFrom.',
    };
  }

  // Guard Route validation
  const guardRouteEnabled = payload?.guardRouteEnabled === true;
  const guardRouteAmount = parseOptionalNonNegNumber(payload?.guardRouteAmount);
  if (Number.isNaN(guardRouteAmount) || (guardRouteAmount !== null && guardRouteAmount < 0)) {
    return {
      valid: false,
      status: 400,
      error: 'Guard Route amount must be a non-negative number.',
    };
  }
  if (guardRouteEnabled && targetStatus === 'ACTIVE' && guardRouteAmount === null) {
    return {
      valid: false,
      status: 400,
      error: 'Enter a Guard Route amount (or disable Guard Route) before activating this rate card.',
    };
  }

  // Calculation method & slab validation
  const methodVerdict = validateRateCardMethodConfiguration(payload, targetStatus);
  if (!methodVerdict.valid) {
    return { valid: false, status: 400, error: methodVerdict.error };
  }

  // Duplicate rateCardCode check
  const dupCode = existingRateCards.find(
    (rc) =>
      String(rc.rateCardCode ?? '').trim().toUpperCase() === rateCardCode &&
      (!isEdit || (rc.id !== rateCardId && rc.rateCardId !== rateCardId))
  );
  if (dupCode) {
    return {
      valid: false,
      status: 409,
      error: `Duplicate Rate Card Code "${rateCardCode}" already belongs to "${dupCode.rateCardName}".`,
    };
  }

  // Overlapping ACTIVE rate card prevention for identical (site, rateType, party, vehicleType, vehicleCategory)
  if (targetStatus === 'ACTIVE') {
    const vTypeToken = normalizeScopeToken(vehicleType);
    const vCatToken = normalizeScopeToken(vehicleCategory);

    const overlappingActive = existingRateCards.find((rc) => {
      if (isEdit && (rc.id === rateCardId || rc.rateCardId === rateCardId)) return false;
      if (rc.status !== 'ACTIVE') return false;
      if (rc.siteId !== siteId || rc.rateType !== rateType) return false;
      const rcPartyId =
        rc.rateType === 'CLIENT_BILLING'
          ? rc.clientId
          : rc.rateType === 'VENDOR_PAYABLE'
            ? rc.vendorId
            : rc.subVendorId;
      if (rcPartyId !== partyId) return false;
      if (normalizeScopeToken(rc.vehicleType) !== vTypeToken) return false;
      if (normalizeScopeToken(rc.vehicleCategory) !== vCatToken) return false;
      return effectiveWindowsOverlap(effectiveFrom, effectiveTo, rc.effectiveFrom, rc.effectiveTo);
    });

    if (overlappingActive) {
      return {
        valid: false,
        status: 409,
        error: `Overlapping ACTIVE rate card "${overlappingActive.rateCardCode}" (${overlappingActive.effectiveFrom} to ${overlappingActive.effectiveTo || 'Open-ended'}) already exists for this site, partner, and vehicle scope. Set a non-overlapping effective period or deactivate the prior card.`,
      };
    }
  }

  return {
    valid: true,
    status: 200,
    normalizedCode: rateCardCode,
    normalizedStatus: targetStatus,
    normalizedSlabs: methodVerdict.normalizedSlabs ?? [],
    normalizedFixedTripRoutes: methodVerdict.normalizedFixedTripRoutes ?? [],
    slabGaps: methodVerdict.gaps ?? [],
  };
}

export function selectApplicableRateCard(rateCards = [], query = {}) {
  const siteId = typeof query.siteId === 'string' ? query.siteId.trim() : '';
  const rateType = typeof query.rateType === 'string' ? query.rateType.trim() : '';
  const partyId = typeof query.partyId === 'string' ? query.partyId.trim() : '';
  const tripDate = typeof query.tripDate === 'string' ? query.tripDate.trim() : '';
  const cabVehicleType = normalizeScopeToken(query.vehicleType);
  const cabVehicleCategory = normalizeScopeToken(query.vehicleCategory);
  const includeDraftDemo = query.includeDraftDemo === true;

  if (!siteId) {
    return { found: false, code: 'MISSING_SITE', error: 'Site is required to select a rate card.' };
  }
  if (!RATE_CARD_TYPES.includes(rateType)) {
    return { found: false, code: 'INVALID_RATE_TYPE', error: 'Select CLIENT_BILLING, VENDOR_PAYABLE, or SUBVENDOR_PAYABLE.' };
  }
  if (!partyId) {
    return { found: false, code: 'MISSING_PARTY', error: 'Select a Client, Vendor, or Sub-Vendor.' };
  }
  if (!isValidIsoCalendarDate(tripDate)) {
    return { found: false, code: 'INVALID_DATE', error: 'Trip date must be YYYY-MM-DD.' };
  }

  // STRICT site isolation: never consider rate cards belonging to any other site
  const sitePartyMatches = rateCards.filter((rc) => {
    if (rc.siteId !== siteId) return false;
    if (rc.rateType !== rateType) return false;
    const rcParty =
      rateType === 'CLIENT_BILLING'
        ? rc.clientId
        : rateType === 'VENDOR_PAYABLE'
          ? rc.vendorId
          : rc.subVendorId;
    return rcParty === partyId;
  });

  if (sitePartyMatches.length === 0) {
    return {
      found: false,
      code: 'RATE_CARD_NOT_FOUND',
      error: `No ${rateType} rate card configured for this partner at site "${siteId}". Other site rate cards cannot be used as fallback.`,
    };
  }

  const statusEligible = sitePartyMatches.filter((rc) =>
    includeDraftDemo ? rc.status === 'ACTIVE' || rc.status === 'DRAFT' : rc.status === 'ACTIVE' && !rc.isDemoPlaceholder
  );

  if (statusEligible.length === 0) {
    return {
      found: false,
      code: 'RATE_CARD_NOT_ACTIVE',
      error: `Rate card exists for site "${siteId}", but none are currently ACTIVE (all matching cards are Draft, Expired, Inactive, or Demo placeholders).`,
    };
  }

  const dateEligible = statusEligible.filter((rc) => {
    const start = String(rc.effectiveFrom ?? '').trim();
    const end = String(rc.effectiveTo ?? '').trim();
    if (!start || tripDate < start) return false;
    if (end && tripDate > end) return false;
    return true;
  });

  if (dateEligible.length === 0) {
    return {
      found: false,
      code: 'RATE_CARD_OUTSIDE_EFFECTIVE_DATES',
      error: `No active rate card covers trip date ${tripDate} on site "${siteId}" (check effectiveFrom / effectiveTo ranges).`,
    };
  }

  // Score vehicle eligibility strictly
  const vehicleMatched = [];
  for (const rc of dateEligible) {
    const cardType = normalizeScopeToken(rc.vehicleType);
    const cardCat = normalizeScopeToken(rc.vehicleCategory);

    if (cardType && cabVehicleType !== cardType) continue;
    if (cardCat && cabVehicleCategory !== cardCat) continue;

    let specificity = 0;
    if (cardType && cardCat) specificity = 3;
    else if (cardType) specificity = 2;
    else if (cardCat) specificity = 1;

    vehicleMatched.push({ rc, specificity });
  }

  if (vehicleMatched.length === 0) {
    return {
      found: false,
      code: 'VEHICLE_MISMATCH',
      error: `Active rate card(s) on site "${siteId}" do not apply to cab vehicle type "${query.vehicleType || 'Unspecified'}" / category "${query.vehicleCategory || 'All'}".`,
    };
  }

  const maxSpec = Math.max(...vehicleMatched.map((m) => m.specificity));
  const bestMatches = vehicleMatched.filter((m) => m.specificity === maxSpec).map((m) => m.rc);

  if (bestMatches.length > 1) {
    return {
      found: false,
      code: 'AMBIGUOUS_RATE_CARD',
      error: `Ambiguous rate selection: ${bestMatches.length} overlapping rate cards (${bestMatches.map((b) => b.rateCardCode).join(', ')}) match site "${siteId}" on ${tripDate}.`,
    };
  }

  return {
    found: true,
    rateCard: bestMatches[0],
  };
}

export function calculateRateCardSimulation(rateCard, input = {}) {
  if (!rateCard) {
    return { ok: false, isSimulation: true, error: 'Rate card is required for calculation.' };
  }

  const method = rateCard.calculationMethod;
  if (!RATE_CALCULATION_METHODS.includes(method)) {
    return {
      ok: false,
      isSimulation: true,
      error: `Rate card "${rateCard.rateCardCode}" has no configured calculationMethod.`,
    };
  }

  const cabType = normalizeScopeToken(rateCard.vehicleType);
  const cabCat = normalizeScopeToken(rateCard.vehicleCategory);
  if (cabType && normalizeScopeToken(input.vehicleType) !== cabType) {
    return {
      ok: false,
      isSimulation: true,
      error: `Vehicle type mismatch: rate card requires "${rateCard.vehicleType}", received "${input.vehicleType || 'None'}".`,
    };
  }
  if (cabCat && normalizeScopeToken(input.vehicleCategory) !== cabCat) {
    return {
      ok: false,
      isSimulation: true,
      error: `Vehicle category mismatch: rate card requires "${rateCard.vehicleCategory}", received "${input.vehicleCategory || 'None'}".`,
    };
  }

  const billableKm = Math.max(0, Number(input.kilometres ?? 0) || 0);
  const baseKm = Math.max(0, Number(input.baseKm ?? input.kilometres ?? 0) || 0);
  const hours = Math.max(0, Number(input.hours ?? 0) || 0);
  const guardTrips = input.hasGuardRoute
    ? Math.max(1, Number(input.guardRouteTrips ?? 1) || 1)
    : Math.max(0, Number(input.guardRouteTrips ?? 0) || 0);

  const steps = [];
  let baseCalculatedAmount = 0;
  let appliedSlab = null;
  let appliedRoute = null;

  if (method === 'FIXED_TRIP') {
    const fixedRoutes = Array.isArray(rateCard.fixedTripRoutes) ? rateCard.fixedTripRoutes : [];
    const hasRouteQuery = Boolean(
      (typeof input.routeId === 'string' && input.routeId.trim()) ||
        (typeof input.fromPlace === 'string' && input.fromPlace.trim()) ||
        (typeof input.toPlace === 'string' && input.toPlace.trim()) ||
        (typeof input.routeName === 'string' && input.routeName.trim())
    );

    if (hasRouteQuery) {
      const matched = matchFixedTripRoute(rateCard, input);
      if (matched) {
        const routeAmt = Number(matched.fixedAmount);
        if (!Number.isFinite(routeAmt)) {
          return {
            ok: false,
            isSimulation: true,
            error: `Route "${matched.fromPlace} - ${matched.toPlace}" has no fixed amount configured yet.`,
          };
        }
        appliedRoute = matched;
        baseCalculatedAmount = routeAmt;
        const dirArrow = matched.tripDirection === 'ONE_WAY' ? '→' : '↔';
        const dirLabel = matched.tripDirection === 'ONE_WAY' ? 'One-Way' : 'To & Fro';
        steps.push(
          `Fixed Trip Route (${matched.fromPlace} ${dirArrow} ${matched.toPlace} · ${dirLabel}): ₹${routeAmt.toFixed(2)}`
        );
      } else if (
        rateCard.fixedTripAmount !== null &&
        rateCard.fixedTripAmount !== undefined &&
        Number.isFinite(Number(rateCard.fixedTripAmount))
      ) {
        const fallbackAmt = Number(rateCard.fixedTripAmount);
        baseCalculatedAmount = fallbackAmt;
        steps.push(
          `Default Fixed Trip Rate (no route match for "${input.routeName || `${input.fromPlace || ''} - ${input.toPlace || ''}`}"): ₹${fallbackAmt.toFixed(2)}`
        );
      } else {
        return {
          ok: false,
          isSimulation: true,
          code: 'ROUTE_NOT_CONFIGURED',
          error: `No Fixed Trip route configured for "${input.routeName || `${input.fromPlace || '?'} - ${input.toPlace || '?'}`}" on rate card "${rateCard.rateCardCode}".`,
        };
      }
    } else if (
      rateCard.fixedTripAmount !== null &&
      rateCard.fixedTripAmount !== undefined &&
      Number.isFinite(Number(rateCard.fixedTripAmount))
    ) {
      const fixedAmt = Number(rateCard.fixedTripAmount);
      baseCalculatedAmount = fixedAmt;
      steps.push(`Fixed Trip Rate: ₹${fixedAmt.toFixed(2)} per trip`);
    } else if (fixedRoutes.length > 0) {
      return {
        ok: false,
        isSimulation: true,
        code: 'ROUTE_REQUIRED',
        error: `Select a configured To & Fro place/route (${fixedRoutes
          .slice(0, 4)
          .map((r) => `${r.fromPlace} - ${r.toPlace}`)
          .join(', ')}) to simulate Fixed Trip Rate.`,
      };
    } else {
      return {
        ok: false,
        isSimulation: true,
        error: 'fixedTripAmount or To & Fro routes are not configured on this rate card.',
      };
    }
  } else if (method === 'PER_KM') {
    const rate = Number(rateCard.perKmRate);
    const basis = rateCard.kmCalculationBasis;
    if (!Number.isFinite(rate) || !KM_CALCULATION_BASES.includes(basis)) {
      return { ok: false, isSimulation: true, error: 'perKmRate or kmCalculationBasis is not configured.' };
    }
    const kmUsed = basis === 'BASE_KM' ? baseKm : billableKm;
    baseCalculatedAmount = Math.round(kmUsed * rate * 100) / 100;
    steps.push(
      `Per KM (${basis === 'BASE_KM' ? 'Base KM' : 'Billable KM'}): ${kmUsed} km × ₹${rate.toFixed(2)} = ₹${baseCalculatedAmount.toFixed(2)}`
    );
  } else if (method === 'HOURLY') {
    const hourlyRate = Number(rateCard.hourlyRate);
    const minHours = Number(rateCard.minimumBillableHours);
    if (!Number.isFinite(hourlyRate) || !Number.isFinite(minHours)) {
      return { ok: false, isSimulation: true, error: 'hourlyRate or minimumBillableHours is not configured.' };
    }
    const effectiveHours = Math.max(hours, minHours);
    const addlRate =
      rateCard.additionalHourRate !== null &&
      rateCard.additionalHourRate !== undefined &&
      Number.isFinite(Number(rateCard.additionalHourRate))
        ? Number(rateCard.additionalHourRate)
        : hourlyRate;

    if (effectiveHours <= minHours) {
      baseCalculatedAmount = Math.round(minHours * hourlyRate * 100) / 100;
      steps.push(
        `Hourly Minimum (${minHours}h min vs ${hours}h actual): ${minHours}h × ₹${hourlyRate.toFixed(2)} = ₹${baseCalculatedAmount.toFixed(2)}`
      );
    } else {
      const basePart = minHours * hourlyRate;
      const extraHours = effectiveHours - minHours;
      const extraPart = extraHours * addlRate;
      baseCalculatedAmount = Math.round((basePart + extraPart) * 100) / 100;
      steps.push(`Hourly Base (${minHours}h min): ₹${basePart.toFixed(2)}`);
      steps.push(
        `Additional Hours: ${extraHours}h × ₹${addlRate.toFixed(2)} = ₹${extraPart.toFixed(2)}`
      );
    }
  } else if (method === 'PACKAGE') {
    const pkgAmt = Number(rateCard.packageAmount);
    if (!Number.isFinite(pkgAmt)) {
      return { ok: false, isSimulation: true, error: 'packageAmount is not configured.' };
    }
    const incKm = Number(rateCard.packageIncludedKm ?? 0) || 0;
    const incHrs = Number(rateCard.packageIncludedHours ?? 0) || 0;
    const exKmRate = Number(rateCard.packageExtraKmRate ?? 0) || 0;
    const exHrRate = Number(rateCard.packageExtraHourRate ?? 0) || 0;

    const extraKm = incKm > 0 ? Math.max(0, billableKm - incKm) : 0;
    const extraHours = incHrs > 0 ? Math.max(0, hours - incHrs) : 0;
    const extraKmCharge = Math.round(extraKm * exKmRate * 100) / 100;
    const extraHrCharge = Math.round(extraHours * exHrRate * 100) / 100;
    baseCalculatedAmount = Math.round((pkgAmt + extraKmCharge + extraHrCharge) * 100) / 100;
    steps.push(`Package Base (${incKm} km / ${incHrs} hr included): ₹${pkgAmt.toFixed(2)}`);
    if (extraKm > 0) {
      steps.push(`Extra KM: ${extraKm} km × ₹${exKmRate.toFixed(2)} = ₹${extraKmCharge.toFixed(2)}`);
    }
    if (extraHours > 0) {
      steps.push(`Extra Hours: ${extraHours} hr × ₹${exHrRate.toFixed(2)} = ₹${extraHrCharge.toFixed(2)}`);
    }
  } else if (method === 'SLAB_BASED') {
    const mode = rateCard.slabEvaluationMode;
    const slabCheck = validateRateCardSlabs(rateCard.slabs ?? [], mode);
    if (!slabCheck.valid || !SLAB_EVALUATION_MODES.includes(mode)) {
      return {
        ok: false,
        isSimulation: true,
        error: slabCheck.error || 'Slab configuration is invalid or missing evaluation mode.',
      };
    }
    const sortedSlabs = slabCheck.normalizedSlabs;
    const hasHourSlabs = sortedSlabs.some((s) => s.calculationType === 'PER_HOUR');
    const metricValue = hasHourSlabs && hours > 0 && billableKm === 0 ? hours : billableKm;

    if (mode === 'FINAL_SLAB_REACHED') {
      const matched = sortedSlabs.find(
        (s) => metricValue >= s.minimumValue && (s.maximumValue === null || metricValue <= s.maximumValue)
      );
      if (!matched) {
        return {
          ok: false,
          isSimulation: true,
          error: `Input value (${metricValue}) falls in an uncovered slab gap on rate card "${rateCard.rateCardCode}".`,
        };
      }
      appliedSlab = matched;
      if (matched.calculationType === 'FIXED') {
        baseCalculatedAmount = matched.fixedAmount ?? matched.rateAmount ?? 0;
        steps.push(
          `Final Slab Reached (${matched.minimumValue}–${matched.maximumValue ?? '∞'}): Fixed ₹${baseCalculatedAmount.toFixed(2)}`
        );
      } else if (matched.calculationType === 'PER_KM' || matched.calculationType === 'PER_HOUR') {
        baseCalculatedAmount = Math.round(metricValue * (matched.rateAmount ?? 0) * 100) / 100;
        steps.push(
          `Final Slab Reached (${matched.minimumValue}–${matched.maximumValue ?? '∞'}): ${metricValue} × ₹${(matched.rateAmount ?? 0).toFixed(2)} = ₹${baseCalculatedAmount.toFixed(2)}`
        );
      } else {
        const fix = matched.fixedAmount ?? 0;
        const extraUnits = Math.max(0, metricValue - matched.minimumValue);
        const varPart = Math.round(extraUnits * (matched.rateAmount ?? 0) * 100) / 100;
        baseCalculatedAmount = Math.round((fix + varPart) * 100) / 100;
        steps.push(
          `Final Slab (${matched.minimumValue}–${matched.maximumValue ?? '∞'}): Base ₹${fix.toFixed(2)} + (${extraUnits} above ${matched.minimumValue} × ₹${(matched.rateAmount ?? 0).toFixed(2)}) = ₹${baseCalculatedAmount.toFixed(2)}`
        );
      }
    } else {
      // INCREMENTAL slab evaluation
      let runningTotal = 0;
      const matchedSlices = [];
      for (const s of sortedSlabs) {
        if (metricValue <= s.minimumValue && !(metricValue === 0 && s.minimumValue === 0)) continue;
        const upper = s.maximumValue === null ? metricValue : Math.min(metricValue, s.maximumValue);
        const span = Math.max(0, upper - s.minimumValue);
        if (span === 0 && !(metricValue === 0 && s.minimumValue === 0 && s.calculationType === 'FIXED')) {
          continue;
        }
        let sliceCharge = 0;
        if (s.calculationType === 'FIXED') {
          sliceCharge = s.fixedAmount ?? s.rateAmount ?? 0;
        } else if (s.calculationType === 'FIXED_PLUS_PER_KM') {
          sliceCharge = (s.fixedAmount ?? 0) + span * (s.rateAmount ?? 0);
        } else {
          sliceCharge = span * (s.rateAmount ?? 0);
        }
        sliceCharge = Math.round(sliceCharge * 100) / 100;
        runningTotal = Math.round((runningTotal + sliceCharge) * 100) / 100;
        matchedSlices.push(s);
        steps.push(
          `Incremental Slab (${s.minimumValue}–${s.maximumValue ?? '∞'} · ${span} units): ₹${sliceCharge.toFixed(2)}`
        );
      }
      if (matchedSlices.length === 0) {
        return {
          ok: false,
          isSimulation: true,
          error: `Input value (${metricValue}) did not match any slab range on rate card "${rateCard.rateCardCode}".`,
        };
      }
      appliedSlab = matchedSlices[matchedSlices.length - 1];
      baseCalculatedAmount = runningTotal;
    }
  }

  // Guard Route Add-On (Client, Vendor, Sub-Vendor per roster)
  let guardRouteCharge = 0;
  if (guardTrips > 0) {
    if (!rateCard.guardRouteEnabled || rateCard.guardRouteAmount === null || rateCard.guardRouteAmount === undefined) {
      steps.push('Guard Route (Roster Flag): Guard Route rate not configured on this card (₹0.00)');
    } else {
      guardRouteCharge = Math.round(guardTrips * Number(rateCard.guardRouteAmount) * 100) / 100;
      steps.push(
        `Guard Route (Per Roster · ${guardTrips} trip${guardTrips > 1 ? 's' : ''}): ${guardTrips} × ₹${Number(rateCard.guardRouteAmount).toFixed(2)} = ₹${guardRouteCharge.toFixed(2)}`
      );
    }
  }

  const totalAmount = Math.round((baseCalculatedAmount + guardRouteCharge) * 100) / 100;

  return {
    ok: true,
    isSimulation: true,
    rateCardId: rateCard.rateCardId ?? rateCard.id,
    rateCardCode: rateCard.rateCardCode,
    rateCardName: rateCard.rateCardName,
    rateType: rateCard.rateType,
    siteId: rateCard.siteId,
    calculationMethod: method,
    appliedSlab,
    appliedRoute,
    baseCalculatedAmount,
    guardRouteCharge,
    totalAmount,
    steps,
  };
}
