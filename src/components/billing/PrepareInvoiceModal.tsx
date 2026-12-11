import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useBillingData } from '../../context/BillingDataContext';
import {
  DEMO_CABS,
  DEMO_CLIENTS,
  DEMO_FINAL_TRIPS,
  DEMO_SITES,
  DEMO_SUB_VENDORS,
  DEMO_VENDORS,
} from '../../data/demoData';
import { usePermissions } from '../../security/usePermissions';
import {
  ClientInvoiceRecord,
  RateTierType,
  SubVendorBillRecord,
  ToastMessage,
} from '../../types/models';
import { formatINR } from '../../utils/formatters';
import {
  STANDARD_CAB_TYPES,
  calculateBillingBreakdown,
  createEmptyCabTypeMatrix,
  formatRateTierSummary,
  getDocumentTypeLabel,
  getRateTierLabel,
  getRateTierValues,
  hasAnyCabTypeRates,
  hasConfiguredRates,
  parseNumericInput,
} from '../../utils/rateCalculations';
import { Modal } from '../ui/Modal';

interface PrepareInvoiceModalProps {
  open: boolean;
  defaultRateTier?: RateTierType;
  onClose: () => void;
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
  onGenerated?: (invoice: ClientInvoiceRecord) => void;
}

const RATE_TIERS: { id: RateTierType; label: string; docType: string }[] = [
  { id: 'client', label: 'Client Rates', docType: 'Client Invoice' },
  { id: 'vendor', label: 'Vendor Rates', docType: 'Vendor Bill' },
  { id: 'subVendor', label: 'Sub-Vendor Rates', docType: 'Sub-Vendor Bill' },
];

export function PrepareInvoiceModal({
  open,
  defaultRateTier = 'client',
  onClose,
  onToast,
  onGenerated,
}: PrepareInvoiceModalProps) {
  const { rateSlabs, setRateSlabs, setInvoices, setSubVendorBills } = useBillingData();
  const { can, canSite } = usePermissions();

  const permittedSites = useMemo(
    () => DEMO_SITES.filter((s) => canSite(s.siteName)),
    [canSite]
  );

  const allowedRateTiers = useMemo(
    () =>
      RATE_TIERS.filter((tier) =>
        tier.id === 'client' ? can('client_invoices', 'create') : can('vendor_bills', 'create')
      ),
    [can]
  );

  const [rateTier, setRateTier] = useState<RateTierType>(defaultRateTier);
  const [siteName, setSiteName] = useState<string>(
    permittedSites[0]?.siteName ?? DEMO_SITES[0].siteName
  );
  const [partyName, setPartyName] = useState<string>(DEMO_CLIENTS[0].clientName);
  const [selectedSlabId, setSelectedSlabId] = useState<string>(rateSlabs[0]?.id ?? '');
  const [selectedCabType, setSelectedCabType] = useState<string>('Sedan');

  const [fixedAmountInput, setFixedAmountInput] = useState<string>('');
  const [extraKmRateInput, setExtraKmRateInput] = useState<string>('');
  const [includedKmInput, setIncludedKmInput] = useState<string>('');
  const [guardRouteAmountInput, setGuardRouteAmountInput] = useState<string>('');
  const [saveBackToSlab, setSaveBackToSlab] = useState<boolean>(false);

  const [usageMode, setUsageMode] = useState<'trips' | 'summary'>('trips');
  const [selectedTripIds, setSelectedTripIds] = useState<string[]>([]);
  const [manualTripCount, setManualTripCount] = useState<string>('10');
  const [manualTotalKm, setManualTotalKm] = useState<string>('480');
  const [manualExtraKm, setManualExtraKm] = useState<string>('80');
  const [manualTollCharges, setManualTollCharges] = useState<string>('0');
  const [manualGuardRouteCount, setManualGuardRouteCount] = useState<string>('0');

  const [billingPeriod, setBillingPeriod] = useState<string>('Dec 2026');
  const [dueDate, setDueDate] = useState<string>('2026-12-31');
  const [gstPercent, setGstPercent] = useState<string>('0');
  const [initialStatus, setInitialStatus] = useState<'Draft' | 'Issued (Locked)'>('Draft');

  const partyOptions = useMemo(() => {
    if (rateTier === 'client') {
      return DEMO_CLIENTS.filter((c) => c.operatingSites.some((s) => canSite(s))).map((c) => ({
        id: c.id,
        name: c.clientName,
      }));
    }
    if (rateTier === 'vendor') {
      return DEMO_VENDORS.filter((v) => v.linkedSites.some((s) => canSite(s))).map((v) => ({
        id: v.id,
        name: v.vendorName,
      }));
    }
    return DEMO_SUB_VENDORS.filter((sv) => sv.permittedSites.some((s) => canSite(s))).map((sv) => ({
      id: sv.id,
      name: sv.subVendorName,
    }));
  }, [rateTier, canSite]);

  const orderedSlabs = useMemo(() => {
    return rateSlabs
      .filter((s) => canSite(s.siteName))
      .sort((a, b) => {
        const aMatchesSite = a.siteName === siteName ? 0 : 1;
        const bMatchesSite = b.siteName === siteName ? 0 : 1;
        return aMatchesSite - bMatchesSite;
      });
  }, [rateSlabs, siteName, canSite]);

  const selectedSlab = useMemo(
    () => orderedSlabs.find((s) => s.id === selectedSlabId) ?? orderedSlabs[0] ?? null,
    [selectedSlabId, orderedSlabs]
  );

  const availableCabTypes = useMemo(() => {
    const names = new Set<string>(STANDARD_CAB_TYPES);
    for (const entry of selectedSlab?.cabTypeRates ?? []) {
      names.add(entry.cabType);
    }
    return Array.from(names);
  }, [selectedSlab]);

  const siteTrips = useMemo(
    () => DEMO_FINAL_TRIPS.filter((t) => t.site === siteName && canSite(t.site)),
    [siteName, canSite]
  );

  const cabCategoryByNumber = useMemo(() => {
    const map = new Map<string, string>();
    for (const cab of DEMO_CABS) {
      map.set(cab.cabNumber, cab.category);
    }
    return map;
  }, []);

  // Reset form defaults when modal opens
  useEffect(() => {
    if (!open) return;
    const validDefaultTier = allowedRateTiers.some((t) => t.id === defaultRateTier)
      ? defaultRateTier
      : allowedRateTiers[0]?.id ?? defaultRateTier;
    setRateTier(validDefaultTier);
    const defaultSite = permittedSites[0]?.siteName ?? DEMO_SITES[0].siteName;
    setSiteName(defaultSite);
    setInitialStatus('Draft');
    const matchingSlab =
      orderedSlabs.find((s) => s.siteName === defaultSite) ?? orderedSlabs[0] ?? null;
    if (matchingSlab) {
      setSelectedSlabId(matchingSlab.id);
      const firstConfiguredCab =
        matchingSlab.cabTypeRates?.find(hasAnyCabTypeRates)?.cabType ??
        matchingSlab.cabCategory ??
        'Sedan';
      setSelectedCabType(firstConfiguredCab);
    }
  }, [open, defaultRateTier, allowedRateTiers, permittedSites, orderedSlabs]);

  // Keep party selection aligned with chosen rate tier
  useEffect(() => {
    if (!partyOptions.some((p) => p.name === partyName)) {
      setPartyName(partyOptions[0]?.name ?? '');
    }
  }, [partyOptions, partyName]);

  // Auto-select site's matching slab when site changes
  useEffect(() => {
    const siteSlab = rateSlabs.find((s) => s.siteName === siteName);
    if (siteSlab) {
      setSelectedSlabId(siteSlab.id);
      const firstConfiguredCab =
        siteSlab.cabTypeRates?.find(hasAnyCabTypeRates)?.cabType ??
        siteSlab.cabCategory ??
        'Sedan';
      setSelectedCabType(firstConfiguredCab);
    }
  }, [siteName, rateSlabs]);

  // Auto-select site trips or switch to summary if no trips exist for that site
  useEffect(() => {
    const matchingTrips = DEMO_FINAL_TRIPS.filter((t) => t.site === siteName);
    if (matchingTrips.length > 0) {
      setUsageMode('trips');
      setSelectedTripIds(matchingTrips.map((t) => t.id));
    } else {
      setUsageMode('summary');
      setSelectedTripIds([]);
    }
  }, [siteName]);

  // Ensure selectedCabType stays valid for the selected slab
  useEffect(() => {
    if (!availableCabTypes.includes(selectedCabType)) {
      setSelectedCabType(availableCabTypes[0] ?? 'Sedan');
    }
  }, [availableCabTypes, selectedCabType]);

  // Sync rate fields whenever selectedSlab, selectedCabType, or rateTier changes
  useEffect(() => {
    if (!selectedSlab) return;
    const tierRates = getRateTierValues(selectedSlab, rateTier, selectedCabType);
    setFixedAmountInput(
      tierRates.fixedAmount !== null ? String(tierRates.fixedAmount) : ''
    );
    setExtraKmRateInput(
      tierRates.extraKmRate !== null ? String(tierRates.extraKmRate) : ''
    );
    setGuardRouteAmountInput(
      tierRates.guardRouteAmount !== null && tierRates.guardRouteAmount !== undefined
        ? String(tierRates.guardRouteAmount)
        : ''
    );
    const parsedMaxKm = parseNumericInput(selectedSlab.maxKm);
    setIncludedKmInput(parsedMaxKm !== null ? String(parsedMaxKm) : '0');
    setSaveBackToSlab(!hasConfiguredRates(tierRates));
  }, [selectedSlab, selectedCabType, rateTier]);

  const selectedTrips = useMemo(
    () => siteTrips.filter((t) => selectedTripIds.includes(t.id)),
    [siteTrips, selectedTripIds]
  );

  const calculation = useMemo(() => {
    if (!selectedSlab) return null;
    return calculateBillingBreakdown({
      slab: selectedSlab,
      cabCategory: selectedCabType,
      fixedAmount: parseNumericInput(fixedAmountInput) ?? 0,
      extraKmRate: parseNumericInput(extraKmRateInput) ?? 0,
      includedKmLimit: parseNumericInput(includedKmInput) ?? 0,
      guardRouteAmount: parseNumericInput(guardRouteAmountInput) ?? 0,
      ...(usageMode === 'summary'
        ? { guardRouteCount: parseNumericInput(manualGuardRouteCount) ?? 0 }
        : {}),
      gstPercent: parseNumericInput(gstPercent) ?? 0,
      mode: usageMode,
      selectedTrips,
      manualTripCount: parseNumericInput(manualTripCount) ?? 0,
      manualTotalKm: parseNumericInput(manualTotalKm) ?? 0,
      manualExtraKm: parseNumericInput(manualExtraKm) ?? 0,
      manualTollCharges: parseNumericInput(manualTollCharges) ?? 0,
    });
  }, [
    selectedSlab,
    selectedCabType,
    fixedAmountInput,
    extraKmRateInput,
    includedKmInput,
    guardRouteAmountInput,
    manualGuardRouteCount,
    gstPercent,
    usageMode,
    selectedTrips,
    manualTripCount,
    manualTotalKm,
    manualExtraKm,
    manualTollCharges,
  ]);

  const toggleTrip = (tripId: string) => {
    setSelectedTripIds((prev) =>
      prev.includes(tripId) ? prev.filter((id) => id !== tripId) : [...prev, tripId]
    );
  };

  const tierModule = rateTier === 'client' ? 'client_invoices' : 'vendor_bills';
  const canIssueDocument = can(tierModule, 'issue');

  const handleGenerate = () => {
    if (!can(tierModule, 'create') || !canSite(siteName)) {
      onToast({
        type: 'error',
        title: 'Access denied',
        message: 'You do not have permission to generate billing documents for this site or tier.',
      });
      return;
    }

    if (initialStatus === 'Issued (Locked)' && !canIssueDocument) {
      onToast({
        type: 'error',
        title: 'Issue permission required',
        message: 'Your role cannot lock/issue documents directly.',
      });
      return;
    }

    if (!selectedSlab || !calculation) {
      onToast({
        type: 'error',
        title: 'No rate slab selected',
        message: 'Create or select a rate slab first.',
      });
      return;
    }

    if (!partyName.trim()) {
      onToast({ type: 'error', title: 'Select a party for billing' });
      return;
    }

    const fixedNum = parseNumericInput(fixedAmountInput);
    const extraNum = parseNumericInput(extraKmRateInput);
    const guardNum = parseNumericInput(guardRouteAmountInput);
    if (fixedNum === null && extraNum === null && guardNum === null) {
      onToast({
        type: 'error',
        title: 'Rates not entered',
        message: `Enter at least a Fixed Amount, Extra KM Rate, or Guard Route rate for ${selectedCabType} (${getRateTierLabel(rateTier)}).`,
      });
      return;
    }

    if (calculation.tripCount <= 0) {
      onToast({
        type: 'error',
        title: 'No trips included',
        message: 'Select at least one trip or enter a trip count greater than 0.',
      });
      return;
    }

    // Save rates back to the selected slab & cab type only if authorized
    if (saveBackToSlab && can('rate_cards', 'update')) {
      setRateSlabs((prev) =>
        prev.map((slab) => {
          if (slab.id !== selectedSlab.id) return slab;
          const updatedTier = {
            fixedAmount: fixedNum,
            extraKmRate: extraNum,
            guardRouteAmount: guardNum,
          };
          const currentList =
            slab.cabTypeRates && slab.cabTypeRates.length > 0
              ? [...slab.cabTypeRates]
              : [createEmptyCabTypeMatrix(selectedCabType)];

          const existingIdx = currentList.findIndex(
            (item) => item.cabType.toLowerCase() === selectedCabType.toLowerCase()
          );
          if (existingIdx >= 0) {
            const target = currentList[existingIdx];
            currentList[existingIdx] = {
              ...target,
              clientRates: rateTier === 'client' ? updatedTier : target.clientRates,
              vendorRates: rateTier === 'vendor' ? updatedTier : target.vendorRates,
              subVendorRates:
                rateTier === 'subVendor' ? updatedTier : target.subVendorRates,
            };
          } else {
            const createdEntry = createEmptyCabTypeMatrix(selectedCabType);
            if (rateTier === 'client') createdEntry.clientRates = updatedTier;
            if (rateTier === 'vendor') createdEntry.vendorRates = updatedTier;
            if (rateTier === 'subVendor') createdEntry.subVendorRates = updatedTier;
            currentList.push(createdEntry);
          }

          const shouldUpdatePrimary =
            slab.cabCategory.toLowerCase() === selectedCabType.toLowerCase();

          return {
            ...slab,
            maxKm: includedKmInput.trim() || slab.maxKm,
            cabTypeRates: currentList,
            clientRates:
              shouldUpdatePrimary && rateTier === 'client'
                ? updatedTier
                : slab.clientRates,
            vendorRates:
              shouldUpdatePrimary && rateTier === 'vendor'
                ? updatedTier
                : slab.vendorRates,
            subVendorRates:
              shouldUpdatePrimary && rateTier === 'subVendor'
                ? updatedTier
                : slab.subVendorRates,
            isDemoPlaceholder: false,
          };
        })
      );
    }

    const prefix =
      rateTier === 'client' ? 'INV-CLI' : rateTier === 'vendor' ? 'BILL-VEN' : 'BILL-SVB';
    const docCode = `${prefix}-${String(Date.now()).slice(-4)}`;
    const docTypeLabel = getDocumentTypeLabel(rateTier);

    const newInvoice: ClientInvoiceRecord = {
      id: `inv-${Date.now()}`,
      invoiceNumber: docCode,
      rateTier,
      documentTypeLabel: docTypeLabel,
      clientName: partyName,
      siteName,
      billingPeriod: billingPeriod.trim() || 'Dec 2026',
      tripCount: calculation.tripCount,
      amountPlaceholder: calculation.breakdown.grandTotal,
      dueDate,
      status: initialStatus,
      breakdown: calculation.breakdown,
    };

    setInvoices((prev) => [newInvoice, ...prev]);

    // Also sync Sub-Vendor Bills register when generating with Sub-Vendor Rates
    if (rateTier === 'subVendor') {
      const matchedSubVendor = DEMO_SUB_VENDORS.find(
        (sv) => sv.subVendorName === partyName
      );
      const newSubVendorBill: SubVendorBillRecord = {
        id: `svb-${Date.now()}`,
        billNumber: docCode,
        subVendorName: partyName,
        siteName,
        billingPeriod: billingPeriod.trim() || 'Dec 2026',
        cabCount: matchedSubVendor?.registeredCabs.length ?? 1,
        tripCount: calculation.tripCount,
        grossAmountPlaceholder: calculation.breakdown.grandTotal,
        status: initialStatus === 'Issued (Locked)' ? 'Approved' : 'Draft',
        breakdown: calculation.breakdown,
      };
      setSubVendorBills((prev) => [newSubVendorBill, ...prev]);
    }

    onToast({
      type: 'success',
      title: `${docTypeLabel} ${docCode} generated`,
      message: `Applied ${selectedCabType} · ${getRateTierLabel(rateTier)} (${formatINR(calculation.breakdown.grandTotal)}).`,
    });

    onClose();
    onGenerated?.(newInvoice);
  };

  const slabTierMissing = selectedSlab
    ? !hasConfiguredRates(getRateTierValues(selectedSlab, rateTier, selectedCabType))
    : false;

  return (
    <Modal
      open={open}
      title="Prepare Billing Batch & Generate Invoice / Bill"
      subtitle="Choose Rate Tier (Client, Vendor, or Sub-Vendor), Rate Slab, and Cab Type (Sedan, SUV, etc.)"
      onClose={onClose}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Step 1: Choose Rate Tier */}
        <div>
          <p className="text-xs font-medium text-slate-700 mb-2">
            01. Choose Which Slab Rates to Apply
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 bg-slate-100 rounded-lg">
            {allowedRateTiers.map((tier) => {
              const active = rateTier === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setRateTier(tier.id)}
                  className={`px-3 py-2.5 text-left rounded-md transition-all whitespace-nowrap ${
                    active
                      ? 'bg-white text-teal-800 shadow-xs ring-1 ring-teal-600/20'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <p className="text-xs font-semibold">{tier.label}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{tier.docType}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Site, Party, Rate Slab & Cab Type */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Operating Site
            </label>
            <select
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              {permittedSites.map((s) => (
                <option key={s.id} value={s.siteName}>
                  {s.siteName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {rateTier === 'client'
                ? 'Client Account'
                : rateTier === 'vendor'
                ? 'Master Vendor'
                : 'Sub-Vendor'}
            </label>
            <select
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              {partyOptions.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Rate Slab
            </label>
            <select
              value={selectedSlab?.id ?? ''}
              onChange={(e) => setSelectedSlabId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              {orderedSlabs.map((slab) => (
                <option key={slab.id} value={slab.id}>
                  {slab.slabName} ({slab.siteName})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Cab Type ({getRateTierLabel(rateTier)})
            </label>
            <select
              value={selectedCabType}
              onChange={(e) => setSelectedCabType(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              {availableCabTypes.map((cabType) => {
                const summary = selectedSlab
                  ? formatRateTierSummary(getRateTierValues(selectedSlab, rateTier, cabType))
                  : 'Not configured';
                return (
                  <option key={cabType} value={cabType}>
                    {cabType} — {summary}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Applied Rate Values (Auto-loaded from Selected Slab Tier & Cab Type) */}
        <div className="pt-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs font-semibold text-slate-800">
              02. Applied {selectedCabType} · {getRateTierLabel(rateTier)}
            </p>
            {slabTierMissing ? (
              <span className="text-xs text-amber-700">
                No saved {selectedCabType} {getRateTierLabel(rateTier).toLowerCase()} on this slab yet — enter values below
              </span>
            ) : (
              <span className="text-xs text-teal-700">
                Loaded from {selectedSlab?.slabName} ({selectedCabType})
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fixed Package Amount (₹)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={fixedAmountInput}
                onChange={(e) => setFixedAmountInput(e.target.value)}
                placeholder="e.g. 1800"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Extra KM Rate (₹ / km)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={extraKmRateInput}
                onChange={(e) => setExtraKmRateInput(e.target.value)}
                placeholder="e.g. 14"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Included KM Limit / Trip
              </label>
              <input
                type="number"
                min="0"
                value={includedKmInput}
                onChange={(e) => setIncludedKmInput(e.target.value)}
                placeholder="e.g. 40"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-teal-800 mb-1">
                Guard Route (₹ / Roster Trip)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={guardRouteAmountInput}
                onChange={(e) => setGuardRouteAmountInput(e.target.value)}
                placeholder="Per roster trip"
                className="w-full px-3 py-2 text-sm border border-teal-300 rounded-md tabular-nums"
              />
            </div>
          </div>

          <label className="mt-2.5 inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={saveBackToSlab}
              onChange={(e) => setSaveBackToSlab(e.target.checked)}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            <span>
              Save these {selectedCabType} {getRateTierLabel(rateTier).toLowerCase()} back to &ldquo;
              {selectedSlab?.slabName}&rdquo; for future bills
            </span>
          </label>
        </div>

        {/* Step 3: Trips or Batch Summary */}
        <div className="pt-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-xs font-semibold text-slate-800">
              03. Select Trips or Enter Usage Summary
            </p>
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setUsageMode('trips')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  usageMode === 'trips'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Reconciled Trips ({siteTrips.length})
              </button>
              <button
                type="button"
                onClick={() => setUsageMode('summary')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  usageMode === 'summary'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Batch Summary
              </button>
            </div>
          </div>

          {usageMode === 'trips' ? (
            siteTrips.length > 0 ? (
              <div className="border border-slate-200 rounded-md divide-y divide-slate-100 max-h-40 overflow-y-auto">
                {siteTrips.map((trip) => {
                  const checked = selectedTripIds.includes(trip.id);
                  const km = trip.approvedKm ?? trip.googleMapsKm ?? 0;
                  const limit = parseNumericInput(includedKmInput) ?? 0;
                  const tripExtraKm = limit > 0 ? Math.max(0, km - limit) : 0;
                  const cabType = cabCategoryByNumber.get(trip.cabNumber);
                  return (
                    <label
                      key={trip.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs hover:bg-teal-50/40 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTrip(trip.id)}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                        />
                        <span className="font-mono font-semibold text-slate-900">
                          {trip.tripRef}
                        </span>
                        <span className="text-slate-500 truncate">
                          {trip.cabNumber}
                          {cabType ? ` (${cabType})` : ''} · {trip.pickupDrop}
                        </span>
                      </span>
                      <span className="tabular-nums text-slate-700 shrink-0">
                        {km} km
                        {tripExtraKm > 0 ? ` (+${tripExtraKm.toFixed(1)} extra)` : ''} · Toll{' '}
                        {formatINR(trip.tollCharges ?? 0)}
                        {trip.hasGuardRoute ? ' · Guard Route' : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 flex items-center justify-between gap-3">
                <span>No reconciled trips found for {siteName} in preview data.</span>
                <button
                  type="button"
                  onClick={() => setUsageMode('summary')}
                  className="text-teal-700 font-medium hover:underline whitespace-nowrap"
                >
                  Switch to Batch Summary
                </button>
              </div>
            )
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Trip Count
                </label>
                <input
                  type="number"
                  min="1"
                  value={manualTripCount}
                  onChange={(e) => setManualTripCount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Total KM
                </label>
                <input
                  type="number"
                  min="0"
                  value={manualTotalKm}
                  onChange={(e) => setManualTotalKm(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Billable Extra KM
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={manualExtraKm}
                  onChange={(e) => setManualExtraKm(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Toll Charges (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  value={manualTollCharges}
                  onChange={(e) => setManualTollCharges(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-teal-800 mb-1">
                  Guard Route Trips
                </label>
                <input
                  type="number"
                  min="0"
                  value={manualGuardRouteCount}
                  onChange={(e) => setManualGuardRouteCount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-teal-300 rounded-md tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        {/* Step 4: Period, Tax & Live Calculation */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Billing Period
            </label>
            <input
              type="text"
              value={billingPeriod}
              onChange={(e) => setBillingPeriod(e.target.value)}
              placeholder="Dec 2026"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              GST (%)
            </label>
            <select
              value={gstPercent}
              onChange={(e) => setGstPercent(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md tabular-nums"
            >
              <option value="0">0% (No GST)</option>
              <option value="5">5%</option>
              <option value="12">12%</option>
              <option value="18">18%</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Initial Status
            </label>
            <select
              value={initialStatus}
              onChange={(e) =>
                setInitialStatus(e.target.value as 'Draft' | 'Issued (Locked)')
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="Draft">Draft</option>
              {canIssueDocument && <option value="Issued (Locked)">Issued (Locked)</option>}
            </select>
          </div>
        </div>

        {/* Live Calculation Summary */}
        {calculation && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 pb-2.5 mb-2.5 border-b border-slate-200">
              <span>
                Calculation Preview · {selectedCabType} · {getRateTierLabel(rateTier)} (
                {calculation.tripCount} trips · {calculation.breakdown.totalApprovedKm} km)
              </span>
              <span className="font-medium text-teal-700">
                {getDocumentTypeLabel(rateTier)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
              <div>
                <p className="text-slate-500">Base Charge</p>
                <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                  {formatINR(calculation.breakdown.baseCharge)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">
                  Extra KM ({calculation.breakdown.billableExtraKm} km)
                </p>
                <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                  {formatINR(calculation.breakdown.extraKmCharge)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">
                  Guard Route ({calculation.breakdown.guardRouteCount ?? 0} trips)
                </p>
                <p className="font-semibold text-teal-800 tabular-nums mt-0.5">
                  {formatINR(calculation.breakdown.guardRouteCharge ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Toll Charges</p>
                <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                  {formatINR(calculation.breakdown.tollCharges)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">GST ({calculation.breakdown.gstPercent}%)</p>
                <p className="font-semibold text-slate-900 tabular-nums mt-0.5">
                  {formatINR(calculation.breakdown.gstAmount)}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-slate-500">Grand Total</p>
                <p className="text-base font-semibold text-teal-800 tabular-nums mt-0.5">
                  {formatINR(calculation.breakdown.grandTotal)}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors shadow-xs"
          >
            <Check className="w-4 h-4" />
            <span>Generate {getDocumentTypeLabel(rateTier)}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
