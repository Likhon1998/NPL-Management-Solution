import type { CollectionName } from '../types';

/** Human-readable ID prefix for every collection. */
export const ID_PREFIX: Record<CollectionName, string> = {
  regions: 'REG',
  panel_lawyers: 'LAW',
  comm_logs: 'COM',
  users: 'USR',
  roles: 'ROL',
  branches: 'BR',
  customers: 'CUS',
  loans: 'LN',
  rms: 'RM',
  recoveries: 'REC',
  parking_entries: 'PRK',
  ptps: 'PTP',
  calls: 'CALL',
  visits: 'VIS',
  legal_cases: 'LEG',
  legal_notices: 'NTC',
  documents: 'DOC',
  notifications: 'NOT',
  bot_campaigns: 'CMP',
  bot_call_logs: 'BCL',
  repayment_scores: 'RPS',
  write_offs: 'WO',
  write_off_expenses: 'WOE',
  write_off_followups: 'WOF',
  write_off_imports: 'WOI',
  collaterals: 'COL',
  collateral_valuations: 'VAL',
  restructurings: 'RES',
  parameters: 'PRM',
  lookups: 'LKP',
  holidays: 'HOL',
  templates: 'TPL',
  letter_templates: 'LTT',
  reminder_letters: 'RLT',
  gateways: 'GW',
  comm_rules: 'RUL',
  reminders: 'REM',
  jobs: 'JOB',
  job_runs: 'RUN',
  audit_logs: 'AUD',
  field_history: 'FLD',
  gps_logs: 'GPS',
  compliance_items: 'CMPL',
  settlements: 'SET',
  sessions: 'SES',
  saved_reports: 'RPT',
  bank_report_templates: 'BRT',
  dpd_history: 'DPH',
  early_warnings: 'EWA',
  cbs_imports: 'IMP',
  rm_tasks: 'TSK',
  allocations: 'ALC',
  rm_assignment_imports: 'RAI',
  call_schedules: 'CSC',
  incentive_configs: 'ICF',
  incentives: 'INC',
  escalations: 'ESC',
  attachments: 'ATT',
  guarantors: 'GUA',
  court_diary: 'DRY',
  legal_costs: 'LCT',
  auctions: 'AUC',
  work_orders: 'WKO',
  section33: 'S33',
  legal_referrals: 'LRF',
  law_chambers: 'LCH',
  newspapers: 'NWP',
  valuation_vendors: 'VND',
  security_types: 'STP',
  insurance_companies: 'INS',
  reschedule_templates: 'RTM',
  departments: 'DEP',
  org_units: 'UNT',
  recovery_configs: 'RCF',
  unified_comm_logs: 'UCL',
  rescheduled_loan_inputs: 'RLI',
  rescheduled_loan_imports: 'RLU',
};

/** Common ID generator: PREFIX-00001 using max existing sequence + 1. */
export function generateId(collection: CollectionName, existing: { id: string }[]): string {
  const prefix = ID_PREFIX[collection];
  let max = 0;
  for (const rec of existing) {
    const m = rec.id.match(/-(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${prefix}-${String(max + 1).padStart(5, '0')}`;
}

export function seedId(collection: CollectionName, n: number): string {
  return `${ID_PREFIX[collection]}-${String(n).padStart(5, '0')}`;
}
