# NCC SAMD Prototype – Module Feature Documentation

**Prototype Status**: Fully functional demo / simulation on fictional data
**Last Updated**: December 2026
**All data is fictional** – the system is designed for demonstration purposes only.

---

## TABLE OF CONTENTS

1. [Legal Management (Module 7)](#legal-management)
2. [Write-Off Management (Module 9)](#write-off-management)
3. [Collateral Security (Module 10)](#collateral-security)
4. [Analytics & Reporting (Modules 2, 11)](#analytics--reporting)
5. [AI BOT & Notifications (Module 8)](#ai-bot--notifications)
6. [Reminder History (Module 14 / Module 11)](#reminder-history)
7. [Documentation / Information Management (Module 11)](#documentation--information-management)

---

## LEGAL MANAGEMENT

**Module**: 7 (Legal Account Identification, Case Management, Court Proceedings, Auction Tracking)  
**Main File**: `src/pages/legal/LegalPage.tsx` → routes to tabs  
**Services**: `src/services/legalEngine.ts`, `src/services/legalOps.ts`  
**Types**: `Loan`, `LegalCase`, `LegalNotice`, `CourtDiaryEntry`, `Auction`, `LegalCost`, `Section33Record`, `WorkOrder`

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **Legal Dashboard** | Overview & KPIs | Live case count, hearings due/overdue, auction readiness, legal costs |
| **Account Identification** | Identify loans for legal action | Auto-identify candidates by DPD/broken PTPs; score-based ranking; referral decision tracking (Refer/Defer/Not Required) |
| **Case List** | Manage legal cases | View all cases; filter by status/stage/court; bulk actions (edit, hold, resume, close); case age tracking |
| **Court Diary** | Hearing schedule & outcomes | Track hearing dates, adjournments, orders, filing deadlines; sync next hearing date with case record |
| **Panel Lawyers** | Manage panel law chambers | List, add, edit lawyers; track specialization, courts, enrollment status |
| **Auction Tracking** | Monitor collateral auctions | Track 6 auction statuses (Planned → Sold/Unsold); newspaper publications (must have Bangla + English); 15-day notice period rule; bid/sale proceeds posting |
| **Legal Costing** | Track legal expenses | Record costs by type (Court Fee, Professional Fee, Miscellaneous, Auction-related); approval workflow (Estimated → Approved → Paid); link costs to cases |
| **Certificate 33(5)** | Ownership certificate tracker | Track 4-stage court process (Not Started → Certificate Issued); checklist of 6 required documents; court order & property valuation tracking |
| **Ownership 33(7)** | Ownership vesting tracker | Track 5-stage court process (Not Started → Ownership Vested); checklist of 6 required documents; mutation application & land tax tracking |
| **Legal Notices** | Pre-litigation notices | Track notice issuance, delivery status (Draft → Issued → Served → Returned); 7-day alert for upcoming hearing |

### Step-by-Step Main Actions

#### 1. **Identify & Refer an Account for Legal Action**
1. Open **Account Identification** tab → list shows all candidates
2. **Scoring logic** (0–100):
   - Start: 45 (base)
   - DPD penalty: up to -36 (DPD ÷ 8)
   - Broken PTPs: up to -24 (count × 9)
   - Outstanding penalty: up to -20
   - Security coverage bonus: +5 to +10
   - Notice served bonus: +5
3. Candidates must meet **minimum thresholds**:
   - DPD ≥ 180 days (configurable `LEG_ACTION_DPD`) **AND/OR**
   - DPD > 90 days + ≥ 2 broken promises (configurable `LEG_ACTION_BROKEN_PTP`)
   - Outstanding ≥ ₹500,000 (configurable `LEG_ACTION_MIN_OUTSTANDING`)
4. Click account → opens detail view with security valuation, case status, referral history
5. Click **Record Decision** → choose:
   - **Refer for legal action** → next step is issue legal notice
   - **Defer** → specify review date, account moved to deferred list
   - **Not required** → account moved to "not required" list (reverses auto-identification)
6. Decision logged to `legal_referrals` collection with actor name & timestamp

#### 2. **Issue Legal Notice**
1. From Account ID or Case List, click **Issue Legal Notice**
2. Modal opens:
   - Select lawyer (must be **Active** status)
   - Choose notice type (e.g., "Demand Notice", "Mortgage suit notice")
   - Add remarks
3. **Business rules**:
   - Cannot issue if account already has an open case
   - Notice marked as "Draft" initially
   - Can be re-edited while Draft
4. **Delivery workflow**:
   - Draft → Issued → Served (or Returned)
   - Served status triggers eligibility for lawsuit
   - 7-day alert fires when notice due date approaches
5. Record created in `legal_notices` collection

#### 3. **File & Manage Legal Case**
1. Click **New Case** in Case List tab
2. Fill form:
   - **Case number** (auto-generated: format `Artha Rin Suit No. 101/2024`)
   - **Case type** (9 options: Artha Rin, Cheque dishonour, Execution, etc.)
   - **Court** (43 configured courts across Bangladesh)
   - **Stage** (7 stages: Notice Issued → Filed → Summons → Hearing → Judgment → Execution → Disposed)
   - **Status** (Open / On Hold / Closed)
   - **Lawyer** (must be Active)
   - **Claim amount**
3. **Business rules**:
   - Loan must have no other open case
   - Lawyer must be Active status
4. Case created in `legal_cases` collection
5. **Case lifecycle**:
   - Stage can progress forward (enforcement: cannot skip stages)
   - Case can be put **On Hold** (pauses diary entries)
   - **Closed** case cannot be edited (must Reopen first)
   - **Reopen** moves status back to Open

#### 4. **Track Court Hearings via Court Diary**
1. From Case List, click **Add court diary entry**
2. Fill form:
   - **Entry type** (Hearing, Order/Judgment, Filing deadline, Document submission, Client meeting, Other)
   - **Date & time**
   - **Status** (Scheduled, Completed, Adjourned, Cancelled)
   - **Title & notes**
   - **Outcome** (when marking Completed/Adjourned)
   - **Next hearing date** (if adjourned)
3. **Auto-sync rule**:
   - `LegalCase.nextHearingDate` auto-updates to earliest **Scheduled** hearing in diary
   - Used by dashboard to flag overdue hearings
4. **Dashboard alerts**:
   - Hearings ≥ 7 days in future: normal
   - Hearings ≤ 7 days in future: yellow alert
   - Past scheduled hearing date: red alert (overdue)
5. Entries stored in `court_diary` collection

#### 5. **Record & Approve Legal Costs**
1. From Case List, click **Add legal cost**
2. Fill form:
   - **Cost type** (Court Fee, Professional Fee, Miscellaneous, Auction-related)
   - **Amount**
   - **Payee** (lawyer, court, vendor)
   - **Date**
   - **Status** (Estimated, Approved, Paid)
   - **Recoverable** (Y/N – can be claimed from borrower)
3. **Cost summary** in Case Details:
   - Total estimated, approved, paid
   - Pending costs flagged for approval
4. Only when cost status = "Paid", amount deducted from case recovery
5. Costs stored in `legal_costs` collection
6. **Audit trail**: every status change logged

#### 6. **Manage Auction Process**
1. **Create auction record**:
   - Case → Click **New Auction**
   - Set attempt # (e.g., 2nd attempt auction)
   - Choose auction type (Mortgage property / Execution sale / Private with court approval)
   - Set reserve price, venue, date
2. **Newspaper publications** (audit of notice requirement):
   - Must add ≥ 1 Bangla + ≥ 1 English publication
   - Each publication tracked with newspaper name, issue ref, date, cost
   - **Auction is "ready"** when: ≥ 2 pubs exist + sale date ≥ 15 days after first pub
3. **Auction statuses**: Planned → Notice Published → Held → (Sold / Unsold) / Postponed / Cancelled
4. **Post-auction**:
   - If Sold: record bidder, bid amount, sale amount, sale date
   - **Proceeds NOT auto-posted** to loan
   - Requires explicit **Post Auction Proceeds** action (authorized post-sale entry)
5. Auctions stored in `auctions` collection

#### 7. **Certificate 33(5) & 33(7) Tracking**
1. **Certificate 33(5)** (Ownership Certificate):
   - Used after auction unsold to claim full ownership
   - **Stages**: Not Started → Application Filed → Under Court Review → Certificate Issued
   - **Checklist** (6 items):
     - Certified copy of decree
     - Auction sale proceedings (unsold record)
     - Purchaser deposit receipt
     - Bank no-demand certificate
     - Mortgage deed & property schedule
     - Application fee receipt
   - Each doc can be marked received/not received
2. **Certificate 33(7)** (Ownership Vesting):
   - Used when court vests property ownership to bank after unsold auctions
   - **Stages**: Not Started → Application Filed → Court Order Passed → Mutation Pending → Ownership Vested
   - **Checklist** (6 items):
     - Unsold auction report (two attempts)
     - Court order vesting ownership
     - Property valuation report
     - Registration deed / possession certificate
     - Mutation application
     - Land development tax receipt
3. **Recording**:
   - Open Case → Scroll to Certificate 33 section
   - Click **New 33(5)** or **New 33(7)**
   - Fill property description, estimated value, remarks
   - Docs tracked individually (name, received Y/N, received date)
4. Records stored in `section33` collection
5. **Status calculated** as % of checklist complete

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **No duplicate cases per loan** | Validation: open case exists check before creating new |
| **Lawyer must be Active** | Validation thrown: cannot assign inactive lawyer |
| **Case can only close** | If all diary entries Completed/Cancelled |
| **Hearing cannot be future** | If status = Completed (must have past date) |
| **Stage only progresses forward** | Cannot skip stages; validation enforces stage index order |
| **Auction ready if** | ≥ 2 newspapers (1 Bangla, 1 English) + 15-day notice period |
| **Auction proceeds never auto-posted** | Manual explicit action required; entered as Recovery source "Auction / Legal" |
| **Costs only count if Paid** | Estimated/Approved costs tracked but excluded from totals |
| **Certificate 33(5)/(7) post-unsold** | Prerequisite: auction must be "Unsold" status |
| **Legal notice must precede lawsuit** | Referral decision can Defer if no notice sent yet |

### Persistence

- **Collections**:
  - `legal_cases` – main case record (1 per loan initially)
  - `court_diary` – hearing & deadline entries (N per case)
  - `legal_costs` – expenses (N per case)
  - `auctions` – auction attempts (N per case)
  - `legal_notices` – pre-suit notices (N per loan)
  - `legal_referrals` – referral decisions (1 latest per loan)
  - `section33` – 33(5) / 33(7) trackers (N per case)
  - `work_orders` – third-party tasks (N per case)
  - `panel_lawyers` – empaneled counsel registry (maintained in Administration)
- **Storage**: LocalStorage via `repository.ts` (write validated + audited)
- **Audit Trail**: Every create/update/delete logged in `audit_logs`
- **Field History**: Changes to key fields tracked in `field_history`

---

## WRITE-OFF MANAGEMENT

**Module**: 9 (Write-Off Proposal, Payment Entry, Expense & Follow-up Tracking)  
**Main File**: `src/pages/write-off/WriteOffPage.tsx`  
**Services**: `src/services/writeOffEngine.ts`, `src/services/writeOffOps.ts`, `src/services/business.ts`  
**Types**: `WriteOff`, `WriteOffExpense`, `WriteOffFollowUp`, `WriteOffImport`, `Recovery`

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **Write-Off Dashboard** | KPI summary & trends | Total WO amount, recovery rate, target vs actual, branch performance, expense breakdown |
| **Write-Off Customer List** | Master registry of WO accounts | View all written-off & pipeline accounts; filter by status; sort by recovery rate; drill-down to customer profile |
| **Write-Off Payment Entry** | Record post-WO recoveries | Search WO account → record payment date, mode (5 types), amount, reference; validates against outstanding |
| **Expense Tracking** | Log legal/recovery costs | Add expense category (Legal, Recovery, Operational); date, amount, payee, voucher; deducted from net recovery |
| **Follow-Up Tracking** | Post-WO contact plan | Record follow-up date, method (6 types: Call, Visit, Notice, Guarantor, Legal, Skip Tracing), outcome, next follow-up |
| **Write-Off Calculator** | Proposal scenario builder | Simulate write-off impact: input proposed amount, see interest/provision/expense projections |
| **Bulk Upload** | CSV import of payments/proposals | Upload CSV; validates each row; reports errors; bulk-applies valid records; audit trail per upload |
| **Proposals & Approvals** | Proposal workflow | View draft/under-review/approved proposals; submit for approval; approve/reject; mark as "Written Off" when executed |

### Step-by-Step Main Actions

#### 1. **Propose a Write-Off**
1. Navigate to **Proposals & Approvals** tab
2. Click **New Proposal** button
3. Fill form:
   - **Loan Account** (dropdown: live, non-WO loans with high DPD)
   - **Write-off Type** (Rescheduling, Restructuring, OTS/Compromise – **currently all map to "Write-off" proposal**)
   - **Proposed Amount** (must be ≤ outstanding)
   - **Reason** (open text: e.g., "Litigation cost not recoverable", "Borrower liquidation proceedings")
   - **Interest Suspense** (amount held back for provision, pre-filled)
   - **Provision Held** (automatically calculated from Outstanding × Provision Rate % from Parameters)
   - **Target Recovery Amount** (% assumption, e.g., 30% of proposed)
4. **Validation**:
   - Loan must be live
   - Outstanding ≥ proposed amount
   - No other pending WO for this loan
5. Record created in `write_offs` collection with:
   - `status: 'Proposed'`
   - `createdAt`, `createdBy` auto-filled
   - `proposedDate: today()`
6. Status transitions: **Proposed → Under Review → Approved → Written Off** (or Rejected at any stage)

#### 2. **Submit & Approve Write-Off Proposal**
1. **Submitter** (RM or Officer):
   - Opens proposal → clicks **Submit for Approval**
   - Status changes to `Under Review`
   - Audit entry: `action: SUBMIT_WO_PROPOSAL`
2. **Approver** (Head Office):
   - Views proposal in Approvals tab
   - Can **Approve** or **Reject**
   - Modal opens:
     - **Approval remarks** (optional notes)
     - **Board reference** (e.g., Board Meeting Ref)
3. **On Approval**:
   - Status → `Approved`
   - `approver`, `approvalDate`, `approvalRemarks`, `boardRef` populated
   - Audit entry: `action: APPROVE_WO_PROPOSAL`
   - Notification pushed to all users
4. **On Rejection**:
   - Status → `Rejected`
   - Audit entry: `action: REJECT_WO_PROPOSAL`
   - Proposal cannot be un-rejected (must create new)

#### 3. **Execute Write-Off (Mark as "Written Off")**
1. After **Approved** status, click **Execute Write-Off** (or **Mark as Written Off**)
2. Modal opens:
   - Confirm execution date (default: today, cannot be future)
   - Review proposed amount, provision, target recovery
3. **System effect**:
   - Status → `Written Off`
   - `simulatedExecutedAt: today()`
   - Loan status updated (if used as trigger in monitoring)
   - Recoveries against this WO now tracked separately (source: "Post Write-off")
4. No automatic journal entries – system is simulated

#### 4. **Record Post-Write-Off Payment**
1. Navigate to **Write-Off Payment Entry** tab
2. Click **New Recovery** (or search WO account)
3. Fill form:
   - **Write-Off Account** (dropdown, filters to Written Off status only)
   - **Payment Date** (must not precede WO execution date)
   - **Mode** (Cash, Cheque, Bank Transfer, Auto-debit, Mobile Banking)
   - **Amount** (must not exceed remaining outstanding balance)
   - **Reference** (e.g., Cheque #, Transaction ID, auto-generated if blank)
   - **Remarks**
4. **Validation**:
   - WO must be Written Off status
   - Date cannot be future or before WO date
   - Amount ≤ remaining outstanding
5. **System effect**:
   - Recovery created in `recoveries` collection with:
     - `source: 'Post Write-off'`
     - `loanId`, `rmId`, `amount`, `date`, `mode`
   - Loan updated: `outstanding` -= payment
   - Audit entry: `action: WRITE_OFF_PAYMENT`
   - Notification: "Post-write-off recovery recorded"
6. Recovery can be **reversed**:
   - Click **Reverse** → confirms balance recalculation
   - `outstanding` restored
   - Recovery deleted from collection
   - Audit entry: `action: REVERSE_WO_PAYMENT`

#### 5. **Track Write-Off Expenses**
1. Navigate to **Expense Tracking** tab
2. Click **New Expense**
3. Fill form:
   - **Write-Off Account** (dropdown)
   - **Category** (Legal costs, Recovery costs, Operational costs)
   - **Date** (must not be future)
   - **Amount**
   - **Payee** (e.g., lawyer firm, vendor)
   - **Voucher #** (manual or auto-generated)
   - **Remarks**
4. **System effect**:
   - Expense created in `write_off_expenses` collection
   - `recordedByName: actor.name`
   - Expense **deducted from net recovery** in dashboard (not from outstanding)
5. Can **delete** expense if recorded in error
6. **Business rule**: Expenses are tracked separately; do not reduce loan balance

#### 6. **Post-Write-Off Follow-Up**
1. Navigate to **Follow-Up Tracking** tab
2. Click **New Follow-Up**
3. Fill form:
   - **Write-Off Account** (dropdown)
   - **Follow-Up Date** (future date – can be rescheduled)
   - **Method** (Phone Call, Field Visit, Notice/Letter, Guarantor Contact, Legal Follow-up, Skip Tracing)
   - **Contact Person** (name: borrower, guarantor, etc.)
   - **Outcome** (open text: e.g., "Promised payment within 30 days", "Contact unavailable")
   - **Next Follow-Up Date** (optional: when to follow up again)
   - **Status** (Scheduled, Completed, No Response, Promise Obtained)
4. **System effect**:
   - Follow-up created in `write_off_followups` collection
   - `officerName: actor.name`
   - Linked to WO account (not to recovery)
5. **Change Status**:
   - Click follow-up → **Mark as Completed**
   - Modal opens to record outcome
   - Status → Completed
   - Audit entry: `action: UPDATE_WO_FOLLOWUP`

#### 7. **Write-Off Dashboard Metrics**
1. **Summary KPIs** (calculated in real-time from `summarizeWriteOffDashboard()`):
   - **Total Written-Off**: Sum of `writeOff.proposedAmount` where status = Written Off
   - **Total Recovery Amount**: Sum of payments against written-off accounts
   - **Recovery Rate %**: (Total Recovered ÷ Total Written-Off) × 100
   - **Target Recovery**: 30% default assumption per WO (or custom `targetRecoveryAmount`)
   - **Target Achievement %**: (Actual Recovered ÷ Total Target) × 100
   - **Active WO Cases**: Count where status = Written Off + remaining > 0
   - **Expenses**: Sum of all expense amounts
   - **Net Recovered**: Total Recovered − Expenses
2. **Branch Performance**:
   - Grouped by `loan.branchId`
   - Shows: written-off count, amount, target, recovered, recovery rate %, expenses
   - Sorted by recovered amount (descending)
3. **Product Distribution**:
   - Grouped by `loan.product`
   - Shows: loan type, count, written-off amount, recovered, recovery rate %
4. **Chart**: Target vs Actual Recovery (bar chart) + Loan Type Distribution (donut)

#### 8. **Bulk Upload Write-Off Payments/Proposals**
1. Navigate to **Bulk Upload** tab
2. Click **Choose File** → select CSV
3. **CSV Format**:
   - For payments: `AccountNo, PaymentDate, Mode, Amount, Reference, Remarks`
   - For proposals: `AccountNo, ProposedAmount, Reason, InterestSuspense`
4. **Validation process**:
   - System parses CSV
   - Each row validated (required fields, data types, loan existence, etc.)
   - Reports: `validRows`, `failedRows`, error details per row
5. **Apply Upload**:
   - Click **Apply** button
   - Processes all valid rows
   - Skips failed rows
   - Updates `write_off_imports` collection with status (Completed / Completed with errors / Failed)
6. **Audit trail**: One entry per upload batch with counts & error log
7. **Result display**:
   - Total rows processed
   - Applied count, failed count
   - Error list (row #, account, error message)

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **WO amount ≤ outstanding** | Validation throws error if proposed > outstanding |
| **No concurrent WO per loan** | Only 1 active proposal allowed; must reject first |
| **WO payment cannot precede WO date** | Validation: payment date ≥ write-off date |
| **Post-WO payment ≤ remaining** | Validation: cannot pay more than balance |
| **Expenses deducted from net recovery** | Calculated in dashboard; does NOT affect loan outstanding |
| **Recovery can be reversed** | Full reversal; updates balance back |
| **Proposal status is 1-way** | Proposed → Under Review → Approved → Written Off (or Reject at any stage) |
| **Target recovery default** | 30% of proposed amount (can be overridden) |
| **Provision rate** | Fetched from Global Parameters (e.g., 50% of outstanding) |
| **Follow-ups are independent** | Multiple follow-ups can be scheduled for same WO; not linked to payments |

### Persistence

- **Collections**:
  - `write_offs` – proposal & execution records
  - `write_off_expenses` – costs (N per WO)
  - `write_off_followups` – contact attempts (N per WO)
  - `write_off_imports` – bulk upload audit (1 per upload)
  - `recoveries` – payments (linked via `source: 'Post Write-off'`)
  - `loans` – updated: `outstanding`, `status` (derived)
- **Storage**: LocalStorage
- **Audit**: Every create/update/delete in `audit_logs`
- **Simulated Parts**: 
  - No journal entry generation
  - No provision accounting
  - Recovery proceeds are **simulated** (purely tracking)

---

## COLLATERAL SECURITY

**Module**: 10 (Security Register, Valuation Tracking, Insurance Management)  
**Main File**: `src/pages/collateral/CollateralPage.tsx`  
**Services**: `src/services/collateralEngine.ts`, `src/services/collateralOps.ts`  
**Types**: `Collateral`, `CollateralValuation`

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **Security Dashboard** | Portfolio summary | Total market value, FSV, portfolio coverage %, insurance breakdown, valuation due alerts |
| **Security List** | Master security register | View all collaterals; filter by type/status/loan; drill-down to details; edit/valuate |
| **Add Security** | Register new collateral | Link to loan, enter property details, valuation, insurance, mortgage type, status |
| **Add BB Valuation Security** | Periodic re-valuation | Record BB-compliant valuation (Bangladesh Bank circular), compare to initial, assess FSV change |
| **Insurance Expiry Dashboard** | Insurance management | Track 5 insurance statuses (Active, Expiring ≤60d, Expiring 61–90d, Expired, Not insured); alerts for action |

### Step-by-Step Main Actions

#### 1. **Register a New Collateral/Security**
1. Navigate to **Add Security** tab
2. Click **Register New Security**
3. Fill form:
   - **Loan Account** (dropdown, live loans only)
   - **Security Type** (dropdown, e.g., "Residential Property", "Commercial Land", "Vehicle", "Plant & Machinery")
   - **Description** (property address, asset details)
   - **Owner Name** (borrower or co-borrower)
   - **Location** (address, district)
   - **Market Value (₹)** (initial valuation)
   - **Forced Sale Value (₹)** (recovery value at distress sale)
   - **Valuation Date** (date of initial valuation)
   - **Valuer Name** (BB-compliant vendor)
   - **Mortgage Type** (e.g., "First mortgage", "Second mortgage", "Lien")
   - **Lien Status** (Registered / Pending / Released)
   - **Insurance**:
     - Policy #
     - Issue date
     - Expiry date
     - Company
     - Insured value
     - Reminder enabled Y/N
     - Reminder days before expiry (default: 30)
4. **Validation**:
   - Loan must exist and be live
   - Market value ≥ 0
   - Valuation date must be valid & not future
5. Record created in `collaterals` collection with:
   - `status: 'Held'` (default)
   - `valuationCount: 1`
   - `nextValuationDate: valuationDate + 36 months` (default validity)

#### 2. **Record Periodic BB Valuation**
1. Navigate to **Add BB Valuation Security** tab
2. Click **New Valuation**
3. Fill form:
   - **Security** (dropdown, filters to held securities)
   - **Valuation Type** (dropdown: Initial, BB Periodic Valuation, Re-valuation (Recovery/Auction), Forced Sale Assessment)
   - **Valuation Date** (date of re-assessment)
   - **Next Valuation Date** (usually date + 36 months)
   - **Market Value (₹)** (re-assessed value)
   - **Forced Sale Value (₹)** (recovery value at this valuation)
   - **Vendor** (BB-enlisted valuer; must match security type category)
   - **BB Enlistment Ref** (reference #, validates BB compliance)
   - **BB Compliant** (Y/N checkbox)
   - **Remarks**
4. **Validation**:
   - Collateral must exist and status = Held
   - Valuation date must not be future
   - Vendor must have matching category
5. **System effect**:
   - New record in `collateral_valuations` collection
   - `valuationNo: (previous max + 1)`
   - Collateral updated:
     - `valuationCount: +1`
     - `marketValue: new value`
     - `forcedSaleValue: new FSV`
     - `valuationDate: new date`
     - `nextValuationDate: (new date + 36 months)`

#### 3. **Insurance Expiry Dashboard**
1. Navigate to **Insurance Expiry Dashboard** tab
2. **Display logic**:
   - Shows all collaterals with status = "Held" or "Under Auction"
   - **Insurance Status Classification**:
     - **Active**: Expiry > 90 days in future
     - **Expiring (≤60d)**: Expiry ≤ 60 days in future
     - **Expiring (61–90d)**: Expiry 61–90 days in future
     - **Expired**: Expiry date in past
     - **Not insured**: No `insuranceExpiry` date
3. **Columns displayed**:
   - Security type, owner, borrower, loan account
   - Current insurance policy #, expiry date, days left
   - Insurance company, insured value
   - Action buttons: Renew, Update, Acknowledge Alert
4. **Action: Renew Insurance**
   - Click **Renew** button
   - Modal opens:
     - New policy #
     - New issue date
     - New expiry date
     - Insurance company
     - Insured value
   - Collateral updated with new dates
5. **Action: Acknowledge Alert**
   - Click **Acknowledge** → modal opens
   - Record alert acknowledged by user, acknowledgment date, note
   - Alert suppressed (until renewal)

#### 4. **Security Dashboard KPIs**
1. **Summary metrics**:
   - **Total Securities**: Count of all collaterals
   - **Held Securities**: Count where status = "Held"
   - **Total Present Market Value**: Sum of `marketValue` for held securities
   - **Total Forced Sale Value**: Sum of `forcedSaleValue` for held securities
   - **Portfolio Coverage %**: (Total FSV ÷ Total Loan Exposure) × 100
   - **Insurance Breakdown**:
     - Active (>90d): count
     - Expiring (≤60d): count (urgent)
     - Expiring (61–90d): count
     - Expired: count
     - Not insured: count
   - **Re-valuation Due Count**: Securities where next valuation date ≤ today

2. **Charts**:
   - **Insurance Status Pie**: Shows distribution of above statuses
   - **Security Type Bar**: Count & market value by type
   - **Coverage Bands**: Loans grouped by coverage ratio (Shortfall, Under-secured, Adequately secured, Over-secured)

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **Valuation must not be future date** | Validation throws error |
| **Forced Sale Value ≥ 0** | No negative valuations allowed |
| **Insurance expiry drives alerts** | Classification based on days to expiry |
| **Valuation validity = 36 months** | Configurable via `COL_VALUATION_VALIDITY` parameter |
| **BB-compliant flag optional** | For tracking audit compliance |
| **Security cannot be released until all recoveries posted** | Manual status change to "Released" (business control) |
| **Multiple valuations per security allowed** | Tracked in separate collection with sequence # |
| **Lien status** (Registered/Pending/Released) | Manual tracking – not auto-updated |

### Persistence

- **Collections**:
  - `collaterals` – main security register (1+ per loan)
  - `collateral_valuations` – valuation history (N per collateral)
- **Storage**: LocalStorage
- **Audit**: Every create/update in `audit_logs`
- **Derived Fields**:
  - `valuationCount` updated on each new valuation
  - `nextValuationDate` auto-set
  - `insuranceStatus` calculated from `insuranceExpiry` vs today

---

## ANALYTICS & REPORTING

**Modules**: 2 (Head Office / Regional / Branch analytics), 11 (Report Center & Saved Reports)  
**Main File**: `src/pages/analytics/AnalyticsPage.tsx`  
**Services**: `src/services/analyticsEngine.ts`, `src/services/reportEngine.ts`  
**Types**: `SavedReport`, `DpdSnapshot`

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **Head Office Dashboard** | Org-level KPIs | Total portfolio, DPD distribution, recovery status, region comparison, upcoming milestones |
| **Regional Office Dashboard** | Region-level KPIs | Region portfolio, branch comparison, RM performance, recovery targets |
| **Branch Dashboard** | Branch-level KPIs | Branch portfolio, RM-wise breakdown, task pending, collection targets |
| **Report Center** | Custom report builder | Select scope (HO/Region/Branch), filters (product, borrower type, DPD), groupings, export to CSV |
| **Saved Reports** | Manage custom reports | List saved reports; run again with same filters; delete; export; schedule (simulated) |

### Step-by-Step Main Actions

#### 1. **View Head Office Dashboard**
1. Navigate to **Analytics → Head Office** tab
2. **Display components**:
   - **KPI Cards**:
     - Total portfolio outstanding
     - Total overdue
     - Weighted-average DPD
     - Overall recovery rate %
     - Target achievement %
     - Write-off pipeline
   - **DPD Distribution Chart** (stacked bar or histogram):
     - Buckets: 0–30, 31–60, 61–90, 91–180, 180+
     - Shows count & % of loans in each bucket
   - **Classification Breakdown** (pie chart):
     - Standard, SMA, Sub-Standard, Doubtful, Bad/Loss
     - % of portfolio & exposure
   - **Recovery Status Distribution**:
     - Regular Follow-up, PTP Active, Under Legal Action, Settled, Written Off, etc.
   - **Region Comparison Table**:
     - Region name, portfolio count, outstanding, overdue, avg DPD, recovery %
     - Sortable by any column
   - **Top 10 RM Rankings**:
     - RM name, branch, collection this month, target, achievement %
   - **Upcoming Milestones**:
     - Next hearings (legal cases) in 7 days
     - Insurance expiries in 30 days
     - Collateral re-valuations due

#### 2. **Regional Dashboard**
1. Navigate to **Analytics → Regional Office** tab
2. **Filter**: Select region (dropdown)
3. **Display**:
   - **Summary KPIs for region**:
     - Region portfolio, overdue, avg DPD, recovery rate
     - Comparison to organization average
   - **Branch Comparison Table**:
     - Branch name, portfolio, overdue, DPD, recovery %
     - Sorted by DPD (highest first)
   - **RM Performance**:
     - RM name, branch, accounts assigned, recoveries this month, target, %
   - **Recovery Status Breakdown** for region
   - **DPD trend** (if historical snapshots available)

#### 3. **Branch Dashboard**
1. Navigate to **Analytics → Branch** tab
2. **Filter**: Select branch (dropdown)
3. **Display**:
   - **Branch-level KPIs**
   - **RM-wise breakdown table**:
     - RM name, accounts, overdue, DPD, collection this month, target, %
   - **Account status breakdown**:
     - Active, Restructured, Settled, Written Off
   - **Task pending**:
     - Open calls scheduled, pending visits, PTP due, legal follow-ups
   - **Collections trend** (simulated) line chart: last 12 months

#### 4. **Report Center – Custom Report Builder**
1. Navigate to **Analytics → Report Center** tab
2. **Step 1: Select Scope**
   - Radio: **Head Office / Region / Branch**
   - If Region/Branch: dropdown to select specific
3. **Step 2: Choose Filters** (all optional)
   - **DPD Range**: Min–Max days
   - **Classification**: Checkboxes (Standard, SMA, Sub-Standard, etc.)
   - **Product**: Checkboxes (Home Loan, Auto, Personal, etc.)
   - **Borrower Type**: Checkboxes (Corporate, SME, Retail, Cards)
   - **Recovery Status**: Checkboxes (Regular, PTP Active, Legal, etc.)
   - **Loan Size**: Dropdown (< 1 Lac, 1–10 Lac, 10 Lac–1 Cr, > 1 Cr)
   - **Branch/RM**: Dropdown
4. **Step 3: Choose Grouping** (optional)
   - **Group by**: Product / Borrower Type / Classification / RM / Branch / Recovery Status
   - Shows aggregates (count, sum outstanding, overdue, avg DPD) per group
5. **Step 4: Choose Display**
   - **Top N**: Show top 5 / 10 / 25 (by outstanding)
   - **Sort**: By count / outstanding / DPD / recovery % (ascending/descending)
6. **Step 5: Run Report**
   - Click **Generate Report** button
   - System builds in-memory dataset from `loans`, `customers`, `recoveries`
   - **Result display**:
     - Summary row: total loans, total outstanding, total recovery, avg DPD, recovery %
     - Grouped rows (if grouping selected): subtotals per group
     - Detail rows (if no grouping): individual loans with account, borrower, DPD, overdue, recovery %, status
7. **Export**:
   - Click **Export to CSV** button
   - Downloads file: `report_HO_2024-12-06.csv`

#### 5. **Save & Re-run Report**
1. After generating report, click **Save This Report**
2. Modal opens:
   - **Report Name** (e.g., "HO December – High DPD accounts")
   - **Description** (optional)
3. Record created in `saved_reports` collection with:
   - `name`, `reportType`, `description`
   - Filters saved: `from`, `to`, `classification`, `product`, `borrowerType`, `dpdBucket`, `branchId`, `rmId`, etc.
4. **Re-run saved report**:
   - Navigate to **Saved Reports** tab
   - Click report name → system re-runs with same filters
   - Can **Edit filters** before re-running
5. **Delete saved report**:
   - Click delete icon → confirms
   - Removed from `saved_reports` collection

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **DPD must be non-negative** | Validation in report filter |
| **Report scope is mandatory** | Cannot generate without selecting HO/Region/Branch |
| **Historical DPD tracking** | Snapshots stored (optional); dashboards show current state if no history |
| **Recovery rate = recoveries ÷ outstanding** | Calculated at report run time |
| **Grouping is optional** | Report can show detail without grouping |
| **Filters are AND logic** | All selected criteria must match (not OR) |

### Persistence

- **Collections**:
  - `saved_reports` – stored report definitions (name, filters, description)
  - `dpd_history` (optional) – point-in-time DPD snapshots for historical tracking
- **Storage**: LocalStorage
- **Simulated Parts**:
  - Report data is **in-memory** calculation at run time
  - No background job scheduling (simulated)
  - No scheduled email delivery

---

## AI BOT & NOTIFICATIONS

**Module**: 8 (Automated outreach, campaign management, repayment probability scoring, notification center)  
**Main File**: `src/pages/ai-notifications/AiNotificationsPage.tsx`  
**Services**: `src/services/botEngine.ts`, `src/services/botOps.ts`  
**Types**: `BotCampaign`, `BotCallLog`, `RepaymentScore`, `AppNotification`

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **AI BOT Dashboard** | Campaign summary | Total campaigns, calls sent, delivery rate, PTP rate, top 3 campaigns, success metrics |
| **Voice Call Campaigns** | BOT call outreach | Create/manage SMS/voice campaigns; set DPD range, segment, schedule; monitor delivery |
| **SMS Campaigns** | SMS outreach | Similar to voice; template-based; delivery status tracking |
| **Repayment Probability** | AI risk scoring | Algorithm-based scores (High/Medium/Low band); behavior indicators; suggested SMS; recommended channel |
| **Call Outcome History** | Bot call logs | View all simulated bot calls; filter by outcome, campaign, loan; drilldown to call details |
| **Notification Centre** | App notifications | Real-time alerts (Info, Warning, Critical); mark as read; filter by type |
| **AI Risk & Assistant** | AI insights | Suggested actions, early warning indicators, borrower health summary (simulated) |

### Step-by-Step Main Actions

#### 1. **Create a Voice BOT Campaign**
1. Navigate to **Voice Call Campaigns** tab
2. Click **New Campaign**
3. Fill form:
   - **Campaign Name** (e.g., "Dec High-DPD Outreach")
   - **Language** (Bangla / English / Bilingual)
   - **DPD Range** (Min–Max, e.g., 60–180)
   - **Target Mode**:
     - **Segment**: Auto-select by DPD, borrower type, classification, branch
     - **Selected Borrowers**: Manual list of loan accounts
   - **Filter options** (if Segment mode):
     - Borrower Segment (Corporate, SME, Retail, Cards)
     - Classification (Standard, SMA, etc.)
     - Branch (dropdown)
   - **Voice Script** (pre-filled template, editable):
     - English default: "Hello {{customerName}}. This is an automated reminder…"
     - Bangla default: "আসসালামু আলাইকুম…"
     - Variables: `{{customerName}}`, `{{accountNo}}`, `{{overdueAmount}}`, `{{dpd}}`, `{{rmName}}`, `{{rmPhone}}`
   - **Template ID** (links to message template)
   - **Schedule**:
     - **Start time** (date+time, cannot be past)
     - **Daily frequency cap** (default: 500 calls/day)
     - **Respect holidays** (Y/N)
   - **Retry policy**:
     - Max retries (e.g., 3)
     - Retry interval (minutes)
     - Retry on statuses (No Answer, Busy)
   - **Blackout hours** (optional: skip calls 22:00–06:00)
4. **System calculates**:
   - Target audience (number of loans matching criteria)
   - Estimated duration at daily cap
5. **Validation**:
   - Start time must not be past
   - DPD range must be valid
   - Minimum 1 target borrower
6. Record created in `bot_campaigns` collection:
   - `status: 'Draft'`
   - `channel: 'BOT Call'`
   - `totalTargets: count(audience)`
   - `sent: 0, delivered: 0, failed: 0, answered: 0`

#### 2. **Schedule & Launch Campaign**
1. **Campaign in Draft**:
   - Click **Edit** to modify
   - Buttons: Preview, Test (send to 1 borrower), Delete
2. **Ready to Launch**:
   - Click **Schedule** button
   - Status → `Scheduled`
   - `scheduledAt: datetime`
3. **Manual Launch** (immediate):
   - Click **Start Now** button
   - Status → `Running`
   - `startedAt: now()`
   - System begins simulated call dispatch
4. **During Running**:
   - Calls simulated at configured daily rate
   - Each call → record in `bot_call_logs`
   - Campaign metrics update in real-time: `sent`, `delivered`, `failed`, `answered`, `promisedCount`
5. **End Campaign**:
   - Click **Stop** or wait for all targets exhausted
   - Status → `Completed` (or `Paused` if manually stopped)
   - `stoppedAt: now()`
6. **Pause & Resume**:
   - Click **Pause** → status = `Paused`
   - Resume from pause → status = `Running`

#### 3. **Repayment Probability Algorithm**
1. **Input**:
   - Loan data (outstanding, overdue, DPD, classification)
   - Customer data (borrower type, risk grade)
   - Historical PTPs (count kept, count broken)
   - Call history (contact rate %)
   - BOT call history (answer rate %)
   - Recovery history (days since last payment)
   - Legal cases (open case? Y/N)
   - Recent sentiment (from calls/PTPs)

2. **Score Calculation** (starting: 74, clamped 5–96):
   - **DPD penalty**: −Min(36, DPD × 0.13)
     - If DPD ≥ 180: add driver "High delinquency"
     - If DPD ≤ 45: add driver "Early delinquency"
   - **Broken PTP penalty**: −Min(24, count × 9)
     - If broken > 0: add driver "X broken promises"
     - If kept > 0: +10, add driver "Consistent track record"
   - **Recent payment bonus**:
     - If days since < 30: +12, add driver
     - If days since 30–60: +5
     - If days since > 120: −8
     - If no history: −7
   - **Contact rate bonus**:
     - If rate ≥ 65%: +7, add driver
     - If rate < 35%: −8
   - **BOT answer rate**: If ≥ 60%: +4
   - **Overdue ratio penalty**:
     - If overdue/outstanding ≥ 65%: −9
     - If legal case open: −5
     - Add driver: "High overdue ratio" or "Active litigation"
   - **Classification penalty**:
     - Bad/Loss: −18
     - Doubtful: −12
     - Sub-Standard: −6

3. **Band Classification**:
   - Score ≥ 70: **High** repayment probability
   - Score 50–69: **Medium**
   - Score < 50: **Low**

4. **Suggested SMS** (template-based, varies by band):
   - **High band**: "Dear {{customerName}}, thanks for your consistent payments. Your {{product}} account is in good standing. For any assistance, contact {{rmName}} at {{rmPhone}}."
   - **Medium band**: "Hello {{customerName}}, your {{product}} account has an overdue balance. Please arrange payment to avoid complications. Contact {{rmName}}."
   - **Low band**: "Urgent: Your {{product}} account ({{accountNo}}) is significantly overdue. Immediate payment required to avoid legal action. Contact: {{rmName}} {{rmPhone}}."

5. **Recommended Channel**:
   - High band: "SMS"
   - Medium band: "BOT Call"
   - Low band: "RM Follow-up" (escalate to human)

6. **Record stored** in `repayment_scores` collection with:
   - `probabilityPct: score` (0–100)
   - `band`: 'High' / 'Medium' / 'Low'
   - `behaviorIndicators`: {...drivers, indicators...}
   - `drivers`: [array of reasons]
   - `suggestedSmsEn`, `suggestedSmsBn`
   - `recommendedChannel`

#### 4. **View Repayment Probability Dashboard**
1. Navigate to **Repayment Probability** tab
2. **Display**:
   - **Gauge charts** (3 pie/donut):
     - High: count & % of portfolio
     - Medium: count & %
     - Low: count & %
   - **Summary table**:
     - Loan account, borrower, DPD, score, band, recommended channel
   - **Filter**: By band, borrower type, branch
3. **Drill-down**:
   - Click account → shows:
     - Detailed score breakdown
     - 10 key behavior indicators
     - Drivers of low/high probability
     - Suggested SMS (Bangla & English)
     - Next suggested action

#### 5. **Notification Centre**
1. Navigate to **Notification Centre** tab
2. **Display**:
   - List of system notifications (newest first)
   - Each notification shows:
     - Title, message, type badge (Info/Warning/Critical/Success)
     - Timestamp (relative: "2 hours ago")
     - Read Y/N indicator
     - Action link (route: e.g., `/write-off/customers/{id}`)
3. **Mark as Read**:
   - Click notification → opens details → click "Mark as read"
   - Or bulk action: **Mark all as read**
4. **Notification Types**:
   - **Info**: New feature available, report generated
   - **Warning**: Insurance expiring, PTP due, hearing upcoming
   - **Critical**: Write-off overdue, legal judgment, geofence breach
   - **Success**: Recovery posted, proposal approved, campaign completed

#### 6. **AI Risk & Assistant (Simulated Insights)**
1. Navigate to **AI Risk & Assistant** tab
2. **Display**:
   - **Suggested actions** (top 10 based on early warning rules):
     - "Contact X borrowers with 150+ DPD no contact for 30+ days"
     - "File legal case for 5 accounts ready for suit"
     - "Review 3 accounts with broken PTP + legal case"
   - **Early warning indicators**:
     - Accounts nearing legal action threshold
     - Collections dip vs target
     - High-risk new delinquencies
   - **Borrower health heatmap** (simulated):
     - Green: Good health
     - Yellow: At-risk
     - Red: High risk / escalation

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **Campaign must have start date** | Cannot be past; validation enforces |
| **DPD range must be valid** | Min ≤ Max; validation enforces |
| **Target audience minimum 1** | Error if no borrowers match criteria |
| **Bot call status auto-generated** | Based on simulated call outcome probability |
| **Repayment score clamped 5–96** | Never goes outside range |
| **Suggested SMS includes variables** | Pre-filled with account data |
| **Campaign can only transition forward** | Draft → Scheduled → Running → Completed/Paused |
| **Calls never actually sent** | Fully simulated; no telecom gateway connected |
| **Bot outcome is deterministic** | Based on loan data + RNG seed (simulated) |

### Persistence

- **Collections**:
  - `bot_campaigns` – campaign definitions & metrics
  - `bot_call_logs` – simulated call records (N per campaign)
  - `repayment_scores` – risk scores (1 latest per loan)
  - `notifications` – app alerts (audit trail)
- **Storage**: LocalStorage
- **Simulated Parts**:
  - No actual SMS/voice gateway connected
  - Call outcomes, delivery status, borrower responses all simulated
  - No external ML service used (rule-based scoring only)

---

## REMINDER HISTORY

**Module**: 14 (Unified Communication Log with reminders & manual dispatch)  
**Main File**: `src/pages/reminder-history/ReminderHistoryPage.tsx`  
**Services**: `src/services/reminders.ts`, part of botOps  
**Types**: `Reminder`, `UnifiedCommLog`, `MessageTemplate`, `CommRule`

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **Dashboard** | Reminder KPIs | Total sent, delivered, opened, failed, today count, delivery rate %, response rate % |
| **Per-Borrower View** | Filter reminders by customer | Search borrower → shows all reminders sent to that customer; drill-down to details |
| **Branch View** | Branch-level reminder metrics | Select branch → shows aggregate metrics, top borrowers, channel breakdown |
| **Head Office View** | Org-level reminder tracking | Total reminders, delivery status distribution, channel breakdown, regional comparison |
| **Manual Dispatch** | Send reminders on-demand | Select template + borrower list → dispatch immediately; track results |
| **Template Center** | Manage SMS/Email/BOT templates | Create/edit templates; preview with sample data; test dispatch |
| **Communication Rules** | Automated trigger rules | Define rules: if DPD > 90 → send SMS; if PTP broken → send email (simulated scheduler) |
| **Reminder Detail Drawer** | View individual reminder | Shows full content, delivery status, borrower response, gateway name, timestamps |

### Step-by-Step Main Actions

#### 1. **Manual Reminder Dispatch**
1. Navigate to **Manual Dispatch** tab (or click button on Dashboard)
2. **Step 1: Select Template**
   - Dropdown: filters to active templates
   - Shows template name, channel (SMS/Email/BOT), subject, preview
   - Can edit template content (optional) before dispatch
3. **Step 2: Select Recipients**
   - **Mode A**: Upload CSV (Account #, borrower name) or paste list
   - **Mode B**: Manual entry (borrower by borrower)
   - **Mode C**: Smart select (pre-filter by DPD range, branch, borrower type)
4. **Step 3: Customization** (optional)
   - Add extra recipients (guarantor email, branch manager CC)
   - Override sender name, reply-to, subject
   - Add attachment (simulated: Statement, Demand Notice, Repayment Schedule PDF)
   - Set retry policy (max retries if failed)
5. **Step 4: Review & Send**
   - Click **Send Now** button
   - System creates `Reminder` record for each recipient:
     - Builds message by substituting variables ({{customerName}}, {{accountNo}}, etc.)
     - Calls `dispatchReminders(loans, template, 'Manual')`
   - **Dispatch result**:
     - Each reminder assigned status (Delivered, Sent, Pending, Failed, Opened)
     - Failure reason recorded if applicable
     - System simulates gateway response
   - Toast notification: "X reminders sent; Y delivered, Z failed"
6. **Post-dispatch**:
   - Each reminder shown in Reminder History with status
   - Can **Retry failed** reminders (button appears)
   - Can **Resend to** specific borrower

#### 2. **View Reminder History**
1. Navigate to **Reminder History** tab (default view)
2. **Display**:
   - Table of all reminders (newest first)
   - Columns:
     - Sent At (timestamp)
     - Loan Account / Borrower (linked to loan/borrower record)
     - Region / Branch
     - Channel (SMS, Email, BOT Call icon)
     - Status (Delivered, Sent, Pending, Failed, Opened – color-coded)
     - Gateway Name
     - Response (borrower reply, if any)
     - Actions (View details, Retry, Resend)
3. **Filters**:
   - **By Status**: Delivered, Sent, Pending, Failed, Opened, (All)
   - **By Channel**: SMS, Email, BOT Call
   - **By Source**: Manual, Scheduler, Campaign
   - **By Date Range**: Today, Last 7 days, Last 30 days, Custom
   - **By Region / Branch**: Dropdown
4. **Search**:
   - Type: account #, borrower name, gateway name
5. **Export**:
   - Click **Export to CSV** → downloads reminder_history_2024-12-06.csv

#### 3. **View Individual Reminder Details**
1. Click reminder row → **Detail Drawer** opens (right side)
2. **Displays**:
   - **Header**: Loan account, borrower, branch, timestamp
   - **Delivery Info**:
     - Channel, status, sent at, delivered at (if applicable)
     - Failure reason (if Failed status)
     - Gateway name & reference
   - **Content**:
     - Full message text (with variables substituted)
     - For Email: subject, body, attachment type (if any)
   - **Recipient Info**:
     - Phone # or email address
     - Delivery confirmation (if Email/SMS)
   - **Response** (if applicable):
     - Borrower response text
     - Response time
     - Opened date (if Email)
   - **Audit**:
     - Created by (user name)
     - System/manual indicator
3. **Actions**:
   - **Retry**: Re-send to gateway (button appears if Failed)
   - **Resend**: Create new reminder for same borrower (new timestamp)
   - **Mark as Opened**: Manual override (if Email/BOT)
   - **Delete**: Remove reminder record (soft delete)

#### 4. **Template Management**
1. Navigate to **Communication Rules → Template Center** (or Administration → Message Templates)
2. **List templates**:
   - Channel (SMS, Email, BOT Call)
   - Language (Bangla, English, Bilingual)
   - Status (Active, Inactive)
   - Usage count (how many times sent)
3. **Create template**:
   - Click **New Template**
   - Fill form:
     - **Name** (e.g., "DPD 60+ Courtesy Reminder")
     - **Channel** (dropdown)
     - **Language**
     - **Subject** (for Email/BOT)
     - **Body** (text with {{variables}})
     - **Status** (Active/Inactive)
   - **Variables available**:
     - {{customerName}}, {{accountNo}}, {{overdueAmount}}, {{outstanding}}, {{dpd}}, {{dueDate}}, {{branchName}}, {{rmName}}, {{rmPhone}}
   - **Preview**: Shows sample rendered message with test data
4. **Test template**:
   - Click **Test Send** → modal opens
   - Select test borrower
   - System sends actual reminder to that borrower
   - Result shown: Delivered / Sent / Failed
5. **Edit template**:
   - Click template → opens form
   - Can edit any field
   - Updates affect future sends (not past reminders)
6. **Activate/Deactivate**:
   - Toggle status (button on list)
   - Inactive templates cannot be used for dispatch

#### 5. **Automated Communication Rules** (Scheduler-based, Simulated)
1. Navigate to **Communication Rules** tab
2. **Display**: List of configured rules
3. **Create rule**:
   - Click **New Rule**
   - Fill form:
     - **Name** (e.g., "90+ DPD SMS alert")
     - **Trigger Type** (DPD Threshold, PTP Due Today, PTP Broken, Insurance Expiring, Hearing Upcoming, Manual/Campaign)
     - **Min/Max DPD** (e.g., 90–179)
     - **Channel** (SMS, Email, BOT Call)
     - **Template** (dropdown)
     - **Frequency** (Once, Daily, Weekly)
     - **Status** (Active/Inactive)
     - **Gateway** (auto-detected from channel)
     - **Filters** (optional):
       - Borrower segment (Corporate, SME, Retail)
       - Classification (Standard, SMA, etc.)
       - Branch/Region
     - **Email-specific options** (if Email channel):
       - Recipient scope (Borrower primary email / Borrower + RM CC / Borrower + Guarantor + Branch Manager)
       - Format (HTML, Plain Text)
       - Attachment type (None, Statement, Demand Notice, Schedule)
     - **BOT Call-specific options** (if BOT channel):
       - Language (Bangla, English, Bilingual)
       - Daily frequency cap (e.g., 500 calls)
       - Max retries (3)
       - Retry interval (10 minutes)
       - Blackout hours (22:00–06:00)
   - **System effect**:
     - Rule created in `comm_rules` collection
     - Status = Active (can be toggled)

4. **How rules work** (Simulated scheduler):
   - System has background job that checks rules at intervals
   - When rule condition met (e.g., loan DPD crosses 90):
     - Matching loans identified
     - Template rendered for each
     - Reminder record created with `source: 'Scheduler'`
     - Gateway called (simulated)
   - **Audit trail**: Job run logged in `job_runs` collection

#### 6. **Dashboard Metrics**
1. Navigate to **Dashboard** tab
2. **Summary cards**:
   - **Total Sent**: Count of all reminders
   - **Delivery Rate %**: (Delivered + Opened) ÷ Total × 100
   - **Response Rate %**: Count with `borrowerResponse` ÷ Delivered × 100
   - **Failed Count**: Count with status = Failed
   - **Today**: Count sent on current date
3. **Visualizations**:
   - **Status Breakdown Pie**: Delivered, Sent, Pending, Failed, Opened
   - **Channel Breakdown Bar**: SMS sent, Email sent, BOT sent
   - **Delivery Trend Line**: Last 30 days (if historical data)
   - **Response Heatmap**: By hour of day (when responses received)

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **Reminder requires template** | Cannot dispatch without template |
| **Template must be Active** | Cannot send via inactive template |
| **Gateway must be Active** | Dispatch fails if no active gateway for channel |
| **Borrower email/phone required** | Auto-populated from customer record; can be overridden |
| **Delivery status is simulated** | No actual SMS/email sent; status generated locally |
| **Retry on Failed** | Can only retry if status = Failed; each retry increments counter |
| **Variables must be valid** | Unrecognized {{variable}} left as-is in message |
| **Communication rules are opt-in** | Active status must be explicitly set |
| **Source tracking** | Manual, Scheduler, Campaign source distinguished in audit |

### Persistence

- **Collections**:
  - `reminders` – reminder records (N per template dispatch)
  - `unified_comm_logs` – unified log of all communication (N total)
  - `templates` – message templates (maintained in Administration)
  - `comm_rules` – automated trigger rules
  - `gateways` – SMS/Email/BOT provider configurations
- **Storage**: LocalStorage
- **Simulated Parts**:
  - No actual SMS/email/voice delivery
  - Status & response are **simulated** via RNG
  - Scheduler job is **not running** (manual dispatch only in demo)
  - Failure rates, delivery times, borrower responses all deterministic (seeded RNG)

---

## DOCUMENTATION / INFORMATION MANAGEMENT

**Module**: 11 (Borrower Directory, Document Repository, Expiry Alerts, Recovery Timeline)  
**Main File**: `src/pages/documentation/DocumentationPage.tsx`  
**Services**: `src/services/infoEngine.ts`, `src/services/infoOps.ts`  
**Types**: `Customer`, `DocumentRecord`, `Loan`, `Guarantor`, `Collateral`, `Visit`, `CallLog`, etc.

### Screens / Tabs

| Tab | Purpose | Key Features |
|-----|---------|--------------|
| **Borrower Directory** | Master customer list | All borrowers; search, filter by type/risk; view 360° profile; manage contacts |
| **Document Repository** | DMS simulation | Upload, categorize, tag, version documents; track expiry; link to loan/case/collateral; download |
| **Expiry Alerts** | Deadline management | Documents, insurance, trade license, KYC expiring within 60 days; acknowledge alerts; drill-down to records |
| **Recovery Activity Timeline** | Account history | For 1 loan: show all interactions (calls, visits, PTPs, recoveries, documents, court events) in chronological order |

### Step-by-Step Main Actions

#### 1. **View Borrower Directory**
1. Navigate to **Borrower Directory** tab
2. **Display**:
   - Table of all customers (paginated, 50 per page)
   - Columns:
     - CIF (Customer ID)
     - Borrower Name (linked to Borrower 360)
     - Borrower Type (Corporate, SME, Retail, Cards)
     - Risk Grade (Low, Medium, High, Critical)
     - Live Loans (count)
     - Total Outstanding (₹)
     - Max DPD (highest DPD across all loans)
     - Worst Classification (highest classification reached)
     - KYC Status (Verified, Pending Review, Expired, Incomplete)
   - Sorted by: Max DPD (default), or selectable
3. **Filters**:
   - **By Borrower Type**: Corporate, SME, Retail, Cards
   - **By Risk Grade**: Low, Medium, High, Critical
   - **By KYC Status**: Verified, Pending Review, Expired, Incomplete
   - **By Max DPD Range**: 0–30, 31–90, 91–180, 180+
4. **Search**:
   - Type: CIF, name, TIN, NID, phone, email
   - Autocomplete suggestions
5. **Drill-down**:
   - Click borrower row → **Borrower 360 Profile** opens (new page or modal)

#### 2. **Borrower 360 Profile**
1. **View**: After clicking borrower
2. **Sections**:
   - **Borrower Overview**:
     - Name, CIF, Borrower type, Risk grade, Contact (phone, email)
     - Business name, business type, address, district
     - KYC status, PEP (Politically exposed person) Y/N
   - **Financial Snapshot**:
     - Total loans (count), total outstanding, total overdue, max DPD
     - Worst classification, recovery status
     - Monthly target (if RM assigned), collection this month
   - **Loans Table**:
     - Account #, product, sanction amount, outstanding, DPD, classification, recovery status
     - Each row linked to Loan Details
   - **Guarantors Section** (if applicable):
     - Guarantor name, relation, guarantee type (Personal, Corporate, Third-party mortgagor)
     - Net worth, guarantee amount, KYC status
   - **Documents Section** (sample):
     - Document title, category, uploaded date, expiry date (if any)
     - Link to Document Repository for more
   - **Recent Activity** (last 30 days):
     - Calls, visits, PTPs, recoveries, court events
     - Timeline format with icons

3. **Actions**:
   - **Edit Profile**: Update customer details (name, contact, address, KYC status, PEP flag, etc.)
   - **Add Guarantor**: Add new guarantor record
   - **Upload Document**: Link document to borrower
   - **Record Interaction**: Create manual call log / visit / PTP

#### 3. **Document Repository**
1. Navigate to **Document Repository** tab
2. **Display**:
   - Table of all documents (paginated)
   - Columns:
     - Title (linked to details)
     - Category (Loan Documents, Security Documents, Valuation, Insurance, Legal, KYC, Policy)
     - Type (Sanction Letter, Mortgage Deed, Valuation Report, etc. – specific to category)
     - Linked To (Borrower name, Loan account, Case #, Collateral type – cross-reference)
     - Uploaded Date
     - Version
     - Status (Draft, Active, Archived)
     - Expiry Date (if applicable)
     - Expiry Status (Valid, Expiring soon, Expired, No expiry)
   - Sort by: Uploaded date (newest first), expiry date, category
3. **Filters**:
   - **By Category**: Loan, Security, Valuation, Insurance, Legal, KYC, Policy
   - **By Status**: Draft, Active, Archived
   - **By Expiry**: Valid, Expiring soon, Expired, No expiry
   - **By Type** (dropdown, filtered to selected category)
4. **Search**:
   - Document title, description, tags
5. **Upload Document**:
   - Click **Upload Document** button
   - Form opens:
     - **Title** (e.g., "Mortgage Deed – Property XYZ")
     - **Category** (dropdown)
     - **Type** (dropdown, filtered to category)
     - **Borrower** (optional: link to customer)
     - **Loan Account** (optional: link to loan)
     - **Case #** (optional: link to legal case)
     - **Collateral** (optional: link to security)
     - **Issue Date** (optional)
     - **Expiry Date** (optional – triggers alerts if within 60 days)
     - **File** (upload; size limit 10 MB; types: PDF, JPG, PNG, DOC, XLS)
     - **Confidentiality** (Internal, Confidential, Restricted)
     - **Tags** (comma-separated: e.g., "mortgage, registered, property")
     - **Description** (notes)
   - Click **Upload**:
     - System stores file in LocalStorage (simulated DMS)
     - Generates DMS reference: `DMS-NCC-{timestamp}-{random}`
     - Creates `DocumentRecord` in collection
     - `status: 'Draft'` initially
     - `mimeType`, `fileSizeKb` auto-detected
6. **Document Workflow**:
   - **Draft**: Cannot be used in alerts / expiry tracking
   - **Active**: Visible in repository; alert triggers if expiring
   - **Archived**: Retained but not shown in main list (unless filter selected)
7. **Document Actions** (from list):
   - **Download**: Saves file to device (simulated)
   - **View**: Opens in-app preview (simulated)
   - **Edit**: Update metadata (title, category, expiry, tags, etc.)
   - **Change Status**: Draft → Active → Archived
   - **Delete**: Soft-delete (moved to archived)
   - **Acknowledge Expiry Alert**: Mark alert as acknowledged (suppresses alert for this expiry date)

#### 4. **Expiry Alerts Dashboard**
1. Navigate to **Expiry Alerts** tab
2. **Alert Eligibility**:
   - **Document expiry**: Document status = Active + expiry date within 60 days OR already expired
   - **Insurance expiry**: Collateral held/under auction + insurance expiry within 60 days OR expired
   - **Valuation expiry**: Collateral held + valuation date + 36 months ≤ today OR within 60 days
   - **Trade License expiry**: Customer record + tradeLicenseExpiry within 60 days OR expired
   - **KYC review due**: Customer record + kycReviewDue within 60 days OR expired

3. **Alert Severity Classification**:
   - **Critical**: Expired < 30 days ago
   - **High**: Expired ≥ 30 days ago OR expiring ≤ 15 days
   - **Medium**: Expiring 16–60 days

4. **Display**:
   - Table sorted by: Days left (ascending, so expired first)
   - Columns:
     - Alert Type (Document / Insurance / Valuation / Trade License / KYC review)
     - Title (e.g., "Insurance – Home Loan Property XYZ")
     - Linked To (Borrower, Loan account, Collateral)
     - Due Date (expiry date)
     - Days Left (negative if expired)
     - Severity (Critical / High / Medium – color-coded)
     - Status (Acknowledged / Open)
     - Acknowledgment Note (if applicable)
   - Acknowledged alerts shown with strikethrough

5. **Filters**:
   - **By Type**: Document, Insurance, Valuation, Trade License, KYC review
   - **By Severity**: Critical, High, Medium
   - **By Status**: Open, Acknowledged

6. **Action: Acknowledge Alert**
   - Click alert row → **Detail view** opens
   - Shows full record (document, insurance, etc.)
   - Click **Acknowledge Alert** button:
     - Modal opens:
       - **Acknowledgment Note** (optional): e.g., "Renewal scheduled for Dec 10"
     - Click **Acknowledge**:
       - Alert marked: `alertAckBy: actor.name`, `alertAckAt: now()`, `alertAckNote: note`
       - Alert suppressed (until renewal with new expiry date)
       - Audit entry: `action: ACK_EXPIRY_ALERT`

7. **Action: Navigate to Record**
   - Click alert row → shows record details (document, insurance policy, etc.)
   - Shows linked record (borrower, loan, collateral)
   - Can navigate to main record for edit/update

#### 5. **Recovery Activity Timeline**
1. Navigate to **Recovery Activity Timeline** tab
2. **Search/Filter**:
   - Select loan account (dropdown or search)
   - Date range (optional: Last 30 days, 90 days, 1 year, Custom)
3. **Timeline Display** (after loan selected):
   - **Chronological list** (oldest to newest, reversed for newest first)
   - Each event shows:
     - Date & time (timestamp)
     - **Event type icon** (call, visit, PTP, recovery, document, court event, etc.)
     - **Event title** (e.g., "Call – Promised payment", "Visit – No borrower met", "Recovery – ₹50,000 collected")
     - **Summary** (borrower sentiment if call, outcome if visit, promised amount if PTP, etc.)
     - **Actor** (RM name, officer name, system if automatic)
   - **Color coding** by type:
     - Blue: Call
     - Green: Visit
     - Orange: PTP
     - Purple: Recovery
     - Red: Legal event (case filing, hearing, judgment)
     - Yellow: Document uploaded
     - Gray: Automation event

4. **Timeline Event Types**:
   - **Call Log**: Date, direction (Outbound/Inbound), outcome, duration, notes, sentiment, next action date
   - **Visit**: Date, time, purpose, outcome, notes, borrower met Y/N, GPS verified Y/N
   - **PTP**: Promised date, amount, status (Kept/Broken/Rescheduled), sentiment
   - **Recovery**: Date, amount, mode (Cash/Cheque/etc.), reference
   - **Legal Event**: Case filing, hearing date, judgment, notice issued, etc.
   - **Document**: Title, category, uploaded, expiry
   - **Restructuring**: Approval date, new terms, status
   - **Settlement**: Proposal date, settlement amount, status
   - **Write-off**: Proposal date, amount, approval date, write-off date

5. **Drill-down**:
   - Click event → opens detail modal:
     - Full record details
     - Related documents / attachments (if any)
     - Participant info (RM, lawyer, visitor, etc.)
     - System actions (editable by authorized user, or read-only)

### Business Rules / Constraints

| Rule | Implementation |
|------|-----------------|
| **Document must have category** | Validation enforces selection |
| **Expiry date optional** | Documents without expiry not flagged |
| **Alert triggered at 60-day threshold** | Configurable via alert days parameter |
| **Acknowledged alert suppressed** | Until new expiry date recorded (renewal) |
| **DMS is simulated** | No external system connected; files stored locally |
| **Deleted documents kept in audit** | Soft-delete; can be restored |
| **Recovery timeline is read-only** | Cannot edit historical events directly |
| **Borrower 360 is current snapshot** | No historical views |

### Persistence

- **Collections**:
  - `customers` – master customer records (1 per borrower)
  - `documents` – document records (N per borrower/loan/case/collateral)
  - `loans` – linked from documents
  - `collaterals` – insurance & valuation tracking
  - `calls` – call log entries (linked in timeline)
  - `visits` – visit records (linked in timeline)
  - `ptps` – promise records (linked in timeline)
  - `recoveries` – payment records (linked in timeline)
  - `legal_cases` – legal events (linked in timeline)
  - `restructurings` – restructuring records (linked in timeline)
  - `settlements` – settlement records (linked in timeline)
  - `write_offs` – write-off records (linked in timeline)
  - `audit_logs` – all user actions
- **Storage**: LocalStorage (small files only; large files would need external storage)
- **Simulated Parts**:
  - DMS is simulated (no Alfresco / SharePoint connection)
  - File downloads are simulated (no actual file serves)
  - Document synchronization flagged but not executed

---

## CROSS-CUTTING FEATURES

### Data Persistence & Repository Pattern

**All writes go through `src/services/repository.ts`**:
1. **createRecord()**: Creates a new document with auto-generated ID, timestamps, audit trail
2. **updateRecord()**: Updates fields; logs old/new values; audit entry
3. **removeRecord()**: Soft-delete or hard-delete; audit entry
4. **createAuditLog()**: All user actions logged with actor, timestamp, before/after values

**Storage backend**: `src/services/storage.ts`
- Uses **LocalStorage** (browser's localStorage API)
- Collections stored as JSON arrays
- Persistence: Data survives page refresh, browser restart (until cleared)
- Limitation: ~5–10 MB per origin in most browsers

**Audit Trail**:
- `audit_logs` collection: Every create/update/delete
- Fields: timestamp, userId, userName, role, module, action, entityType, entityId, fieldChanged, oldValue, newValue, ip (simulated)
- Used for: Compliance, debugging, user activity reports

### Authentication & Session

**Files**: `src/services/auth.ts`, `src/services/session.ts`

1. **Login**:
   - Username + password
   - System validates against `users` collection
   - On success: Creates `Session` record with `loginAt`, `ip`, `device`
   - Sets session token in browser storage
   - Redirects to dashboard

2. **Role-Based Access Control (RBAC)**:
   - User has `roleId` → linked to `Role` record
   - Role has `permissions` map: { moduleKey: [actions] }
   - Each page checks `checkPermission(moduleKey, action)` before rendering
   - If denied: Shows "Access denied" message or redirects

3. **Session Timeout**:
   - Simulated: 30 minutes of inactivity
   - Tracks `lastActivityAt` per session
   - On activity: Updates lastActivityAt
   - Inactive session auto-logged out

### Global Parameters & Configuration

**File**: `src/services/derived.ts`, `src/pages/global-parameters/`

**Configurable parameters** stored in `parameters` collection:
- **DPD Bucket classification** (e.g., 0–30 days = SMA)
- **Legal action thresholds** (LEG_ACTION_DPD = 180, LEG_ACTION_MIN_OUTSTANDING, etc.)
- **Collateral valuation validity** (COL_VALUATION_VALIDITY = 36 months)
- **Provision rates** (% of outstanding held as reserve)
- **Reminder alert days** (days before expiry to trigger alert)
- **Recovery configuration** (auto-allocation weights, escalation thresholds, workload caps, etc.)

**Lookup values** stored in `lookups` collection:
- Court names, case types, notice types, cost categories, etc.
- Dynamically loaded at app startup

### Early Warning & Escalation

**File**: `src/services/earlyWarnings.ts`

**Rules trigger automatically** when:
- **Broken PTP threshold**: N consecutive broken promises → escalate to supervisor
- **No contact days**: N days without call/visit → escalate
- **Overdue task grace**: Task past due by N days → escalate
- **Target shortfall**: RM under target by X% → escalate
- **Geofence breach**: Visit outside configured radius → flag
- **Litigation alert**: Account eligible for legal action → early warning

**Records stored** in `early_warnings` collection:
- `severity` (Critical, High, Medium, Low)
- `status` (Open, Acknowledged, Resolved)
- `raisedOn`, `acknowledgedAt`, `resolvedOn`
- Can be manually acknowledged or auto-resolved

### Key Calculations & Derived Fields

**File**: `src/services/business.ts`

1. **Loan Outstanding** (read-only, calculated from components):
   - `outstanding = principalOutstanding + interest + penalInterest + charges`

2. **DPD** (Days Past Due, calculated):
   - `dpd = max(0, daysSince(oldestUnpaidDueDate, today))`
   - Recalculated on payment/reschedule

3. **Provision Rate** (from parameters):
   - `provision = outstanding × provisonRate%`

4. **Classification** (DPD-based automatic):
   - 0–30: Standard
   - 31–60: SMA (Sub-Standard Asset)
   - 61–90: Sub-Standard
   - 91–180: Doubtful
   - 180+: Bad/Loss

5. **Write-Off Recovery**:
   - `recovered = sum(payments against written-off accounts)`
   - `recovery% = recovered ÷ proposed amount × 100`

6. **Coverage** (security vs exposure):
   - `coverage% = forcedSaleValue ÷ outstanding × 100`

---

## TESTING DATA & SAMPLE SEEDS

**Location**: `src/data/seedData.ts`

**Provides**:
- 1 sample NCC Bank branch (Dhaka)
- 50+ fictional borrowers (Corporate, SME, Retail)
- 100+ loan accounts (mix of statuses: Active, Restructured, Settled, Written Off)
- Loan balances, DPD states, collateral details
- PTP history, call logs, recoveries
- 20+ legal cases at various stages
- 10+ sample documents
- 5+ write-off accounts with payment history

**Seed loaded on**:
- First app launch (if LocalStorage empty)
- Manual reset via Administration → "Reset to Sample Data"

---

## KNOWN LIMITATIONS & SIMULATED ASPECTS

1. **No Real External Integration**:
   - SMS/Email/Voice calls: Simulated (no gateway)
   - DMS: Simulated (no Alfresco / SharePoint connection)
   - CBS: Import UI only; no real core banking system connection
   - GPS: Simulated location check-in (no actual device tracking)

2. **Storage Limitation**:
   - ~5–10 MB per browser origin (LocalStorage limit)
   - Large file uploads would exceed limit; not supported

3. **No Background Jobs**:
   - Scheduler rules configured but not executed
   - Early warnings & escalations must be manually triggered

4. **Performance**:
   - Reports calculated in-memory at run time (no indexing)
   - Large datasets (10,000+ loans) would slow down significantly

5. **Multi-User Concurrency**:
   - Not supported (single-user prototype)
   - No conflict resolution if two users edit same record

---

## QUICK REFERENCE: MODULE → FEATURES

| Module | Screens | Main Actions |
|--------|---------|--------------|
| **Legal (7)** | Dashboard, Identify, Cases, Diary, Lawyers, Auctions, Costing, 33(5), 33(7), Notices | File case, Record hearing, Post auction proceeds, Issue notice, Track costs, Certificate tracking |
| **Write-Off (9)** | Dashboard, Customers, Payments, Expenses, Follow-ups, Calculator, Bulk Upload, Proposals | Propose WO, Approve, Execute, Record payment, Track expense, Follow-up contact |
| **Collateral (10)** | Dashboard, List, Add, BB Valuation, Insurance Expiry | Register security, Record valuation, Manage insurance, Track expiry |
| **Analytics (2,11)** | HO, Region, Branch, Report Center, Saved Reports | Generate custom report, Save filters, Export CSV |
| **AI BOT (8)** | Dashboard, Voice Campaigns, SMS Campaigns, Repayment Probability, Call History, Notifications, Risk Assistant | Create campaign, Schedule launch, View scores, Send reminders |
| **Reminders (14)** | Dashboard, Per-Borrower, Branch, HO, Manual Dispatch, Templates, Rules, Detail Drawer | Dispatch manual reminder, Create template, Set rule, Acknowledge response |
| **Documentation (11)** | Borrower Directory, Repository, Expiry Alerts, Timeline | Register borrower, Upload document, Acknowledge alert, View activity timeline |

---

**End of Documentation**

---

*This documentation is current as of December 2026 prototype build. For updates, refer to the source code in `/src/pages/`, `/src/services/`, and `/src/types/index.ts`.*
