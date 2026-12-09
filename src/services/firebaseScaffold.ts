import {
  authServiceStatus,
  firebaseConfigStatus,
  firestoreServiceStatus,
  functionsServiceStatus,
  storageServiceStatus,
} from '../firebase';
import { UserRole } from '../types/models';

export interface FirebaseReadinessStatus {
  authConfigured: boolean;
  firestoreConnected: boolean;
  storageBucketReady: boolean;
  cloudFunctionsDeployed: boolean;
  timezone: 'Asia/Kolkata';
  currency: 'INR';
}

export function getFirebaseReadiness(): FirebaseReadinessStatus {
  return {
    authConfigured: authServiceStatus.state === 'configured_initialized',
    firestoreConnected: firestoreServiceStatus.state === 'configured_initialized',
    storageBucketReady: storageServiceStatus.state === 'configured_initialized',
    cloudFunctionsDeployed: functionsServiceStatus.state === 'configured_initialized',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
  };
}

export const FIREBASE_CONFIG_STATE = firebaseConfigStatus;

export interface AuthSessionStub {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  assignedSites: string[];
}

export const FIRESTORE_COLLECTIONS = {
  appSettings: 'appSettings',
  users: 'users',
  sites: 'sites',
  rateSlabs: 'rateSlabs',
  clients: 'clients',
  vendors: 'vendors',
  subVendors: 'subVendors',
  cabs: 'cabs',
  rosterUploads: 'rosterUploads',
  trips: 'trips',
  finalTrips: 'finalTrips',
  routeCache: 'routeCache',
  cabExpenses: 'cabExpenses',
  clientInvoices: 'clientInvoices',
  subVendorBills: 'subVendorBills',
  monthlySettlements: 'monthlySettlements',
  auditLogs: 'auditLogs',
} as const;

export const STORAGE_PATHS = {
  dailyRosters: 'rosters/daily',
  finalSheets: 'rosters/final',
  expenseReceipts: 'expenses/receipts',
  tollReceipts: 'tolls/receipts',
  issuedInvoices: 'invoices/pdf',
} as const;
