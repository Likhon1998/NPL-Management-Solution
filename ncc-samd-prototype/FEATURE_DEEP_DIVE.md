# NCC SAMD Prototype - Feature Deep Dive Documentation

**Prototype Version**: 1.0.0  
**Database Schema Version**: 14  
**Storage Backend**: Browser LocalStorage (Simulated)  
**Last Updated**: 2026-12-06

---

## Table of Contents

1. [Global Parameters](#1-global-parameters)
2. [System Administration](#2-system-administration)
3. [Communication Config (SMS/Email/BOT)](#3-communication-config-smsemail-bot)
4. [Scheduler](#4-scheduler)
5. [Audit Log](#5-audit-log)
6. [Compliance](#6-compliance)
7. [Cross-Cutting Features](#7-cross-cutting-features)

---

## 1. Global Parameters

### 1.1 Overview

**Location**: `src/pages/global-parameters/GlobalParametersPage.tsx`  
**Module Key**: `global-parameters`  
**Permission Control**: Users require `administration:view/create/edit/delete` permissions

The Global Parameters module centralizes all system-wide configuration, master data registries, and business-rule thresholds used by every module. It has **9 tabs**:

#### **Main Tabs:**

| Tab | Purpose | Collection | Records |
|-----|---------|-----------|---------|
| **System Parameters** | Numeric/text/boolean/percent config values | `parameters` | 50-100 |
| **Lookup Tables** | Enumeration values (Product, Court, Payment Mode, Zone) | `lookups` | 100+ |
| **Holiday Calendar** | Public/Bank/Optional holidays | `holidays` | 50+ |
| **Law Chamber Registry** | Panel lawyers & empanellment info | `law_chambers` | 5-10 |
| **Newspaper Registry** | Official newspaper listings for legal notices | `newspapers` | 3-5 |
| **Valuation Vendor Registry** | Collateral appraisers (Bangladesh Bank enlisted) | `valuation_vendors` | 5-8 |
| **Security Type Definition** | Collateral property classifications | `security_types` | 10-15 |
| **Insurance Company Registry** | Authorized insurers for collateral cover | `insurance_companies` | 5-8 |
| **Reschedule & Memo Templates** | Rescheduling letter and memo templates | `reschedule_templates` | 5-10 |

### 1.2 System Parameters - How They Work

**Data Structure** (`Parameter` entity):
```typescript
{
  id: string;
  code: string;              // e.g., "CLS_SMA_DPD", "PTP_MAX_RESCHEDULES"
  category: string;          // e.g., "Classification", "Promise to Pay"
  name: string;
  dataType: 'number' | 'text' | 'boolean' | 'percent';
  value: string;             // Stored as string, parsed at runtime
  effectiveFrom: string;     // ISO date (YYYY-MM-DD)
  status: 'Active' | 'Inactive';
  description: string;
  createdAt: string;
  updatedAt: string;
}
```

#### **Protected Parameter Prefixes**

Protected parameters are used by core business logic and cannot be deleted (only set Inactive):

| Prefix | Module | Examples | Purpose |
|--------|--------|----------|---------|
| `CLS_` | Loan Classification | `CLS_SMA_DPD`, `CLS_SS_DPD`, `CLS_DF_DPD`, `CLS_BL_DPD` | DPD thresholds for classification buckets (SMA=30d, Sub-Std=90d, Doubtful=180d, Bad/Loss=360d) |
| `PROV_` | Provisioning | `PROV_STD`, `PROV_SMA`, `PROV_SS`, `PROV_DF`, `PROV_BL` | Percentage provisions by classification (1%, 5%, 20%, 50%, 100%) |
| `SEC_` | Security & Auth | `SEC_MAX_FAILED`, `SEC_MIN_PWD_LEN` | Failed login attempts (5), minimum password length (6) |
| `PTP_` | Promise to Pay | `PTP_MAX_RESCHEDULES`, `PTP_GRACE_DAYS` | Max reschedules (2), grace period (3 days) |
| `VISIT_` | Field Visit | `VISIT_GEOFENCE_M` | Geofence radius (200m) for GPS tracking breach alert |
| `RESTR_` | Restructuring | `RESTR_MAX_DPD`, `RESTR_MIN_DOWNPAY`, `RESTR_MAX_TENURE` | Max DPD (269d), min down payment (10%), max tenure (120 months) |
| `SETTLE_` | Settlement | `SETTLE_MIN_RECOVERY` | Minimum recovery % to close (60%) |
| `WO_` | Write-off | `WO_MIN_DPD` | Minimum DPD for write-off proposal (360 days) |
| `COMM_` | Communication | `COMM_MAX_PER_DAY`, `COMM_QUIET_HOURS` | Daily reminder cap (3), quiet hours (21:00-08:00) |
| `COL_` | Collateral | `COL_INSURANCE_ALERT_DAYS`, `COL_VALUATION_VALIDITY` | Insurance expiry warning (60d), valuation validity (36 months) |
| `LEG_` | Legal | `LEG_HEARING_ALERT_DAYS` | Hearing notice alert window (7 days) |

#### **Parameter Access Pattern (Service Layer)**

**File**: `src/services/derived.ts`

```typescript
// String parameter with fallback
export function getParamValue(code: string, fallback: string): string {
  const p = getAll('parameters').find((x) => x.code === code && x.status === 'Active');
  return p ? p.value : fallback;
}

// Numeric parameter with fallback
export function getParamNumber(code: string, fallback: number): number {
  const n = Number(getParamValue(code, String(fallback)));
  return Number.isFinite(n) ? n : fallback;
}

// Classification thresholds derived from parameters
export function getThresholds(): ClassificationThresholds {
  return {
    sma: getParamNumber('CLS_SMA_DPD', 30),
    subStandard: getParamNumber('CLS_SS_DPD', 90),
    doubtful: getParamNumber('CLS_DF_DPD', 180),
    badLoss: getParamNumber('CLS_BL_DPD', 360),
  };
}

// Provision rates by classification
export function getProvisionRate(classification: Loan['classification']): number {
  const map: Record<Loan['classification'], [string, number]> = {
    Standard: ['PROV_STD', 1],
    SMA: ['PROV_SMA', 5],
    'Sub-Standard': ['PROV_SS', 20],
    Doubtful: ['PROV_DF', 50],
    'Bad/Loss': ['PROV_BL', 100],
  };
  const [code, def] = map[classification];
  return getParamNumber(code, def);
}
```

#### **Usage Examples Across Modules**

- **Auth Module** (`src/services/auth.ts`): `getParamNumber('SEC_MAX_FAILED', 5)` - lock account after 5 failed attempts
- **Recovery Config** (`RecoveryConfigTab.tsx`): DPD buckets sync to `CLS_*` parameters
- **Scheduler** (`jobRunner.ts`): `getParamNumber('PTP_GRACE_DAYS', 3)` - mark PTP broken after grace
- **Communication Config** (`commConfigOps.ts`): `getParamValue('COMM_QUIET_HOURS', '21:00-08:00')` - suppress SMS outside quiet hours
- **Write-off Operations** (`writeOffOps.ts`): `getParamNumber('WO_MIN_DPD', 360)` - minimum 360 DPD to propose write-off

### 1.3 UI Interactions

#### **Creating a Parameter**
1. Navigate to **Administration → Global Parameters → System Parameters**
2. Click **Add parameter**
3. Fill in:
   - **Code**: UPPER_SNAKE_CASE (e.g., `MY_NEW_PARAM`)
   - **Category**: Free-text grouping (e.g., "Recovery")
   - **Name**: Human-readable (e.g., "My New Configuration")
   - **Data Type**: number / text / boolean / percent
   - **Value**: Actual value (validated per type)
   - **Effective From**: Date when change takes effect (ISO format)
   - **Status**: Active / Inactive
4. Click **Create parameter**
5. Audit log recorded: `CREATE` action on `parameters` collection

#### **Editing a Parameter**
- Click **Edit** (pencil icon) on any parameter row
- **Code is immutable** (disabled field) to prevent breaking service-layer references
- Change value, category, description, status, effective date
- Click **Save changes**
- **Atomic write**: Old/new values captured in audit log

#### **Deactivating vs. Deleting**
- **Delete button** is only shown for **non-protected** parameters (those without `CLS_`, `PROV_`, `SEC_`, etc. prefix)
- **Protected parameters**: Set status to "Inactive" to disable them (services will fall back to hardcoded defaults)
- Existing data is preserved; modules detect inactive status and use fallback values

### 1.4 Linked Registries (Automatic Population)

These registries auto-populate dropdowns in other modules:

| Registry | Used In | Auto-Populates |
|----------|---------|-----------------|
| **Law Chambers** | Module 5 (Legal Management) | Panel lawyer selection, hearing preparation |
| **Newspapers** | Module 5 (Legal Management) | Official newspaper for legal notices, public notices |
| **Valuation Vendors** | Module 10 (Collateral) | Collateral valuation vendor selection (tracks BB compliance) |
| **Security Types** | Module 10 (Collateral) | Collateral property type classification |
| **Insurance Companies** | Module 10 (Collateral) | Collateral insurance provider selection |
| **Reschedule Templates** | Module 11 (Restructuring) | Pre-defined letter and memo templates for restructuring |

### 1.5 Holiday Calendar

**Simulated Business Logic**:
- Used by **Scheduler** to skip processing on holidays (not implemented in prototype, but stored)
- **Filter toggle**: "Upcoming" vs. "Past" holidays
- **Type**: Public (national), Bank (bank-specific), Optional (discretionary)
- **Prevents date picker selection** in some modules (e.g., PTP promised date cannot be on a holiday)

### 1.6 Storage & Persistence

- All parameter changes are **persisted immediately** to LocalStorage key: `ncc_lrs_v1_parameters`
- **Schema version** bump (v14 → v15) would trigger auto-migration + re-seed
- **Startup integrity check** (`storage.ts`): Validates JSON structure, detects corruption, auto-repairs

---

## 2. System Administration

### 2.1 Overview

**Location**: `src/pages/administration/AdministrationPage.tsx`  
**Module Key**: `administration`  
**Primary Tab**: Users, Roles, Branches, Regions, Departments, Recovery Config, User Activity, Data Tools

The System Administration module provides **complete user lifecycle management**, **granular RBAC matrix**, **organizational hierarchy**, and **data integrity controls**.

### 2.2 Users Tab

**Collection**: `users`  
**Permissions Required**: `administration:view/create/edit/delete`  
**Features**: CRUD, role assignment, password reset, account lock/unlock, login history

#### **User Entity Structure**
```typescript
{
  id: string;
  employeeId: string;        // e.g., "NCC-1401" (unique)
  name: string;
  username: string;          // e.g., "rm.kamal" (unique, lowercase)
  email: string;             // RFC 5322
  phone: string;
  designation: string;       // e.g., "Recovery Manager"
  roleId: string;            // Foreign key → roles
  branchId: string;          // Foreign key → branches
  regionId?: string;         // Derived from branch if blank
  departmentId?: string;     // Foreign key → departments
  status: 'Active' | 'Inactive' | 'Locked';
  loginPassword: string;     // PROTOTYPE: plain text (default: "pass123")
  failedAttempts: number;    // Auto-lock after 5 fails
  lastLoginAt?: string;      // ISO timestamp
}
```

#### **Screen Layout**
- **Data Table**:
  - Columns: Emp. ID, User (name + @username + email), Phone, Role, Branch, Region, Dept, Last Login, Status
  - Filters: Role, Region, Department, Branch, Status
  - Export: `users.json`
  
- **Row Actions**:
  1. **Switch to this user** (ShieldCheck icon) - Live role-switching for testing (users must be Active)
  2. **Reset password to pass123** (KeyRound icon) - Clears failed attempts, resets password
  3. **Unlock / activate** (LockOpen icon) - Visible only if status is Inactive/Locked
  4. **Deactivate user** (UserX icon, red) - Toggle to Inactive

#### **Create User Flow**
1. Click **Add user**
2. Fill form (3 columns):
   - **Left**: Employee ID (NCC-1401 format, unique), Username (3-24 lowercase alphanumeric + . _ -)
   - **Center**: Name, Designation, Email
   - **Right**: Phone, Role dropdown, Department dropdown, Branch dropdown
   - **Status**: Active/Inactive/Locked
   - **Login password**: Default "pass123" (marked as prototype-only hint)
3. **Validation**:
   - Username must be unique and 3-24 chars
   - Employee ID must follow pattern and be unique
   - Must select a role, branch, department
   - Email must be valid
4. Click **Create**
5. **Post-creation**:
   - `createdAt`, `updatedAt`, `createdBy`, `updatedBy` auto-stamped
   - `regionId` auto-derived from branch if not explicitly set
   - `failedAttempts` initialized to 0
   - Audit log: `CREATE` action recorded

#### **Edit User Flow**
- **Immutable fields**: Username (disabled in edit mode)
- **Mutable fields**: Name, email, phone, designation, role, department, branch, status, password
- **Guard**: Cannot edit your own account to deactivate/lock (UI prevents it)
- **Guard**: If user is last Active Super Administrator, cannot change their role or status
- Changes trigger **field-level diff** in audit log

#### **Account Lock / Unlock**
- **Auto-lock**: After 5 failed login attempts (controlled by `SEC_MAX_FAILED` parameter)
- **Manual unlock**: Admins click "Unlock / activate" or edit user and set status to Active
- **Impact**: Locked users cannot login even with correct password; must reset password

#### **Role Switching (Live Testing)**
1. Click **Switch to this user** on any Active user row
2. Session switches to that user's identity
3. UI reflects their role permissions
4. Audit log: `ROLE_SWITCH` action recorded
5. Previous session marked as `Ended` in `sessions` collection

### 2.3 Roles Tab

**Collection**: `roles`  
**Permissions Required**: `administration:view/create/edit/delete`  
**Features**: Custom RBAC, predefined personas, permission matrix, role testing

#### **Role Entity Structure**
```typescript
{
  id: string;
  name: string;
  persona?: RolePersona;     // 'RM', 'Supervisor', 'Head Office', 'Legal Officer', 'Auditor', 'Administrator'
  description: string;
  permissions: Record<string, string[]>;  // { moduleKey: ['view', 'create', 'edit', 'delete', 'approve', 'export'] }
  status: 'Active' | 'Inactive';
}
```

#### **Predefined Personas**

| Persona | Typical Users | Modules | Key Actions |
|---------|---------------|---------|------------|
| **RM** (Recovery Manager) | 12 users | Loan monitoring, PTP calls, Recovery, Tasks | View, Create, Approve |
| **Supervisor** | 4 users | RM escalations, branch performance, reminders | View, Edit, Delete, Approve |
| **Head Office** | 2 users | Recovery policy, settlement approval, write-off | View, Edit, Approve |
| **Legal Officer** | 2 users | Legal management, court filings, hearings | Create, Edit, Approve |
| **Auditor** | 2 users | Audit log, compliance, field audit trails | View (Read-only) |
| **Administrator** | 1 user (admin) | All modules, all actions, user/role/branch mgmt | All permissions |

#### **Permission Matrix**

**Available Actions** (columns):
- `view` - Read access
- `create` - Add new records
- `edit` - Modify existing records
- `delete` - Remove records
- `approve` - Authorize high-impact changes (settlement, write-off)
- `export` - Export data to CSV/JSON

**Modules** (rows) - 20+ modules covering:
- Loan Monitoring, Recovery, Legal, Settlement, Write-off
- Collateral, Restructuring, Communication Config, Compliance, Audit Log
- Global Parameters, System Administration, Scheduler

#### **Interaction: Create Custom Role**

1. Click **Add role**
2. Fill form:
   - **Role name**: Free text (e.g., "Branch Manager")
   - **Predefined Persona**: Dropdown (auto-populates default permissions)
   - **Description**: Free text
   - **Status**: Active / Inactive
3. **Permission Matrix**:
   - 20+ rows (modules) × 6 columns (actions)
   - Click individual cells to toggle permissions
   - **Row toggle**: Click module name to toggle all actions for that module
   - **Column toggle**: Click action header to toggle that action across all modules
4. Click **Create role**
5. Audit log: `CREATE` action with permission snapshot (`before`/`after`)

#### **Interaction: Edit Role**

1. Click **Edit** (pencil icon) on role row
2. Same form as Create
3. Click **Save changes**
4. Audit log: Field-level diffs recorded (e.g., `permissions` changed from `{...}` to `{...}`)

#### **Interaction: Test Role**

1. Click **Test Role** (blue button) on role row
2. System finds first Active user with that role
3. Session switches to that user
4. UI reflects all permissions for that role
5. Click **Logout** to return to previous session
6. Audit log: `ROLE_SWITCH` recorded

#### **Role Deletion**
- Guard: Cannot delete role if users are assigned to it
- Error message: "X user(s) are assigned to this role."
- Workaround: Set role status to Inactive (soft-delete)

#### **View Permission History**
1. Click **View** (eye icon) on role
2. Modal opens showing:
   - **Permission Matrix** (read-only)
   - **Modification history** timeline (linked to audit log)

### 2.4 Branches Tab

**Collection**: `branches`  
**Permissions Required**: `administration:view/create/edit/delete`

#### **Branch Entity**
```typescript
{
  id: string;
  regionId: string;          // Foreign key → regions
  code: string;              // e.g., "BRD-001"
  name: string;
  district: string;
  division: string;
  manager: string;           // Manager name (free text)
  phone: string;
  lat: number;               // GPS latitude
  lng: number;               // GPS longitude
  status: 'Active' | 'Inactive';
}
```

#### **Interaction: Create Branch**
1. Click **Add branch**
2. Form:
   - **Code**: BRD-NNN format (unique)
   - **Name**: Free text (e.g., "Motijheel Principal")
   - **Region**: Dropdown → auto-fills `regionId`
   - **District, Division**: Free text (e.g., "Dhaka", "Dhaka")
   - **Manager name**: Free text
   - **Phone**: E.164 format
   - **GPS coordinates**: Lat/Lng (used by geofence alerts)
3. Auto-populate RM assignments during Recovery operations

#### **Linked Data**
- **Users** assigned to branch (many-to-one)
- **RMs** assigned to branch (many-to-one)
- **Loans** originating from branch
- **Branches** used for region-level targets in Recovery Config

### 2.5 Regions Tab

**Collection**: `regions`  
**Permissions Required**: `administration:view/create/edit/delete`

#### **Region Entity**
```typescript
{
  id: string;
  code: string;              // e.g., "RGN-001"
  name: string;              // e.g., "North Region"
  head: string;              // Regional head name
  status: 'Active' | 'Inactive';
}
```

#### **Hierarchy**
- 1 Region → Many Branches → Many Loans/Users/RMs
- Used for:
  - **Organizational filters** in dashboards
  - **Recovery targets** (Region/Branch/Product targets in RecoveryConfigTab)
  - **Escalation paths** (escalate to Regional Head)
  - **Reporting** (regional performance analytics)

### 2.6 Departments Tab

**Collection**: `departments`  
**Permissions Required**: `administration:view/create/edit/delete`

#### **Department Entity**
```typescript
{
  id: string;
  name: string;              // e.g., "Recovery Operations"
  head: string;              // Department head name
  status: 'Active' | 'Inactive';
}
```

#### **Assignment**
- Users assigned to department (meta-organization, not strictly hierarchical)
- Used for **organizational reporting** and **filtering in audit logs**

### 2.7 Recovery Configuration

**Location**: `src/pages/administration/RecoveryConfigTab.tsx`  
**Collection**: `recovery_configs`  
**Sub-tabs**: Targets, DPD Buckets, RM Workload Caps, Auto-Allocation Rules, Escalation Rules

#### **2.7.1 Recovery Targets**

**Data Structure**:
```typescript
{
  regionTargets: RegionTargetConfig[];     // Monthly & quarterly targets per region
  branchTargets: BranchTargetConfig[];     // Monthly & quarterly targets per branch
  productTargets: ProductTargetConfig[];   // Monthly targets + recovery rate goal per product
}
```

**UI Interactions**:
1. Table for each category (Region / Branch / Product)
2. Editable input fields: Monthly Target, Quarterly Target
3. Changes persist to LocalStorage immediately on blur
4. **Save All Targets** button writes entire config atomically
5. Audit log: `CONFIG_CHANGE` action recorded

#### **2.7.2 DPD Bucket Thresholds**

**Purpose**: Define recovery SLA bucket boundaries and sync with classification thresholds.

**Data Structure**:
```typescript
{
  code: string;              // e.g., "BKT-01"
  label: string;
  minDpd: number;
  maxDpd: number;
  classification: 'Standard' | 'SMA' | 'Sub-Standard' | 'Doubtful' | 'Bad/Loss';
}
```

**Sync Behavior**:
- When saved, automatically updates corresponding `CLS_*` parameters
- Example: Setting Sub-Standard bucket to 100-180 DPD updates `CLS_SS_DPD=100`

#### **2.7.3 RM Workload Caps**

**Purpose**: Define per-RM portfolio capacity limits to trigger auto-reallocation warnings.

**Caps**:
- `maxAccountsPerRm`: 18 (default)
- `maxExposurePerRm`: 450M BDT (default)
- `maxHighDpdAccounts`: 10 (≥180d)
- `maxOpenTasks`: 25 (pending follow-ups)
- `enforceOnAutoAllocation`: boolean (apply penalty in scoring)

**Live Utilization Table**:
- Shows each Active RM's current load vs. caps
- Highlights Over Cap status in red

#### **2.7.4 Auto-Allocation Scoring Weights**

**Scoring Factors** (must total ~100 points):
- Geography / branch proximity: 25
- Borrower segment match: 15
- Loan product specialization: 15
- DPD bucket experience: 15
- Available workload capacity: 15
- Historical recovery effectiveness: 15

**Additional Settings**:
- `enabled`: Toggle simulated auto-allocation
- `minScoreMargin`: 6 (only reassign if target RM scores 6+ points higher)
- `maxMovesPerBatch`: 15 (limit account moves per simulation)
- `moveOpenItemsByDefault`: boolean (move PTPs/tasks with account)

#### **2.7.5 Escalation Rules & SLA Timeframes**

**Detection Triggers**:
- `brokenPtpThreshold`: 2 (escalate after 2nd PTP break)
- `noContactDays`: 15 (escalate if no contact for 15 days)
- `overdueTaskGraceDays`: 3 (allow 3-day grace on overdue tasks)
- `targetShortfallPct`: 60 (escalate if target <60%)
- `geofenceAlertEnabled`: boolean (auto-escalate on visit geofence breach)

**SLA Response Windows**:
- Critical: 1 day
- High: 2 days
- Medium: 4 days
- Low: 7 days
- Auto-escalate to Head Office after: 5 days (unresolved)

### 2.8 User Activity Tab

**Collection**: `sessions`  
**Read-only view**  
**Features**: Active session tracking, login history

#### **Session Entity**
```typescript
{
  id: string;
  userId: string;
  userName: string;
  role: string;              // Role name at login time
  loginAt: string;
  lastActivityAt: string;
  logoutAt?: string;
  ip: string;                // Fake IP for simulation (not real)
  device: string;            // Browser info (Chrome/Firefox/Edge)
  status: 'Active' | 'Ended' | 'Terminated';
}
```

#### **Screen**
- **Active sessions**: Sessions with `status = 'Active'`
- Columns: User, Role, Login Time, Last Activity, IP, Device, Status
- **Admin action**: Terminate button (force logout)

### 2.9 Data Tools Tab

**Location**: `src/pages/administration/DataToolsTab.tsx`  
**Features**: Export/import, database integrity, loan recalculation, schema migration

#### **2.9.1 Storage Inventory**

**Display**:
- Collections count: 20+ named
- Total records: ~5,000 (sample seed)
- LocalStorage used: ~200-500 KB (browser limit ~5 MB)
- Collections by entity type, module, record count, size

#### **2.9.2 Relationship Integrity Checker**

**Checks**:
- Customers: 100 (seed spec)
- Loans: 150 (seed spec)
- Branches: 10
- Regions: 3
- RMs: 12
- Panel lawyers: 5

**Validations**:
- Foreign key references exist (loan.rmId → rms.id)
- No orphaned records
- Classification consistency (DPD aligns with thresholds)

**How it works**:
1. `src/services/integrity.ts`: `runIntegrityChecks()` validates all relationships
2. Reports failures (broken references, missing entities)
3. Used during import validation & auto-repair after corruption

#### **2.9.3 Export / Import**

**Export**:
1. Click **Export all data**
2. Browser downloads `ncc_recovery_backup_YYYY-MM-DD.json`
3. Contains all 20+ collections as JSON array
4. File includes schema version, app name, disclaimer ("Fictional sample data only")
5. Audit log: `EXPORT` action recorded

**Import**:
1. Click **Import from file**
2. File picker → select previously exported JSON
3. **Validation** (atomic, no partial writes):
   - JSON structure valid
   - Version matches current app
   - Schema version compatible
   - All core collections present (`regions`, `branches`, `roles`, `users`, `customers`, `loans`)
   - Relationship integrity passes
4. If validation passes → **all collections replaced atomically**
5. If validation fails → **nothing written, error message shown**
6. Audit log: `IMPORT` action recorded with collection counts

#### **2.9.4 Reset Sample Data**

1. Click **Reset to seed data** (red button)
2. Confirmation dialog: "All changes will be discarded and fresh fictional seed data will be loaded."
3. All LocalStorage keys wiped (except UI preferences)
4. Fresh seed data re-seeded from `src/data/seed/`
5. User may be signed out if their account no longer exists
6. Audit log: `RESET` action recorded

#### **2.9.5 Recalculate All Loans**

1. Click **Recalculate all loans** (blue button)
2. Manual trigger for loan DPD/classification/recovery status re-derivation
3. Output: "280 loans checked · 15 updated · 2 reclassified"
4. Used after:
   - Changing DPD thresholds (`CLS_*` parameters)
   - Manual data correction/import
   - Testing scenarios

#### **2.9.6 Business Rule Assumptions**

Collapsible table showing:
- **Area**: Classification, Provisioning, Recovery, Write-off, etc.
- **Rule**: Human-readable business logic
- **Source**: "BRD" (Business Requirements Document) or "Assumption" (not formally specified)

**Examples**:
- "Loans with DPD ≥ 360 days eligible for write-off proposal" (BRD)
- "Fake IP generation using user ID hash" (Assumption)

---

## 3. Communication Config (SMS/Email/BOT)

### 3.1 Overview

**Location**: `src/pages/communication-config/CommunicationConfigPage.tsx`  
**Module Key**: `communication-config`  
**Disclaimer**: "All SMS, Email, and AI BOT Call dispatches are simulated and persisted locally in LocalStorage. Real messages or phone calls are never sent."

**6 Tabs**:
1. SMS Rule Configuration
2. Email Rule Configuration
3. AI BOT Call Rule Configuration
4. Unified Communication Log
5. Message Templates
6. Gateways

### 3.2 Core Concepts

#### **Communication Rule** (`comm_rules`)
```typescript
{
  id: string;
  name: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  triggerType: 'DPD Threshold' | 'PTP Due Today' | 'PTP Broken' | 'Insurance Expiring' | 'Hearing Upcoming' | 'Manual / Campaign';
  minDpd: number;            // Minimum DPD to match
  maxDpd: number;            // Maximum DPD to match
  borrowerSegments: string[];// ['All', 'Corporate', 'SME', 'Retail']
  classificationFilter?: string[];  // ['SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss']
  templateId: string;        // Foreign key → templates
  frequency: 'Daily' | 'Weekly' | 'Once';
  status: 'Active' | 'Inactive';
  
  // Email-specific
  recipientScope?: 'Borrower Primary Email' | 'Borrower + RM CC' | 'Borrower + Guarantor + BM';
  attachmentType?: 'None' | 'Statement of Account' | 'Demand Notice' | 'Repayment Schedule';
  
  // BOT Call-specific
  retryAttempts?: number;
  blackoutWindowStart?: string;  // "21:00"
  blackoutWindowEnd?: string;    // "08:00"
  outcomeMapping?: Record<string, string>;  // 'Busy' → 'Scheduled Callback'
}
```

#### **Message Template** (`templates`)
```typescript
{
  id: string;
  name: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  language: 'Bangla' | 'English';
  subject?: string;          // Email only
  body: string;              // Contains {{variable}} placeholders
  status: 'Active' | 'Inactive';
}
```

#### **Template Variables**
Supported placeholders (auto-populated from loan data):
- `{{customerName}}`
- `{{accountNo}}`
- `{{overdueAmount}}`
- `{{outstanding}}`
- `{{dpd}}`
- `{{branchName}}`
- `{{rmName}}`
- `{{rmPhone}}`
- `{{dueDate}}`

#### **Gateway** (`gateways`)
```typescript
{
  id: string;
  name: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  provider: string;          // e.g., "Infobip", "SendGrid", "Twilio"
  endpoint: string;          // Simulated endpoint URL
  senderId: string;          // SMS sender ID or email from-address
  dailyLimit: number;        // 5000 (SMS cap per day)
  status: 'Active' | 'Inactive';
}
```

#### **Unified Communication Log** (`unified_comm_logs`)
```typescript
{
  id: string;
  loanId: string;
  channel: string;
  templateName: string;
  recipient: string;         // Phone/email address (hashed)
  status: 'Sent' | 'Failed' | 'Opened' (Email) | 'Read' (Email);
  sentAt: string;
  openedAt?: string;
  deliveryNotes: string;     // Simulated delivery status
  gatewayId: string;
}
```

### 3.3 SMS Rule Configuration

#### **Screen Layout**
- **Data table**: Name, Trigger Type, DPD Range, Segments, Template, Frequency, Status
- **Filters**: Channel, Status, Trigger Type
- **Row actions**: Edit, Delete, Toggle Status (enable/disable)

#### **Create SMS Rule**
1. Click **Add SMS rule**
2. Form fields:
   - **Name**: Free text (e.g., "High DPD Alert")
   - **Trigger Type**: Dropdown (DPD Threshold, PTP Due, PTP Broken, etc.)
   - **Min DPD / Max DPD**: Range (e.g., 30-89 for SMA alerts)
   - **Borrower Segments**: Multi-select (All, Corporate, SME, Retail, Cards)
   - **Classification Filter**: Optional multi-select (SMA, Sub-Standard, etc.)
   - **Template**: Dropdown (active SMS templates)
   - **Frequency**: Daily / Weekly / Once
   - **Status**: Active / Inactive
3. **Preview**: Click "Preview with sample data" to render template with mock loan
4. Click **Create**
5. Audit log: `CREATE` action on `comm_rules`

#### **Simulation**
- Rules are evaluated **when scheduler runs** (manual trigger in UI)
- **Quiet hours** respected: `COMM_QUIET_HOURS` parameter (default 21:00-08:00) suppresses SMS
- Max reminders per loan per day: `COMM_MAX_PER_DAY` parameter (default 3)
- Logs persisted to `unified_comm_logs` with simulated gateway responses

### 3.4 Email Rule Configuration

#### **Differences from SMS**
- **Recipient Scope**: Select who receives email (Borrower, Borrower + RM, Borrower + Guarantor + BM)
- **Attachments**: None / Statement / Demand Notice / Repayment Schedule (simulated PDFs)
- **Subject line**: Can include template variables
- **Quiet hours NOT applied** to email (no suppression)

#### **Example Email Rule**
- **Name**: "Legal Notice Pre-Demand"
- **Trigger**: DPD Threshold
- **DPD**: 180-269 (Doubtful classification)
- **Recipients**: Borrower + RM CC
- **Attachment**: Demand Notice (simulated)
- **Template**: Legal email with payment instructions

### 3.5 AI BOT Call Rule Configuration

#### **Specific Fields**
- **Retry Attempts**: How many times to retry after No Answer / Busy / Voicemail
- **Blackout Window**: Time range to suppress calls (e.g., 21:00-08:00)
- **Outcome Mapping**: Map call outcomes to recovery actions:
  - "Answered" → "Promised to Pay"
  - "Busy" → "Scheduled Callback"
  - "Voicemail" → "No Contact"
  - "Switched Off" → "Escalate to Supervisor"

#### **Simulation Flow**
1. When scheduler runs, eligible loans are selected per rule
2. For each loan, simulated call is "made" to borrower's phone
3. Random outcome selected (20% Answered, 30% Busy, 30% Voicemail, 20% Switched Off)
4. If retry-eligible, scheduled for next run
5. Outcome recorded in audit log + unified comm log
6. Recovery status updated based on outcome mapping

### 3.6 Template Management

#### **Screen**
- **Data Table**: Template Name, Channel, Language, Subject, Message Preview, Status
- **Filters**: Channel, Language, Status
- **Row action**: "Preview with sample data" (opens modal)

#### **Preview Modal**
Shows:
- **Status badge**: "SIMULATED"
- **Rendered subject** (if Email): `Dear Md. Anwar Hossain, your account NCC-TL-2024-00123 is overdue by ৳ 2,45,000...`
- **Rendered body** with all variables substituted
- **Sample values used**: Real loan + template variable mapping (`buildLoanTemplateVars()`)

#### **Create Template**
1. Form:
   - **Name**: Free text
   - **Channel**: SMS / Email / BOT Call
   - **Language**: Bangla / English
   - **Subject** (Email only)
   - **Body**: Text area with hint "Available variables: {{customerName}}, {{overdueAmount}}, ..."
   - **Status**: Active / Inactive
2. **Dynamic variable suggestions** shown as user types `{{`
3. Click **Create**

### 3.7 Gateway Configuration

#### **Screen**
- **Data Table**: Gateway Name, Channel, Provider, Simulated Endpoint, Sender ID, Daily Limit, Status

#### **Create Gateway**
1. Form:
   - **Gateway Name**: e.g., "Infobip SMS"
   - **Channel**: SMS / Email / BOT Call
   - **Provider**: Free text (e.g., "Infobip")
   - **Simulated Endpoint**: URL (not actually called, just stored)
   - **Sender ID**: SMS masking (e.g., "NCC-BANK") or Email from-address
   - **Daily Limit**: Number (5000 for SMS, 1000 for Email)
   - **Status**: Active / Inactive
2. Click **Create**

### 3.8 Unified Communication Log

#### **Screen**
- **Data Table**: Loan Account #, Channel, Template Name, Recipient, Status, Sent At, Gateway
- **Filters**: Channel, Status, Date Range
- **Export**: `communication_log.csv`

#### **Statuses**
- **SMS**: Sent, Failed (timeout/invalid number)
- **Email**: Sent, Failed, Opened, Read
- **BOT Call**: Answered, Busy, Voicemail, Switched Off, No Answer, Failed

#### **Simulation Details**
- When rule fires, `renderCommPreviewForLoan()` renders template with actual loan data
- `dispatchReminders()` creates individual reminder/log entries
- Simulated delivery: 90% success, 10% failure (random)
- Email open tracking: Simulated event after 1-24 hours

### 3.9 Storage & Persistence

- **Collections**: `comm_rules`, `templates`, `gateways`, `unified_comm_logs`
- **LocalStorage keys**: `ncc_lrs_v1_comm_rules`, `ncc_lrs_v1_templates`, etc.
- **Audit trail**: Every rule create/edit/delete recorded in `audit_logs`
- **Reminders**: Sent/failed counts tracked in `reminders` collection

---

## 4. Scheduler

### 4.1 Overview

**Location**: `src/pages/scheduler/SchedulerPage.tsx`  
**Module Key**: `scheduler`  
**Disclaimer**: "No real background cron workers or external CBS/notification daemons are active. All runs use manual triggers and simulated execution history."

**6 Tabs**:
1. Scheduler Dashboard
2. CBS/CMS Sync Scheduler
3. Notification Scheduler
4. DPD Recalculation
5. Scheduler Execution Log
6. Failure Alerts

### 4.2 Jobs Collection

**Entity** (`jobs`):
```typescript
{
  id: string;
  name: string;
  type: 'CBS_CMS_SYNC' | 'DPD_REFRESH' | 'PTP_EXPIRY' | 'REMINDER_DISPATCH' | 'INSURANCE_ALERT' | 'HEARING_ALERT';
  active: boolean;           // Schedule enabled/disabled
  nextRunAt?: string;        // ISO timestamp
  lastRunAt?: string;
  lastStatus?: 'Success' | 'Failed' | 'Running';
  cronExpression?: string;   // e.g., "0 2 * * *" (2 AM daily)
  description: string;
}
```

#### **Predefined Jobs** (Seed Data):
1. **CBS/CMS Sync** - Nightly DPD/balance sync from CBS (2 AM daily)
2. **DPD Recalculation** - Re-derive DPD classifications (1 AM daily)
3. **PTP Expiry Check** - Mark expired PTPs as Broken (hourly)
4. **Communication Reminder Dispatch** - Send SMS/Email/BOT calls per rules (8 AM daily, suppressed 21:00-08:00)
5. **Collateral Insurance Alert** - Alert expiring insurance (daily)
6. **Legal Hearing Alert** - Alert upcoming hearings (daily)

### 4.3 Job Runs Collection

**Entity** (`job_runs`):
```typescript
{
  id: string;
  jobId: string;             // Foreign key → jobs
  jobName: string;
  trigger: 'Manual' | 'Scheduled';
  startedAt: string;
  endedAt?: string;
  status: 'Success' | 'Failed' | 'Running';
  recordsProcessed: number;
  log: string[];             // Execution details
  error?: string;
}
```

### 4.4 Scheduler Dashboard Tab

#### **Stat Cards**
- **Scheduled Jobs**: Total active jobs (10)
- **Execution Runs**: Total historical job_runs (500+)
- **Due Now**: Jobs whose `nextRunAt ≤ now` (0-5)
- **Open Failure Alerts**: Failed runs not yet acknowledged (0-10)

#### **Jobs Table**
- Columns: Job Name, Type, Active, Last Run At, Last Status, Next Run At
- **Trigger Manual Run**: Click job row → "Run Simulation" button
- **Simulate Failure**: "Simulate failed run?" checkbox (test alert handling)

#### **Jobs Due / Actions**
- **Simulate Scheduler Tick**: Button "Simulate Scheduler Tick (X due)"
  - Finds all jobs where `nextRunAt ≤ now` and `active = true`
  - Runs each one with `trigger = 'Scheduled'`
  - Records job_run entries
  - Toast: "X job(s) executed."

### 4.5 CBS/CMS Sync Panel

#### **Purpose**
Simulates nightly reconciliation with CBS/CMS core banking system (actual sync NOT performed).

#### **Simulation Flow**
1. Click **Run Simulation** on CBS_CMS_SYNC job
2. System:
   - Fetches all live loans from LocalStorage
   - Simulates 2% failure rate (checksum mismatches)
   - Recalculates DPD for valid rows
   - Creates `cbs_imports` record with:
     - Total rows, valid rows, failed rows
     - Loans updated/unchanged
     - Import log file (fake)
3. Output:
   - "Connected to CBS/CMS staging feed (simulated)"
   - "Ingested 150 live loan snapshots (147 valid, 3 warning rows)"
   - "36 loan(s) updated, 2 reclassified"
   - Audit log: `CBS_IMPORT` action recorded

#### **Failure Simulation**
- Click job → "Simulate Failure" checkbox → Run
- Simulates connection timeout / external API error
- job_run marked as `Failed`
- Failure alert created for Failure Alerts tab

### 4.6 Notification Scheduler Panel

#### **Purpose**
Dispatch Communication rules (SMS, Email, BOT) on schedule or manually.

#### **Simulation Flow**
1. Loads all active `comm_rules`
2. For each rule:
   - Checks quiet hours (`COMM_QUIET_HOURS`, default 21:00-08:00)
   - On **Scheduled** trigger: Suppress SMS/BOT calls during quiet hours
   - On **Manual** trigger: Bypass quiet hours
   - Finds eligible loans (DPD range, segments, classification match)
   - Applies daily cap (`COMM_MAX_PER_DAY = 3` per loan)
   - Calls `dispatchReminders()` → creates entries in `unified_comm_logs` + `reminders`
3. Output:
   - "Rule 'High DPD SMS': 25 reminders sent – 20 delivered/opened, 5 failed"
   - "Rule 'Email Settlement Offer': no eligible loans (DPD filter matched 0, daily cap applied)"

### 4.7 DPD Recalculation Panel

#### **Purpose**
Manual re-derive of DPD, classification, recovery status across all loans.

#### **Interaction**
1. Click **Run Simulation**
2. Calls `recomputeAllLoans()` service
3. Output: "280 loans checked · 15 updated · 2 reclassified"

#### **When Used**
- After editing DPD thresholds (`CLS_*` parameters)
- After correcting loan data via import
- Testing scenarios

### 4.8 Scheduler Execution Log Tab

#### **Screen**
- **Data Table**: Job Name, Trigger, Started At, Ended At, Status, Records Processed
- **Filters**: Job Type, Status, Date Range
- **Expandable rows**: Show full execution log (array of string messages)

#### **Example Log Entry**
```
Job: DPD_REFRESH
Trigger: Scheduled
StartedAt: 2026-12-06T02:00:00Z
EndedAt: 2026-12-06T02:01:23Z
Status: Success
RecordsProcessed: 280
Log:
  - Recalculated DPD and derived balances for 280 loans
  - 15 loan(s) updated, 2 reclassified
```

### 4.9 Failure Alerts Tab

#### **Screen**
- **Data Table**: Job Name, Failure Reason, Failed At, Status, Acknowledge
- **Filters**: Status (Acknowledged / Open)

#### **Alert Entry**
```typescript
{
  id: string;
  jobRunId: string;
  jobName: string;
  error: string;
  failedAt: string;
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
}
```

#### **Interaction**
1. Click **Acknowledge** button
2. Alert marked as acknowledged
3. Toast: "Alert acknowledged"
4. Audit log: `ALERT_ACKNOWLEDGED` recorded

---

## 5. Audit Log

### 5.1 Overview

**Location**: `src/pages/audit-log/AuditLogPage.tsx`  
**Module Key**: `audit-log`  
**Disclaimer**: "Edit and delete actions are intentionally omitted across all audit views. Entries are stored in browser LocalStorage in this browser — not a tamper-proof production audit store."

**5 Tabs**:
1. Audit Dashboard
2. Audit Log Viewer
3. User Activity
4. System Event Log
5. Configuration Change Log

### 5.2 Audit Log Entity

```typescript
{
  id: string;
  createdAt: string;
  timestamp: string;         // Same as createdAt (ISO)
  userId: string;
  userName: string;
  role: string;              // Role name at audit time
  module: string;            // e.g., "User Login & Authentication", "System Administration"
  action: string;            // e.g., "CREATE", "UPDATE", "DELETE", "LOGIN", "APPROVE"
  entityType: string;        // e.g., "User", "Loan", "Role"
  entityId: string;          // Record ID (or '-' for system events)
  fieldChanged?: string;     // Which field was modified
  oldValue?: string;         // Before (string representation)
  newValue?: string;         // After (string representation)
  description: string;       // Human-readable summary
  before?: unknown;          // Full object snapshot (for field-level diffs)
  after?: unknown;           // Full object snapshot
  ip: string;                // Fake IP (simulation only)
}
```

### 5.3 Audit Dashboard Tab

#### **Stat Cards**
- **Total Audit Records**: All entries in audit_logs (10K+)
- **Field-Level Diffs**: Entries in field_history (50K+)
- **Failed Logins / Lockouts**: Count of `action IN ['LOGIN_FAILED', 'ACCOUNT_LOCKED']`
- **Config & Security Changes**: Count of changes to parameters, roles, users, auth

#### **Charts**
- **Audit entries by action**: CREATE (25%), UPDATE (45%), DELETE (5%), READ (10%), LOGIN (10%), etc.
- **Audit entries by module**: System Admin (20%), Audit Log (5%), Recovery Ops (30%), etc.
- **Top entities modified**: Users (500), Loans (3K), PTPs (1K), etc.

### 5.4 Audit Log Viewer Tab

#### **Screen**
- **Data Table**: Timestamp, User, Role, Module, Action, Entity Type, Field Changed, Old Value, New Value
- **Filters**: Module, Action, Entity Type, User, Date Range, Status
- **Search**: Free-text search on description + entity fields
- **Export**: `centralized_audit_log.csv`

#### **Row Interaction**
- Click row → **Audit Detail Drawer** opens (right sidebar):
  - Full audit entry
  - User info (ID, name, role at audit time)
  - Module context
  - Before/After snapshots (if available)
  - IP address (fake, for sim)
  - Timestamp

#### **Example Audit Entry**
```
Timestamp: 2026-12-06T14:32:15Z
User: Kamal Uddin
Role: Recovery Manager
Module: Loan Recovery
Action: UPDATE
Entity: Loan
Entity ID: LN-10234
Field: recoveryStatus
Old Value: "Regular Follow-up"
New Value: "PTP Active"
Description: "Recovery status updated to PTP Active for account NCC-1001-802-14116"
```

### 5.5 User Activity Tab

#### **Screen**
- **Active Sessions Table**: User, Role, Login At, Last Activity, IP, Device, Status
- **Login History Table**: User, Role, Login Date/Time, Logout Time, Status, IP, Device

#### **Interaction**
- **Terminate button**: Force logout of active session (admin-only)
- Audit log: `TERMINATE` or `LOGOUT` action recorded

### 5.6 System Event Log Tab

#### **Purpose**
Filter audit entries for system-level events (not user-initiated):

**System Actions**:
- `SCHEDULER_RUN` - Job execution
- `CBS_IMPORT` - CBS sync
- `PTP_EXPIRED` - Auto-mark broken
- `AUTO_ESCALATE` - Escalation triggered
- `AUTO_CLASSIFY` - DPD-based reclassification

#### **Screen**
- **Data Table**: Timestamp, Action, Entity, Description
- **Filters**: Action, Date Range

### 5.7 Configuration Change Log Tab

#### **Purpose**
Track changes to system-critical entities:

**Tracked Entities**:
- Parameters (Global Parameters tab)
- Roles (Role Management tab)
- Communication Rules (Communication Config)
- Recovery Config (Recovery policy)
- Authentication settings (User password resets)

#### **Screen**
- **Data Table**: Timestamp, User, Field Changed, Old Value, New Value, Description
- **Filters**: User, Field, Date Range

#### **Field History**
Underlying collection: `field_history`

```typescript
{
  id: string;
  auditLogId: string;        // Foreign key → audit_logs
  collection: string;        // e.g., "parameters"
  recordId: string;
  fieldName: string;         // e.g., "value"
  oldValue: string;
  newValue: string;
  timestamp: string;
}
```

### 5.8 Audit Writing (Repository Layer)

**File**: `src/services/repository.ts`

#### **Central Audit Writer**
```typescript
export function createAuditLog(input: AuditInput): void {
  const actor = input.actor ?? getActor();
  const entry: AuditLog = {
    id: generateId('audit_logs', existing),
    timestamp: new Date().toISOString(),
    userId: actor.id,
    userName: actor.name,
    role: actor.role,
    module: input.module,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    fieldChanged: input.fieldChanged,
    oldValue: input.oldValue,
    newValue: input.newValue,
    description: input.description,
    before: input.before,
    after: input.after,
    ip: fakeIp(actor.id),
  };
  appendMany('audit_logs', [entry]);
}
```

#### **Record Write Hook**

Every call to `createRecord()`, `updateRecord()`, `deleteItem()` automatically triggers audit logging:

```typescript
export function updateRecord<K extends CollectionName>(
  collection: K,
  id: string,
  patch: Partial<CollectionMap[K]>,
  opts?: WriteOptions,
): CollectionMap[K] | undefined {
  const existing = getItem(collection, id);
  if (!existing) return undefined;
  
  const updated = { ...existing, ...patch, id: existing.id, updatedAt: now };
  setItem(collection, updated);
  
  // Automatic audit logging
  if (!opts?.silent) {
    createAuditLog({
      module: COLLECTION_META[collection].module,
      action: opts?.action ?? 'UPDATE',
      entityType: COLLECTION_META[collection].label,
      entityId: id,
      description: opts?.description ?? `Updated ${COLLECTION_META[collection].label}`,
      before: existing,
      after: updated,
    });
  }
  
  return updated;
}
```

#### **Options Control Audit**
- `silent: true` → No audit entry
- `action: 'APPROVE'` → Override action label
- `description: "..."` → Custom description
- `system: true` → Attribute to SYSTEM_ACTOR instead of logged-in user

---

## 6. Compliance

### 6.1 Overview

**Location**: `src/pages/compliance/CompliancePage.tsx`  
**Module Key**: `compliance`  
**Disclaimer**: "All checklist items referencing Bangladesh Bank NPL circulars, Internal SAM Protocols, CBS Features and Controls (April 2024, Version 2.0), and Data Centre / Disaster Recovery (DC/DR) requirements are sample examples requiring formal [Bank] validation. This prototype does not invent regulatory rules or claim certification/compliance."

**5 Tabs**:
1. Compliance Dashboard
2. Regulatory Checklist
3. Bangladesh Bank Reference Register
4. Internal SAM Policy Register
5. DC/DR Infrastructure Checklist
6. Compliance Evidence

### 6.2 Compliance Item Entity

```typescript
{
  id: string;
  code: string;              // e.g., "BB-NP-001"
  category: string;          // e.g., "NPL Classification"
  requirement: string;       // Human-readable requirement
  authority: string;         // "Bangladesh Bank" | "Internal SAM" | "IT Infrastructure"
  registerGroup?: string;    // "Bangladesh Bank NPL Circulars" | "Internal SAM Protocols" | "CBS Controls" | "DC/DR Infrastructure"
  riskLevel: 'Critical' | 'High' | 'Medium' | 'Low';
  controlType: 'Preventive' | 'Detective' | 'Corrective';
  status: 'Compliant' | 'Non-Compliant' | 'Partial' | 'Under Review' | 'N/A';
  evidenceFileName?: string; // Attached document
  evidenceRef?: string;      // Reference link or note
  notes: string;
}
```

### 6.3 Tabs Overview

| Tab | Records | Filter | Purpose |
|-----|---------|--------|---------|
| **Regulatory Checklist** | 100+ | By BB Circulars, Internal, CBS, DC/DR | Complete compliance matrix |
| **Bangladesh Bank Register** | 30+ | BB-specific | Sample NPL circular references |
| **Internal SAM Policy** | 25+ | With CBS Controls filter | Bank's internal SAM protocols + CBS feature controls |
| **DC/DR Checklist** | 15+ | Infrastructure-specific | Data center, disaster recovery, RPO/RTO |
| **Evidence** | 10-15 | By status | Attached compliance documents (simulated) |

### 6.4 Dashboard Tab

#### **Charts**
- **Compliance status by risk level**: Pie chart (Critical, High, Medium, Low)
- **Control type distribution**: Preventive vs. Detective vs. Corrective
- **Compliance trend**: % compliant over time (sample data)

#### **Key Metrics**
- Total items: 150
- Compliant: 120 (80%)
- Non-Compliant: 10 (7%)
- Partial: 15 (10%)
- Under Review: 5 (3%)

### 6.5 Bangladesh Bank Reference Register Tab

#### **Sample Records** (fictional examples):
1. **NPL Classification** - Loans classified as NPL per BB guidelines
2. **Provisioning** - Provision rates per BB NPA policy
3. **CIB Reporting** - Credit Information Bureau (CIB) lodgement
4. **Artha Rin** - Specialized agricultural lending guidelines (if applicable)
5. **Write-off Reporting** - Write-off notification to BB

### 6.6 Internal SAM Policy Register Tab

#### **Sub-filter: CBS Controls (Apr 2024 v2.0)**
- **Login Control**: User lockout, password policies
- **Approval Workflow**: Settlement/write-off authorization
- **Data Segregation**: Branch-level access restrictions
- **Audit Trail**: Immutable audit log
- **Master File Governance**: Parameter change controls
- **Communication Audit**: Log all external messages

### 6.7 DC/DR Infrastructure Checklist Tab

#### **Sample Items**
- **Primary DC**: Server availability, monitoring
- **Disaster Recovery Site**: Off-site failover readiness
- **RPO/RTO Drills**: Recovery Point Objective (hourly), Recovery Time Objective (4 hours)
- **UPS / Cooling**: Power and climate control telemetry
- **Off-Site Backup Restore**: Monthly backup restore tests
- **Network Redundancy**: Multi-path connectivity

### 6.8 Compliance Evidence Tab

#### **Screen**
- **Data Table**: Code, Requirement, Status, Evidence File, Uploaded At, Uploaded By
- **Filters**: Status, Authority, Risk Level

#### **Evidence Modal**
- Shows attached document (simulated)
- Download link
- Uploaded timestamp + user
- Associated compliance item

#### **Upload Evidence**
1. Click **Attach evidence** on checklist item
2. File upload dialog
3. File saved with reference to compliance_items record
4. Audit log: `EVIDENCE_ATTACHED` recorded

---

## 7. Cross-Cutting Features

### 7.1 Storage & LocalStorage

**File**: `src/services/storage.ts`

#### **Database Initialization**

```typescript
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 14;
export const STORAGE_PREFIX = `ncc_lrs_v${DB_VERSION}_`;

export function initializeDatabase(): StartupReport {
  // 1. Drop legacy namespaces (old renames like ncc_demo_v1_, ncc_samd_v1_)
  wipeLegacyNamespaces();
  
  // 2. Check schema version for migration
  const meta = readMeta();
  if (hadData && meta?.schemaVersion !== SCHEMA_VERSION) {
    // Old schema detected → wipe sample data, re-seed
    wipeSampleKeys();
    action = 'schema-migrated';
  }
  
  // 3. Validate core collections for corruption
  for (const collection of CORE_COLLECTIONS) {
    const raw = localStorage.getItem(storageKey(collection));
    if (raw && inspectRaw(raw) !== null) {
      // Corrupted → trigger full reset
      action = 'reset';
    }
  }
  
  // 4. Seed missing collections
  const seeded = seedMissing();
  
  // 5. Write startup report + metadata
  localStorage.setItem(META_KEY, JSON.stringify({
    version: DB_VERSION,
    schemaVersion: SCHEMA_VERSION,
    seededAt: new Date().toISOString(),
  }));
  
  return { at: new Date().toISOString(), action, details, seeded };
}
```

#### **Startup Actions**

| Action | Scenario | Result |
|--------|----------|--------|
| `fresh-seed` | First-time user (no LocalStorage keys) | All collections seeded from `src/data/seed/` |
| `ok` | Existing data, no changes detected | No action, use existing data |
| `schema-migrated` | Schema version mismatch (v13 → v14) | Old data wiped, fresh v14 seed loaded |
| `repaired` | Minor collections corrupted (non-core) | Corrupted collections removed & re-seeded |
| `reset` | Core collection corruption detected | **Full reset**: all sample data removed & re-seeded |

#### **Collections & Keys**

```typescript
// All collections stored with versioned prefix
storageKey('users') → 'ncc_lrs_v1_users'
storageKey('parameters') → 'ncc_lrs_v1_parameters'

// Stored as JSON array of objects (each with unique id)
localStorage.getItem('ncc_lrs_v1_users')
  → '[{"id":"USR-001","name":"Kamal Uddin",...},...]'
```

#### **CRUD Operations**

```typescript
// Read all from collection (cached)
getAll('users') → User[]

// Read one by ID
getItem('users', 'USR-001') → User | undefined

// Create/update (upsert)
setItem('users', userRecord) → User

// Update partial (shallow merge)
updateItem('users', 'USR-001', { status: 'Inactive' }) → User | undefined

// Delete by ID
deleteItem('users', 'USR-001') → boolean

// Batch append
appendMany('users', [userRecord1, userRecord2])
```

#### **Cross-Tab Sync**

```typescript
export function bindCrossTabSync() {
  window.addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith(STORAGE_PREFIX)) return;
    cache.clear();  // Invalidate local cache
    emit();         // Notify subscribers
  });
}
```

**Use Case**: User opens prototype in Tab A and Tab B, edits user in Tab A → Tab B's data automatically refreshes via browser storage event.

### 7.2 Bank Theme & Branding (Format A/B)

**File**: `src/theme/bankTheme.ts`

#### **Two Supported Banks**

```typescript
export type BankId = 'ncc' | 'nrb';

export const BANKS: Record<BankId, BankProfile> = {
  ncc: {
    id: 'ncc',
    short: 'NCC',
    legal: 'NCC Bank PLC',
    full: 'National Credit and Commerce Bank PLC',
    logo: '/ncc-logo.png',
    favicon: '/ncc-favicon.png',
    division: 'Special Asset Management Division',
    system: 'Loan Recovery & Special Asset Management System',
    address: ['NCC Bank Bhaban, 13/1 - 13/2, Toyenbee Circular Road', 'Motijheel C/A, Dhaka - 1000, Bangladesh'],
    phone: '09666700008',
    email: 'info@nccbank.com.bd',
    swift: 'NCCLBDDH',
    copyright: '2026 © Copyright @ NCC Bank PLC. All Rights Reserved',
  },
  nrb: {
    id: 'nrb',
    short: 'NRB',
    legal: 'NRB Bank PLC',
    full: 'NRB Bank PLC',
    logo: '/nrb-logo.png',
    favicon: '/nrb-favicon.png',
    division: 'Special Asset Management Division',
    system: 'Loan Recovery & Special Asset Management System',
    address: ['Uday Sanz, Block SE (A), Plot 2/B, Road 134', 'South Avenue, Gulshan-1, Dhaka-1212, Bangladesh'],
    phone: '16568',
    email: 'info@nrbbankbd.com',
    swift: 'NRBDBDDH',
    copyright: '2026 © Copyright @ NRB Bank PLC. All Rights Reserved',
  },
};
```

#### **Bank Switching (UI)**

**Topbar button**: Bank logo + name  
**On click**: 
1. Opens bank selector modal
2. User clicks NCC or NRB
3. `setBank('nrb')` called
4. `localStorage.setItem('lrs.bank', 'nrb')`
5. `applyBank()` function:
   - Updates `document.documentElement.dataset.bank = 'nrb'`
   - Updates page title
   - Updates theme-color meta tag
   - Updates favicon
   - Re-renders UI with NRB branding

#### **CSS Theme Switching**

```css
/* Global CSS rules keyed by data-bank attribute */
[data-bank="ncc"] {
  --primary-color: #1c3c6c;  /* NCC navy blue */
}

[data-bank="nrb"] {
  --primary-color: #004a90;  /* NRB darker blue */
}

/* Affects buttons, sidebars, headers, logo display */
```

#### **Persistence**
- Bank choice stored in `localStorage.getItem('lrs.bank')`
- Loaded at app startup in `main.tsx` before React renders
- Ensures first frame already has correct branding

### 7.3 Permissions & RBAC

**File**: `src/services/auth.ts`  
**Hook**: `src/hooks/useAuth.tsx`

#### **Permission Check Pattern**

```typescript
export function hasModulePermission(role: Role | undefined, moduleKey: string, action: string): boolean {
  if (!role || role.status !== 'Active') return false;
  return Boolean(role.permissions[moduleKey]?.includes(action));
}
```

#### **In Components**

```typescript
export function useAuth() {
  const user = getCurrentUser();
  const role = getCurrentRole();
  
  return {
    user,
    role,
    can: (moduleKey: string, action: string) => 
      hasModulePermission(role, moduleKey, action),
    switchUser: switchUserById,
    switchRole: switchRoleByPersona,
    logout,
  };
}

// Usage in component
function MyComponent() {
  const { can } = useAuth();
  
  return (
    <>
      {can('loan-monitoring', 'create') && (
        <button>Create Loan</button>
      )}
    </>
  );
}
```

#### **Example Permissions**

```typescript
// RM role permissions
permissions: {
  'loan-monitoring': ['view'],
  'recovery': ['view', 'create', 'edit'],
  'communication-config': [],  // No access
  'audit-log': [],
  'administration': [],
  'global-parameters': ['view'],  // Read-only
}

// Administrator role
permissions: {
  '*': ['view', 'create', 'edit', 'delete', 'approve', 'export'],  // All modules
}
```

### 7.4 Audit Trail Helpers

**File**: `src/services/repository.ts`

#### **Automatic Audit on Write**

Every CRUD operation triggers audit logging:

```typescript
// User creates a parameter
createRecord('parameters', {
  code: 'MY_NEW_PARAM',
  value: '100',
  ...
})

// Automatically creates audit entry:
// {
//   action: 'CREATE',
//   module: 'Global Parameters',
//   entityType: 'Parameter',
//   entityId: 'PAR-12345',
//   description: 'Created parameter MY_NEW_PARAM',
//   before: {},
//   after: { code: 'MY_NEW_PARAM', value: '100', ... },
// }
```

#### **Write Options Control Audit**

```typescript
// Skip audit logging
updateRecord('users', userId, { failedAttempts: 0 }, { silent: true });

// Custom action label
updateRecord('roles', roleId, { status: 'Active' }, {
  action: 'APPROVE_ROLE',
  description: 'Approved role for production use',
});

// System-initiated (not user)
updateRecord('ptps', ptpId, { status: 'Broken' }, {
  system: true,
  action: 'PTP_EXPIRED',
  description: 'Auto-marked Broken by scheduler',
});
```

#### **Field-Level Diffs**

For Update operations, generate field-level history:

```typescript
// Before: { status: 'Active', failedAttempts: 0 }
// After:  { status: 'Locked', failedAttempts: 5 }

// Audit entry captures:
// fieldChanged: 'status, failedAttempts'
// oldValue: 'Active, 0'
// newValue: 'Locked, 5'

// And stores full snapshots:
// before: { ... }
// after:  { ... }
```

#### **Read Audit**

Explicitly record read/inspection of sensitive data:

```typescript
recordReadAudit(
  'Centralized Audit Log',
  'Audit Register',
  'AUD-REVIEW',
  'Audit log register inspected by user',
  'recordView'
);

// Creates audit entry:
// {
//   action: 'READ',
//   module: 'Centralized Audit Log',
//   entityType: 'Audit Register',
//   entityId: 'AUD-REVIEW',
//   description: 'Audit log register inspected by user',
// }
```

### 7.5 Session Management

**File**: `src/services/session.ts`

#### **Session Storage** (In-Memory + LocalStorage)

```typescript
export interface StoredSession {
  userId: string;
  sessionId: string;
}

// Written to LocalStorage under `ncc_lrs_v1_current_session`
localStorage.setItem(SESSION_KEY, JSON.stringify({
  userId: 'USR-001',
  sessionId: 'SESS-12345',
}));
```

#### **Session Lifecycle**

**On Login:**
1. `attemptLogin(username, password)` called
2. User record fetched and validated
3. If valid: `openUserSession(user, role, 'LOGIN')`
4. New session created: `createRecord('sessions', { ... })`
5. Session stored: `writeSession({ userId, sessionId })`
6. Audit log: `LOGIN` action recorded
7. Browser dispatches `ncc-session-change` event

**On Logout:**
1. `logout()` called
2. Active session marked as `Ended` or `Terminated`
3. Session cleared: `writeSession(null)`
4. Browser dispatches `ncc-session-change` event

**Role Switching:**
1. Click "Switch to this user"
2. Previous session marked `Ended`
3. New session created for target user
4. Session store updated
5. Audit log: `ROLE_SWITCH` action recorded

#### **Multi-Tab Synchronization**

```typescript
writeSession(newSession) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
  
  // Notify all tabs
  window.dispatchEvent(new Event('ncc-session-change'));
}

// Listeners subscribe to this event
window.addEventListener('ncc-session-change', () => {
  // Refresh current user/role in all tabs
  setCurrentUser(getCurrentUser());
});
```

---

## Appendix: Testing Scenarios

### A1. Quick Start: Test a Recovery Manager Flow

1. **Login**: Navigate to login, enter `rm.kamal` / `pass123`
2. **Dashboard**: View loan portfolio, DPD buckets
3. **Create PTP**: Select loan → Click "New PTP" → Set promised date
4. **Schedule Task**: Create follow-up task with SMS reminder
5. **View Audit Log**: Go to Administration → Audit Log, see your actions recorded

### A2. Test RBAC

1. Create new role with `loan-monitoring:view` only (no create/edit)
2. Assign user to this role
3. Switch to that user (Topbar role switcher)
4. Verify: Can see loans, cannot create/edit
5. Check Audit Log: See `ROLE_SWITCH` entry

### A3. Test Scheduler

1. Enable "DPD Recalculation" job in Scheduler Dashboard
2. Click "Run Simulation" on the job
3. Check output: "280 loans checked, 15 updated, 2 reclassified"
4. Go to Data Tools → Check "Recalculated" count
5. View Scheduler Execution Log to see detailed logs

### A4. Test Communication Config

1. Create SMS rule: DPD 30-89, template "High DPD Alert"
2. Create template with {{customerName}} and {{overdueAmount}}
3. Click "Preview" to render template with sample data
4. Trigger Scheduler: "Simulate Scheduler Tick"
5. Check Unified Communication Log for dispatched SMS
6. Verify audit log shows communication event

### A5. Test Parameter Changes

1. Go to Global Parameters → System Parameters
2. Edit `CLS_SMA_DPD` from 30 to 45 days
3. Save changes
4. Go to Data Tools → Click "Recalculate all loans"
5. Watch SMA-classified loans re-evaluate based on new threshold
6. Check Audit Log: See parameter change + recalculation

---

## Summary

| Feature | Storage | Simulated? | Audited? | Persistence |
|---------|---------|-----------|----------|-------------|
| Global Parameters | parameters | No (config) | Yes | LocalStorage |
| Users & Roles | users, roles | No (data model) | Yes | LocalStorage |
| Auth & Sessions | sessions | No (logic) | Yes | LocalStorage + In-Memory |
| Communication | comm_rules, templates, unified_comm_logs | Yes (no real send) | Yes | LocalStorage |
| Scheduler | jobs, job_runs | Yes (no real execute) | Yes | LocalStorage |
| Audit Log | audit_logs, field_history | No (recording) | N/A (is audit) | LocalStorage |
| Compliance | compliance_items | No (checklist) | Yes | LocalStorage |
| Theme Switching | lrs.bank | No (UI) | Yes | LocalStorage |
| RBAC | roles, user.permissions | No (control) | Yes | LocalStorage |

---

**End of Documentation**
