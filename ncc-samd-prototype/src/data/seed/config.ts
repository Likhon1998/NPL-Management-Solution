import type {
  BankReportTemplate,
  CommRule,
  ComplianceItem,
  Gateway,
  Holiday,
  Job,
  LetterTemplate,
  Lookup,
  MessageTemplate,
  Parameter,
  BotCampaign,
  SavedReport,
} from '../../types';
import { seedId } from '../../utils/id';
import { base, rel } from './base';

/** Mirrors reportEngine REPORT_CATALOG – kept here to avoid seed↔service circular imports. */
const BANK_REPORT_SEED: { type: string; group: string; description: string }[] = [
  { type: 'Dynamic Recovery Report', group: 'Recovery & collection', description: 'Collections by any dimension, or the receipt-level list, with collection vs target and variance.' },
  { type: 'Dynamic Write-Off Recovery Report', group: 'Recovery & collection', description: 'Recoveries made after a loan was written off, against the written-off amount.' },
  { type: 'Recovery Report', group: 'Recovery & collection', description: 'Month-wise collection vs target with variance, achievement, cumulative recovery and recovery effectiveness.' },
  { type: 'Top RM Performance', group: 'Recovery & collection', description: 'Recovery Managers ranked by collection with target, variance, calls, visits and PTP results.' },
  { type: 'Dynamic Call Report', group: 'Field & call activity', description: 'Call logs by outcome, RM, branch, month and more.' },
  { type: 'Dynamic Visit Report', group: 'Field & call activity', description: 'Field visits with GPS verification and borrower-met results.' },
  { type: 'Dynamic BOT Call Report', group: 'Field & call activity', description: 'Automated (BOT) call reminders: delivery status, source and failures.' },
  { type: 'Dynamic Case Report', group: 'Legal', description: 'Legal cases by court, district, type, stage, lawyer or branch with costs and recovery since filing.' },
  { type: 'Classified Loan List', group: 'Classified loans', description: 'All Sub-Standard / Doubtful / Bad-Loss loans as of the end date with provision required.' },
  { type: 'Existing CL List', group: 'Classified loans', description: 'Loans already classified at the opening date and where they stand now.' },
  { type: 'Global CL List', group: 'Classified loans', description: 'Classified borrowers consolidated across every branch and facility (bank-wide exposure).' },
  { type: 'CL Reporting', group: 'Classified loans', description: 'Classification statement: opening vs closing by category with provision required (bank SAM format).' },
  { type: 'Probable Write-Off Loan', group: 'Classified loans', description: 'Bad/Loss loans that meet the write-off DPD rule with provision, security and legal status.' },
  { type: "Director's Loan List", group: 'Portfolio', description: 'Facilities of borrowers linked to a bank director / related party.' },
  { type: 'Rescheduled Account List', group: 'Portfolio', description: 'Rescheduled and restructured accounts with their new terms.' },
  { type: 'Recovery Performance', group: 'Performance', description: 'Department scorecard for the bank and for each region.' },
  { type: 'Loan Portfolio', group: 'Portfolio', description: 'Every loan with balances, DPD and classification.' },
  { type: 'Classification Summary', group: 'Portfolio', description: 'Accounts, outstanding and provision by classification.' },
  { type: 'Recovery Collection', group: 'Recovery & collection', description: 'Receipt-level collection list.' },
  { type: 'Branch Performance', group: 'Performance', description: 'Branch-wise portfolio, NPL ratio and recovery.' },
  { type: 'PTP Performance', group: 'Performance', description: 'Promise-to-pay results by Recovery Manager.' },
  { type: 'Legal Case Status', group: 'Legal', description: 'Case-level status listing.' },
  { type: 'Collateral Coverage', group: 'Portfolio', description: 'Security cover and shortfall per loan.' },
];

/* ------------------------------- Parameters ------------------------------- */
const PARAMS: [string, string, string, string, Parameter['dataType'], string][] = [
  ['CLS_SMA_DPD', 'SMA threshold (days past due)', 'Classification', '30', 'number', 'DPD at or above which a loan becomes Special Mention Account (sample value).'],
  ['CLS_SS_DPD', 'Sub-Standard threshold (days)', 'Classification', '90', 'number', 'DPD at or above which a loan is Sub-Standard (sample value).'],
  ['CLS_DF_DPD', 'Doubtful threshold (days)', 'Classification', '180', 'number', 'DPD at or above which a loan is Doubtful (sample value).'],
  ['CLS_BL_DPD', 'Bad/Loss threshold (days)', 'Classification', '270', 'number', 'DPD at or above which a loan is Bad/Loss (sample value).'],
  ['PROV_STD', 'Provision rate – Standard', 'Provisioning', '1', 'percent', 'General provision on standard loans.'],
  ['PROV_SMA', 'Provision rate – SMA', 'Provisioning', '5', 'percent', 'Specific provision on SMA loans.'],
  ['PROV_SS', 'Provision rate – Sub-Standard', 'Provisioning', '20', 'percent', 'Specific provision on Sub-Standard loans.'],
  ['PROV_DF', 'Provision rate – Doubtful', 'Provisioning', '50', 'percent', 'Specific provision on Doubtful loans.'],
  ['PROV_BL', 'Provision rate – Bad/Loss', 'Provisioning', '100', 'percent', 'Specific provision on Bad/Loss loans.'],
  ['PTP_GRACE_DAYS', 'PTP grace period (days)', 'Recovery', '3', 'number', 'Days after promised date before a PTP is auto-marked Broken by the scheduler.'],
  ['PTP_MAX_RESCHEDULES', 'Max PTP reschedules', 'Recovery', '2', 'number', 'Maximum times a PTP may be rescheduled.'],
  ['VISIT_GEOFENCE_M', 'Visit geofence radius (metres)', 'Recovery', '200', 'number', 'GPS check-in within this distance of borrower location is verified.'],
  ['RESTR_MIN_DOWNPAY', 'Minimum down payment for restructuring', 'Restructuring', '10', 'percent', 'Minimum down payment percent to be eligible.'],
  ['RESTR_MAX_TENURE', 'Maximum restructured tenure (months)', 'Restructuring', '120', 'number', 'Upper limit of new tenure.'],
  ['RESTR_MAX_DPD', 'Maximum DPD eligible for restructuring', 'Restructuring', '269', 'number', 'Loans beyond this DPD are not eligible.'],
  ['SETTLE_MIN_RECOVERY', 'Minimum settlement as % of outstanding', 'Settlement', '60', 'percent', 'Settlement offers below this percent need exceptional approval.'],
  ['WO_MIN_DPD', 'Minimum DPD for write-off', 'Write-Off', '360', 'number', 'Loan must be at least this overdue to be proposed for write-off.'],
  ['WO_FULL_PROVISION', 'Full provisioning required', 'Write-Off', 'true', 'boolean', 'Require 100% provision before write-off approval.'],
  ['SEC_MIN_PWD_LEN', 'Minimum password length', 'Security', '6', 'number', 'Minimum characters required for passwords.'],
  ['SEC_MAX_FAILED', 'Maximum failed login attempts', 'Security', '5', 'number', 'Account locks after this many consecutive failures.'],
  ['SEC_SESSION_TIMEOUT', 'Session timeout (minutes)', 'Security', '30', 'number', 'Idle session timeout (informational in prototype).'],
  ['SEC_MFA', 'Multi-factor authentication', 'Security', 'false', 'boolean', 'Simulated – no real MFA is performed in this prototype.'],
  ['COMM_MAX_PER_DAY', 'Max reminders per borrower per day', 'Communication', '3', 'number', 'Frequency cap on automatic reminders.'],
  ['COMM_QUIET_HOURS', 'Quiet hours (no calls/SMS)', 'Communication', '21:00-08:00', 'text', 'Time window during which automatic reminders are suppressed.'],
  ['COL_VALUATION_VALIDITY', 'Valuation validity (months)', 'Collateral', '36', 'number', 'After this period collateral revaluation is due.'],
  ['COL_INSURANCE_ALERT_DAYS', 'Insurance expiry alert (days)', 'Collateral', '60', 'number', 'Alert window before insurance expires.'],
  ['LEG_HEARING_ALERT_DAYS', 'Hearing alert window (days)', 'Legal', '7', 'number', 'Upcoming-hearing alert horizon.'],
  ['LEG_ACTION_DPD', 'Legal action – minimum DPD', 'Legal', '180', 'number', 'Accounts at or above this DPD (with no case yet) are flagged by Legal Account Identification.'],
  ['LEG_ACTION_MIN_OUTSTANDING', 'Legal action – minimum outstanding (BDT)', 'Legal', '500000', 'number', 'Accounts below this outstanding are not flagged for legal action (cost-benefit rule).'],
  ['LEG_ACTION_BROKEN_PTP', 'Legal action – broken PTP count', 'Legal', '2', 'number', 'Accounts with at least this many broken promises are flagged regardless of DPD (if DPD > 90).'],
  ['DOC_EXPIRY_ALERT_DAYS', 'Document expiry alert (days)', 'Documentation', '60', 'number', 'Documents expiring within this window raise an expiry alert.'],
  ['KYC_REVIEW_MONTHS', 'KYC review cycle (months)', 'Documentation', '12', 'number', 'KYC profiles are reviewed at this interval.'],
];

export function buildParameters(): Parameter[] {
  return PARAMS.map((p, i) => ({
    ...base('parameters', i + 1, 300),
    code: p[0],
    name: p[1],
    category: p[2],
    value: p[3],
    dataType: p[4],
    description: p[5],
    effectiveFrom: rel(-300),
    status: 'Active' as const,
  }));
}

/* -------------------------------- Lookups -------------------------------- */
const LOOKUPS: [string, string, string][] = [
  ['Loan Product', 'TL', 'Term Loan'],
  ['Loan Product', 'WC', 'Working Capital'],
  ['Loan Product', 'PRJ', 'Project Loan'],
  ['Loan Product', 'LTR', 'Trade Finance (LTR)'],
  ['Loan Product', 'DL', 'Demand Loan'],
  ['Loan Product', 'SMT', 'SME Term Loan'],
  ['Loan Product', 'SMW', 'SME Working Capital'],
  ['Loan Product', 'AGR', 'Agri Loan'],
  ['Loan Product', 'CC', 'Cash Credit (Hypo)'],
  ['Loan Product', 'HL', 'Home Loan'],
  ['Loan Product', 'CL', 'Car Loan'],
  ['Loan Product', 'PL', 'Personal Loan'],
  ['Loan Product', 'CRC', 'Credit Card – Classic'],
  ['Loan Product', 'CRG', 'Credit Card – Gold'],
  ['Loan Product', 'CRP', 'Credit Card – Platinum'],
  ['Borrower Type', 'CORP', 'Corporate'],
  ['Borrower Type', 'SME', 'SME'],
  ['Borrower Type', 'RET', 'Retail'],
  ['Borrower Type', 'CARD', 'Cards'],
  ['Collateral Type', 'LB', 'Land & Building'],
  ['Collateral Type', 'IP', 'Industrial Plot'],
  ['Collateral Type', 'MC', 'Machinery'],
  ['Collateral Type', 'FDR', 'FDR / Lien'],
  ['Collateral Type', 'VH', 'Vehicle'],
  ['Collateral Type', 'ST', 'Stock & Inventory'],
  ['Collateral Type', 'APT', 'Apartment'],
  ['Court', 'ARA-D1', 'Artha Rin Adalat, Dhaka (1st Court)'],
  ['Court', 'ARA-D2', 'Artha Rin Adalat, Dhaka (2nd Court)'],
  ['Court', 'ARA-C', 'Artha Rin Adalat, Chattogram'],
  ['Court', 'CMM-D', 'Chief Metropolitan Magistrate Court, Dhaka'],
  ['Court', 'CERT-K', 'Certificate Court, Khulna'],
  ['Court', 'ARB', 'Arbitration Tribunal '],
  ['Payment Mode', 'CSH', 'Cash'],
  ['Payment Mode', 'CHQ', 'Cheque'],
  ['Payment Mode', 'BT', 'Bank Transfer'],
  ['Payment Mode', 'MB', 'Mobile Banking'],
  ['Document Category', 'POL', 'Policy'],
  ['Document Category', 'CIR', 'Circular'],
  ['Document Category', 'SOP', 'SOP'],
  ['Zone', 'DHC', 'Dhaka Central'],
  ['Zone', 'CTG', 'Chattogram'],
  ['Zone', 'KHL', 'Khulna'],
];

export function buildLookups(): Lookup[] {
  return LOOKUPS.map((l, i) => ({ ...base('lookups', i + 1, 300), type: l[0], code: l[1], label: l[2], status: 'Active' as const }));
}

/* -------------------------------- Holidays -------------------------------- */
const HOLIDAYS: [string, string, Holiday['type']][] = [
  ['2026-12-16', 'Victory Day', 'Public'],
  ['2026-12-25', 'Christmas Day', 'Public'],
  ['2026-12-31', 'Bank Closing Day (Annual)', 'Bank'],
  ['2027-02-21', "International Mother Language Day", 'Public'],
  ['2027-03-17', "Bangabandhu's Birthday ", 'Optional'],
  ['2027-03-26', 'Independence Day', 'Public'],
  ['2027-04-14', 'Pohela Boishakh', 'Public'],
  ['2027-05-01', 'May Day', 'Public'],
  ['2026-03-26', 'Independence Day', 'Public'],
  ['2026-04-14', 'Pohela Boishakh', 'Public'],
];

export function buildHolidays(): Holiday[] {
  return HOLIDAYS.map((h, i) => ({ ...base('holidays', i + 1, 300), date: h[0], name: h[1], type: h[2] }));
}

/* ------------------------------- Templates ------------------------------- */
export function buildTemplates(): MessageTemplate[] {
  const defs: [string, MessageTemplate['channel'], MessageTemplate['language'], string, string][] = [
    ['Friendly Reminder – SMS (English)', 'SMS', 'English', '', 'Dear {{customerName}}, your loan A/C {{accountNo}} has an overdue of {{overdueAmount}}. Please pay at {{branchName}} branch. - NCC Bank '],
    ['Friendly Reminder – SMS (Bangla)', 'SMS', 'Bangla', '', 'প্রিয় {{customerName}}, আপনার ঋণ হিসাব {{accountNo}} এ {{overdueAmount}} বকেয়া আছে। অনুগ্রহ করে {{branchName}} শাখায় পরিশোধ করুন। - এনসিসি ব্যাংক (ডেমো)'],
    ['Overdue Notice – SMS', 'SMS', 'English', '', 'URGENT: A/C {{accountNo}} is {{dpd}} days overdue ({{overdueAmount}}). Contact {{rmName}} on {{rmPhone}}. - NCC Bank '],
    ['Final Demand – SMS', 'SMS', 'English', '', 'FINAL NOTICE: Loan {{accountNo}} outstanding {{outstanding}}. Legal action will begin if unpaid. Call {{rmPhone}}. - NCC Bank '],
    ['Payment Reminder – Email', 'Email', 'English', 'Payment reminder for loan account {{accountNo}}', 'Dear {{customerName}},\n\nOur records show an overdue amount of {{overdueAmount}} on your loan account {{accountNo}} ({{dpd}} days past due).\n\nKindly arrange payment at {{branchName}} branch or contact your Recovery Manager {{rmName}} ({{rmPhone}}).\n\nRegards,\nSpecial Asset Management Division\nNCC Bank'],
    ['Demand Notice – Email', 'Email', 'English', 'Demand notice: loan account {{accountNo}}', 'Dear {{customerName}},\n\nDespite repeated reminders, {{overdueAmount}} remains overdue on account {{accountNo}}. Please settle within 15 days to avoid legal proceedings.\n\nNCC Bank'],
    ['BOT Call Script – Reminder', 'BOT Call', 'Bangla', '', 'আসসালামু আলাইকুম {{customerName}}। এনসিসি ব্যাংক থেকে বলছি। আপনার হিসাব {{accountNo}} এ {{overdueAmount}} বকেয়া রয়েছে। প্রতিশ্রুত তারিখ জানাতে ১ চাপুন। (ডেমো)'],
    ['BOT Call Script – PTP Follow-up', 'BOT Call', 'English', '', 'Hello {{customerName}}. This is an automated call from NCC Bank regarding your promise to pay on {{dueDate}} for account {{accountNo}}. Press 1 to confirm. '],
  ];
  return defs.map((d, i) => ({ ...base('templates', i + 1, 250), name: d[0], channel: d[1], language: d[2], subject: d[3], body: d[4], status: 'Active' as const }));
}

export function buildLetterTemplates(): LetterTemplate[] {
  const defs: [string, LetterTemplate['letterType'], LetterTemplate['language'], LetterTemplate['recipientMode'], string, string][] = [
    [
      '1st Reminder Letter – English',
      '1st Reminder',
      'English',
      'Borrower',
      'First Reminder – Loan Account {{accountNo}}',
      'Dear {{customerName}},\n\nThis is a polite reminder that your loan account {{accountNo}} (CIF {{cif}}) maintained with {{branchName}} branch currently shows an overdue amount of {{overdueAmount}} ({{dpd}} days past due). Total outstanding stands at {{outstanding}}.\n\nKindly arrange payment at the earliest at your servicing branch or contact your Recovery Manager {{rmName}} ({{rmPhone}}).\n\nThis letter is issued without prejudice to the Bank’s rights and remedies.\n\nYours faithfully,\nSpecial Asset Management Division',
    ],
    [
      '2nd Reminder Letter – English',
      '2nd Reminder',
      'English',
      'Borrower',
      'Second Reminder – Loan Account {{accountNo}}',
      'Dear {{customerName}},\n\nDespite our earlier reminder, overdue of {{overdueAmount}} remains unpaid on loan account {{accountNo}} (classification: {{classification}}). Outstanding is {{outstanding}}.\n\nPlease settle within 15 (fifteen) days of receipt of this letter. Failure may lead to intensified recovery measures including legal notice.\n\nContact {{rmName}} on {{rmPhone}} or visit {{branchName}} branch.\n\nYours faithfully,\nSpecial Asset Management Division',
    ],
    [
      'Final Reminder Letter – English',
      'Final Reminder',
      'English',
      'Borrower',
      'Final Reminder Before Legal Action – {{accountNo}}',
      'Dear {{customerName}},\n\nFINAL NOTICE: Loan account {{accountNo}} remains overdue for {{dpd}} days with overdue {{overdueAmount}} and outstanding {{outstanding}}.\n\nUnless full payment / acceptable settlement proposal is received within 7 (seven) days, the Bank may initiate legal proceedings including referral to Artha Rin Adalat without further notice.\n\nAddress for correspondence: {{customerAddress}}.\n\nYours faithfully,\nSpecial Asset Management Division',
    ],
    [
      '১ম রিমাইন্ডার চিঠি – বাংলা',
      '1st Reminder',
      'Bangla',
      'Borrower',
      'প্রথম রিমাইন্ডার – ঋণ হিসাব {{accountNo}}',
      'প্রিয় {{customerName}},\n\nএই চিঠির মাধ্যমে জানানো যাচ্ছে যে আপনার ঋণ হিসাব {{accountNo}} (CIF {{cif}}) এ {{overdueAmount}} টাকা বকেয়া রয়েছে ({{dpd}} দিন অতিবাহিত)। মোট বকেয়া {{outstanding}}।\n\nঅনুগ্রহ করে অবিলম্বে {{branchName}} শাখায় পরিশোধ করুন অথবা রিকভারি ম্যানেজার {{rmName}} ({{rmPhone}}) এর সাথে যোগাযোগ করুন।\n\nবিনীত,\nবিশেষ সম্পদ ব্যবস্থাপনা বিভাগ',
    ],
    [
      'Guarantor Notice – English',
      'Guarantor Notice',
      'English',
      'Guarantor',
      'Notice to Guarantor – Loan {{accountNo}}',
      'Dear {{guarantorName}},\n\nYou stood as guarantor for borrower {{customerName}} against loan account {{accountNo}}. The account is {{dpd}} days overdue with overdue {{overdueAmount}} and outstanding {{outstanding}}.\n\nAs guarantor you are jointly and severally liable. Kindly urge the borrower to regularise the account or contact {{rmName}} ({{rmPhone}}) at {{branchName}} branch within 15 days.\n\nYours faithfully,\nSpecial Asset Management Division',
    ],
    [
      'Borrower + Guarantor Pack – English',
      '2nd Reminder',
      'English',
      'Borrower And Guarantor',
      'Reminder Pack – Loan {{accountNo}}',
      'Dear {{recipientName}},\n\nThis reminder concerns loan account {{accountNo}} of {{customerName}}. Overdue: {{overdueAmount}}. Outstanding: {{outstanding}}. DPD: {{dpd}}. Classification: {{classification}}.\n\nPlease arrange immediate regularisation through {{branchName}} branch or Recovery Manager {{rmName}} ({{rmPhone}}).\n\nReference: {{referenceNo}} · Date: {{letterDate}}\n\nYours faithfully,\nSpecial Asset Management Division',
    ],
  ];
  return defs.map((d, i) => ({
    ...base('letter_templates', i + 1, 200),
    name: d[0],
    letterType: d[1],
    language: d[2],
    recipientMode: d[3],
    subject: d[4],
    body: d[5],
    status: 'Active' as const,
  }));
}

export function buildGateways(): Gateway[] {
  return [
    { ...base('gateways', 1, 200), name: 'BanglaTel SMS Gateway', channel: 'SMS', provider: 'Simulated SMS Provider', endpoint: 'https://sandbox.sms.ncc.test/v1/send', senderId: 'NCCBANK', dailyLimit: 50000, status: 'Active', lastTestAt: new Date(Date.now() - 86400000 * 3).toISOString(), lastTestResult: 'Success – 182 ms (simulated)' },
    { ...base('gateways', 2, 200), name: 'Mail SMTP Relay', channel: 'Email', provider: 'Simulated SMTP', endpoint: 'smtp://relay.ncc.test:587', senderId: 'recovery@ncc.test', dailyLimit: 20000, status: 'Active', lastTestAt: new Date(Date.now() - 86400000 * 5).toISOString(), lastTestResult: 'Success – 240 ms (simulated)' },
    { ...base('gateways', 3, 200), name: 'Voice BOT Engine', channel: 'BOT Call', provider: 'Simulated IVR Provider', endpoint: 'https://sandbox.voice.ncc.test/v2/calls', senderId: '09600-000000', dailyLimit: 3000, status: 'Active' },
    { ...base('gateways', 4, 200), name: 'Backup SMS Gateway', channel: 'SMS', provider: 'Simulated Backup Provider', endpoint: 'https://backup.sms.ncc.test/send', senderId: 'NCCREC', dailyLimit: 10000, status: 'Inactive', lastTestAt: new Date(Date.now() - 86400000 * 20).toISOString(), lastTestResult: 'Failed – timeout (simulated)' },
  ];
}

export function buildCommRules(): CommRule[] {
  const defs: [string, number, number, CommRule['channel'], number, CommRule['frequency']][] = [
    ['Early SMS reminder (1–29 DPD)', 1, 29, 'SMS', 1, 'Once'],
    ['SMA SMS reminder (30–59 DPD)', 30, 59, 'SMS', 3, 'Weekly'],
    ['SMA Email reminder (30–89 DPD)', 30, 89, 'Email', 5, 'Weekly'],
    ['BOT call reminder (60–119 DPD)', 60, 119, 'BOT Call', 7, 'Weekly'],
    ['Final demand SMS (90–269 DPD)', 90, 269, 'SMS', 4, 'Weekly'],
    ['Demand notice email (180+ DPD)', 180, 9999, 'Email', 6, 'Once'],
  ];
  return defs.map((d, i) => ({ ...base('comm_rules', i + 1, 200), name: d[0], minDpd: d[1], maxDpd: d[2], channel: d[3], templateId: seedId('templates', d[4]), frequency: d[5], status: 'Active' as const }));
}

/* ---------------------------------- Jobs ---------------------------------- */
export function buildJobs(): Job[] {
  const defs: [string, string, Job['category'], Job['frequencyType'], string, string, string, boolean, number, number, number][] = [
    ['CBS/CMS Incremental Sync', 'CBS_CMS_SYNC', 'CBS/CMS Sync', 'Daily', '0 0 * * *', 'Daily at 00:00', 'Simulated incremental sync from Core Banking & Card Management systems; refreshes DPD & loan classification.', true, 3, 15, 140],
    ['Daily DPD & Classification Refresh', 'DPD_REFRESH', 'DPD Recalculation', 'Daily', '0 1 * * *', 'Daily at 01:00', 'Re-evaluates loan classification from DPD using Global Parameter thresholds.', true, 2, 10, 150],
    ['PTP Expiry Check', 'PTP_EXPIRY', 'Alerts & Maintenance', 'Custom', '0 */6 * * *', 'Every 6 hours (Custom)', 'Marks overdue Pending promises as Broken after the grace period.', true, 2, 15, 42],
    ['Automated Reminder Dispatch', 'REMINDER_DISPATCH', 'Notification', 'Daily', '30 9 * * *', 'Daily at 09:30', 'Creates reminders for borrowers matching active communication rules (simulated delivery).', true, 3, 30, 38],
    ['Collateral Insurance Expiry Alert', 'INSURANCE_ALERT', 'Alerts & Maintenance', 'Weekly', '0 8 * * 1', 'Weekly (Monday 08:00)', 'Raises notifications for collateral insurance expiring soon.', true, 2, 30, 18],
    ['Court Hearing Alert', 'HEARING_ALERT', 'Notification', 'Daily', '0 7 * * *', 'Daily at 07:00', 'Notifies about hearings falling within the alert window.', true, 2, 15, 11],
    ['Compliance Due-date Alert', 'COMPLIANCE_ALERT', 'Alerts & Maintenance', 'Monthly', '0 8 1 * *', 'Monthly (1st at 08:00)', 'Flags overdue compliance items and updates their status.', true, 2, 60, 18],
    ['Nightly Data Backup (Simulated)', 'BACKUP_SIM', 'CBS/CMS Sync', 'One-time', '0 2 * * *', 'One-time / On-demand', 'Simulated backup – records a backup snapshot count without writing files.', false, 1, 10, 420],
  ];
  return defs.map((d, i) => ({
    ...base('jobs', i + 1, 250),
    name: d[0],
    jobType: d[1],
    category: d[2],
    frequencyType: d[3],
    cron: d[4],
    frequency: d[5],
    description: d[6],
    active: d[7],
    retryCount: d[8],
    retryIntervalMinutes: d[9],
    lastProcessedCount: d[10],
    lastRunAt: new Date(Date.now() - (i + 1) * 3600_000 * 5).toISOString(),
    lastStatus: i === 3 ? ('Failed' as const) : ('Success' as const),
    nextRunAt: new Date(Date.now() + (i + 1) * 3600_000 * 3).toISOString(),
  }));
}

/* ------------------------------- Compliance ------------------------------- */
const SAMPLE_NOTE = 'example requiring NCC Bank validation — prototype does not assert regulatory compliance.';

export function buildCompliance(): ComplianceItem[] {
  const defs: [
    string,
    string,
    string,
    string,
    ComplianceItem['registerGroup'],
    string,
    string,
    string,
    number,
    ComplianceItem['status'],
    string,
    string?,
  ][] = [
    ['BB-CL/01', 'Quarterly Classified Loan Statement & Provisioning Review', 'Bangladesh Bank', 'Regulatory Reporting', 'Bangladesh Bank NPL Circulars', 'BB BRPD NPL Reporting Reference ', 'Nusrat Jahan', 'Quarterly', 12, 'In Progress', 'Draft CL-1 to CL-5 schedule prepared for review.', 'CL_Statement_Sample_Q4.pdf'],
    ['BB-PR/02', 'Loan loss provision adequacy review (SMA / SS / DF / BL)', 'Bangladesh Bank', 'Provisioning', 'Bangladesh Bank NPL Circulars', 'BB BRPD Classification & Provisioning Reference ', 'Nusrat Jahan', 'Quarterly', 28, 'Pending', 'Awaiting CBS general ledger reconciliation.'],
    ['BB-WO/03', 'Write-off register & 100% provisioning verification', 'Bangladesh Bank', 'Write-off', 'Bangladesh Bank NPL Circulars', 'BB BRPD Write-Off Policy Reference ', 'Dr. Farhana Akter', 'Half-yearly', -9, 'Overdue', 'Pending Head Office review sign-off.'],
    ['BB-LG/04', 'Artha Rin Adalat & CIB large defaulter return', 'Bangladesh Bank', 'Legal', 'Bangladesh Bank NPL Circulars', 'BB CIB / Artha Rin Monitoring Reference ', 'Barrister Tanvir Hossain', 'Monthly', 6, 'In Progress', 'Panel lawyer case updates consolidated.', 'CIB_Monthly_Return_Sample.xlsx'],
    ['BB-RS/05', 'Rescheduled / restructured loan down-payment & cooling audit', 'Bangladesh Bank', 'Restructuring', 'Bangladesh Bank NPL Circulars', 'BB BRPD Rescheduling Reference ', 'Dr. Farhana Akter', 'Monthly', 20, 'Pending', 'Sample 5 accounts queued for down-payment audit.'],
    ['BB-CO/06', 'Collateral valuation currency & forced sale value check', 'Bangladesh Bank', 'Collateral', 'Bangladesh Bank NPL Circulars', 'BB Collateral Valuation Guideline Reference ', 'Nusrat Jahan', 'Annual', -30, 'Compliant', 'Valuation register reviewed – evidence archived.', 'Collateral_Valuation_Audit_Sample.pdf'],
    ['BB-DR/07', 'CIB monthly borrower status submission', 'Bangladesh Bank', 'Regulatory Reporting', 'Bangladesh Bank NPL Circulars', 'BB CIB Submission Reference ', 'Nusrat Jahan', 'Monthly', -12, 'Compliant', 'Submission acknowledged (simulated).', 'CIB_Ack_Receipt_Sample.pdf'],
    ['BB-IN/08', 'Interest suspense & waiver register verification', 'Bangladesh Bank', 'Settlement', 'Bangladesh Bank NPL Circulars', 'BB Interest Suspense Reference ', 'Dr. Farhana Akter', 'Quarterly', 34, 'Pending', 'Scheduled for end-of-quarter sign-off.'],
    ['INT-AUD-01', 'Internal audit observation closure – recovery workflow', 'Internal Audit', 'Audit', 'Internal SAM Protocols', 'NCC Recovery SOP Sec 4.2 ', 'Tahmina Sultana', 'Quarterly', -3, 'Overdue', 'Follow-up memo sent to Dhaka & Chattogram teams.'],
    ['INT-POL-02', 'Annual review of Internal Recovery & Settlement SOP', 'Board', 'Policy', 'Internal SAM Protocols', 'NCC Recovery Policy Manual v3 ', 'Dr. Farhana Akter', 'Annual', 70, 'Pending', 'Draft revisions shared with Board Risk Committee.'],
    ['INT-KYC-03', 'KYC / guarantor refresh for classified corporate borrowers', 'Internal Audit', 'KYC / AML', 'Internal SAM Protocols', 'NCC KYC & AML Protocol ', 'Nusrat Jahan', 'Annual', 45, 'In Progress', '18 of 20 corporate files updated.'],
    ['INT-HR-05', 'Recovery staff field conduct & RM call ethics attestation', 'Board', 'HR / Conduct', 'Internal SAM Protocols', 'NCC Field Conduct Code ', 'Md. Rafiqul Islam', 'Annual', 120, 'Pending', 'Annual attestation circular pending issuance.'],
    ['CBS-FC-01', 'CBS maker-checker control verification for loan modification & waivers', 'CBS Governance', 'CBS Controls', 'CBS Controls (Apr 2024 v2.0)', 'CBS Features and Controls, April 2024, Version 2.0 ', 'Md. Rafiqul Islam', 'Quarterly', 15, 'In Progress', 'Dual-authorization workflow verified for settlements & restructuring.', 'CBS_MakerChecker_Matrix_v2_Sample.pdf'],
    ['CBS-FC-02', 'CBS automated DPD & interest suspense posting reconciliation', 'CBS Governance', 'CBS Controls', 'CBS Controls (Apr 2024 v2.0)', 'CBS Features and Controls, April 2024, Version 2.0 ', 'Nusrat Jahan', 'Monthly', -5, 'Compliant', 'CBS batch DPD vs recovery shadow ledger reconciled cleanly.', 'CBS_DPD_Reconcile_Apr2024_v2_Sample.csv'],
    ['CBS-FC-03', 'CBS role-based access control & immutable audit trail review', 'CBS Governance', 'CBS Controls', 'CBS Controls (Apr 2024 v2.0)', 'CBS Features and Controls, April 2024, Version 2.0 ', 'Md. Rafiqul Islam', 'Quarterly', 40, 'Pending', 'Privileged admin roles queued for quarterly access recertification.'],
    ['DCDR-01', 'Primary Data Centre (DC) failover readiness & UPS/cooling check', 'IT Infrastructure', 'DC/DR Infrastructure', 'DC/DR Infrastructure', 'IT & DC/DR Infrastructure Requirement ', 'Md. Rafiqul Islam', 'Quarterly', 18, 'In Progress', 'Pre-drill hardware telemetry check scheduled with Infrastructure Ops.', 'DC_Health_Checklist_Sample.pdf'],
    ['DCDR-02', 'Disaster Recovery (DR) site replication RPO/RTO simulation drill', 'Internal Audit', 'DC/DR Infrastructure', 'DC/DR Infrastructure', 'IT & DC/DR Infrastructure Requirement ', 'Md. Rafiqul Islam', 'Half-yearly', 90, 'Pending', 'Target RPO <= 15m / RTO <= 2h test plan drafted.'],
    ['DCDR-03', 'Encrypted off-site database backup & customer data protection test', 'Internal Audit', 'DC/DR Infrastructure', 'DC/DR Infrastructure', 'IT & DC/DR Infrastructure Requirement ', 'Md. Rafiqul Islam', 'Half-yearly', -20, 'Compliant', 'Backup restore verification completed cleanly.', 'DR_Restore_Test_Log_Sample.pdf'],
  ];

  return defs.map((d, i) => ({
    ...base('compliance_items', i + 1, 120),
    reference: d[0],
    title: d[1],
    authority: d[2],
    category: d[3],
    registerGroup: d[4],
    circularOrPolicyRef: d[5],
    owner: d[6],
    frequency: d[7],
    dueDate: rel(d[8]),
    status: d[9],
    evidence: d[10],
    evidenceFileName: d[11],
    evidenceRef: d[11] ? `EVD-${String(202600 + i + 1)}` : undefined,
    evidenceFileSizeKb: d[11] ? 240 + i * 45 : undefined,
    evidenceUploadedBy: d[11] ? d[6] : undefined,
    evidenceUploadedAt: d[11] ? rel(Math.min(0, d[8])) : undefined,
    validationNote: SAMPLE_NOTE,
    lastReviewed: d[9] === 'Compliant' ? rel(d[8]) : undefined,
    remarks: d[9] === 'Overdue' ? 'Escalated in compliance review queue .' : '',
  }));
}

export function buildCampaigns(): BotCampaign[] {
  const defs: [string, BotCampaign['channel'], number, number, number, BotCampaign['status'], number, number, number, number][] = [
    ['SMA Early Reminder Wave', 'SMS', 30, 89, 1, 'Completed', 14, 14, 13, 1],
    ['BOT Call – Sub-Standard Follow-up', 'BOT Call', 90, 179, 7, 'Running', 12, 7, 5, 2],
    ['Email Demand Notices – Doubtful', 'Email', 180, 269, 6, 'Scheduled', 10, 0, 0, 0],
    ['PTP Confirmation Calls', 'BOT Call', 1, 9999, 8, 'Paused', 20, 6, 4, 2],
    ['Festive Season Courtesy SMS', 'SMS', 1, 29, 2, 'Draft', 0, 0, 0, 0],
  ];
  return defs.map((d, i) => ({
    ...base('bot_campaigns', i + 1, 40),
    name: d[0],
    channel: d[1],
    minDpd: d[2],
    maxDpd: d[3],
    templateId: seedId('templates', d[4]),
    scheduledAt: new Date(Date.now() + (i - 2) * 86400000).toISOString(),
    status: d[5],
    totalTargets: d[6],
    sent: d[7],
    delivered: d[8],
    failed: d[9],
  }));
}

export function buildSavedReports(): SavedReport[] {
  return [
    { ...base('saved_reports', 1, 30), name: 'Monthly NPL Classification Report', reportType: 'Classification Summary', description: 'All classified loans grouped by category.', from: undefined, to: undefined, classification: '', branchId: '', templateCode: 'SAM-RPT-018' },
    { ...base('saved_reports', 2, 22), name: 'Dhaka Branches – Recovery Collection (Last 90 days)', reportType: 'Recovery Collection', description: 'Collections for Dhaka region branches.', from: rel(-90), to: rel(0), classification: '', branchId: seedId('branches', 1), templateCode: 'SAM-RPT-019' },
    { ...base('saved_reports', 3, 10), name: 'Bad/Loss Accounts Watchlist', reportType: 'Loan Portfolio', description: 'Loan portfolio filtered to Bad/Loss.', from: undefined, to: undefined, classification: 'Bad/Loss', branchId: '', templateCode: 'SAM-RPT-017' },
  ];
}

/**
 * Official bank-provided report templates/formats for the Report Module.
 * Codes and circular refs are fictional samples issued by SAM Division.
 */
export function buildBankReportTemplates(): BankReportTemplate[] {
  const circularByGroup: Record<string, string> = {
    'Recovery & collection': 'SAM/MIS/2025/RC-01',
    'Field & call activity': 'SAM/MIS/2025/FA-01',
    Legal: 'SAM/MIS/2025/LG-01',
    'Classified loans': 'SAM/MIS/2025/CL-01',
    Portfolio: 'SAM/MIS/2025/PF-01',
    Performance: 'SAM/MIS/2025/PF-02',
  };
  return BANK_REPORT_SEED.map((r, i) => {
    const n = i + 1;
    const code = `SAM-RPT-${String(n).padStart(3, '0')}`;
    const landscape = /Dynamic|Portfolio|List|Reporting|Coverage|Collection/.test(r.type);
    return {
      ...base('bank_report_templates', n, 120 - n),
      code,
      name: r.type,
      category: r.group,
      engineReportType: r.type,
      version: '1.0',
      issuedBy: 'Special Asset Management Division, NCC Bank PLC',
      circularRef: circularByGroup[r.group] ?? 'SAM/MIS/2025/GEN-01',
      format: 'Bank Excel (.xlsx)' as const,
      status: 'Active' as const,
      effectiveFrom: '2025-01-01',
      description: r.description,
      fileName: `Bank_${r.type.replace(/[^A-Za-z0-9]+/g, '_')}_v1`,
      paperSize: 'A4' as const,
      orientation: landscape ? ('Landscape' as const) : ('Portrait' as const),
      headerLine1: 'NCC Bank PLC',
      headerLine2: 'Special Asset Management Division – Official Report Format',
      footerNote: `Generated from bank template ${code}. For internal MIS use. Not a Bangladesh Bank statutory return unless separately certified.`,
    };
  });
}
