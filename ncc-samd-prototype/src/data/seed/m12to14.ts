import type {
  BotCallLog,
  Branch,
  CommRule,
  Customer,
  Gateway,
  InsuranceCompany,
  LawChamber,
  Loan,
  MessageTemplate,
  Newspaper,
  RecoveryConfig,
  RecoveryManager,
  Region,
  Reminder,
  RescheduleTemplate,
  SecurityTypeConfig,
  UnifiedCommLog,
  ValuationVendor,
  Department,
  OrgUnit,
} from '../../types';
import { seedId } from '../../utils/id';
import { addDays, formatBDT } from '../../utils/format';
import { base, isoAt, rel, TODAY } from './base';

/* ------------------------------------------------------------------ */
/* Module 12: Law Chambers, Newspapers, Vendors, Security Types,      */
/* Insurance Companies & Reschedule / Memo Templates                  */
/* ------------------------------------------------------------------ */

export function buildLawChambers(): LawChamber[] {
  const defs: [string, string, string, string, string, string, string, string, string, number, LawChamber['status']][] = [
    ['LC-001', 'Karim & Associates ', 'Barrister Rezaul Karim', 'EMP-LAW-2019-01', 'Artha Rin Adalat & Corporate Recovery', 'Artha Rin Adalat Dhaka, High Court Division', 'Dhaka', '01911-550000', 'karim.associates@chamber.test', 45000, 'Active'],
    ['LC-002', 'Nasrin Law Chamber ', 'Adv. Shamima Nasrin', 'EMP-LAW-2020-04', 'Execution & Mortgage Enforcement', 'Artha Rin Adalat Dhaka, Execution Courts', 'Dhaka', '01911-550010', 'nasrin.chamber@chamber.test', 38000, 'Active'],
    ['LC-003', 'Khaleque & Partners ', 'Adv. Abdul Khaleque', 'EMP-LAW-2020-09', 'NI Act Section 138 & Criminal Litigation', 'CMM Court Dhaka, Magistrate Courts', 'Dhaka', '01911-550020', 'khaleque.partners@chamber.test', 32000, 'Active'],
    ['LC-004', 'Hasan Legal Consultants ', 'Adv. Mahmudul Hasan', 'EMP-LAW-2021-03', 'Artha Rin & Certificate Cases', 'Artha Rin Adalat Chattogram, Cumilla, Sylhet', 'Chattogram', '01911-550030', 'hasan.legal@chamber.test', 35000, 'Active'],
    ['LC-005', 'Anwar Chambers ', 'Barrister Farhad Anwar', 'EMP-LAW-2022-07', 'Arbitration & Commercial Disputes', 'Arbitration Tribunal, Khulna & Rajshahi Courts', 'Khulna', '01911-550040', 'anwar.chambers@chamber.test', 30000, 'Active'],
    ['LC-006', 'Siddiqui & Partners Law Firm ', 'Adv. Tareq Siddiqui', 'EMP-LAW-2023-11', 'Title Search, Mutation & Civil Suits', 'District Judge Court Dhaka & Gazipur', 'Dhaka', '01911-550050', 'siddiqui.law@chamber.test', 28000, 'Active'],
    ['LC-007', 'Legacy Sylhet Counsel ', 'Adv. Rafiq Chowdhury', 'EMP-LAW-2017-02', 'General Banking Recovery', 'Sylhet District & Artha Rin Courts', 'Sylhet', '01911-550060', 'legacy.sylhet@chamber.test', 22000, 'Inactive'],
  ];
  return defs.map((d, i) => ({
    ...base('law_chambers', i + 1, 280),
    code: d[0],
    name: d[1],
    seniorPartner: d[2],
    empanelmentRef: d[3],
    specialization: d[4],
    courts: d[5],
    district: d[6],
    phone: d[7],
    email: d[8],
    address: `Suite ${401 + i * 12}, Court Chamber Complex, ${d[6]}`,
    retainerFee: d[9],
    status: d[10],
  }));
}

export function buildNewspapers(): Newspaper[] {
  const defs: [string, string, Newspaper['language'], Newspaper['circulationScope'], string, string, string, string, number, Newspaper['status']][] = [
    ['NP-BN-01', 'Daily Sangbad Pratidin ', 'Bangla', 'National Daily', 'Dhaka & Nationwide', 'Legal Notice Desk', '02-55010101', 'ads.pratidin@media.test', 28500, 'Active'],
    ['NP-EN-01', 'The Daily Bangla Star ', 'English', 'National Daily', 'Dhaka & Chattogram', 'Classified & Auction Desk', '02-55010202', 'notices.banglastar@media.test', 34000, 'Active'],
    ['NP-BN-02', 'Dainik Janatar Kantha ', 'Bangla', 'National Daily', 'All Divisions', 'Auction Notice Desk', '02-55010303', 'notice.janata@media.test', 26000, 'Active'],
    ['NP-EN-02', 'The Eastern Observer ', 'English', 'National Daily', 'Dhaka & Port Cities', 'Corporate & Legal Desk', '02-55010404', 'legal.observer@media.test', 31500, 'Active'],
    ['NP-BN-03', 'Dainik Arthaniti Barta ', 'Bangla', 'Financial Daily', 'Dhaka Commercial Zone', 'Tender & Auction Desk', '02-55010505', 'tender.arthaniti@media.test', 22000, 'Active'],
    ['NP-EN-03', 'The Chittagong Herald ', 'English', 'Regional Daily', 'Chattogram & Sylhet', 'Regional Legal Desk', '031-710200', 'notices.ctgherald@media.test', 18500, 'Inactive'],
  ];
  return defs.map((d, i) => ({
    ...base('newspapers', i + 1, 280),
    code: d[0],
    name: d[1],
    language: d[2],
    circulationScope: d[3],
    edition: d[4],
    contactDesk: d[5],
    phone: d[6],
    email: d[7],
    standardAdCost: d[8],
    status: d[9],
  }));
}

export function buildValuationVendors(): ValuationVendor[] {
  const defs: [string, string, string, ValuationVendor['category'], string, string, string, string, number, number, boolean, ValuationVendor['status']][] = [
    ['VV-001', 'Prime Valuers & Surveyors (BB Enlisted)', 'BB/ENL/VAL-101', 'All Assets', 'Engr. Tariqul Hasan', 'Dhaka', '01712-401101', 'reports@primevaluers.test', 36, 25000, true, 'Active'],
    ['VV-002', 'Delta Valuation Services (BB Enlisted)', 'BB/ENL/VAL-108', 'Real Estate & Land', 'Engr. Kamrul Islam', 'Dhaka', '01712-401102', 'desk@deltavaluers.test', 36, 22000, true, 'Active'],
    ['VV-003', 'Apex Surveyors Ltd. (BB Enlisted)', 'BB/ENL/VAL-114', 'Plant & Machinery', 'Engr. Mahfuz Ahmed', 'Chattogram', '01712-401103', 'survey@apexsurveyors.test', 24, 30000, true, 'Active'],
    ['VV-004', 'Bengal Inspection & Valuation Co. (BB Enlisted)', 'BB/ENL/VAL-122', 'All Assets', 'Arifur Rahman', 'Khulna', '01712-401104', 'info@bengalinspection.test', 36, 20000, true, 'Active'],
    ['VV-005', 'Padma Engineering & Asset Valuers ', 'BB/ENL/VAL-135', 'Vehicle & Chattel', 'Engr. Shakil Mahmud', 'Rajshahi', '01712-401105', 'valuation@padmaasset.test', 24, 15000, true, 'Active'],
    ['VV-006', 'Prime Valuers & Surveyors ', 'BB/ENL/VAL-101-LEGACY', 'Real Estate & Land', 'Engr. Tariqul Hasan', 'Dhaka', '01712-401106', 'legacy@primevaluers.test', 36, 24000, true, 'Active'],
  ];
  return defs.map((d, i) => ({
    ...base('valuation_vendors', i + 1, 280),
    code: d[0],
    name: d[1],
    bbEnlistmentNo: d[2],
    category: d[3],
    leadValuer: d[4],
    district: d[5],
    phone: d[6],
    email: d[7],
    validityMonths: d[8],
    standardFee: d[9],
    bbCompliant: d[10],
    status: d[11],
  }));
}

export function buildSecurityTypes(): SecurityTypeConfig[] {
  const defs: [string, string, SecurityTypeConfig['category'], string, number, number, boolean, number, string, SecurityTypeConfig['status']][] = [
    ['SEC-LB', 'Land & Building', 'Immovable', 'Registered Mortgage', 25, 36, true, 60, 'Commercial or residential land with superstructure.', 'Active'],
    ['SEC-IP', 'Industrial Plot', 'Immovable', 'Registered Mortgage', 25, 36, true, 60, 'Industrial estate plot / factory premises.', 'Active'],
    ['SEC-APT', 'Apartment', 'Immovable', 'Registered Mortgage', 20, 36, true, 60, 'Residential or commercial strata apartment unit.', 'Active'],
    ['SEC-MC', 'Machinery', 'Movable', 'Hypothecation', 40, 24, true, 60, 'Plant, textile, or industrial machinery under hypothecation.', 'Active'],
    ['SEC-VH', 'Vehicle', 'Movable', 'Hypothecation', 35, 24, true, 30, 'Commercial or passenger motor vehicle registered with BRTA.', 'Active'],
    ['SEC-ST', 'Stock & Inventory', 'Movable', 'Pledge', 45, 12, true, 30, 'Raw material or finished goods inventory under pledge/hypothecation.', 'Active'],
    ['SEC-FDR', 'FDR / Lien', 'Financial', 'Lien', 5, 12, false, 30, 'Fixed Deposit Receipt, DPS or government savings instrument under lien.', 'Active'],
  ];
  return defs.map((d, i) => ({
    ...base('security_types', i + 1, 280),
    code: d[0],
    name: d[1],
    category: d[2],
    defaultMortgageType: d[3],
    defaultFsvHaircutPct: d[4],
    valuationValidityMonths: d[5],
    insuranceRequired: d[6],
    defaultInsuranceLeadDays: d[7],
    description: d[8],
    status: d[9],
  }));
}

export function buildInsuranceCompanies(): InsuranceCompany[] {
  const defs: [string, string, string, string, string, string, string, number, InsuranceCompany['status']][] = [
    ['INS-001', 'Green Delta Insurance ', 'IDRA-NONLIFE-012', 'Fire, Industrial All Risk, Motor, Marine', 'Mr. Towhidul Alam', '01713-600101', 'corporate@greendelta.test', 21, 'Active'],
    ['INS-002', 'Pragati General Insurance ', 'IDRA-NONLIFE-018', 'Fire, Machinery Breakdown, Vehicle', 'Ms. Nusrat Jahan', '01713-600102', 'claims@pragati.test', 25, 'Active'],
    ['INS-003', 'Eastern Insurance ', 'IDRA-NONLIFE-024', 'Fire, Stock & Transit, Engineering', 'Mr. Saifur Rahman', '01713-600103', 'underwriting@eastern.test', 28, 'Active'],
    ['INS-004', 'Delta General Insurance ', 'IDRA-NONLIFE-031', 'Commercial Property, Motor, Flood & Cyclone', 'Ms. Farhana Kabir', '01713-600104', 'recovery.desk@deltagen.test', 20, 'Active'],
    ['INS-005', 'Reliance General Insurance ', 'IDRA-NONLIFE-039', 'Industrial Risk, Fire & Allied Perils', 'Mr. Ashraful Islam', '01713-600105', 'policy@reliance.test', 30, 'Active'],
    ['INS-006', 'Pioneer Insurance Co. ', 'IDRA-NONLIFE-044', 'Property, Cargo, Machinery', 'Mr. Kamrul Hasan', '01713-600106', 'legacy@pioneer.test', 35, 'Inactive'],
  ];
  return defs.map((d, i) => ({
    ...base('insurance_companies', i + 1, 280),
    code: d[0],
    name: d[1],
    licenseRef: d[2],
    coverageTypes: d[3],
    contactPerson: d[4],
    phone: d[5],
    email: d[6],
    claimSettlementDays: d[7],
    status: d[8],
  }));
}

export function buildRescheduleTemplates(): RescheduleTemplate[] {
  const defs: [
    string,
    string,
    RescheduleTemplate['proposalType'],
    number,
    number,
    number,
    number,
    RescheduleTemplate['graceInterestTreatment'],
    string,
    string,
    string,
    RescheduleTemplate['status'],
  ][] = [
    [
      'RTM-RES-01',
      'BRPD Standard Rescheduling (1st Cycle)',
      'Rescheduling',
      11,
      48,
      10,
      3,
      'Capitalised',
      'OFFICE CREDIT MEMORANDUM — STANDARD LOAN RESCHEDULING (SIMULATED)',
      'Recommended 1st-cycle rescheduling for {{borrowerName}} (A/C {{accountNo}}) with {{downPaymentPct}}% upfront down payment ({{downPaymentAmount}}), {{gracePeriodMonths}}-month grace period ({{graceInterestTreatment}}), and {{newTenureMonths}} monthly EMIs @ {{newInterestRate}}% p.a.',
      'BRPD Master Circular compliant — minimum 10% down payment on overdue/outstanding.',
      'Active',
    ],
    [
      'RTM-RES-02',
      'SME & Retail Cash-Flow Rescheduling',
      'Rescheduling',
      11.5,
      36,
      12,
      2,
      'Payable Monthly',
      'CREDIT MEMO — SME / RETAIL CASH-FLOW RESCHEDULING (SIMULATED)',
      'Cash-flow aligned rescheduling for {{borrowerName}} (A/C {{accountNo}}) against existing balance {{existingOutstanding}}. Borrower pays {{downPaymentAmount}} ({{downPaymentPct}}%) upfront; grace interest payable monthly for {{gracePeriodMonths}} months.',
      'Suitable for seasonal SME / retail defaults with verifiable income recovery.',
      'Active',
    ],
    [
      'RTM-RST-01',
      'Corporate Restructuring (With 6m Grace)',
      'Restructuring',
      10.5,
      60,
      15,
      6,
      'Deferred (Separate Ledger)',
      'EXECUTIVE COMMITTEE MEMO — CORPORATE RESTRUCTURING PROPOSAL (SIMULATED)',
      'Corporate restructuring memorandum for {{borrowerName}} (A/C {{accountNo}}, Outstanding {{existingOutstanding}}). Proposes {{newTenureMonths}}-month repayment @ {{newInterestRate}}% p.a., {{gracePeriodMonths}}-month moratorium with grace interest held in a separate deferred ledger.',
      'Requires Recovery Head & Head Office Credit Committee concurrence.',
      'Active',
    ],
    [
      'RTM-RST-02',
      'Industrial Revival Restructuring (With Grace Capitalisation)',
      'Restructuring',
      10,
      72,
      10,
      6,
      'Capitalised',
      'SPECIAL ASSET COMMITTEE MEMO — INDUSTRIAL REVIVAL RESTRUCTURING (SIMULATED)',
      'Revival package for {{borrowerName}} (A/C {{accountNo}}) extending tenure to {{newTenureMonths}} months @ {{newInterestRate}}% p.a. post {{gracePeriodMonths}}-month grace period (expiry {{graceExpiryDate}}).',
      'Subject to updated BB collateral valuation and cash-flow monitoring covenant.',
      'Active',
    ],
    [
      'RTM-OTS-01',
      'One-Time Settlement / Compromise Memo',
      'OTS / Compromise',
      0,
      6,
      25,
      0,
      'Waived / Exempt',
      'SETTLEMENT COMMITTEE MEMO — OTS / COMPROMISE OFFER (SIMULATED)',
      'One-Time Settlement / Compromise proposal for {{borrowerName}} (A/C {{accountNo}}). Against total outstanding {{existingOutstanding}}, borrower remits {{downPaymentAmount}} ({{downPaymentPct}}%) upfront and clears remaining compromise balance over {{newTenureMonths}} months.',
      'Interest waiver / compromise requires Executive Committee sign-off; core ledger remains unchanged in simulation.',
      'Active',
    ],
  ];
  return defs.map((d, i) => ({
    ...base('reschedule_templates', i + 1, 240),
    code: d[0],
    name: d[1],
    proposalType: d[2],
    defaultInterestRate: d[3],
    defaultTenureMonths: d[4],
    minDownPaymentPct: d[5],
    defaultGraceMonths: d[6],
    graceInterestTreatment: d[7],
    memoTitle: d[8],
    memoBodyTemplate: d[9],
    regulatoryNotes: d[10],
    status: d[11],
  }));
}

/* ------------------------------------------------------------------ */
/* Module 13: Departments & Recovery Configuration                    */
/* ------------------------------------------------------------------ */

export function buildDepartments(): Department[] {
  const defs: [string, string, Department['tier'], number | undefined, number | undefined, string, string, string, string][] = [
    ['REC-HO', 'Recovery Head Office', 'Head Office', undefined, undefined, 'Dr. Farhana Akter', 'recovery.ho@ncc.test', '02-55001001', 'Apex special asset policy, restructuring approvals and BB reporting.'],
    ['REC-CORP', 'Corporate Recovery Division', 'Head Office', undefined, undefined, 'Md. Anisur Rahman', 'corp.recovery@ncc.test', '02-55001002', 'High-value corporate NPL recovery, restructuring and workout coordination.'],
    ['REC-SME', 'SME & Retail Recovery Wing', 'Region', 1, undefined, 'Rehana Parvin', 'sme.recovery@ncc.test', '02-55001003', 'Regional SME, Retail & Cards collection operations and field RM oversight.'],
    ['LEG-LIT', 'Legal & Litigation Wing', 'Head Office', undefined, undefined, 'Barrister Tanvir Hossain', 'legal.recovery@ncc.test', '02-55001004', 'Artha Rin Adalat, NI Act Sec 138, court diary, auctions and panel lawyers.'],
    ['WO-SAM', 'Write-Off & Special Asset Unit', 'Head Office', undefined, undefined, 'Mr. Anwar Kabir', 'writeoff.recovery@ncc.test', '02-55001005', 'Post-write-off recovery tracking, provisioning verification and follow-ups.'],
    ['COL-INS', 'Collateral & Insurance Desk', 'Branch', 1, 1, 'Mr. Anwar Hossain', 'collateral.desk@ncc.test', '02-55001006', 'Security registration, BB re-valuations and 60/90-day insurance expiry control.'],
    ['AUD-CMP', 'Compliance & Internal Audit', 'Head Office', undefined, undefined, 'Nusrat Jahan', 'audit.compliance@ncc.test', '02-55001007', 'Independent audit trail verification, BRPD compliance and control testing.'],
    ['MIS-BOT', 'MIS, IT & Bot Operations', 'Head Office', undefined, undefined, 'Md. Rafiqul Islam', 'mis.admin@ncc.test', '02-55001008', 'System administration, RBAC governance, scheduler and SMS/Email/BOT gateways.'],
  ];
  return defs.map((d, i) => ({
    ...base('departments', i + 1, 320),
    code: d[0],
    name: d[1],
    tier: d[2],
    regionId: d[3] ? seedId('regions', d[3]) : undefined,
    branchId: d[4] ? seedId('branches', d[4]) : undefined,
    headName: d[5],
    email: d[6],
    phone: d[7],
    description: d[8],
    status: 'Active' as const,
  }));
}

/** Organizational units under each department for user organization and assignment. */
export function buildOrgUnits(): OrgUnit[] {
  // [code, name, deptNo, regionNo, branchNo, headUserNo, description]
  const defs: [string, string, number, number | undefined, number | undefined, number | undefined, string][] = [
    ['UNT-HO-POL', 'SAM Policy Unit', 1, undefined, undefined, 2, 'Special asset policy, BB reporting pack and recovery-head approvals.'],
    ['UNT-HO-CRD', 'HO Coordination Unit', 1, undefined, undefined, 3, 'Head-office coordination of regional recovery operations and escalations.'],
    ['UNT-COR-WK', 'Corporate Workout Unit', 2, undefined, undefined, 13, 'High-value corporate NPL workout, restructuring support and account follow-up.'],
    ['UNT-COR-MN', 'Corporate Monitoring Unit', 2, undefined, undefined, 4, 'Supervisor monitoring of corporate recovery portfolios and RM performance.'],
    ['UNT-SME-RC', 'SME Recovery Unit', 3, 1, undefined, 5, 'SME collection operations, field RM assignment and regional follow-up.'],
    ['UNT-RET-CD', 'Retail & Cards Recovery Unit', 3, 1, undefined, 7, 'Retail (Home / Car / Personal) and Cards recovery operations.'],
    ['UNT-LEG-LT', 'Litigation Unit', 4, undefined, undefined, 8, 'Artha Rin suits, NI Act cases, court diary and panel-lawyer coordination.'],
    ['UNT-LEG-DC', 'Legal Documentation Unit', 4, undefined, undefined, 9, 'Legal notices, case files and documentation support for litigation.'],
    ['UNT-WO-RC', 'Write-off Recovery Unit', 5, undefined, undefined, 3, 'Post write-off recovery tracking, provisioning follow-up and settlements.'],
    ['UNT-COL-CT', 'Collateral Control Unit', 6, 1, 1, undefined, 'Security registration, valuations, insurance expiry and collateral control.'],
    ['UNT-AUD-RV', 'Compliance Review Unit', 7, undefined, undefined, 11, 'Internal audit sampling, BRPD compliance checks and control testing.'],
    ['UNT-MIS-AD', 'System Admin Unit', 8, undefined, undefined, 1, 'User administration, RBAC, scheduler and communication gateway operations.'],
  ];
  return defs.map((d, i) => ({
    ...base('org_units', i + 1, 300),
    code: d[0],
    name: d[1],
    departmentId: seedId('departments', d[2]),
    regionId: d[3] ? seedId('regions', d[3]) : undefined,
    branchId: d[4] ? seedId('branches', d[4]) : undefined,
    headUserId: d[5] ? seedId('users', d[5]) : undefined,
    description: d[6],
    status: 'Active' as const,
  }));
}

export function buildRecoveryConfigs(
  regions: Region[],
  branches: Branch[],
  rms: RecoveryManager[],
  loans: Loan[],
): RecoveryConfig[] {
  const regionTargets = regions.map((r) => {
    const monthly = rms.filter((rm) => rm.regionId === r.id && rm.status === 'Active').reduce((s, rm) => s + rm.monthlyTarget, 0);
    return {
      regionId: r.id,
      monthlyTarget: monthly || 25_000_000,
      quarterlyTarget: (monthly || 25_000_000) * 3,
    };
  });

  const branchTargets = branches.map((b) => {
    const monthly = rms.filter((rm) => rm.branchId === b.id && rm.status === 'Active').reduce((s, rm) => s + rm.monthlyTarget, 0);
    return {
      branchId: b.id,
      monthlyTarget: monthly || 8_000_000,
      quarterlyTarget: (monthly || 8_000_000) * 3,
    };
  });

  const products = [...new Set(loans.map((l) => l.product))].slice(0, 10);
  const totalBranchMonthly = branchTargets.reduce((s, b) => s + b.monthlyTarget, 0);
  const totalPortfolioOut = loans.reduce((s, l) => s + l.outstanding, 0) || 1;
  const productTargets = products.map((product) => {
    const prodOut = loans.filter((l) => l.product === product).reduce((s, l) => s + l.outstanding, 0);
    const share = Math.max(0.05, prodOut / totalPortfolioOut);
    return {
      product,
      monthlyTarget: Math.round((totalBranchMonthly * share) / 100_000) * 100_000 || 3_000_000,
      recoveryRateGoalPct: product.includes('Card') ? 45 : product.includes('Home') ? 65 : 55,
    };
  });

  return [
    {
      ...base('recovery_configs', 1, 200),
      name: 'FY 2026 Master Recovery Policy',
      effectiveFrom: rel(-120),
      status: 'Active',
      dpdBuckets: [
        { code: 'BKT-CUR', label: '0 DPD (Current)', minDpd: 0, maxDpd: 0, classification: 'Standard' },
        { code: 'BKT-EARLY', label: '1–29 DPD (Early Watch)', minDpd: 1, maxDpd: 29, classification: 'Standard' },
        { code: 'BKT-SMA', label: '30–89 DPD (SMA)', minDpd: 30, maxDpd: 89, classification: 'SMA' },
        { code: 'BKT-SS', label: '90–179 DPD (Sub-Standard)', minDpd: 90, maxDpd: 179, classification: 'Sub-Standard' },
        { code: 'BKT-DF', label: '180–269 DPD (Doubtful)', minDpd: 180, maxDpd: 269, classification: 'Doubtful' },
        { code: 'BKT-BL', label: '270+ DPD (Bad/Loss)', minDpd: 270, maxDpd: 9999, classification: 'Bad/Loss' },
      ],
      regionTargets,
      branchTargets,
      productTargets,
      rmWorkloadCap: {
        maxAccountsPerRm: 18,
        maxExposurePerRm: 450_000_000,
        maxHighDpdAccounts: 10,
        maxOpenTasks: 25,
        enforceOnAutoAllocation: true,
      },
      autoAllocationRule: {
        enabled: true,
        geographyWeight: 25,
        borrowerTypeWeight: 15,
        productWeight: 15,
        dpdBucketWeight: 15,
        workloadWeight: 15,
        effectivenessWeight: 15,
        minScoreMargin: 6,
        maxMovesPerBatch: 15,
        moveOpenItemsByDefault: true,
      },
      escalationRules: {
        brokenPtpThreshold: 2,
        noContactDays: 15,
        overdueTaskGraceDays: 3,
        targetShortfallPct: 60,
        geofenceAlertEnabled: true,
        criticalSlaDays: 1,
        highSlaDays: 2,
        mediumSlaDays: 4,
        lowSlaDays: 7,
        autoEscalateToHeadDays: 5,
      },
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Module 14: Extended SMS / Email / BOT Call Rules & Unified Log     */
/* ------------------------------------------------------------------ */

export function enrichCommRules(
  baseRules: CommRule[],
  gateways: Gateway[],
  templates: MessageTemplate[],
): CommRule[] {
  const gwSms = gateways.find((g) => g.channel === 'SMS' && g.status === 'Active');
  const gwEmail = gateways.find((g) => g.channel === 'Email' && g.status === 'Active');
  const gwBot = gateways.find((g) => g.channel === 'BOT Call' && g.status === 'Active');
  const tplMap = new Map(templates.map((t) => [t.id, t]));

  const enriched = baseRules.map((r, idx): CommRule => {
    const tpl = tplMap.get(r.templateId);
    const triggerType: CommRule['triggerType'] =
      idx === 0
        ? 'DPD Threshold'
        : idx === 1
          ? 'PTP Due Today'
          : idx === 2
            ? 'DPD Threshold'
            : idx === 3
              ? 'PTP Broken'
              : idx === 4
                ? 'DPD Threshold'
                : 'DPD Threshold';

    if (r.channel === 'SMS') {
      return {
        ...r,
        triggerType,
        gatewayId: gwSms?.id,
        gatewayName: gwSms?.name ?? 'BanglaTel SMS Gateway',
        borrowerSegment: idx === 4 ? 'Corporate' : 'All',
        classificationFilter: idx === 4 ? 'Sub-Standard' : 'All',
        variablesUsed: ['{{customerName}}', '{{accountNo}}', '{{overdueAmount}}', '{{dpd}}', '{{rmPhone}}'],
        smsContent: tpl?.body ?? '',
        lastDeliveryStatus: 'Delivered (94% sim rate)',
        lastTestedAt: isoAt(rel(-2), 11, 15),
      };
    }

    if (r.channel === 'Email') {
      return {
        ...r,
        triggerType,
        gatewayId: gwEmail?.id,
        gatewayName: gwEmail?.name ?? 'Mail SMTP Relay',
        borrowerSegment: 'All',
        classificationFilter: idx === 5 ? 'Doubtful' : 'SMA',
        variablesUsed: ['{{customerName}}', '{{accountNo}}', '{{overdueAmount}}', '{{dpd}}', '{{branchName}}', '{{rmName}}', '{{rmPhone}}'],
        emailSubject: tpl?.subject || 'NCC Bank Notice — Loan {{accountNo}}',
        emailFormat: idx === 5 ? 'HTML' : 'Plain Text',
        emailContent:
          idx === 5
            ? `<div style="font-family:Arial,sans-serif;color:#1e293b"><h3>NCC Bank PLC — Demand Notice </h3><p>Dear <b>{{customerName}}</b>,</p><p>Loan A/C <b>{{accountNo}}</b> currently has an overdue balance of <b>{{overdueAmount}}</b> ({{dpd}} DPD).</p><p>Please remit payment at <b>{{branchName}}</b> or contact RM <b>{{rmName}}</b> ({{rmPhone}}).</p><p><em>Simulated prototype email — no real email sent.</em></p></div>`
            : tpl?.body ?? '',
        recipientScope: idx === 5 ? 'Borrower + Guarantor + Branch Manager' : 'Borrower + RM CC',
        senderName: 'NCC Bank Recovery Desk',
        replyTo: 'recovery@ncc.test',
        attachmentType: idx === 5 ? 'Demand Notice (Simulated PDF)' : 'Statement of Account (Simulated PDF)',
        lastDeliveryStatus: 'Delivered (97% sim rate)',
        lastTestedAt: isoAt(rel(-3), 15, 40),
      };
    }

    return {
      ...r,
      triggerType,
      gatewayId: gwBot?.id,
      gatewayName: gwBot?.name ?? 'Voice BOT Engine',
      borrowerSegment: 'All',
      classificationFilter: 'All',
      language: tpl?.language ?? 'Bangla',
      voiceTemplate: tpl?.body ?? '',
      dailyFrequencyCap: 2,
      weeklyFrequencyCap: 5,
      maxRetries: 3,
      retryIntervalMinutes: 120,
      retryOnStatuses: ['No Answer', 'Busy'],
      blackoutStart: '21:00',
      blackoutEnd: '08:00',
      respectHolidays: true,
      outcomeMapping: [
        { outcome: 'Commitment (PTP)', action: 'Auto-log Draft PTP & Notify Assigned RM' },
        { outcome: 'Callback Requested', action: 'Schedule RM Follow-up Call within 24h' },
        { outcome: 'Refused / Dispute', action: 'Flag Account & Raise Supervisor Escalation' },
        { outcome: 'Wrong / Unreachable', action: 'Create Contact Verification Task for Branch' },
      ],
      lastDeliveryStatus: 'Answered 71% (Simulated IVR)',
      lastTestedAt: isoAt(rel(-1), 16, 20),
    };
  });

  // Add 1 extra Email rule (Insurance Expiry Alert) + 1 extra BOT Call rule (PTP Follow-up English)
  const extraEmailTpl = templates[4];
  const extraBotTpl = templates[7] ?? templates[6];
  const extra: CommRule[] = [
    {
      ...base('comm_rules', enriched.length + 1, 90),
      name: 'Collateral Insurance Expiry Email Alert',
      minDpd: 0,
      maxDpd: 9999,
      channel: 'Email',
      templateId: extraEmailTpl?.id ?? seedId('templates', 5),
      frequency: 'Once',
      status: 'Active',
      triggerType: 'Insurance Expiring',
      gatewayId: gwEmail?.id,
      gatewayName: gwEmail?.name ?? 'Mail SMTP Relay',
      borrowerSegment: 'Corporate',
      classificationFilter: 'All',
      variablesUsed: ['{{customerName}}', '{{accountNo}}', '{{branchName}}', '{{rmName}}', '{{dueDate}}'],
      emailSubject: '[Action Required] Collateral Insurance Renewal — A/C {{accountNo}}',
      emailFormat: 'HTML',
      emailContent:
        '<div style="font-family:Arial,sans-serif"><h4>Collateral Insurance Renewal Reminder </h4><p>Dear {{customerName}},</p><p>Insurance coverage linked to loan {{accountNo}} at {{branchName}} is due for renewal by {{dueDate}}. Kindly submit the renewed policy copy to {{rmName}}.</p></div>',
      recipientScope: 'Borrower + RM CC',
      senderName: 'NCC Bank Collateral & Insurance Desk',
      replyTo: 'collateral.recovery@ncc.test',
      attachmentType: 'Statement of Account (Simulated PDF)',
      lastDeliveryStatus: 'Delivered (100% sim)',
      lastTestedAt: isoAt(rel(-4), 10, 0),
    },
    {
      ...base('comm_rules', enriched.length + 2, 85),
      name: 'AI BOT PTP Due Today Confirmation (English)',
      minDpd: 1,
      maxDpd: 179,
      channel: 'BOT Call',
      templateId: extraBotTpl?.id ?? seedId('templates', 8),
      frequency: 'Daily',
      status: 'Active',
      triggerType: 'PTP Due Today',
      gatewayId: gwBot?.id,
      gatewayName: gwBot?.name ?? 'Voice BOT Engine',
      borrowerSegment: 'SME',
      classificationFilter: 'All',
      language: 'English',
      voiceTemplate:
        extraBotTpl?.body ??
        'Hello {{customerName}}. This is an automated reminder from NCC Bank regarding your promised payment of {{overdueAmount}} on {{dueDate}} for A/C {{accountNo}}. Press 1 to confirm or 2 for RM callback. ',
      dailyFrequencyCap: 1,
      weeklyFrequencyCap: 3,
      maxRetries: 2,
      retryIntervalMinutes: 90,
      retryOnStatuses: ['No Answer', 'Busy'],
      blackoutStart: '21:00',
      blackoutEnd: '08:00',
      respectHolidays: true,
      outcomeMapping: [
        { outcome: 'Commitment (PTP)', action: 'Mark PTP Confirmed (Simulated)' },
        { outcome: 'Callback Requested', action: 'Schedule RM Callback Task' },
        { outcome: 'Refused / Dispute', action: 'Escalate to Recovery Supervisor' },
        { outcome: 'Wrong / Unreachable', action: 'Flag Mobile Number for Update' },
      ],
      lastDeliveryStatus: 'Answered 78% (Simulated IVR)',
      lastTestedAt: isoAt(rel(-2), 14, 5),
    },
  ];

  return [...enriched, ...extra];
}

export function buildUnifiedCommLogs(
  loans: Loan[],
  customers: Customer[],
  reminders: Reminder[],
  botCallLogs: BotCallLog[],
  rules: CommRule[],
  gateways: Gateway[],
): UnifiedCommLog[] {
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const gwByChannel = new Map(gateways.filter((g) => g.status === 'Active').map((g) => [g.channel, g.name]));
  const out: UnifiedCommLog[] = [];
  let seq = 0;

  // Seed from recent reminders (SMS & Email)
  const smsEmailReminders = reminders.filter((r) => r.channel === 'SMS' || r.channel === 'Email').slice(0, 26);
  smsEmailReminders.forEach((r, idx) => {
    const loan = loanMap.get(r.loanId);
    const cust = custMap.get(r.customerId);
    const matchingRule = rules.find((rule) => rule.channel === r.channel);
    seq += 1;
    out.push({
      ...base('unified_comm_logs', seq, idx % 15),
      loanId: r.loanId,
      customerId: r.customerId,
      borrowerName: cust?.name ?? 'Borrower',
      accountNo: loan?.accountNo ?? r.loanId,
      channel: r.channel,
      ruleId: matchingRule?.id,
      ruleName: matchingRule?.name ?? `${r.channel} Automated Rule`,
      triggerType: matchingRule?.triggerType ?? 'DPD Threshold',
      gatewayName: matchingRule?.gatewayName ?? gwByChannel.get(r.channel) ?? 'Gateway',
      subject: r.channel === 'Email' ? (matchingRule?.emailSubject ?? `Reminder for ${loan?.accountNo ?? r.loanId}`) : undefined,
      messageContent: r.message,
      attachmentName: r.channel === 'Email' ? matchingRule?.attachmentType : undefined,
      language: r.message.includes('প্রিয়') ? 'Bangla' : 'English',
      sentAt: r.sentAt,
      status: r.status === 'Pending' || r.status === 'Sent' ? 'Simulated' : r.status === 'Opened' ? 'Delivered' : r.status,
      response:
        r.status === 'Failed'
          ? r.failureReason ?? 'Simulated gateway bounce'
          : r.channel === 'SMS'
            ? 'SMSC ACK 200 OK (Simulated Delivery Receipt)'
            : 'SMTP 250 OK — Opened / Logged (Simulated)',
      source: r.source === 'Campaign' ? 'AI BOT Campaign (Simulated)' : r.source === 'Manual' ? 'Manual Dispatch' : 'Scheduler (Simulated)',
      simulated: true,
      simLabel: '— Simulated Only',
    });
  });

  // Seed from AI BOT Call logs
  botCallLogs.slice(0, 14).forEach((b, idx) => {
    const loan = loanMap.get(b.loanId);
    const cust = custMap.get(b.customerId);
    const botRule = rules.find((r) => r.channel === 'BOT Call');
    seq += 1;
    out.push({
      ...base('unified_comm_logs', seq, idx % 10),
      loanId: b.loanId,
      customerId: b.customerId,
      borrowerName: cust?.name ?? 'Borrower',
      accountNo: loan?.accountNo ?? b.loanId,
      channel: 'BOT Call',
      ruleId: botRule?.id,
      ruleName: botRule?.name ?? 'AI BOT Call Rule',
      triggerType: botRule?.triggerType ?? 'DPD Threshold',
      gatewayName: botRule?.gatewayName ?? gwByChannel.get('BOT Call') ?? 'Voice BOT Engine',
      messageContent: b.scriptPreview,
      language: b.language,
      sentAt: b.calledAt,
      status: b.callStatus,
      response: `${b.outcome}${b.dtmfChoice && b.dtmfChoice !== 'None' ? ` · DTMF: ${b.dtmfChoice}` : ''}${b.promisedAmount ? ` · Promised ${formatBDT(b.promisedAmount)} by ${addDays(TODAY, 4)}` : ''}`,
      source: 'AI BOT Campaign (Simulated)',
      simulated: true,
      simLabel: '— Simulated Only',
    });
  });

  return out.sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1));
}
