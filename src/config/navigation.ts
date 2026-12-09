import { NavPageId, UserRole } from '../types/models';

export interface NavItemConfig {
  id: NavPageId;
  label: string;
  shortDescription: string;
  section: 'Overview' | 'Daily Operations' | 'Masters & Fleet' | 'Billing & Expenses' | 'Insights & Admin';
  iconName:
    | 'LayoutDashboard'
    | 'FileSpreadsheet'
    | 'ClipboardList'
    | 'FileCheck2'
    | 'Building2'
    | 'Truck'
    | 'UsersRound'
    | 'Car'
    | 'MapPin'
    | 'BadgeIndianRupee'
    | 'ReceiptText'
    | 'Wallet'
    | 'Fuel'
    | 'Landmark'
    | 'BarChart3'
    | 'UserCog'
    | 'Settings'
    | 'History';
  allowedRoles: UserRole[];
}

const ALL_ADMIN_OPS: UserRole[] = ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team'];

export const NAVIGATION_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    shortDescription: 'Operational overview, site summaries, and pending queues',
    section: 'Overview',
    iconName: 'LayoutDashboard',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'daily-roster-upload',
    label: 'Daily Roster Upload',
    shortDescription: 'Import daily Excel/CSV rosters and inspect upload history',
    section: 'Daily Operations',
    iconName: 'FileSpreadsheet',
    allowedRoles: ALL_ADMIN_OPS,
  },
  {
    id: 'master-trip-sheet',
    label: 'Master Trip Sheet',
    shortDescription: 'Auto-generated daily trip sheet with cab, driver, and KM logs',
    section: 'Daily Operations',
    iconName: 'ClipboardList',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'final-trip-sheet',
    label: 'Final Trip Sheet',
    shortDescription: 'Route KM, configurable extra KM buffer, manual tolls, and billing status',
    section: 'Daily Operations',
    iconName: 'FileCheck2',
    allowedRoles: ALL_ADMIN_OPS,
  },
  {
    id: 'client-management',
    label: 'Client Management',
    shortDescription: 'Corporate clients, billing contacts, and assigned operating sites',
    section: 'Masters & Fleet',
    iconName: 'Building2',
    allowedRoles: ALL_ADMIN_OPS,
  },
  {
    id: 'vendor-management',
    label: 'Vendor Management',
    shortDescription: 'Master fleet vendors, payout profiles, and linked sites',
    section: 'Masters & Fleet',
    iconName: 'Truck',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor'],
  },
  {
    id: 'sub-vendor-management',
    label: 'Sub-Vendor Management',
    shortDescription: 'Single & multi-cab owners, registered cabs, and permitted site checkboxes',
    section: 'Masters & Fleet',
    iconName: 'UsersRound',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'cab-management',
    label: 'Cab Management',
    shortDescription: 'Vehicle registry, ownership mapping, and site authorizations',
    section: 'Masters & Fleet',
    iconName: 'Car',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'site-management',
    label: 'Site Management',
    shortDescription: 'Operating sites, site codes, managers, and local configuration',
    section: 'Masters & Fleet',
    iconName: 'MapPin',
    allowedRoles: ALL_ADMIN_OPS,
  },
  {
    id: 'site-rate-slabs',
    label: 'Rate Slab',
    shortDescription: 'Configurable per-site rate slabs for clients, vendors, and sub-vendors',
    section: 'Masters & Fleet',
    iconName: 'BadgeIndianRupee',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team'],
  },
  {
    id: 'billing-invoices',
    label: 'Billing & Invoices',
    shortDescription: 'Client billing batches, invoice tracking, and locked invoice register',
    section: 'Billing & Expenses',
    iconName: 'ReceiptText',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team'],
  },
  {
    id: 'sub-vendor-bills',
    label: 'Sub-Vendor Bills',
    shortDescription: 'Cab-level earnings statements and vendor/sub-vendor bill tracking',
    section: 'Billing & Expenses',
    iconName: 'Wallet',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'daily-cab-expenses',
    label: 'Daily Cab Expenses',
    shortDescription: 'Per-cab daily expense logging and approval queue',
    section: 'Billing & Expenses',
    iconName: 'Fuel',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'monthly-settlements',
    label: 'Monthly Settlements',
    shortDescription: 'Cab-by-cab monthly gross billing, approved expenses, and net payable',
    section: 'Billing & Expenses',
    iconName: 'Landmark',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'reports',
    label: 'Reports',
    shortDescription: 'Site-wise, cab-wise, client, vendor, KM, toll, and outstanding reports',
    section: 'Insights & Admin',
    iconName: 'BarChart3',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Site Manager', 'Accounts / Finance Team', 'Vendor', 'Sub-Vendor'],
  },
  {
    id: 'user-management',
    label: 'User Management',
    shortDescription: 'User accounts, 6-role RBAC assignments, and site-level scoping',
    section: 'Insights & Admin',
    iconName: 'UserCog',
    allowedRoles: ['Super Admin'],
  },
  {
    id: 'settings',
    label: 'Settings',
    shortDescription: 'Currency (INR), Asia/Kolkata timezone, KM buffer, and invoice templates',
    section: 'Insights & Admin',
    iconName: 'Settings',
    allowedRoles: ['Super Admin', 'Accounts / Finance Team'],
  },
  {
    id: 'audit-logs',
    label: 'Audit Logs',
    shortDescription: 'Immutable activity history across rosters, trips, expenses, and invoices',
    section: 'Insights & Admin',
    iconName: 'History',
    allowedRoles: ['Super Admin', 'Operations Admin', 'Accounts / Finance Team'],
  },
];
