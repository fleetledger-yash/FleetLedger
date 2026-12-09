import { useMemo, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { useBillingData } from '../context/BillingDataContext';
import { DEMO_SITES } from '../data/demoData';
import {
  CabTypeRateMatrix,
  RateSlabRecord,
  RecordStatus,
  ToastMessage,
} from '../types/models';
import { formatDateIST, formatINR } from '../utils/formatters';
import {
  STANDARD_CAB_TYPES,
  createDefaultCabTypeRatesList,
  createEmptyCabTypeMatrix,
  formatRateTierSummary,
  getConfiguredCabTypeEntries,
  hasAnyCabTypeRates,
  hasConfiguredRates,
  parseNumericInput,
} from '../utils/rateCalculations';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface SiteRateSlabsPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

interface CabTypeDraft {
  cabType: string;
  clientFixedAmount: string;
  clientExtraKmRate: string;
  vendorFixedAmount: string;
  vendorExtraKmRate: string;
  subVendorFixedAmount: string;
  subVendorExtraKmRate: string;
}

interface SlabFormState {
  siteName: string;
  slabName: string;
  minKm: string;
  maxKm: string;
  effectiveDate: string;
  status: RecordStatus;
  cabTypeDrafts: CabTypeDraft[];
}

function toDraft(entry: CabTypeRateMatrix): CabTypeDraft {
  return {
    cabType: entry.cabType,
    clientFixedAmount:
      entry.clientRates.fixedAmount !== null ? String(entry.clientRates.fixedAmount) : '',
    clientExtraKmRate:
      entry.clientRates.extraKmRate !== null ? String(entry.clientRates.extraKmRate) : '',
    vendorFixedAmount:
      entry.vendorRates.fixedAmount !== null ? String(entry.vendorRates.fixedAmount) : '',
    vendorExtraKmRate:
      entry.vendorRates.extraKmRate !== null ? String(entry.vendorRates.extraKmRate) : '',
    subVendorFixedAmount:
      entry.subVendorRates.fixedAmount !== null
        ? String(entry.subVendorRates.fixedAmount)
        : '',
    subVendorExtraKmRate:
      entry.subVendorRates.extraKmRate !== null
        ? String(entry.subVendorRates.extraKmRate)
        : '',
  };
}

function toMatrix(draft: CabTypeDraft): CabTypeRateMatrix {
  return {
    cabType: draft.cabType,
    clientRates: {
      fixedAmount: parseNumericInput(draft.clientFixedAmount),
      extraKmRate: parseNumericInput(draft.clientExtraKmRate),
    },
    vendorRates: {
      fixedAmount: parseNumericInput(draft.vendorFixedAmount),
      extraKmRate: parseNumericInput(draft.vendorExtraKmRate),
    },
    subVendorRates: {
      fixedAmount: parseNumericInput(draft.subVendorFixedAmount),
      extraKmRate: parseNumericInput(draft.subVendorExtraKmRate),
    },
  };
}

function emptyFormState(): SlabFormState {
  return {
    siteName: DEMO_SITES[0].siteName,
    slabName: '',
    minKm: '0',
    maxKm: '',
    effectiveDate: '2026-12-01',
    status: 'Active',
    cabTypeDrafts: createDefaultCabTypeRatesList().map(toDraft),
  };
}

export function SiteRateSlabsPage({ onToast }: SiteRateSlabsPageProps) {
  const { rateSlabs: slabs, setRateSlabs: setSlabs } = useBillingData();
  const [siteFilter, setSiteFilter] = useState('All');
  const [cabTypeFilter, setCabTypeFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RateSlabRecord | null>(null);
  const [viewing, setViewing] = useState<RateSlabRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RateSlabRecord | null>(null);

  const [form, setForm] = useState<SlabFormState>(emptyFormState);
  const [activeCabType, setActiveCabType] = useState<string>('Sedan');
  const [customCabTypeInput, setCustomCabTypeInput] = useState('');
  const [customCabTypeHint, setCustomCabTypeHint] = useState<string | null>(null);
  const customCabInputRef = useRef<HTMLInputElement | null>(null);

  const availableFilterCabTypes = useMemo(() => {
    const set = new Set<string>(STANDARD_CAB_TYPES);
    for (const slab of slabs) {
      for (const entry of slab.cabTypeRates ?? []) {
        if (hasAnyCabTypeRates(entry)) {
          set.add(entry.cabType);
        }
      }
    }
    return Array.from(set);
  }, [slabs]);

  const openAdd = () => {
    setEditing(null);
    setForm(emptyFormState());
    setActiveCabType('Sedan');
    setCustomCabTypeInput('');
    setModalOpen(true);
  };

  const openEdit = (slab: RateSlabRecord) => {
    setEditing(slab);
    const existingEntries =
      slab.cabTypeRates && slab.cabTypeRates.length > 0
        ? slab.cabTypeRates
        : createDefaultCabTypeRatesList();

    // Ensure all standard cab types are available as tabs alongside any custom ones
    const mergedMap = new Map<string, CabTypeRateMatrix>();
    for (const std of STANDARD_CAB_TYPES) {
      mergedMap.set(std, createEmptyCabTypeMatrix(std));
    }
    for (const entry of existingEntries) {
      mergedMap.set(entry.cabType, entry);
    }

    const drafts = Array.from(mergedMap.values()).map(toDraft);
    const firstConfigured = existingEntries.find(hasAnyCabTypeRates)?.cabType;

    setForm({
      siteName: slab.siteName,
      slabName: slab.slabName,
      minKm: slab.minKm === '—' ? '' : slab.minKm,
      maxKm: slab.maxKm === '—' ? '' : slab.maxKm,
      effectiveDate: slab.effectiveDate,
      status: slab.status,
      cabTypeDrafts: drafts,
    });
    setActiveCabType(firstConfigured || slab.cabCategory || drafts[0].cabType);
    setCustomCabTypeInput('');
    setModalOpen(true);
  };

  const activeDraft =
    form.cabTypeDrafts.find((d) => d.cabType === activeCabType) ??
    form.cabTypeDrafts[0];

  const updateActiveDraft = (patch: Partial<CabTypeDraft>) => {
    setForm((prev) => ({
      ...prev,
      cabTypeDrafts: prev.cabTypeDrafts.map((d) =>
        d.cabType === activeDraft.cabType ? { ...d, ...patch } : d
      ),
    }));
  };

  const handleAddCustomCabType = () => {
    const trimmed = customCabTypeInput.trim();
    if (!trimmed) {
      setCustomCabTypeHint('Enter a cab type name (e.g. Innova, EV, Mini), then click + Add Type.');
      customCabInputRef.current?.focus();
      onToast({
        type: 'info',
        title: 'Enter a cab type name',
        message: 'Type a cab name in the box next to + Add Type first.',
      });
      return;
    }
    setCustomCabTypeHint(null);
    const duplicate = form.cabTypeDrafts.find(
      (d) => d.cabType.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setActiveCabType(duplicate.cabType);
      setCustomCabTypeInput('');
      onToast({
        type: 'info',
        title: `Selected "${duplicate.cabType}"`,
        message: 'That cab type is already in this slab.',
      });
      return;
    }
    const newDraft = toDraft(createEmptyCabTypeMatrix(trimmed));
    setForm((prev) => ({
      ...prev,
      cabTypeDrafts: [...prev.cabTypeDrafts, newDraft],
    }));
    setActiveCabType(trimmed);
    setCustomCabTypeInput('');
    onToast({
      type: 'success',
      title: `Cab type "${trimmed}" added`,
      message: `Enter Client, Vendor, and Sub-Vendor rates for ${trimmed} below.`,
    });
  };

  const handleRemoveCustomCabType = (cabTypeToRemove: string) => {
    const updated = form.cabTypeDrafts.filter((d) => d.cabType !== cabTypeToRemove);
    setForm((prev) => ({ ...prev, cabTypeDrafts: updated }));
    if (activeCabType === cabTypeToRemove) {
      setActiveCabType(updated[0]?.cabType ?? 'Sedan');
    }
  };

  const handleSave = () => {
    if (!form.slabName.trim()) {
      onToast({ type: 'error', title: 'Slab name is required' });
      return;
    }

    const minNum = parseNumericInput(form.minKm);
    const maxNum = parseNumericInput(form.maxKm);
    if (minNum !== null && maxNum !== null && maxNum < minNum) {
      onToast({
        type: 'error',
        title: 'Invalid KM range',
        message: 'Maximum KM cannot be lower than Minimum KM.',
      });
      return;
    }

    const cabTypeRates = form.cabTypeDrafts.map(toMatrix);
    const firstConfigured = cabTypeRates.find(hasAnyCabTypeRates) ?? cabTypeRates[0];

    const nextPayload: Omit<RateSlabRecord, 'id'> = {
      siteName: form.siteName,
      slabName: form.slabName.trim(),
      cabCategory: firstConfigured?.cabType ?? 'Sedan',
      cabTypeRates,
      minKm: form.minKm.trim() || '0',
      maxKm: form.maxKm.trim() || '—',
      clientRates: firstConfigured?.clientRates ?? { fixedAmount: null, extraKmRate: null },
      vendorRates: firstConfigured?.vendorRates ?? { fixedAmount: null, extraKmRate: null },
      subVendorRates: firstConfigured?.subVendorRates ?? {
        fixedAmount: null,
        extraKmRate: null,
      },
      effectiveDate: form.effectiveDate,
      isDemoPlaceholder: false,
      status: form.status,
    };

    if (editing) {
      setSlabs((prev) =>
        prev.map((s) => (s.id === editing.id ? { ...s, ...nextPayload } : s))
      );
      onToast({
        type: 'success',
        title: 'Rate slab updated',
        message: 'Per-cab-type Client, Vendor, and Sub-Vendor rates saved.',
      });
    } else {
      const created: RateSlabRecord = {
        id: `slab-${Date.now()}`,
        ...nextPayload,
      };
      setSlabs((prev) => [created, ...prev]);
      onToast({
        type: 'success',
        title: 'Rate slab saved',
        message: 'You can now choose cab type & rate tier in Billing & Invoices.',
      });
    }
    setModalOpen(false);
  };

  const filtered = slabs.filter((s) => {
    if (siteFilter !== 'All' && s.siteName !== siteFilter) return false;
    if (cabTypeFilter !== 'All') {
      const entries = getConfiguredCabTypeEntries(s);
      const matchesCabType =
        entries.some((e) => e.cabType === cabTypeFilter) ||
        (s.cabTypeRates ?? []).some(
          (e) => e.cabType === cabTypeFilter && hasAnyCabTypeRates(e)
        );
      if (!matchesCabType) return false;
    }
    return true;
  });

  const parsedClientFixed = parseNumericInput(activeDraft?.clientFixedAmount);
  const parsedVendorFixed = parseNumericInput(activeDraft?.vendorFixedAmount);
  const parsedSubVendorFixed = parseNumericInput(activeDraft?.subVendorFixedAmount);

  const columns: ColumnDef<RateSlabRecord>[] = [
    {
      key: 'siteName',
      header: 'Site & Slab',
      sortable: true,
      sortValue: (r) => r.siteName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.slabName}</p>
          <p className="text-xs text-slate-500">
            {r.siteName} · {r.minKm}–{r.maxKm} km
          </p>
        </div>
      ),
    },
    {
      key: 'cabCategory',
      header: 'Cab Type',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-1">
            {entries.map((e) => (
              <p key={e.cabType} className="text-xs font-medium text-slate-800 leading-5 whitespace-nowrap">
                {e.cabType}
              </p>
            ))}
          </div>
        );
      },
    },
    {
      key: 'clientRates',
      header: '01. Client Rates',
      align: 'right',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-1">
            {entries.map((e) => (
              <p
                key={e.cabType}
                className={`tabular-nums text-xs leading-5 whitespace-nowrap ${
                  hasConfiguredRates(e.clientRates)
                    ? 'font-semibold text-teal-700'
                    : 'text-slate-400'
                }`}
              >
                {formatRateTierSummary(e.clientRates)}
              </p>
            ))}
          </div>
        );
      },
    },
    {
      key: 'vendorRates',
      header: '02. Vendor Rates',
      align: 'right',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-1">
            {entries.map((e) => (
              <p
                key={e.cabType}
                className={`tabular-nums text-xs leading-5 whitespace-nowrap ${
                  hasConfiguredRates(e.vendorRates)
                    ? 'font-semibold text-slate-800'
                    : 'text-slate-400'
                }`}
              >
                {formatRateTierSummary(e.vendorRates)}
              </p>
            ))}
          </div>
        );
      },
    },
    {
      key: 'subVendorRates',
      header: '03. Sub-Vendor Rates',
      align: 'right',
      render: (r) => {
        const entries = getConfiguredCabTypeEntries(r);
        return (
          <div className="space-y-1">
            {entries.map((e) => (
              <p
                key={e.cabType}
                className={`tabular-nums text-xs leading-5 whitespace-nowrap ${
                  hasConfiguredRates(e.subVendorRates)
                    ? 'font-semibold text-slate-800'
                    : 'text-slate-400'
                }`}
              >
                {formatRateTierSummary(e.subVendorRates)}
              </p>
            ))}
          </div>
        );
      },
    },
    {
      key: 'effectiveDate',
      header: 'Effective Date',
      sortable: true,
      sortValue: (r) => r.effectiveDate,
      render: (r) => <span className="tabular-nums text-xs">{formatDateIST(r.effectiveDate)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusText status={r.status} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Rate Slab"
        description="Configure Client, Vendor, and Sub-Vendor rates per cab type (Sedan, SUV, Hatchback, Tempo Traveller, or custom) on each operating site slab."
        demoNotice="Rates saved per cab type sync directly into Billing & Invoices and Sub-Vendor Bills."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Rate Slab</span>
          </button>
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search site name, slab name, or cab type..."
        searchFilter={(row, q) =>
          row.siteName.toLowerCase().includes(q) ||
          row.slabName.toLowerCase().includes(q) ||
          (row.cabTypeRates ?? []).some((c) => c.cabType.toLowerCase().includes(q))
        }
        filterControls={
          <>
            <select
              aria-label="Filter slabs by site"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Sites</option>
              {DEMO_SITES.map((s) => (
                <option key={s.id} value={s.siteName}>
                  {s.siteName}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter slabs by cab type"
              value={cabTypeFilter}
              onChange={(e) => setCabTypeFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="All">All Cab Types</option>
              {availableFilterCabTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </>
        }
        onView={(r) => setViewing(r)}
        onEdit={openEdit}
        onDelete={(r) => setDeleteTarget(r)}
      />

      {/* View Modal with Complete Cab-Type × Rate-Tier Matrix */}
      <Modal
        open={Boolean(viewing)}
        title={viewing?.slabName ?? ''}
        subtitle={viewing ? `${viewing.siteName} · ${viewing.minKm}–${viewing.maxKm} km` : undefined}
        onClose={() => setViewing(null)}
        maxWidthClass="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-5">
            <dl className="grid grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500">KM Package Range</dt>
                <dd className="font-medium tabular-nums mt-0.5">
                  {viewing.minKm} – {viewing.maxKm} km
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Effective Date</dt>
                <dd className="tabular-nums mt-0.5">{formatDateIST(viewing.effectiveDate)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={viewing.status} />
                </dd>
              </div>
            </dl>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-2.5">Cab Type</th>
                    <th className="px-4 py-2.5 text-right">01. Client Rates</th>
                    <th className="px-4 py-2.5 text-right">02. Vendor Rates</th>
                    <th className="px-4 py-2.5 text-right">03. Sub-Vendor Rates</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(viewing.cabTypeRates ?? []).map((entry) => (
                    <tr key={entry.cabType} className="hover:bg-teal-50/30 transition-colors">
                      <td className="px-4 py-3 font-semibold text-slate-900">{entry.cabType}</td>
                      <td
                        className={`px-4 py-3 text-right tabular-nums ${
                          hasConfiguredRates(entry.clientRates)
                            ? 'font-semibold text-teal-800'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatRateTierSummary(entry.clientRates)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right tabular-nums ${
                          hasConfiguredRates(entry.vendorRates)
                            ? 'font-semibold text-slate-900'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatRateTierSummary(entry.vendorRates)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right tabular-nums ${
                          hasConfiguredRates(entry.subVendorRates)
                            ? 'font-semibold text-slate-900'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatRateTierSummary(entry.subVendorRates)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = viewing;
                  setViewing(null);
                  if (target) openEdit(target);
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
              >
                Edit Slab Rates
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Modal with Cab Type Tabs + Client -> Vendor -> Sub-Vendor Rates */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Rate Slab — ${editing.slabName}` : 'Configure Site Rate Slab'}
        subtitle="Select each Cab Type (Sedan, SUV, etc.) and enter Client, Vendor, and Sub-Vendor rates"
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-5">
          {/* Base Slab Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Operating Site
              </label>
              <select
                value={form.siteName}
                onChange={(e) => setForm({ ...form, siteName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                {DEMO_SITES.map((s) => (
                  <option key={s.id} value={s.siteName}>
                    {s.siteName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Slab Name *
              </label>
              <input
                type="text"
                value={form.slabName}
                onChange={(e) => setForm({ ...form, slabName: e.target.value })}
                placeholder="e.g. Base Package 40 KM"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Min KM
              </label>
              <input
                type="number"
                min="0"
                value={form.minKm}
                onChange={(e) => setForm({ ...form, minKm: e.target.value })}
                placeholder="0"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Max / Included KM
              </label>
              <input
                type="number"
                min="0"
                value={form.maxKm}
                onChange={(e) => setForm({ ...form, maxKm: e.target.value })}
                placeholder="e.g. 40"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Effective Date
              </label>
              <input
                type="date"
                value={form.effectiveDate}
                onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as RecordStatus })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Cab Type Selector */}
          <div className="pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <p className="text-xs font-semibold text-slate-800">
                Select Cab Type to Configure Rates
              </p>
              <div className="flex items-center gap-1.5">
                <input
                  ref={customCabInputRef}
                  type="text"
                  value={customCabTypeInput}
                  onChange={(e) => {
                    setCustomCabTypeInput(e.target.value);
                    if (customCabTypeHint) setCustomCabTypeHint(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomCabType();
                    }
                  }}
                  placeholder="e.g. Innova, Mini, EV"
                  aria-label="Custom cab type name"
                  className={`px-2.5 py-1.5 text-xs border rounded-md w-40 transition-colors ${
                    customCabTypeHint
                      ? 'border-amber-500 ring-2 ring-amber-500/20'
                      : 'border-slate-300'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleAddCustomCabType}
                  className="px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors whitespace-nowrap"
                >
                  + Add Type
                </button>
              </div>
            </div>
            {customCabTypeHint && (
              <p className="text-xs text-amber-700 mb-2">{customCabTypeHint}</p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
              {form.cabTypeDrafts.map((draft) => {
                const isSelected = draft.cabType === activeDraft?.cabType;
                const configured = hasAnyCabTypeRates(toMatrix(draft));
                const isStandard = (STANDARD_CAB_TYPES as readonly string[]).includes(
                  draft.cabType
                );
                return (
                  <div
                    key={draft.cabType}
                    className={`inline-flex items-center rounded-md transition-colors ${
                      isSelected
                        ? 'bg-white text-teal-800 shadow-xs ring-1 ring-teal-600/20'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveCabType(draft.cabType)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                    >
                      <span>{draft.cabType}</span>
                      {configured && <Check className="w-3.5 h-3.5 text-teal-600" />}
                    </button>
                    {!isStandard && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomCabType(draft.cabType)}
                        title={`Remove ${draft.cabType}`}
                        aria-label={`Remove ${draft.cabType}`}
                        className="pr-2 py-1.5 text-slate-400 hover:text-red-600 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sequential Rate Inputs for Selected Cab Type */}
          {activeDraft && (
            <div className="space-y-4">
              {/* 01. Client Rates */}
              <div className="pt-2">
                <div className="flex items-baseline justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-teal-800">
                    01. Client Rates — {activeDraft.cabType}
                  </h3>
                  <span className="text-xs text-slate-500">Billed to Corporate Client</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Fixed Amount (INR ₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={activeDraft.clientFixedAmount}
                      onChange={(e) =>
                        updateActiveDraft({ clientFixedAmount: e.target.value })
                      }
                      placeholder={`Enter ${activeDraft.cabType} client fixed rate`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Extra KM Rate (INR ₹ / km)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={activeDraft.clientExtraKmRate}
                      onChange={(e) =>
                        updateActiveDraft({ clientExtraKmRate: e.target.value })
                      }
                      placeholder={`Enter ${activeDraft.cabType} client extra KM rate`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* 02. Vendor Rates */}
              <div className="pt-3 border-t border-slate-200">
                <div className="flex items-baseline justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    02. Vendor Rates — {activeDraft.cabType}
                  </h3>
                  <span className="text-xs text-slate-500">Master Vendor Tariff</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Fixed Amount (INR ₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={activeDraft.vendorFixedAmount}
                      onChange={(e) =>
                        updateActiveDraft({ vendorFixedAmount: e.target.value })
                      }
                      placeholder={`Enter ${activeDraft.cabType} vendor fixed rate`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Extra KM Rate (INR ₹ / km)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={activeDraft.vendorExtraKmRate}
                      onChange={(e) =>
                        updateActiveDraft({ vendorExtraKmRate: e.target.value })
                      }
                      placeholder={`Enter ${activeDraft.cabType} vendor extra KM rate`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* 03. Sub-Vendor Rates */}
              <div className="pt-3 border-t border-slate-200">
                <div className="flex items-baseline justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    03. Sub-Vendor Rates — {activeDraft.cabType}
                  </h3>
                  <span className="text-xs text-slate-500">Sub-Vendor / Cab Owner Payout</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Fixed Amount (INR ₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={activeDraft.subVendorFixedAmount}
                      onChange={(e) =>
                        updateActiveDraft({ subVendorFixedAmount: e.target.value })
                      }
                      placeholder={`Enter ${activeDraft.cabType} sub-vendor fixed rate`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Extra KM Rate (INR ₹ / km)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={activeDraft.subVendorExtraKmRate}
                      onChange={(e) =>
                        updateActiveDraft({ subVendorExtraKmRate: e.target.value })
                      }
                      placeholder={`Enter ${activeDraft.cabType} sub-vendor extra KM rate`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                  </div>
                </div>

                {(parsedClientFixed !== null ||
                  parsedVendorFixed !== null ||
                  parsedSubVendorFixed !== null) && (
                  <p className="mt-2.5 text-xs text-slate-500 tabular-nums">
                    {activeDraft.cabType} base spread:{' '}
                    {parsedClientFixed !== null && parsedVendorFixed !== null
                      ? `Client – Vendor ${formatINR(parsedClientFixed - parsedVendorFixed)}`
                      : 'Enter Client & Vendor rates to compare'}
                    {' · '}
                    {parsedVendorFixed !== null && parsedSubVendorFixed !== null
                      ? `Vendor – Sub-Vendor ${formatINR(parsedVendorFixed - parsedSubVendorFixed)}`
                      : 'Enter Vendor & Sub-Vendor rates to compare'}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Quick Overview of All Cab Types Configured in This Slab */}
          <div className="pt-3 border-t border-slate-200">
            <p className="text-xs font-medium text-slate-600 mb-2">
              All Cab Type Rates in This Slab (click any row to edit)
            </p>
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="px-3 py-2">Cab Type</th>
                    <th className="px-3 py-2 text-right">Client</th>
                    <th className="px-3 py-2 text-right">Vendor</th>
                    <th className="px-3 py-2 text-right">Sub-Vendor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {form.cabTypeDrafts.map((draft) => {
                    const matrix = toMatrix(draft);
                    const activeRow = draft.cabType === activeDraft?.cabType;
                    return (
                      <tr
                        key={draft.cabType}
                        onClick={() => setActiveCabType(draft.cabType)}
                        className={`cursor-pointer transition-colors ${
                          activeRow ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {draft.cabType}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                          {formatRateTierSummary(matrix.clientRates)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                          {formatRateTierSummary(matrix.vendorRates)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                          {formatRateTierSummary(matrix.subVendorRates)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
            >
              Save Slab Rates
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Rate Slab?"
        description={`Remove rate slab "${deleteTarget?.slabName}" for ${deleteTarget?.siteName}?`}
        confirmLabel="Delete Slab"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            setSlabs((prev) => prev.filter((s) => s.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Rate slab removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
