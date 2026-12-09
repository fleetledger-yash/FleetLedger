import { ReactNode, createContext, useContext, useEffect, useState } from 'react';
import {
  DEMO_INVOICES,
  DEMO_RATE_SLABS,
  DEMO_SUB_VENDOR_BILLS,
} from '../data/demoData';
import {
  ClientInvoiceRecord,
  RateSlabRecord,
  SubVendorBillRecord,
} from '../types/models';

const STORAGE_KEYS = {
  rateSlabs: 'fleetledger_rate_slabs_v1',
  invoices: 'fleetledger_invoices_v1',
  subVendorBills: 'fleetledger_subvendor_bills_v1',
};

function readFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

interface BillingDataContextValue {
  rateSlabs: RateSlabRecord[];
  setRateSlabs: React.Dispatch<React.SetStateAction<RateSlabRecord[]>>;
  invoices: ClientInvoiceRecord[];
  setInvoices: React.Dispatch<React.SetStateAction<ClientInvoiceRecord[]>>;
  subVendorBills: SubVendorBillRecord[];
  setSubVendorBills: React.Dispatch<React.SetStateAction<SubVendorBillRecord[]>>;
}

const BillingDataContext = createContext<BillingDataContextValue | null>(null);

function normalizeSlabRecord(slab: RateSlabRecord): RateSlabRecord {
  const clientRates = slab.clientRates ?? { fixedAmount: null, extraKmRate: null };
  const vendorRates = slab.vendorRates ?? { fixedAmount: null, extraKmRate: null };
  const subVendorRates = slab.subVendorRates ?? { fixedAmount: null, extraKmRate: null };
  const defaultTypes = ['Sedan', 'SUV', 'Hatchback', 'Tempo Traveller'];

  let cabTypeRates = Array.isArray(slab.cabTypeRates) ? slab.cabTypeRates : [];
  if (cabTypeRates.length === 0) {
    const typesToSeed = defaultTypes.includes(slab.cabCategory)
      ? defaultTypes
      : [slab.cabCategory, ...defaultTypes];
    cabTypeRates = typesToSeed.map((cabType) =>
      cabType === slab.cabCategory
        ? { cabType, clientRates, vendorRates, subVendorRates }
        : {
            cabType,
            clientRates: { fixedAmount: null, extraKmRate: null },
            vendorRates: { fixedAmount: null, extraKmRate: null },
            subVendorRates: { fixedAmount: null, extraKmRate: null },
          }
    );
  }

  return {
    ...slab,
    cabTypeRates,
    clientRates,
    vendorRates,
    subVendorRates,
  };
}

export function BillingDataProvider({ children }: { children: ReactNode }) {
  const [rateSlabs, setRateSlabs] = useState<RateSlabRecord[]>(() =>
    readFromStorage<RateSlabRecord[]>(STORAGE_KEYS.rateSlabs, DEMO_RATE_SLABS).map(
      normalizeSlabRecord
    )
  );
  const [invoices, setInvoices] = useState<ClientInvoiceRecord[]>(() =>
    readFromStorage<ClientInvoiceRecord[]>(STORAGE_KEYS.invoices, DEMO_INVOICES)
  );
  const [subVendorBills, setSubVendorBills] = useState<SubVendorBillRecord[]>(() =>
    readFromStorage<SubVendorBillRecord[]>(
      STORAGE_KEYS.subVendorBills,
      DEMO_SUB_VENDOR_BILLS
    )
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.rateSlabs, JSON.stringify(rateSlabs));
    } catch {
      // Ignore storage quota errors
    }
  }, [rateSlabs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(invoices));
    } catch {
      // Ignore storage quota errors
    }
  }, [invoices]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.subVendorBills,
        JSON.stringify(subVendorBills)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [subVendorBills]);

  return (
    <BillingDataContext.Provider
      value={{
        rateSlabs,
        setRateSlabs,
        invoices,
        setInvoices,
        subVendorBills,
        setSubVendorBills,
      }}
    >
      {children}
    </BillingDataContext.Provider>
  );
}

export function useBillingData(): BillingDataContextValue {
  const ctx = useContext(BillingDataContext);
  if (!ctx) {
    throw new Error('useBillingData must be used inside BillingDataProvider');
  }
  return ctx;
}
