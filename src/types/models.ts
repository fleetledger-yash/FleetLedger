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
  siteId?: string;
  siteName: string;
  siteCode: string;
  address: string;
  city: string;
  contactPerson?: string;
  contactNumber?: string;
  email?: string;
  assignedManagers: string[];
  assignedClientIds?: string[];
  bufferKmConfig: string; // Placeholder string, configurable in Settings
  timezone?: string;
  currency?: string;
  active?: boolean;
  status: RecordStatus;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrganizationSettingsRecord {
  id: string;
  organizationName: string;
  legalName?: string;
  supportEmail?: string;
  supportPhone?: string;
  address?: string;
  gstin?: string;
  currency: string;
  timezone: string;
  googleMapsBufferKm: number | null;
  invoicePrefix: string;
  gstMode: string;
  preventDuplicateRosters: boolean;
  lockIssuedInvoices: boolean;
  updatedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClientRecord {
  id: string;
  clientId?: string;
  clientName: string;
  legalName?: string;
  clientCode: string;
  contactPerson: string;
  phone: string;
  mobileNumber?: string;
  email: string;
  billingEmail?: string;
  billingAddress?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  gstNumber?: string;
  gstinPlaceholder: string;
  paymentTerms?: string;
  siteId?: string;
  siteIds?: string[];
  operatingSites: string[];
  billingCycle: string;
  invoiceGroupingPreference?: string;
  groupBySite?: boolean;
  groupByBillingPeriod?: boolean;
  billingContactName?: string;
  taxGstConfig?: string;
  invoiceNotes?: string;
  active?: boolean;
  status: RecordStatus;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SubVendorOwnershipType =
  | 'SINGLE_CAB_OWNER'
  | 'MULTI_CAB_OWNER'
  | 'Single Cab Owner'
  | 'Multi-Cab Owner';

export type CabOwnershipType =
  | 'COMPANY_OWNED'
  | 'VENDOR_OWNED'
  | 'SUBVENDOR_OWNED';

export type CabOwnerType =
  | CabOwnershipType
  | 'OWNED_BY_VENDOR'
  | 'OWNED_BY_SUBVENDOR'
  | 'Vendor'
  | 'Sub-Vendor'
  | 'Company';

export interface VendorRecord {
  id: string;
  vendorId?: string;
  vendorName: string;
  legalName?: string;
  vendorCode: string;
  contactPerson: string;
  phone: string;
  mobileNumber?: string;
  alternateMobile?: string;
  email: string;
  billingAddress?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  paymentTerms?: string;
  permittedSiteIds?: string[];
  siteIds?: string[];
  linkedSites: string[];
  totalSubVendors: number;
  totalCabs: number;
  active?: boolean;
  status: RecordStatus;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubVendorRecord {
  id: string;
  subVendorId?: string;
  subVendorCode?: string;
  subVendorName: string;
  ownershipType: SubVendorOwnershipType;
  linkedVendorId?: string | null;
  vendorId?: string | null;
  contactPerson?: string;
  contactName: string;
  phone: string;
  mobileNumber?: string;
  alternateMobile?: string;
  email: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  paymentTerms?: string;
  registeredCabs: string[];
  permittedSiteIds?: string[];
  siteIds?: string[];
  permittedSites: string[];
  parentVendorName: string;
  active?: boolean;
  status: RecordStatus;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CabRecord {
  id: string;
  cabId?: string;
  registrationNumber?: string;
  cabNumber: string;
  vehicleMake?: string;
  vehicleModel: string;
  vehicleType?: string;
  vehicleCategory?: string;
  category: string;
  seatingCapacity?: number | null;
  ownershipType?: CabOwnershipType;
  ownerType: CabOwnerType;
  ownerId?: string;
  vendorId?: string | null;
  subVendorId?: string | null;
  vendorAccessAuthorized?: boolean;
  ownerName: string;
  driverName: string;
  driverMobile?: string;
  driverPhone: string;
  insuranceExpiryDate?: string;
  permitExpiryDate?: string;
  fitnessExpiryDate?: string;
  remarks?: string;
  permittedSiteIds?: string[];
  siteIds?: string[];
  permittedSites: string[];
  active?: boolean;
  status: RecordStatus;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RateTierType = 'client' | 'vendor' | 'subVendor';

export type RateCardType = 'CLIENT_BILLING' | 'VENDOR_PAYABLE' | 'SUBVENDOR_PAYABLE';

export type RateCalculationMethod =
  | 'FIXED_TRIP'
  | 'PER_KM'
  | 'SLAB_BASED'
  | 'HOURLY'
  | 'PACKAGE';

export type RateCardStatus = 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'INACTIVE';

export type KmCalculationBasis = 'BILLABLE_KM' | 'BASE_KM';

export type SlabEvaluationMode = 'INCREMENTAL' | 'FINAL_SLAB_REACHED';

export type SlabCalculationType = 'FIXED' | 'PER_KM' | 'PER_HOUR' | 'FIXED_PLUS_PER_KM';

export type FixedTripDirection = 'TO_AND_FRO' | 'ONE_WAY';

export interface FixedTripRouteItem {
  routeId: string;
  fromPlace: string;
  toPlace: string;
  tripDirection: FixedTripDirection;
  routeLabel?: string;
  fixedAmount: number | null;
  notes?: string;
}

export interface RateCardSlabItem {
  slabId: string;
  label?: string;
  minimumValue: number;
  maximumValue: number | null;
  rateAmount: number | null;
  fixedAmount: number | null;
  calculationType: SlabCalculationType;
  additionalRules?: string;
}

export interface RateCardRecord {
  id: string;
  rateCardId?: string;
  rateCardName: string;
  rateCardCode: string;
  siteId: string;
  siteName: string;
  rateType: RateCardType;
  clientId?: string | null;
  vendorId?: string | null;
  subVendorId?: string | null;
  partyName: string;
  vehicleType?: string;
  vehicleCategory?: string;
  calculationMethod: RateCalculationMethod | '';
  fixedTripAmount?: number | null;
  fixedTripRoutes?: FixedTripRouteItem[];
  perKmRate?: number | null;
  kmCalculationBasis?: KmCalculationBasis | '';
  hourlyRate?: number | null;
  minimumBillableHours?: number | null;
  additionalHourRate?: number | null;
  packageAmount?: number | null;
  packageIncludedKm?: number | null;
  packageIncludedHours?: number | null;
  packageExtraKmRate?: number | null;
  packageExtraHourRate?: number | null;
  slabEvaluationMode?: SlabEvaluationMode | '';
  slabs: RateCardSlabItem[];
  guardRouteEnabled: boolean;
  guardRouteAmount?: number | null;
  guardRouteNotes?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  status: RateCardStatus;
  versionNumber: number;
  previousVersionId?: string | null;
  isDemoPlaceholder: boolean;
  approvedByUid?: string | null;
  approvedByName?: string | null;
  approvedAt?: unknown;
  activatedByUid?: string | null;
  activatedByName?: string | null;
  activatedAt?: unknown;
  deactivatedByUid?: string | null;
  deactivatedByName?: string | null;
  deactivatedAt?: unknown;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RateCardVersionRecord {
  id: string;
  versionId?: string;
  rateCardId: string;
  rateCardCode: string;
  rateCardName: string;
  versionNumber: number;
  siteId: string;
  siteName: string;
  rateType: RateCardType;
  partyId: string;
  partyName: string;
  vehicleType?: string;
  vehicleCategory?: string;
  calculationMethod: RateCalculationMethod | '';
  snapshotJson: string;
  statusAtSnapshot: RateCardStatus;
  effectiveFrom: string;
  effectiveTo?: string;
  guardRouteAmount?: number | null;
  actionLabel: string;
  actorUid: string;
  actorName: string;
  createdAt?: unknown;
}

export interface RateTierAmounts {
  fixedAmount: number | null;
  extraKmRate: number | null;
  guardRouteAmount?: number | null;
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
  guardRouteCount?: number;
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
  hasGuardRoute?: boolean;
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
  hasGuardRoute?: boolean;
  billingStatus: 'Pending Review' | 'Ready for Billing' | 'Billed & Locked';
}

export interface InvoiceCalculationBreakdown {
  slabId: string;
  slabName: string;
  cabCategory: string;
  rateCardId?: string;
  rateCardCode?: string;
  rateCardVersion?: number;
  includedKmLimit: number;
  appliedFixedAmount: number;
  appliedExtraKmRate: number;
  appliedGuardRouteAmount?: number;
  guardRouteCount?: number;
  guardRouteCharge?: number;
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
  actorUid?: string;
  actorName: string;
  actorRole: UserRole;
  module: string;
  action: string;
  recordRef: string;
  targetUid?: string;
  siteId?: string;
  site: string;
  beforeValue?: string;
  afterValue?: string;
  summary: string;
  createdAt?: unknown;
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
