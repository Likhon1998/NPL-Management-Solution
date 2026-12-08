/* Central domain types for the NCC Bank Loan Recovery prototype. All data is fictional. */

export interface BaseEntity {
  id: string;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  createdBy?: string; // user id
  updatedBy?: string; // user id
}

export type ActiveStatus = 'Active' | 'Inactive';

export interface Region extends BaseEntity {
  code: string;
  name: string;
  head: string;
  status: ActiveStatus;
}

export interface PanelLawyer extends BaseEntity {
  name: string;
  chamber: string;
  barEnrolmentNo: string;
  specialization: string;
  courts: string;
  phone: string;
  email: string;
  empanelledOn: string;
  status: ActiveStatus;
}

export interface Branch extends BaseEntity {
  regionId: string;
  code: string;
  name: string;
  district: string;
  division: string;
  manager: string;
  phone: string;
  lat: number;
  lng: number;
  status: ActiveStatus;
}

export type RolePersona = 'RM' | 'Supervisor' | 'Head Office' | 'Legal Officer' | 'Auditor' | 'Administrator';

export interface User extends BaseEntity {
  employeeId?: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  designation: string;
  roleId: string;
  branchId: string;
  regionId?: string;
  departmentId?: string;
  status: 'Active' | 'Inactive' | 'Locked';
  loginPassword: string;
  failedAttempts: number;
  lastLoginAt?: string;
}

export interface Role extends BaseEntity {
  name: string;
  /** Canonical RBAC persona tag (Module 13 role switcher / RBAC mapping) */
  persona?: RolePersona;
  description: string;
  /** moduleKey -> allowed actions */
  permissions: Record<string, string[]>;
  status: ActiveStatus;
}

export type BorrowerType = 'Corporate' | 'SME' | 'Retail' | 'Cards';
export type RetailType = 'Home' | 'Car' | 'Personal';
export type InstallmentFrequency = 'Monthly' | 'Quarterly' | 'Half-Yearly' | 'Yearly' | 'Bullet';
export type RecoveryStatus =
  | 'Regular Follow-up'
  | 'PTP Active'
  | 'Under Legal Action'
  | 'Settlement in Progress'
  | 'Restructuring in Progress'
  | 'Write-off Proposed'
  | 'Restructured'
  | 'Settled'
  | 'Written Off'
  | 'Closed';

export interface Customer extends BaseEntity {
  /** Customer Information File number (fictional) */
  cif: string;
  borrowerType: BorrowerType;
  /** Primary retail product family, only for Retail borrowers */
  retailType?: RetailType;
  /** Legal borrower name: company for Corporate/SME, person for Retail/Cards */
  name: string;
  contactPerson?: string;
  businessName: string;
  businessType: string;
  nid: string;
  tin: string;
  phone: string;
  email: string;
  address: string;
  district: string;
  division: string;
  branchId: string;
  riskGrade: 'Low' | 'Medium' | 'High' | 'Critical';

  /* ---- profile details (Information Management module) ---- */
  dateOfBirth?: string;
  gender?: 'Male' | 'Female';
  fatherName?: string;
  motherName?: string;
  maritalStatus?: string;
  occupation?: string;
  /** Business registration */
  tradeLicenseNo?: string;
  tradeLicenseExpiry?: string;
  binNo?: string;
  incorporationDate?: string;
  annualTurnover?: number;
  employees?: number;
  /** KYC */
  kycStatus?: KycStatus;
  kycVerifiedOn?: string;
  kycReviewDue?: string;
  pep?: boolean;
  sourceOfFunds?: string;
  /** Borrower group (group exposure) */
  groupId?: string;
  groupName?: string;
  /** Loan to a bank director / related party (Director's Loan List) */
  isDirectorRelated?: boolean;
  directorName?: string;
  directorRelation?: string;
}

export type KycStatus = 'Verified' | 'Pending Review' | 'Expired' | 'Incomplete';

export interface Guarantor extends BaseEntity {
  customerId: string;
  loanId: string;
  name: string;
  relation: string;
  guaranteeType: 'Personal' | 'Corporate' | 'Third-party mortgagor';
  nid: string;
  tin?: string;
  phone: string;
  address: string;
  occupation: string;
  netWorth: number;
  guaranteeAmount: number;
  kycStatus: KycStatus;
  status: 'Active' | 'Released';
}

export type LoanClassification = 'Standard' | 'SMA' | 'Sub-Standard' | 'Doubtful' | 'Bad/Loss';
export type LoanStatus = 'Active' | 'Rescheduled' | 'In Litigation' | 'Settled' | 'Written Off' | 'Closed';

export interface Loan extends BaseEntity {
  accountNo: string;
  customerId: string;
  branchId: string;
  /** Assigned Recovery Manager; empty string when unassigned */
  rmId: string;
  product: string;
  retailType?: RetailType;
  sanctionDate: string;
  /** Expiry date of the facility (BRD field: Expiry date) */
  maturityDate: string;
  sanctionAmount: number;
  disbursementAmount: number;
  disbursementDate: string;

  /* ---- balance components (source of truth) ---- */
  principalOutstanding: number;
  interest: number;
  penalInterest: number;
  charges: number;
  interestSuspense: number;
  unappliedInterest: number;

  /* ---- derived by services/business.ts (stored for fast reads / reports) ---- */
  /** Total outstanding = principal + interest + penal interest + charges */
  outstanding: number;
  overdue: number;
  dueAmount: number;
  /** Total claim = total outstanding + unapplied interest */
  totalClaim: number;
  dpd: number;
  overdueInstallments: number;

  interestRate: number;
  tenureMonths: number;
  /** Installment amount (per installmentFrequency) */
  emi: number;
  installmentFrequency: InstallmentFrequency;
  /** Due date of the oldest unpaid installment – DPD is calculated from this */
  oldestUnpaidDueDate?: string;
  /** Partial payment carried against the oldest unpaid installment */
  installmentCredit: number;

  classification: LoanClassification;
  /** Peak DPD during the last 12 months */
  peakDpd: number;
  /** Worst classification reached during the last 12 months */
  historicalClassification: LoanClassification;
  status: LoanStatus;
  recoveryStatus: RecoveryStatus;
  collateralSummary: string;
  relationshipOfficer: string;
  /** monitoring officer (a supervisor / head-office user) */
  monitoringOfficerId: string;
  lastPaymentDate?: string;
}

export interface RecoveryManager extends BaseEntity {
  employeeId: string;
  name: string;
  phone: string;
  email: string;
  designation: string;
  branchId: string;
  zone: string;
  joinDate: string;
  monthlyTarget: number;
  status: ActiveStatus;
  /** Simulated live field status for Module 18 GPS Tracking */
  fieldStatus?: 'Active' | 'Inactive' | 'Out of Office';
  lastFieldActivityAt?: string;
  lat: number;
  lng: number;
  regionId: string;
  /** Login account of this RM (users) */
  userId?: string;
  /** Reporting supervisor (users) */
  supervisorId?: string;
}

export interface PaymentAllocation {
  charges: number;
  penalInterest: number;
  interest: number;
  principal: number;
  /** Loan state before the payment, used when the recovery is reversed */
  prev: { oldestUnpaidDueDate?: string; installmentCredit: number; interestSuspense: number };
}

export interface Recovery extends BaseEntity {
  loanId: string;
  rmId: string;
  amount: number;
  date: string;
  mode: 'Cash' | 'Cheque' | 'Bank Transfer' | 'Auto-debit' | 'Mobile Banking';
  reference: string;
  remarks: string;
  ptpId?: string;
  source?: 'Collection' | 'PTP' | 'Settlement' | 'Restructuring' | 'Auction / Legal' | 'Post Write-off';
  allocation?: PaymentAllocation;
}

export type PtpStatus = 'Pending' | 'Kept' | 'Partially Kept' | 'Broken' | 'Rescheduled';
export type PtpConfidence = 'High' | 'Medium' | 'Low';
export type BorrowerSentiment = 'Cooperative' | 'Neutral' | 'Evasive' | 'Hostile' | 'Distressed';

export interface Ptp extends BaseEntity {
  loanId: string;
  rmId: string;
  /** Expected payment date */
  promisedDate: string;
  promisedAmount: number;
  /** Cash actually received against this promise – only ever increased by an explicitly recorded payment. */
  paidAmount: number;
  mode: string;
  status: PtpStatus;
  /** RM notes */
  remarks: string;
  /** RM's own confidence that the borrower will pay */
  confidence?: PtpConfidence;
  sentiment?: BorrowerSentiment;
  /** Call the promise was obtained on */
  callId?: string;
  rescheduleCount?: number;
  /** Date first promised (before any reschedule) */
  originalDate?: string;
}

export type CallOutcome = 'Commitment' | 'Callback Requested' | 'No Response' | 'Refused' | 'Wrong Number' | 'Other';

export interface CallLog extends BaseEntity {
  loanId: string;
  rmId: string;
  callDate: string; // ISO datetime
  direction: 'Outbound' | 'Inbound';
  outcome: CallOutcome;
  durationSec: number;
  notes: string;
  /** Callback / next follow-up date */
  nextActionDate?: string;
  sentiment?: BorrowerSentiment;
  /** Schedule entry this call fulfilled */
  scheduleId?: string;
  /** PTP created from this call */
  ptpId?: string;
  /** Call recording (attachments) */
  attachmentId?: string;
}

export type CallScheduleStatus = 'Scheduled' | 'Completed' | 'Missed' | 'Cancelled';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';

/** A planned call. Completing it creates a CallLog (Call History). */
export interface CallSchedule extends BaseEntity {
  loanId: string;
  rmId: string;
  scheduledFor: string; // ISO datetime
  purpose: string;
  priority: TaskPriority;
  status: CallScheduleStatus;
  notes?: string;
  /** Call history entry created when the call was made */
  callId?: string;
  rescheduleCount?: number;
}

export type GeofenceResult = 'Inside' | 'Outside' | 'Not captured';

export interface Visit extends BaseEntity {
  loanId: string;
  rmId: string;
  visitDate: string;
  /** Planned time HH:mm */
  visitTime?: string;
  purpose: string;
  outcome: string;
  notes: string;
  /** True when the simulated GPS check-in fell inside the configured radius */
  gpsVerified: boolean;
  status: 'Planned' | 'Completed' | 'Missed' | 'Cancelled';
  /** Actual completion time (ISO) */
  completedAt?: string;
  borrowerMet?: boolean;
  /** Borrower premises (simulated target) */
  targetLat?: number;
  targetLng?: number;
  /** Simulated GPS fix at check-in */
  gpsLat?: number;
  gpsLng?: number;
  distanceM?: number;
  radiusM?: number;
  geofence?: GeofenceResult;
  /** Raised when the check-in was outside the configured radius */
  flagged?: boolean;
  statusReason?: string;
}

export interface LegalCase extends BaseEntity {
  caseNo: string;
  loanId: string;
  caseType: string;
  court: string;
  filingDate: string;
  stage: 'Notice Issued' | 'Filed' | 'Summons' | 'Hearing' | 'Judgment' | 'Execution' | 'Disposed';
  lawyer: string;
  claimAmount: number;
  lawyerId?: string;
  legalOfficerId?: string;
  nextHearingDate?: string;
  status: 'Open' | 'On Hold' | 'Closed';
  remarks: string;
  /** District of the court */
  district?: string;
  /** Date of the last recorded hearing */
  lastHearingDate?: string;
  closedOn?: string;
  closureReason?: string;
}

export type DiaryEntryType = 'Hearing' | 'Order / Judgment' | 'Filing deadline' | 'Document submission' | 'Client meeting' | 'Other';
export type DiaryStatus = 'Scheduled' | 'Completed' | 'Adjourned' | 'Cancelled';

/** Court diary: hearings and other dated legal events of a case. */
export interface CourtDiaryEntry extends BaseEntity {
  caseId: string;
  loanId: string;
  entryType: DiaryEntryType;
  date: string;
  time?: string;
  title: string;
  notes: string;
  status: DiaryStatus;
  /** Order / outcome recorded when the entry was completed or adjourned */
  outcome?: string;
  /** Date the matter was adjourned to / the next hearing fixed */
  nextDate?: string;
  lawyerId?: string;
  enteredByName: string;
}

export type LegalCostType = 'Court Fee' | 'Professional Fee' | 'Miscellaneous' | 'Auction-related';
export type LegalCostStatus = 'Estimated' | 'Approved' | 'Paid';

export interface LegalCost extends BaseEntity {
  caseId: string;
  loanId: string;
  costType: LegalCostType;
  amount: number;
  date: string;
  description: string;
  payee: string;
  voucherNo?: string;
  status: LegalCostStatus;
  auctionId?: string;
  /** Whether the bank may claim the cost from the borrower */
  recoverable: boolean;
  paidOn?: string;
}

export type AuctionStatus = 'Planned' | 'Notice Published' | 'Held' | 'Sold' | 'Unsold' | 'Postponed' | 'Cancelled';

export interface NewspaperPublication {
  id: string;
  newspaper: string;
  language: 'Bangla' | 'English';
  publishedOn: string;
  adRef: string;
  cost: number;
}

export interface Auction extends BaseEntity {
  auctionNo: string;
  caseId: string;
  loanId: string;
  collateralId?: string;
  auctionType: string;
  attempt: number;
  reservePrice: number;
  auctionDate: string;
  venue: string;
  status: AuctionStatus;
  publications: NewspaperPublication[];
  bidder?: string;
  bidAmount?: number;
  soldAmount?: number;
  saleDate?: string;
  /** Sale proceeds explicitly posted to the loan as a recovery (never automatic) */
  proceedsPosted?: number;
  remarks: string;
}

export type WorkOrderStatus = 'Issued' | 'In Progress' | 'Completed' | 'Cancelled';

export interface WorkOrderPayment {
  id: string;
  kind: 'Advance' | 'Part' | 'Remaining';
  amount: number;
  date: string;
  reference: string;
}

/** Third-party collateral documentation work order (title search, mortgage documentation, mutation …). */
export interface WorkOrder extends BaseEntity {
  workOrderNo: string;
  loanId: string;
  caseId?: string;
  collateralId?: string;
  vendorName: string;
  vendorType: string;
  workType: string;
  orderDate: string;
  dueDate: string;
  totalFee: number;
  payments: WorkOrderPayment[];
  status: WorkOrderStatus;
  completedOn?: string;
  remarks: string;
}

export type Section33Kind = '33(5)' | '33(7)';

export interface PendingDocItem {
  name: string;
  received: boolean;
  receivedOn?: string;
}

/**
 * Certificate 33(5) / Ownership 33(7) tracker. The prototype tracks these as court-process checklists;
 * stage names are a prototype interpretation – confirm them with the bank's legal division.
 */
export interface Section33Record extends BaseEntity {
  kind: Section33Kind;
  caseId: string;
  loanId: string;
  collateralId?: string;
  stage: string;
  applicationDate?: string;
  orderDate?: string;
  referenceNo?: string;
  issuedDate?: string;
  propertyDescription: string;
  propertyValue: number;
  pendingDocs: PendingDocItem[];
  remarks: string;
}

/** A decision on an account flagged by Legal Account Identification. */
export interface LegalReferral extends BaseEntity {
  loanId: string;
  decision: 'Refer for legal action' | 'Defer' | 'Not required';
  reason: string;
  decidedOn: string;
  deferUntil?: string;
  decidedByName: string;
  caseId?: string;
  noticeId?: string;
}

export interface LegalNotice extends BaseEntity {
  loanId: string;
  noticeType: string;
  issuedDate: string;
  dueDate: string;
  deliveryStatus: 'Draft' | 'Issued' | 'Served' | 'Returned';
  lawyer: string;
  lawyerId?: string;
  remarks: string;
}

export interface DocumentRecord extends BaseEntity {
  title: string;
  category: string;
  loanId?: string;
  version: number;
  fileName: string;
  fileSizeKb: number;
  status: 'Draft' | 'Active' | 'Archived';
  tags: string;
  description: string;
  uploadedBy: string;

  /* ---- metadata added by the Information Management module ---- */
  /** Borrower the document belongs to */
  customerId?: string;
  caseId?: string;
  collateralId?: string;
  /** Specific type inside the category, e.g. "Mortgage Deed" */
  docType?: string;
  referenceNo?: string;
  issueDate?: string;
  expiryDate?: string;
  /** Simulated DMS: document reference and sync state (no external DMS is connected) */
  dmsRef?: string;
  dmsStatus?: 'Synced' | 'Pending sync';
  dmsSyncedAt?: string;
  /** Local file kept in the attachments collection (when small enough) */
  attachmentId?: string;
  mimeType?: string;
  confidentiality?: 'Internal' | 'Confidential' | 'Restricted';
  /** Expiry alert acknowledged by a user */
  alertAckBy?: string;
  alertAckAt?: string;
  alertAckNote?: string;
  /** Expiry date the acknowledgement applies to (a renewal with a new date resets the alert) */
  alertAckFor?: string;
}

export interface AppNotification extends BaseEntity {
  title: string;
  message: string;
  type: 'Info' | 'Warning' | 'Critical' | 'Success';
  route: string;
  read: boolean;
  source: string;
}

export interface BotCampaign extends BaseEntity {
  name: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  language?: 'Bangla' | 'English';
  minDpd: number;
  maxDpd: number;
  templateId: string;
  scriptText?: string;
  targetMode?: 'Segment' | 'Selected Borrowers';
  borrowerSegment?: string;
  classification?: string;
  branchId?: string;
  loanIds?: string[];
  scheduledAt: string;
  startedAt?: string;
  stoppedAt?: string;
  status: 'Draft' | 'Scheduled' | 'Running' | 'Completed' | 'Paused' | 'Stopped';
  totalTargets: number;
  sent: number;
  delivered: number;
  failed: number;
  answered?: number;
  promisedCount?: number;
}

export type BotCallStatus = 'Answered' | 'No Answer' | 'Busy' | 'Failed';
export type BotCallOutcome =
  | 'Commitment (PTP)'
  | 'Callback Requested'
  | 'Partial Payment Promised'
  | 'Refused / Dispute'
  | 'No Answer'
  | 'Busy'
  | 'Wrong / Unreachable';

export interface BotCallLog extends BaseEntity {
  campaignId: string;
  loanId: string;
  customerId: string;
  language: 'Bangla' | 'English';
  templateId?: string;
  scriptPreview: string;
  callStatus: BotCallStatus;
  outcome: BotCallOutcome;
  dtmfChoice?: string;
  durationSec: number;
  calledAt: string;
  simulatedSentiment: BorrowerSentiment;
  promisedAmount?: number;
  promisedDate?: string;
  simulatedNote: string;
}

export interface RepaymentScore extends BaseEntity {
  loanId: string;
  customerId: string;
  probabilityPct: number;
  band: 'High' | 'Medium' | 'Low';
  generatedAt: string;
  behaviorIndicators: {
    brokenPtps: number;
    keptRatioPct: number;
    contactRatePct: number;
    botAnswerRatePct: number;
    daysSinceLastPayment?: number;
    dpd: number;
    overdueRatioPct: number;
    hasOpenLegalCase: boolean;
    recentSentiment: BorrowerSentiment;
  };
  drivers: string[];
  suggestedSmsEn: string;
  suggestedSmsBn: string;
  recommendedChannel: 'SMS' | 'BOT Call' | 'RM Follow-up';
}

export interface WriteOff extends BaseEntity {
  loanId: string;
  proposedAmount: number;
  interestSuspense: number;
  provisionHeld: number;
  targetRecoveryAmount?: number;
  reason: string;
  proposedDate: string;
  proposedBy: string;
  status: 'Proposed' | 'Under Review' | 'Approved' | 'Written Off' | 'Rejected';
  approver?: string;
  approvalDate?: string;
  approvalRemarks?: string;
  boardRef?: string;
}

export type WriteOffExpenseCategory = 'Legal costs' | 'Recovery costs' | 'Operational costs';

export interface WriteOffExpense extends BaseEntity {
  writeOffId: string;
  loanId: string;
  category: WriteOffExpenseCategory;
  date: string;
  amount: number;
  payee?: string;
  voucherNo?: string;
  remarks: string;
  recordedByName: string;
}

export type WriteOffFollowUpMethod = 'Phone Call' | 'Field Visit' | 'Notice / Letter' | 'Guarantor Contact' | 'Legal Follow-up' | 'Skip Tracing';
export type WriteOffFollowUpStatus = 'Scheduled' | 'Completed' | 'No Response' | 'Promise Obtained';

export interface WriteOffFollowUp extends BaseEntity {
  writeOffId: string;
  loanId: string;
  followUpDate: string;
  method: WriteOffFollowUpMethod;
  contactPerson: string;
  outcome: string;
  nextFollowUpDate?: string;
  status: WriteOffFollowUpStatus;
  rmId?: string;
  officerName: string;
  remarks: string;
}

export interface WriteOffImport extends BaseEntity {
  importType: 'Write-Off Payments' | 'Write-Off Proposals';
  fileName: string;
  uploadedAt: string;
  uploadedByName: string;
  totalRows: number;
  validRows: number;
  failedRows: number;
  appliedCount: number;
  status: 'Completed' | 'Completed with errors' | 'Failed';
  errors: { row: number; accountNo: string; message: string }[];
  remarks: string;
}

export interface Collateral extends BaseEntity {
  loanId: string;
  type: string;
  description: string;
  ownerName: string;
  location: string;
  firstMarketValue?: number;
  firstValuationDate?: string;
  marketValue: number;
  forcedSaleValue: number;
  valuationDate: string;
  valuer: string;
  valuationCount?: number;
  nextValuationDate?: string;
  mortgageType: string;
  lienStatus: 'Registered' | 'Pending' | 'Released';
  insuranceIssueDate?: string;
  insuranceExpiry?: string;
  insuranceCompany?: string;
  insurancePolicyNo?: string;
  insuredValue?: number;
  reminderEnabled?: boolean;
  reminderDaysBefore?: number;
  reminderChannels?: ('SMS' | 'Email')[];
  reminderRecipients?: string;
  status: 'Held' | 'Under Auction' | 'Sold' | 'Released';
}

export interface CollateralValuation extends BaseEntity {
  collateralId: string;
  loanId: string;
  valuationNo: number;
  valuationKind: 'Initial' | 'BB Periodic Valuation' | 'Re-valuation (Recovery / Auction)' | 'Forced Sale Assessment';
  valuationDate: string;
  nextValuationDate: string;
  valuationVendor: string;
  bbEnlistmentRef?: string;
  marketValue: number;
  forcedSaleValue: number;
  previousMarketValue?: number;
  bbCompliant: boolean;
  remarks: string;
  recordedByName: string;
}

export type ProposalType = 'Rescheduling' | 'Restructuring' | 'OTS / Compromise';
export type GraceInterestTreatment = 'Capitalised' | 'Deferred (Separate Ledger)' | 'Payable Monthly' | 'Waived / Exempt';

export interface Restructuring extends BaseEntity {
  loanId: string;
  templateId?: string;
  type: ProposalType;
  requestDate: string;
  existingOutstanding?: number;
  proposedTerms?: string;
  gracePeriodMonths?: number;
  gracePeriodExpiryDate?: string;
  graceInterestTreatment?: GraceInterestTreatment;
  newDisbursementAmount?: number;
  rescheduleCount?: number;
  downPaymentAmount?: number;
  downPaymentPct: number;
  adjustmentDate?: string;
  newTenureMonths: number;
  newInterestRate: number;
  newEmi: number;
  otsOfferAmount?: number;
  otsWaiverAmount?: number;
  reason: string;
  remarks?: string;
  status: 'Draft' | 'Under Review' | 'Approved' | 'Rejected' | 'Implemented';
  approver?: string;
  approvedAt?: string;
  approvalRemarks?: string;
  memoRef?: string;
  memoGeneratedAt?: string;
  simulatedExecutedAt?: string;
  simulated?: boolean;
}

export interface Parameter extends BaseEntity {
  code: string;
  name: string;
  category: string;
  value: string;
  dataType: 'number' | 'text' | 'boolean' | 'percent';
  description: string;
  effectiveFrom: string;
  status: ActiveStatus;
}

export interface Lookup extends BaseEntity {
  type: string;
  code: string;
  label: string;
  status: ActiveStatus;
}

export interface Holiday extends BaseEntity {
  date: string;
  name: string;
  type: 'Public' | 'Bank' | 'Optional';
}

export interface MessageTemplate extends BaseEntity {
  name: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  language: 'Bangla' | 'English';
  subject: string;
  body: string;
  status: ActiveStatus;
}

export interface Gateway extends BaseEntity {
  name: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  provider: string;
  endpoint: string;
  senderId: string;
  dailyLimit: number;
  status: ActiveStatus;
  lastTestAt?: string;
  lastTestResult?: string;
}

export interface CommRuleOutcomeMap {
  outcome: string;
  action: string;
}

export interface CommRule extends BaseEntity {
  name: string;
  minDpd: number;
  maxDpd: number;
  channel: 'SMS' | 'Email' | 'BOT Call';
  templateId: string;
  frequency: 'Once' | 'Daily' | 'Weekly';
  status: ActiveStatus;
  /** Module 14 extended configuration */
  triggerType?: 'DPD Threshold' | 'PTP Due Today' | 'PTP Broken' | 'Insurance Expiring' | 'Hearing Upcoming' | 'Manual / Campaign';
  gatewayId?: string;
  gatewayName?: string;
  borrowerSegment?: string;
  classificationFilter?: string;
  branchId?: string;
  variablesUsed?: string[];
  smsContent?: string;
  /** Email rule fields */
  emailSubject?: string;
  emailFormat?: 'HTML' | 'Plain Text';
  emailContent?: string;
  recipientScope?: 'Borrower Primary Email' | 'Borrower + RM CC' | 'Borrower + Guarantor + Branch Manager';
  senderName?: string;
  replyTo?: string;
  attachmentType?: 'None' | 'Statement of Account (Simulated PDF)' | 'Demand Notice (Simulated PDF)' | 'Repayment Schedule (Simulated PDF)';
  lastDeliveryStatus?: string;
  lastTestedAt?: string;
  /** AI BOT Call rule fields */
  language?: 'Bangla' | 'English' | 'Bilingual';
  voiceTemplate?: string;
  dailyFrequencyCap?: number;
  weeklyFrequencyCap?: number;
  maxRetries?: number;
  retryIntervalMinutes?: number;
  retryOnStatuses?: string[];
  blackoutStart?: string;
  blackoutEnd?: string;
  respectHolidays?: boolean;
  outcomeMapping?: CommRuleOutcomeMap[];
}

/* -------------------- Module 12: Global Parameter Registries & Templates -------------------- */
export interface LawChamber extends BaseEntity {
  code: string;
  name: string;
  seniorPartner: string;
  empanelmentRef: string;
  specialization: string;
  courts: string;
  district: string;
  phone: string;
  email: string;
  address: string;
  retainerFee?: number;
  status: ActiveStatus;
}

export interface Newspaper extends BaseEntity {
  code: string;
  name: string;
  language: 'Bangla' | 'English';
  circulationScope: 'National Daily' | 'Regional Daily' | 'Financial Daily';
  edition: string;
  contactDesk: string;
  phone: string;
  email: string;
  standardAdCost: number;
  status: ActiveStatus;
}

export interface ValuationVendor extends BaseEntity {
  code: string;
  name: string;
  bbEnlistmentNo: string;
  category: 'Real Estate & Land' | 'Plant & Machinery' | 'Vehicle & Chattel' | 'All Assets';
  leadValuer: string;
  district: string;
  phone: string;
  email: string;
  validityMonths: number;
  standardFee: number;
  bbCompliant: boolean;
  status: ActiveStatus;
}

export interface SecurityTypeConfig extends BaseEntity {
  code: string;
  name: string;
  category: 'Immovable' | 'Movable' | 'Financial';
  defaultMortgageType: string;
  defaultFsvHaircutPct: number;
  valuationValidityMonths: number;
  insuranceRequired: boolean;
  defaultInsuranceLeadDays: number;
  description: string;
  status: ActiveStatus;
}

export interface InsuranceCompany extends BaseEntity {
  code: string;
  name: string;
  licenseRef: string;
  coverageTypes: string;
  contactPerson: string;
  phone: string;
  email: string;
  claimSettlementDays: number;
  status: ActiveStatus;
}

export interface RescheduleTemplate extends BaseEntity {
  code: string;
  name: string;
  proposalType: ProposalType;
  defaultInterestRate: number;
  defaultTenureMonths: number;
  minDownPaymentPct: number;
  defaultGraceMonths: number;
  graceInterestTreatment: GraceInterestTreatment;
  memoTitle: string;
  memoBodyTemplate: string;
  regulatoryNotes: string;
  status: ActiveStatus;
}

/* -------------------- Module 13: Departments & Recovery Configuration -------------------- */
export interface Department extends BaseEntity {
  code: string;
  name: string;
  tier: 'Head Office' | 'Region' | 'Branch';
  regionId?: string;
  branchId?: string;
  headName: string;
  email: string;
  phone: string;
  description: string;
  status: ActiveStatus;
}

export interface DpdBucketRule {
  code: string;
  label: string;
  minDpd: number;
  maxDpd: number;
  classification: LoanClassification;
}

export interface RegionTargetConfig {
  regionId: string;
  monthlyTarget: number;
  quarterlyTarget: number;
}

export interface BranchTargetConfig {
  branchId: string;
  monthlyTarget: number;
  quarterlyTarget: number;
}

export interface ProductTargetConfig {
  product: string;
  monthlyTarget: number;
  recoveryRateGoalPct: number;
}

export interface RecoveryConfig extends BaseEntity {
  name: string;
  effectiveFrom: string;
  status: ActiveStatus;
  dpdBuckets: DpdBucketRule[];
  regionTargets: RegionTargetConfig[];
  branchTargets: BranchTargetConfig[];
  productTargets: ProductTargetConfig[];
  rmWorkloadCap: {
    maxAccountsPerRm: number;
    maxExposurePerRm: number;
    maxHighDpdAccounts: number;
    maxOpenTasks: number;
    enforceOnAutoAllocation: boolean;
  };
  autoAllocationRule: {
    enabled: boolean;
    geographyWeight: number;
    borrowerTypeWeight: number;
    productWeight: number;
    dpdBucketWeight: number;
    workloadWeight: number;
    effectivenessWeight: number;
    minScoreMargin: number;
    maxMovesPerBatch: number;
    moveOpenItemsByDefault: boolean;
  };
  escalationRules: {
    brokenPtpThreshold: number;
    noContactDays: number;
    overdueTaskGraceDays: number;
    targetShortfallPct: number;
    geofenceAlertEnabled: boolean;
    criticalSlaDays: number;
    highSlaDays: number;
    mediumSlaDays: number;
    lowSlaDays: number;
    autoEscalateToHeadDays: number;
  };
}

/* -------------------- Module 14: Unified Communication Log (Simulated) -------------------- */
export interface UnifiedCommLog extends BaseEntity {
  loanId?: string;
  customerId?: string;
  borrowerName: string;
  accountNo: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  ruleId?: string;
  ruleName?: string;
  triggerType?: string;
  gatewayName?: string;
  recipientAddress?: string;
  triggeredByName?: string;
  subject?: string;
  messageContent: string;
  attachmentName?: string;
  language?: string;
  sentAt: string;
  status: 'Delivered' | 'Sent' | 'Failed' | 'Answered' | 'No Answer' | 'Busy' | 'Simulated';
  response: string;
  source: 'Rule Test' | 'Manual Dispatch' | 'Scheduler (Simulated)' | 'AI BOT Campaign (Simulated)';
  simulated: true;
  simLabel: string;
}

export interface Reminder extends BaseEntity {
  loanId: string;
  customerId: string;
  channel: 'SMS' | 'Email' | 'BOT Call';
  templateId?: string;
  subject?: string;
  message: string;
  status: 'Pending' | 'Sent' | 'Delivered' | 'Failed' | 'Opened';
  sentAt: string;
  source: 'Manual' | 'Scheduler' | 'Campaign';
  failureReason?: string;
  branchId?: string;
  regionId?: string;
  recipientAddress?: string;
  gatewayName?: string;
  borrowerResponse?: string;
  respondedAt?: string;
  openedAt?: string;
  timelineAddedAt?: string;
  commLogId?: string;
  retryOfId?: string;
}

export interface Job extends BaseEntity {
  name: string;
  jobType: string;
  category?: 'CBS/CMS Sync' | 'Notification' | 'DPD Recalculation' | 'Alerts & Maintenance';
  frequencyType?: 'One-time' | 'Daily' | 'Weekly' | 'Monthly' | 'Custom';
  cron: string;
  frequency: string;
  description: string;
  active: boolean;
  retryCount?: number;
  retryIntervalMinutes?: number;
  lastRunAt?: string;
  lastStatus: 'Never' | 'Success' | 'Failed' | 'Running';
  lastProcessedCount?: number;
  nextRunAt?: string;
}

export interface JobRun extends BaseEntity {
  jobId: string;
  startedAt: string;
  finishedAt: string;
  status: 'Success' | 'Failed' | 'Running';
  recordsProcessed: number;
  trigger: 'Manual' | 'Scheduled';
  attempt?: number;
  maxRetries?: number;
  retryIntervalMinutes?: number;
  alertAcknowledged?: boolean;
  alertAcknowledgedBy?: string;
  log: string;
}

export interface AuditLog extends BaseEntity {
  timestamp: string;
  userId: string;
  userName: string;
  role: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  fieldChanged?: string;
  oldValue?: string;
  newValue?: string;
  description: string;
  before?: unknown;
  after?: unknown;
  ip: string;
}

export interface FieldHistory extends BaseEntity {
  collection: string;
  recordId: string;
  field: string;
  oldValue: string;
  newValue: string;
  changedBy: string;
  changedByName: string;
  changedAt: string;
}

export interface GpsLog extends BaseEntity {
  rmId: string;
  loanId?: string;
  timestamp: string;
  lat: number;
  lng: number;
  accuracyM: number;
  event: 'Check-in' | 'Check-out' | 'Visit' | 'Travel' | 'Idle';
  locationLabel: string;
  distanceFromTargetM: number;
  verified: boolean;
}

export type ComplianceRegisterGroup =
  | 'Bangladesh Bank NPL Circulars'
  | 'Internal SAM Protocols'
  | 'CBS Controls (Apr 2024 v2.0)'
  | 'DC/DR Infrastructure';

export interface ComplianceItem extends BaseEntity {
  reference: string;
  title: string;
  authority: string;
  category: string;
  registerGroup?: ComplianceRegisterGroup;
  circularOrPolicyRef?: string;
  owner: string;
  frequency: string;
  dueDate: string;
  status: 'Compliant' | 'In Progress' | 'Pending' | 'Overdue';
  evidence: string;
  evidenceFileName?: string;
  evidenceRef?: string;
  evidenceFileSizeKb?: number;
  evidenceUploadedBy?: string;
  evidenceUploadedAt?: string;
  validationNote?: string;
  lastReviewed?: string;
  remarks: string;
}

export interface SettlementInstallment {
  installmentNo: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: 'Pending' | 'Partial' | 'Paid' | 'Overdue';
  paidOn?: string;
}

export interface Settlement extends BaseEntity {
  loanId: string;
  settlementType?: 'NPL' | 'Write-Off';
  outstandingAtProposal: number;
  principalAmount?: number;
  chargedInterest?: number;
  interestSuspense?: number;
  unappliedInterest?: number;
  waivedChargedInterest?: number;
  waivedInterestSuspense?: number;
  waivedUnappliedInterest?: number;
  waivedInterest?: number;
  interestWaiver: number;
  penaltyWaiver: number;
  costOfFund?: number;
  legalCost?: number;
  auctionCost?: number;
  miscCost?: number;
  finalSettlementAmount?: number;
  settlementAmount: number;
  paidAmount: number;
  proposedDate: string;
  startDate?: string;
  expiryDate?: string;
  gracePeriodMonths?: number;
  interestRatePct?: number;
  installmentCount?: number;
  installmentAmount?: number;
  collateralDescription?: string;
  assumptionsNote?: string;
  installmentSchedule?: SettlementInstallment[];
  status: 'Draft' | 'Proposed' | 'Branch Approved' | 'Approved' | 'Partially Paid' | 'Settled' | 'Rejected';
  approver?: string;
  approvalRemarks?: string;
  submittedAt?: string;
  approvedAt?: string;
  justification: string;
}

export interface CommLog extends BaseEntity {
  loanId: string;
  customerId: string;
  rmId: string;
  date: string; // ISO datetime
  channel: 'Email' | 'Letter' | 'In-person Meeting' | 'SMS Reply' | 'WhatsApp (Simulated)';
  direction: 'Outbound' | 'Inbound';
  subject: string;
  summary: string;
  followUpDate?: string;
  loggedBy: string;
}

export interface Session extends BaseEntity {
  userId: string;
  userName: string;
  role: string;
  loginAt: string;
  lastActivityAt: string;
  logoutAt?: string;
  ip: string;
  device: string;
  status: 'Active' | 'Ended' | 'Terminated';
}

export interface SavedReport extends BaseEntity {
  name: string;
  reportType: string;
  from?: string;
  to?: string;
  branchId?: string;
  classification?: string;
  description: string;
  /** Filters added with the Report Center */
  regionId?: string;
  product?: string;
  borrowerType?: string;
  loanSize?: string;
  rmId?: string;
  dpdBucket?: string;
  groupBy?: string;
  topN?: number;
}

export type DpdSnapshotSource = 'Month-end' | 'Daily sync' | 'CBS Import' | 'Payment' | 'Reclassification' | 'Manual edit';

/** Point-in-time record of a loan's DPD, classification and balances – the basis of Historical DPD Tracking. */
export interface DpdSnapshot extends BaseEntity {
  loanId: string;
  snapshotDate: string; // YYYY-MM-DD
  dpd: number;
  classification: LoanClassification;
  outstanding: number;
  overdue: number;
  source: DpdSnapshotSource;
}

export type WarningSeverity = 'Critical' | 'High' | 'Medium' | 'Low';
export type WarningStatus = 'Open' | 'Acknowledged' | 'Resolved';

/** Early warning alert raised by the rule engine in services/earlyWarnings.ts. */
export interface EarlyWarning extends BaseEntity {
  loanId: string;
  ruleCode: string;
  ruleName: string;
  severity: WarningSeverity;
  message: string;
  raisedOn: string; // YYYY-MM-DD
  status: WarningStatus;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  resolvedOn?: string;
  remarks?: string;
}

export interface CbsImportError {
  row: number;
  accountNo: string;
  message: string;
}

/** One simulated Core Banking System (CBS) file upload. */
export interface CbsImport extends BaseEntity {
  fileName: string;
  fileSizeKb: number;
  uploadedAt: string; // ISO timestamp
  uploadedByName: string;
  source: 'Manual upload' | 'Sample file' | 'Scheduled feed (simulated)';
  totalRows: number;
  validRows: number;
  failedRows: number;
  updatedLoans: number;
  createdLoans: number;
  unchangedLoans: number;
  status: 'Completed' | 'Completed with errors' | 'Failed';
  errors: CbsImportError[];
  remarks: string;
}

export type TaskStatus = 'Open' | 'In Progress' | 'Completed' | 'Cancelled';
export type TaskCategory = 'Call' | 'Field visit' | 'PTP follow-up' | 'Collateral' | 'Legal follow-up' | 'Documentation' | 'Other';

/** Task assigned to a Recovery Manager (RM Task Management). */
export interface RmTask extends BaseEntity {
  title: string;
  description: string;
  rmId: string;
  loanId?: string;
  category: TaskCategory;
  priority: TaskPriority;
  dueDate: string;
  status: TaskStatus;
  source: 'Manual' | 'Suggested';
  /** Stable key of the rule that suggested it (prevents duplicates) */
  suggestionKey?: string;
  reason?: string;
  assignedByName: string;
  completedAt?: string;
  completionNotes?: string;
}

/** One loan-to-RM allocation event (RM Account Allocation → history). */
export interface Allocation extends BaseEntity {
  loanId: string;
  fromRmId?: string;
  toRmId: string;
  method: 'Manual' | 'Automatic' | 'Reassignment';
  reason: string;
  allocatedByName: string;
  batchId?: string;
  /** Automatic allocation: suitability score of the new RM (0-100) */
  score?: number;
  criteria?: string;
  /** Pending PTPs, open tasks, planned visits and calls that moved with the account */
  movedOpenItems?: number;
}

/** Incentive rates – a configurable prototype assumption, not a bank policy. */
export interface IncentiveConfig extends BaseEntity {
  name: string;
  /** % of recovered amount */
  baseRatePct: number;
  /** extra % on recoveries made while the loan was classified (Sub-Standard or worse) */
  nplPremiumPct: number;
  /** % uplift on (base + premium) when the monthly target is met */
  achievementBonusPct: number;
  bonusThresholdPct: number;
  /** maximum incentive per RM per month (BDT); 0 = no cap */
  monthlyCap: number;
  effectiveFrom: string;
  status: ActiveStatus;
  remarks: string;
}

export type IncentiveStatus = 'Calculated' | 'Pending Approval' | 'Approved' | 'Paid';

export interface Incentive extends BaseEntity {
  rmId: string;
  /** YYYY-MM */
  period: string;
  configId: string;
  recoveryAmount: number;
  nplRecoveryAmount: number;
  target: number;
  achievementPct: number;
  baseIncentive: number;
  nplPremium: number;
  achievementBonus: number;
  grossIncentive: number;
  capApplied: boolean;
  incentiveAmount: number;
  /** rates in force when calculated */
  rates: { baseRatePct: number; nplPremiumPct: number; achievementBonusPct: number; bonusThresholdPct: number; monthlyCap: number };
  status: IncentiveStatus;
  calculatedAt: string;
  submittedAt?: string;
  approvedByName?: string;
  approvedAt?: string;
  paidAt?: string;
  paymentRef?: string;
  remarks?: string;
}

export type EscalationType = 'Repeated broken PTP' | 'Geofence breach' | 'Overdue task' | 'No borrower contact' | 'Missed visit' | 'Target shortfall' | 'Borrower dispute' | 'Security concern' | 'Other';
export type EscalationStatus = 'Open' | 'Acknowledged' | 'In Progress' | 'Resolved' | 'Closed (No Action)';

export interface Escalation extends BaseEntity {
  rmId: string;
  loanId?: string;
  type: EscalationType;
  severity: WarningSeverity;
  title: string;
  description: string;
  raisedOn: string; // YYYY-MM-DD
  raisedByName: string;
  source: 'Manual' | 'Auto-detected';
  /** Supervisor (user) who owns it */
  supervisorId?: string;
  /** 1 = supervisor, 2 = Recovery Head */
  level: 1 | 2;
  /** SLA date */
  dueBy: string;
  status: EscalationStatus;
  /** De-duplication key of the detection rule */
  autoKey?: string;
  resolution?: string;
  resolvedOn?: string;
  resolvedByName?: string;
}

/** File attached to a visit, call, task or PTP. Content is kept in LocalStorage only when small enough. */
export interface Attachment extends BaseEntity {
  ownerType: 'visit' | 'call' | 'task' | 'ptp' | 'document';
  ownerId: string;
  fileName: string;
  mimeType: string;
  sizeKb: number;
  kind: 'image' | 'video' | 'audio' | 'other';
  /** data: URL – present only when contentStored */
  dataUrl?: string;
  contentStored: boolean;
  note?: string;
  uploadedByName: string;
}

/** Map of every persisted collection to its record type. */export interface CollectionMap {
  guarantors: Guarantor;
  court_diary: CourtDiaryEntry;
  legal_costs: LegalCost;
  auctions: Auction;
  work_orders: WorkOrder;
  section33: Section33Record;
  legal_referrals: LegalReferral;
  rm_tasks: RmTask;
  allocations: Allocation;
  call_schedules: CallSchedule;
  incentive_configs: IncentiveConfig;
  incentives: Incentive;
  escalations: Escalation;
  attachments: Attachment;
  dpd_history: DpdSnapshot;
  early_warnings: EarlyWarning;
  cbs_imports: CbsImport;
  regions: Region;
  panel_lawyers: PanelLawyer;
  comm_logs: CommLog;
  users: User;
  roles: Role;
  branches: Branch;
  customers: Customer;
  loans: Loan;
  rms: RecoveryManager;
  recoveries: Recovery;
  ptps: Ptp;
  calls: CallLog;
  visits: Visit;
  legal_cases: LegalCase;
  legal_notices: LegalNotice;
  documents: DocumentRecord;
  notifications: AppNotification;
  bot_campaigns: BotCampaign;
  bot_call_logs: BotCallLog;
  repayment_scores: RepaymentScore;
  write_offs: WriteOff;
  write_off_expenses: WriteOffExpense;
  write_off_followups: WriteOffFollowUp;
  write_off_imports: WriteOffImport;
  collaterals: Collateral;
  collateral_valuations: CollateralValuation;
  restructurings: Restructuring;
  parameters: Parameter;
  lookups: Lookup;
  holidays: Holiday;
  templates: MessageTemplate;
  gateways: Gateway;
  comm_rules: CommRule;
  reminders: Reminder;
  jobs: Job;
  job_runs: JobRun;
  audit_logs: AuditLog;
  field_history: FieldHistory;
  gps_logs: GpsLog;
  compliance_items: ComplianceItem;
  settlements: Settlement;
  sessions: Session;
  saved_reports: SavedReport;
  law_chambers: LawChamber;
  newspapers: Newspaper;
  valuation_vendors: ValuationVendor;
  security_types: SecurityTypeConfig;
  insurance_companies: InsuranceCompany;
  reschedule_templates: RescheduleTemplate;
  departments: Department;
  recovery_configs: RecoveryConfig;
  unified_comm_logs: UnifiedCommLog;
}

export type CollectionName = keyof CollectionMap;

export interface Option {
  value: string;
  label: string;
}
