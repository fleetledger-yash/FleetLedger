# FleetLedger RBAC & Site-Level Security Specification

## 1. Data Invariants
1. **Default Deny**: Every Firestore path and backend RBAC route denies access unless an explicit rule/policy authorizes the authenticated principal.
2. **Active Verified Profile Required**: Every non-admin and admin request requires `request.auth != null`, `request.auth.token.email_verified == true`, an existing `users/{request.auth.uid}` document with `active == true`, and one of the 6 canonical roles (`Super Admin`, `Operations Admin`, `Site Manager`, `Accounts / Finance Team`, `Vendor`, `Sub-Vendor`).
3. **No Email-Based Auto-Promotion**: Email strings alone NEVER grant `Super Admin` or any elevated privileges. Only the existing `users/{uid}` profile created during setup holds `Super Admin` privileges.
4. **Site Boundary Enforcement**:
   - `Super Admin` has global site access.
   - `Operations Admin`, `Site Manager`, `Accounts / Finance Team`, `Vendor`, and `Sub-Vendor` may only read/write documents matching their `siteIds`.
   - Changing a frontend URL hash, request query parameter, or Firestore document ID cannot bypass rule-side `siteId` / `siteIds` verification.
5. **Vendor & Sub-Vendor Ownership Isolation**:
   - `Vendor` users can only read their own `vendorId` records (`vendors`, `sub_vendors`, `cabs`, `master_trips`, `vendor_bills`, `monthly_settlements`) at permitted `siteIds`.
   - `Sub-Vendor` users can only read their own `subVendorId` records (`sub_vendors`, `cabs`, `master_trips`, `vendor_bills`, `daily_cab_expenses`, `monthly_settlements`) at permitted `siteIds`.
   - `Sub-Vendor` expense submissions (`daily_cab_expenses`) MUST reference a `cabId` whose `cabs/{cabId}` document has `subVendorId == user.subVendorId` and `siteId in cab.siteIds`, and initial `status == 'Pending'`.
6. **Privilege Escalation Prevention & Super Admin Protection**:
   - Self-creation of `users/{uid}` is forbidden.
   - Users cannot modify their own `role`, `siteIds`, `vendorId`, `subVendorId`, or `active` status.
   - `Operations Admin` cannot create/update/delete `users` documents or assign roles.
   - `Super Admin` cannot demote or deactivate themselves.
7. **Immutable Audit Trail & Terminal Document Locking**:
   - `audit_logs` permits `create` only with `actorUid == request.auth.uid` and `createdAt == request.time`; `update` and `delete` are strictly `false` for all users (including Super Admin).
   - Once a `client_invoices` or `vendor_bills` record reaches `'Issued (Locked)'`, non-Super-Admin roles cannot mutate or delete it.

## 2. Adversarial "Dirty Dozen" Test Scenarios & Payloads
1. **Unauthenticated Read/Write**: Unauthenticated client reads `users/super-1` or `client_invoices/inv-1` -> **PERMISSION_DENIED**.
2. **Deactivated User Bypass**: Authenticated user with `users/{uid}.active == false` tries to read/write `master_trips` or `cabs` -> **PERMISSION_DENIED**.
3. **Self-Promotion to Super Admin**: `Site Manager` updates `users/{ownUid}` `{ role: 'Super Admin' }` -> **PERMISSION_DENIED**.
4. **Public Super Admin Registration**: New user without an existing `users/{uid}` creates `users/{ownUid}` `{ role: 'Super Admin', active: true }` -> **PERMISSION_DENIED**.
5. **Operations Admin Escalation**: `Operations Admin` attempts to update `users/{targetUid}` or `users/{superAdminUid}` -> **PERMISSION_DENIED**.
6. **Site Manager Cross-Site Read/Approval**: `Site Manager` assigned only `['site-1']` attempts to read or approve `master_trips` / `daily_cab_expenses` with `siteId: 'site-2'` -> **PERMISSION_DENIED**.
7. **Accounts / Finance Unassigned Site Invoice**: `Accounts / Finance Team` assigned `['site-1']` attempts to read or create `client_invoices` with `siteId: 'site-3'` -> **PERMISSION_DENIED**.
8. **Vendor A Reading Vendor B Records**: `Vendor` (`vendorId: 'ven-1'`) attempts to read `vendor_bills` or `cabs` with `vendorId: 'ven-2'` -> **PERMISSION_DENIED**.
9. **Sub-Vendor A Reading Sub-Vendor B Cabs/Expenses**: `Sub-Vendor` (`subVendorId: 'sub-1'`) reads `cabs/cab-b` or `daily_cab_expenses/exp-b` (`subVendorId: 'sub-2'`) -> **PERMISSION_DENIED**.
10. **Sub-Vendor Cross-Cab Expense Injection**: `Sub-Vendor` (`subVendorId: 'sub-1'`) submits `daily_cab_expenses` with `subVendorId: 'sub-1'` referencing `cabId: 'cab-b'` (owned by `'sub-2'`) OR tries to self-approve (`status: 'Approved'`) -> **PERMISSION_DENIED**.
11. **Shadow Field / Ghost Key Injection**: Authorized `Accounts / Finance Team` submits `client_invoices` containing extra unexpected field `{ approvedOverride: true }` -> **PERMISSION_DENIED**.
12. **Audit Log Tampering / Terminal Invoice Mutation**: Even `Super Admin` updates/deletes `audit_logs/{id}` -> **PERMISSION_DENIED**; `Accounts / Finance Team` mutates `'Issued (Locked)'` invoice -> **PERMISSION_DENIED**.
