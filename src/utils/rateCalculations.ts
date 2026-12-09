import {
  CabTypeRateMatrix,
  FinalTripRecord,
  InvoiceCalculationBreakdown,
  RateSlabRecord,
  RateTierAmounts,
  RateTierType,
} from '../types/models';
import { formatINR } from './formatters';

export const STANDARD_CAB_TYPES = ['Sedan', 'SUV', 'Hatchback', 'Tempo Traveller'] as const;

export function createEmptyCabTypeMatrix(cabType: string): CabTypeRateMatrix {
  return {
    cabType,
    clientRates: { fixedAmount: null, extraKmRate: null },
    vendorRates: { fixedAmount: null, extraKmRate: null },
    subVendorRates: { fixedAmount: null, extraKmRate: null },
  };
}

export function createDefaultCabTypeRatesList(): CabTypeRateMatrix[] {
  return STANDARD_CAB_TYPES.map((type) => createEmptyCabTypeMatrix(type));
}

export function parseNumericInput(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function getRateTierValues(
  slab: RateSlabRecord,
  tier: RateTierType,
  cabType?: string
): RateTierAmounts {
  if (cabType && slab.cabTypeRates && slab.cabTypeRates.length > 0) {
    const matched = slab.cabTypeRates.find(
      (entry) => entry.cabType.toLowerCase() === cabType.toLowerCase()
    );
    if (matched) {
      switch (tier) {
        case 'client':
          return matched.clientRates;
        case 'vendor':
          return matched.vendorRates;
        case 'subVendor':
          return matched.subVendorRates;
      }
    }
  }

  switch (tier) {
    case 'client':
      return slab.clientRates;
    case 'vendor':
      return slab.vendorRates;
    case 'subVendor':
      return slab.subVendorRates;
  }
}

export function hasAnyCabTypeRates(entry: CabTypeRateMatrix): boolean {
  return (
    hasConfiguredRates(entry.clientRates) ||
    hasConfiguredRates(entry.vendorRates) ||
    hasConfiguredRates(entry.subVendorRates)
  );
}

export function getConfiguredCabTypeEntries(slab: RateSlabRecord): CabTypeRateMatrix[] {
  const standardSet = new Set<string>(STANDARD_CAB_TYPES);
  const configured = (slab.cabTypeRates ?? []).filter(
    (entry) => hasAnyCabTypeRates(entry) || !standardSet.has(entry.cabType)
  );
  if (configured.length > 0) return configured;
  const primary = (slab.cabTypeRates ?? []).find(
    (entry) => entry.cabType.toLowerCase() === slab.cabCategory.toLowerCase()
  );
  if (primary) return [primary];
  return slab.cabTypeRates?.slice(0, 1) ?? [];
}

export function getRateTierLabel(tier: RateTierType): string {
  switch (tier) {
    case 'client':
      return 'Client Rates';
    case 'vendor':
      return 'Vendor Rates';
    case 'subVendor':
      return 'Sub-Vendor Rates';
  }
}

export function getDocumentTypeLabel(tier: RateTierType): string {
  switch (tier) {
    case 'client':
      return 'Client Invoice';
    case 'vendor':
      return 'Vendor Bill';
    case 'subVendor':
      return 'Sub-Vendor Bill';
  }
}

export function hasConfiguredRates(tier: RateTierAmounts | undefined): boolean {
  if (!tier) return false;
  return tier.fixedAmount !== null || tier.extraKmRate !== null;
}

export function formatRateTierSummary(tier: RateTierAmounts | undefined): string {
  if (!tier || (tier.fixedAmount === null && tier.extraKmRate === null)) {
    return 'Not configured';
  }
  const fixedText = tier.fixedAmount !== null ? formatINR(tier.fixedAmount) : '₹0';
  const extraText = tier.extraKmRate !== null ? `${formatINR(tier.extraKmRate)}/km` : '₹0/km';
  return `${fixedText} + ${extraText}`;
}

export interface CalculateBillingParams {
  slab: RateSlabRecord;
  cabCategory: string;
  fixedAmount: number;
  extraKmRate: number;
  includedKmLimit: number;
  gstPercent: number;
  mode: 'trips' | 'summary';
  selectedTrips: FinalTripRecord[];
  manualTripCount: number;
  manualTotalKm: number;
  manualExtraKm: number;
  manualTollCharges: number;
}

export function calculateBillingBreakdown(params: CalculateBillingParams): {
  tripCount: number;
  breakdown: InvoiceCalculationBreakdown;
} {
  const {
    slab,
    cabCategory,
    fixedAmount,
    extraKmRate,
    includedKmLimit,
    gstPercent,
    mode,
    selectedTrips,
    manualTripCount,
    manualTotalKm,
    manualExtraKm,
    manualTollCharges,
  } = params;

  const safeFixed = Math.max(0, fixedAmount);
  const safeExtraRate = Math.max(0, extraKmRate);
  const safeKmLimit = Math.max(0, includedKmLimit);
  const safeGst = Math.max(0, gstPercent);

  let tripCount = 0;
  let totalApprovedKm = 0;
  let billableExtraKm = 0;
  let tollCharges = 0;
  let selectedTripRefs: string[] | undefined;

  if (mode === 'trips') {
    tripCount = selectedTrips.length;
    selectedTripRefs = selectedTrips.map((t) => t.tripRef);

    for (const trip of selectedTrips) {
      const km = trip.approvedKm ?? trip.googleMapsKm ?? 0;
      totalApprovedKm += km;
      if (safeKmLimit > 0 && km > safeKmLimit) {
        billableExtraKm += km - safeKmLimit;
      }
      tollCharges += trip.tollCharges ?? 0;
    }
    totalApprovedKm = Math.round(totalApprovedKm * 100) / 100;
    billableExtraKm = Math.round(billableExtraKm * 100) / 100;
    tollCharges = Math.round(tollCharges * 100) / 100;
  } else {
    tripCount = Math.max(0, Math.round(manualTripCount));
    totalApprovedKm = Math.max(0, manualTotalKm);
    billableExtraKm = Math.max(0, manualExtraKm);
    tollCharges = Math.max(0, manualTollCharges);
  }

  const baseCharge = Math.round(tripCount * safeFixed * 100) / 100;
  const extraKmCharge = Math.round(billableExtraKm * safeExtraRate * 100) / 100;
  const subtotal = Math.round((baseCharge + extraKmCharge + tollCharges) * 100) / 100;
  const gstAmount = Math.round(((subtotal * safeGst) / 100) * 100) / 100;
  const grandTotal = Math.round((subtotal + gstAmount) * 100) / 100;

  return {
    tripCount,
    breakdown: {
      slabId: slab.id,
      slabName: slab.slabName,
      cabCategory: cabCategory || slab.cabCategory,
      includedKmLimit: safeKmLimit,
      appliedFixedAmount: safeFixed,
      appliedExtraKmRate: safeExtraRate,
      totalApprovedKm,
      billableExtraKm,
      baseCharge,
      extraKmCharge,
      tollCharges,
      subtotal,
      gstPercent: safeGst,
      gstAmount,
      grandTotal,
      selectedTripRefs,
    },
  };
}
