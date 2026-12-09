export type UserRole =
  | 'Super Admin'
  | 'Operations Admin'
  | 'Site Manager'
  | 'Accounts / Finance Team'
  | 'Vendor'
  | 'Sub-Vendor';

export type NavPageId =
  | 'dashboard'
  | 'daily-roster-upload'
  | 'master-trip-sheet'
  | 'final-trip-sheet'
  | 'client-management'
  | 'vendor-management'
  | 'sub-vendor-management'
  | 'cab-management'
  | 'site-management'
  | 'site-rate-slabs'
  | 'billing-invoices'
  | 'sub-vendor-bills'
  | 'daily-cab-expenses'
  | 'monthly-settlements'
  | 'reports'
  | 'user-management'
  | 'settings'
  | 'audit-logs';

export type RecordStatus = 'Active' | 'Inactive' | 'Suspended';

export interface SiteRecord {
  id: string;
  siteName: string;
  siteCode: string;
  address: string;
  city: string;
  assignedManagers: string[];
  bufferKmConfig: string; // Placeholder string, configurable in Settings/Command 3
  status: RecordStatus;
}

export interface ClientRecord {
  id: string;
  clientName: string;
  clientCode: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstinPlaceholder: string;
  operatingSites: string[];
  billingCycle: string;
  status: RecordStatus;
}

export interface VendorRecord {
  id: string;
  vendorName: string;
  vendorCode: string;
  contactPerson: string;
  phone: string;
  email: string;
  linkedSites: string[];
  totalSubVendors: number;
  totalCabs: number;
  status: RecordStatus;
}

export interface SubVendorRecord {
  id: string;
  subVendorName: string;
  ownershipType: 'Single Cab Owner' | 'Multi-Cab Owner';
  contactName: string;
  phone: string;
  email: string;
  registeredCabs: string[];
  permittedSites: string[];
  parentVendorName: string;
  status: RecordStatus;
}

export interface CabRecord {
  id: string;
  cabNumber: string;
  vehicleModel: string;
  category: 'Sedan' | 'SUV' | 'Hatchback' | 'Tempo Traveller';
  ownerType: 'Vendor' | 'Sub-Vendor';
  ownerName: string;
  driverName: string;
  driverPhone: string;
  permittedSites: string[];
  status: RecordStatus;
}

export type RateTierType = 'client' | 'vendor' | 'subVendor';

export interface RateTierAmounts {
  fixedAmount: number | null;
  extraKmRate: number | null;
}

export interface CabTypeRateMatrix {
  cabType: string;
  clientRates: RateTierAmounts;
  vendorRates: RateTierAmounts;
  subVendorRates: RateTierAmounts;
}

export interface RateSlabRecord {
  id: string;
  siteName: string;
  slabName: string;
  cabCategory: string;
  cabTypeRates: CabTypeRateMatrix[];
  minKm: string; // Kept as configurable string/number placeholder
  maxKm: string;
  clientRates: RateTierAmounts;
  vendorRates: RateTierAmounts;
  subVendorRates: RateTierAmounts;
  effectiveDate: string;
  isDemoPlaceholder: boolean;
  status: RecordStatus;
}

export interface RosterUploadRecord {
  id: string;
  fileName: string;
  uploadDate: string;
  rosterDate: string;
  siteName: string;
  uploadType: 'Daily Roster' | 'Final Reconciled Sheet';
  totalRows: number;
  matchedCabs: number;
  processingStatus: 'Queued' | 'Preview Validated' | 'Synced to Master Sheet' | 'Duplicate Blocked';
  uploadedBy: string;
}

export interface MasterTripRecord {
  id: string;
  tripRef: string;
  date: string;
  site: string;
  cabNumber: string;
  driver: string;
  client: string;
  vendor: string;
  subVendor: string;
  pickupLocation: string;
  dropLocation: string;
  startingKm: number | null;
  closingKm: number | null;
  totalKm: number | null;
  status: 'Draft' | 'Verified' | 'Pending KM' | 'On Hold';
}

export interface FinalTripRecord {
  id: string;
  tripRef: string;
  date: string;
  site: string;
  cabNumber: string;
  pickupDrop: string;
  googleMapsKm: number | null;
  approvedKm: number | null;
  extraKm: number | null;
  tollCharges: number | null;
  billingStatus: 'Pending Review' | 'Ready for Billing' | 'Billed & Locked';
}

export interface InvoiceCalculationBreakdown {
  slabId: string;
  slabName: string;
  cabCategory: string;
  includedKmLimit: number;
  appliedFixedAmount: number;
  appliedExtraKmRate: number;
  totalApprovedKm: number;
  billableExtraKm: number;
  baseCharge: number;
  extraKmCharge: number;
  tollCharges: number;
  subtotal: number;
  gstPercent: number;
  gstAmount: number;
  grandTotal: number;
  selectedTripRefs?: string[];
}

export interface ClientInvoiceRecord {
  id: string;
  invoiceNumber: string;
  rateTier?: RateTierType;
  documentTypeLabel?: string;
  clientName: string;
  siteName: string;
  billingPeriod: string;
  tripCount: number;
  amountPlaceholder: number;
  dueDate: string;
  status: 'Draft' | 'Issued (Locked)' | 'Partially Paid' | 'Paid' | 'Overdue';
  breakdown?: InvoiceCalculationBreakdown;
}

export interface SubVendorBillRecord {
  id: string;
  billNumber: string;
  subVendorName: string;
  siteName: string;
  billingPeriod: string;
  cabCount: number;
  tripCount: number;
  grossAmountPlaceholder: number;
  status: 'Draft' | 'Pending Approval' | 'Approved' | 'Settled';
  breakdown?: InvoiceCalculationBreakdown;
}

export interface DailyCabExpenseRecord {
  id: string;
  expenseDate: string;
  cabNumber: string;
  subVendor: string;
  siteName: string;
  expenseCategory: 'Fuel' | 'Maintenance' | 'Driver Advance' | 'Parking' | 'Challan' | 'Other';
  amount: number;
  description: string;
  receiptAttached: boolean;
  approvalStatus: 'Pending' | 'Approved' | 'Rejected';
}

export interface MonthlySettlementRecord {
  id: string;
  month: string;
  site: string;
  cabNumber: string;
  subVendor: string;
  tripCount: number;
  grossBillingPlaceholder: number;
  totalExpensesPlaceholder: number;
  deductionsPlaceholder: number;
  netPayablePlaceholder: number;
  settlementStatus: 'Draft' | 'Verified' | 'Settled & Locked';
}

export interface UserAccountRecord {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  assignedSites: string[];
  linkedAccount: string;
  lastActive: string;
  status: RecordStatus;
}

export interface FirestoreUserProfile {
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  siteIds: string[];
  vendorId?: string | null;
  subVendorId?: string | null;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole;
  module: string;
  action: string;
  recordRef: string;
  site: string;
  summary: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  time: string;
  read: boolean;
  type: 'info' | 'warning' | 'success';
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}
