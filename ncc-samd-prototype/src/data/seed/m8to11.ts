import type {
  BotCallLog,
  BotCallOutcome,
  BotCallStatus,
  BotCampaign,
  Collateral,
  CollateralValuation,
  Customer,
  LegalCase,
  Loan,
  MessageTemplate,
  Ptp,
  Recovery,
  RecoveryManager,
  RepaymentScore,
  Restructuring,
  User,
  WriteOff,
  WriteOffExpense,
  WriteOffFollowUp,
  WriteOffImport,
} from '../../types';
import { addDays, addMonths, formatBDT } from '../../utils/format';
import { computeRepaymentAssessment, defaultSmsScripts, defaultVoiceScripts } from '../../services/botEngine';
import { projectProposalFinancials } from '../../services/restructuringEngine';
import { base, isoAt, rel, TODAY } from './base';
import type { AuditEvent } from './operations';
import { createRng } from './rng';

export interface M8To11SeedInput {
  loans: Loan[];
  customers: Customer[];
  rms: RecoveryManager[];
  users: User[];
  ptps: Ptp[];
  calls: import('../../types').CallLog[];
  recoveries: Recovery[];
  legal_cases: LegalCase[];
  templates: MessageTemplate[];
  bot_campaigns: BotCampaign[];
  write_offs: WriteOff[];
  collaterals: Collateral[];
  restructurings: Restructuring[];
}

export function buildM8To11(input: M8To11SeedInput): {
  bot_campaigns: BotCampaign[];
  bot_call_logs: BotCallLog[];
  repayment_scores: RepaymentScore[];
  write_offs: WriteOff[];
  write_off_expenses: WriteOffExpense[];
  write_off_followups: WriteOffFollowUp[];
  write_off_imports: WriteOffImport[];
  collaterals: Collateral[];
  collateral_valuations: CollateralValuation[];
  restructurings: Restructuring[];
  auditEvents: AuditEvent[];
} {
  const rng = createRng(8011);
  const loanMap = new Map(input.loans.map((l) => [l.id, l]));
  const custMap = new Map(input.customers.map((c) => [c.id, c]));
  const rmMap = new Map(input.rms.map((r) => [r.id, r]));
  const tplMap = new Map(input.templates.map((t) => [t.id, t]));
  const auditEvents: AuditEvent[] = [];
  const headUserId = input.users.find((u) => u.username === 'recovery.head')?.id ?? input.users[0].id;
  const supUserId = input.users.find((u) => u.username === 'sup.dhaka')?.id ?? input.users[3]?.id ?? headUserId;

  /* ------------------------------------------------------------------ */
  /* Module 8: BOT Campaigns, Voice Call Outcome History, Repayment     */
  /* ------------------------------------------------------------------ */
  const bot_campaigns: BotCampaign[] = input.bot_campaigns.map((c, i) => {
    const tpl = tplMap.get(c.templateId);
    const language: 'Bangla' | 'English' = tpl?.language ?? (i % 2 === 0 ? 'English' : 'Bangla');
    return {
      ...c,
      language,
      targetMode: 'Segment',
      borrowerSegment: i === 1 ? 'SME' : i === 3 ? 'Retail' : '',
      scriptText: tpl?.body ?? (c.channel === 'BOT Call' ? defaultVoiceScripts()[language] : defaultSmsScripts()[language]),
      startedAt: c.status === 'Running' || c.status === 'Completed' || c.status === 'Paused' ? isoAt(rel(-rng.int(2, 18)), 10, 0) : undefined,
      stoppedAt: c.status === 'Completed' || c.status === 'Paused' ? isoAt(rel(-rng.int(1, 5)), 16, 30) : undefined,
      answered: c.channel === 'BOT Call' ? c.delivered : undefined,
      promisedCount: c.channel === 'BOT Call' ? Math.max(1, Math.floor(c.delivered * 0.55)) : undefined,
    };
  });

  // Add 1 more simulated Voice Call campaign (Bangla) and 1 completed SMS campaign (Bangla)
  const extraCampaigns: BotCampaign[] = [
    {
      ...base('bot_campaigns', bot_campaigns.length + 1, 14),
      name: 'Bangla Voice BOT – SMA & Sub-Standard Reminder',
      channel: 'BOT Call',
      language: 'Bangla',
      targetMode: 'Segment',
      minDpd: 30,
      maxDpd: 179,
      borrowerSegment: '',
      templateId: input.templates.find((t) => t.channel === 'BOT Call' && t.language === 'Bangla')?.id ?? input.templates[6]?.id ?? 'TPL-00007',
      scriptText: defaultVoiceScripts().Bangla,
      scheduledAt: isoAt(rel(-7), 10, 0),
      startedAt: isoAt(rel(-7), 10, 15),
      stoppedAt: isoAt(rel(-7), 12, 45),
      status: 'Completed',
      totalTargets: 16,
      sent: 16,
      delivered: 11,
      failed: 2,
      answered: 11,
      promisedCount: 6,
    },
    {
      ...base('bot_campaigns', bot_campaigns.length + 2, 5),
      name: 'AI Suggested Bangla SMS – High Probability Wave',
      channel: 'SMS',
      language: 'Bangla',
      targetMode: 'Segment',
      minDpd: 15,
      maxDpd: 90,
      borrowerSegment: 'Retail',
      templateId: input.templates.find((t) => t.channel === 'SMS' && t.language === 'Bangla')?.id ?? input.templates[1]?.id ?? 'TPL-00002',
      scriptText: defaultSmsScripts().Bangla,
      scheduledAt: isoAt(rel(-2), 9, 30),
      startedAt: isoAt(rel(-2), 9, 35),
      stoppedAt: isoAt(rel(-2), 10, 10),
      status: 'Completed',
      totalTargets: 12,
      sent: 12,
      delivered: 11,
      failed: 1,
    },
  ];
  bot_campaigns.push(...extraCampaigns);

  const bot_call_logs: BotCallLog[] = [];
  const voiceCampaigns = bot_campaigns.filter((c) => c.channel === 'BOT Call');
  const liveOverdue = input.loans.filter((l) => ['Active', 'Rescheduled', 'In Litigation'].includes(l.status) && l.overdue > 0);
  const outcomePlan: { status: BotCallStatus; outcome: BotCallOutcome; dtmf: string; sent: BotCallLog['simulatedSentiment']; ptp: boolean }[] = [
    { status: 'Answered', outcome: 'Commitment (PTP)', dtmf: '1 – Confirmed PTP', sent: 'Cooperative', ptp: true },
    { status: 'Answered', outcome: 'Callback Requested', dtmf: '2 – Requested RM Callback', sent: 'Neutral', ptp: false },
    { status: 'Answered', outcome: 'Partial Payment Promised', dtmf: '1 – Confirmed PTP', sent: 'Cooperative', ptp: true },
    { status: 'No Answer', outcome: 'No Answer', dtmf: 'None', sent: 'Neutral', ptp: false },
    { status: 'Answered', outcome: 'Commitment (PTP)', dtmf: '1 – Confirmed PTP', sent: 'Cooperative', ptp: true },
    { status: 'Busy', outcome: 'Busy', dtmf: 'None', sent: 'Neutral', ptp: false },
    { status: 'Answered', outcome: 'Refused / Dispute', dtmf: '9 – Disputed Amount', sent: 'Evasive', ptp: false },
    { status: 'Failed', outcome: 'Wrong / Unreachable', dtmf: 'None', sent: 'Neutral', ptp: false },
  ];

  let bclIdx = 0;
  voiceCampaigns.forEach((cmp, cIdx) => {
    const count = cmp.sent || 6;
    const lang = cmp.language ?? (cIdx % 2 === 0 ? 'English' : 'Bangla');
    for (let k = 0; k < count && liveOverdue.length > 0; k++) {
      bclIdx += 1;
      const loan = liveOverdue[(cIdx * 9 + k * 3) % liveOverdue.length];
      const cust = custMap.get(loan.customerId);
      const spec = outcomePlan[(bclIdx + cIdx) % outcomePlan.length];
      const daysAgo = rng.int(1, 20);
      const calledAt = isoAt(rel(-daysAgo), rng.int(9, 17), rng.int(0, 59));
      const promisedAmount = spec.ptp ? Math.max(5000, Math.round((loan.overdue * 0.25) / 1000) * 1000) : undefined;
      bot_call_logs.push({
        ...base('bot_call_logs', bclIdx, daysAgo),
        campaignId: cmp.id,
        loanId: loan.id,
        customerId: loan.customerId,
        language: lang,
        templateId: cmp.templateId,
        scriptPreview: `[${lang}] ${cust?.name ?? 'Borrower'} – ${loan.accountNo} (${formatBDT(loan.overdue)} overdue)`,
        callStatus: spec.status,
        outcome: spec.outcome,
        dtmfChoice: spec.dtmf,
        durationSec: spec.status === 'Answered' ? rng.int(34, 132) : 0,
        calledAt,
        simulatedSentiment: spec.sent,
        promisedAmount,
        promisedDate: spec.ptp ? addDays(TODAY, rng.int(2, 10)) : undefined,
        simulatedNote: `Simulated ${lang} voice BOT attempt (${spec.outcome}). No real phone call was placed.`,
      });
    }
  });

  const repayment_scores: RepaymentScore[] = liveOverdue.map((loan, idx) => {
    const cust = custMap.get(loan.customerId);
    const rm = rmMap.get(loan.rmId);
    const calc = computeRepaymentAssessment(
      loan,
      cust,
      {
        ptps: input.ptps,
        calls: input.calls,
        recoveries: input.recoveries,
        cases: input.legal_cases,
        botCalls: bot_call_logs,
      },
      TODAY,
      rm?.name,
      rm?.phone,
    );
    return {
      ...base('repayment_scores', idx + 1, 1),
      loanId: loan.id,
      customerId: loan.customerId,
      probabilityPct: calc.probabilityPct,
      band: calc.band,
      generatedAt: isoAt(TODAY, 8, 30),
      behaviorIndicators: calc.behaviorIndicators,
      drivers: calc.drivers,
      suggestedSmsEn: calc.suggestedSmsEn,
      suggestedSmsBn: calc.suggestedSmsBn,
      recommendedChannel: calc.recommendedChannel,
    };
  });

  auditEvents.push({
    at: isoAt(rel(-2), 10, 15),
    userId: headUserId,
    module: 'AI BOT & Notifications',
    action: 'GENERATE_REPAYMENT_SCORES',
    entityType: 'RepaymentScore',
    entityId: 'PORTFOLIO',
    description: `Simulated repayment probability & AI SMS suggestions generated for ${repayment_scores.length} live overdue loans.`,
  });

  /* ------------------------------------------------------------------ */
  /* Module 9: Write-Off Expenses, Follow-Ups, Targets & Bulk History   */
  /* ------------------------------------------------------------------ */
  const write_offs: WriteOff[] = input.write_offs.map((w) => ({
    ...w,
    targetRecoveryAmount: w.targetRecoveryAmount ?? Math.round((w.proposedAmount * 0.3) / 1000) * 1000,
  }));

  const writtenItems = write_offs.filter((w) => w.status === 'Written Off');
  const write_off_expenses: WriteOffExpense[] = [];
  const EXP_CATS: WriteOffExpense['category'][] = ['Legal costs', 'Recovery costs', 'Operational costs'];
  const EXP_NOTES: Record<WriteOffExpense['category'], string[]> = {
    'Legal costs': ['Court fee & lawyer retainer for post-WO execution', 'Certified decree & stamp charges'],
    'Recovery costs': ['Third-party skip-tracing & recovery agent fee', 'Guarantor asset verification & travel'],
    'Operational costs': ['Registered legal notice & courier charges', 'Document archival & auction publication cost'],
  };
  let expSeq = 0;
  writtenItems.forEach((w, idx) => {
    const startDate = w.approvalDate ?? w.proposedDate;
    for (let k = 0; k < 2; k++) {
      expSeq += 1;
      const cat = EXP_CATS[(idx + k) % EXP_CATS.length];
      const dt = addDays(startDate, 10 + k * 24);
      const safeDate = dt > TODAY ? rel(-rng.int(2, 14)) : dt;
      const amt = rng.pick([8500, 14000, 22000, 35000, 12500]);
      write_off_expenses.push({
        ...base('write_off_expenses', expSeq, 10 + k),
        writeOffId: w.id,
        loanId: w.loanId,
        category: cat,
        date: safeDate,
        amount: amt,
        payee: cat === 'Legal costs' ? 'Panel Lawyer Chamber' : cat === 'Recovery costs' ? 'Field Recovery Team' : 'Operations Desk',
        voucherNo: `VCH-WO-${String(100 + expSeq)}`,
        remarks: EXP_NOTES[cat][k % 2],
        recordedByName: 'Dr. Farhana Akter',
      });
    }
  });

  const write_off_followups: WriteOffFollowUp[] = [];
  const FUP_METHODS: WriteOffFollowUp['method'][] = ['Phone Call', 'Field Visit', 'Notice / Letter', 'Guarantor Contact', 'Legal Follow-up', 'Skip Tracing'];
  const FUP_STATUSES: WriteOffFollowUp['status'][] = ['Completed', 'Promise Obtained', 'No Response', 'Scheduled'];
  let fupSeq = 0;
  writtenItems.forEach((w, idx) => {
    const loan = loanMap.get(w.loanId);
    const cust = loan ? custMap.get(loan.customerId) : undefined;
    for (let k = 0; k < 2; k++) {
      fupSeq += 1;
      const status = FUP_STATUSES[(idx + k) % FUP_STATUSES.length];
      const fDate = status === 'Scheduled' ? rel(rng.int(2, 10)) : rel(-rng.int(3, 45));
      write_off_followups.push({
        ...base('write_off_followups', fupSeq, 8),
        writeOffId: w.id,
        loanId: w.loanId,
        followUpDate: fDate,
        method: FUP_METHODS[(idx + k * 2) % FUP_METHODS.length],
        contactPerson: cust?.contactPerson ?? cust?.name ?? 'Borrower / Guarantor',
        outcome:
          status === 'Promise Obtained'
            ? 'Guarantor offered partial compromise payment this month.'
            : status === 'No Response'
              ? 'Primary phone switched off; follow-up notice queued.'
              : status === 'Scheduled'
                ? 'Scheduled follow-up meeting at branch.'
                : 'Contacted borrower representative and issued demand schedule.',
        nextFollowUpDate: status === 'Scheduled' ? fDate : addDays(TODAY, rng.int(5, 18)),
        status,
        rmId: loan?.rmId,
        officerName: rmMap.get(loan?.rmId ?? '')?.name ?? 'Recovery Officer',
        remarks: 'Tracked under post-write-off recovery monitoring.',
      });
    }
  });

  const write_off_imports: WriteOffImport[] = [
    {
      ...base('write_off_imports', 1, 28),
      importType: 'Write-Off Loan Data',
      fileName: 'Bank_WriteOff_Loan_Upload_Template_v1.csv',
      uploadedAt: isoAt(rel(-28), 10, 15),
      uploadedByName: 'Dr. Farhana Akter',
      totalRows: 6,
      validRows: 6,
      failedRows: 0,
      appliedCount: 6,
      status: 'Completed',
      errors: [],
      remarks: 'Bank template SAM-WO-LOAN-BULK-v1: 6 write-off loan(s) loaded, 0 already written off, 0 error(s).',
      templateCode: 'SAM-WO-LOAN-BULK-v1',
    },
    {
      ...base('write_off_imports', 2, 20),
      importType: 'Write-Off Payments',
      fileName: 'WO_POST_RECOVERY_2026_11.csv',
      uploadedAt: isoAt(rel(-20), 11, 20),
      uploadedByName: 'Dr. Farhana Akter',
      totalRows: 4,
      validRows: 4,
      failedRows: 0,
      appliedCount: 4,
      status: 'Completed',
      errors: [],
      remarks: 'Write-Off Payments import: 4 applied, 0 skipped.',
    },
  ];

  auditEvents.push({
    at: isoAt(rel(-15), 14, 10),
    userId: headUserId,
    module: 'Write-Off Management',
    action: 'CREATE_WO_EXPENSE',
    entityType: 'WriteOffExpense',
    entityId: write_off_expenses[0]?.id ?? 'WOE-00001',
    description: 'Post-write-off legal & recovery expenses logged for active write-off cases.',
  });

  /* ------------------------------------------------------------------ */
  /* Module 10: Collateral Security Enrichment & BB Valuations          */
  /* ------------------------------------------------------------------ */
  const collateral_valuations: CollateralValuation[] = [];
  let valSeq = 0;
  const BB_VENDORS = [
    'Prime Valuers & Surveyors (BB Enlisted)',
    'Delta Valuation Services (BB Enlisted)',
    'Apex Surveyors Ltd. (BB Enlisted)',
    'Bengal Inspection & Valuation Co. (BB Enlisted)',
  ];

  const collaterals: Collateral[] = input.collaterals.map((c, idx) => {
    const loan = loanMap.get(c.loanId);
    const cust = loan ? custMap.get(loan.customerId) : undefined;
    const hasMulti = idx < 28; // First 28 collaterals have 2+ BB valuations so first vs present value delta is clear
    const firstValDate = hasMulti ? addMonths(c.valuationDate, -34) : c.valuationDate;
    const firstMv = hasMulti ? Math.round((c.marketValue * (idx % 3 === 0 ? 0.88 : 1.07)) / 10000) * 10000 : c.marketValue;
    const firstFsv = Math.round(firstMv * 0.75);
    const valCount = hasMulti ? 2 : 1;
    const nextValDate = addMonths(c.valuationDate, 36);

    // Ensure rich insurance expiry spread across Expired (<0), <=60d, 61-90d, and >90d
    let insuranceExpiry = c.insuranceExpiry;
    let insuranceIssueDate = c.insuranceExpiry ? addMonths(c.insuranceExpiry, -12) : undefined;
    if (insuranceExpiry && c.status === 'Held') {
      if (idx % 11 === 1) insuranceExpiry = rel(-rng.int(5, 35)); // Expired
      else if (idx % 11 === 2) insuranceExpiry = rel(rng.int(8, 52)); // Expiring <= 60d
      else if (idx % 11 === 3) insuranceExpiry = rel(rng.int(64, 86)); // Expiring 61-90d
      else if (idx % 11 === 4) insuranceExpiry = rel(rng.int(110, 260)); // Active (> 90d)
      insuranceIssueDate = addMonths(insuranceExpiry, -12);
    }

    valSeq += 1;
    collateral_valuations.push({
      ...base('collateral_valuations', valSeq, 30),
      collateralId: c.id,
      loanId: c.loanId,
      valuationNo: 1,
      valuationKind: 'Initial',
      valuationDate: firstValDate,
      nextValuationDate: addMonths(firstValDate, 36),
      valuationVendor: BB_VENDORS[idx % BB_VENDORS.length],
      bbEnlistmentRef: `BB/VAL/ENL-${1040 + idx}`,
      marketValue: firstMv,
      forcedSaleValue: firstFsv,
      bbCompliant: true,
      remarks: 'Initial security valuation on onboarding.',
      recordedByName: 'Nusrat Jahan',
    });

    if (hasMulti) {
      valSeq += 1;
      collateral_valuations.push({
        ...base('collateral_valuations', valSeq, 10),
        collateralId: c.id,
        loanId: c.loanId,
        valuationNo: 2,
        valuationKind: 'BB Periodic Valuation',
        valuationDate: c.valuationDate,
        nextValuationDate: nextValDate,
        valuationVendor: c.valuer,
        bbEnlistmentRef: `BB/VAL/PER-${2026 + idx}`,
        marketValue: c.marketValue,
        forcedSaleValue: c.forcedSaleValue,
        previousMarketValue: firstMv,
        bbCompliant: true,
        remarks: `Periodic BB revaluation for ${cust?.name ?? c.ownerName}.`,
        recordedByName: 'Dr. Farhana Akter',
      });
    }

    return {
      ...c,
      firstMarketValue: firstMv,
      firstValuationDate: firstValDate,
      valuationCount: valCount,
      nextValuationDate: nextValDate,
      insuranceIssueDate,
      insuranceExpiry,
      reminderEnabled: !!insuranceExpiry,
      reminderDaysBefore: idx % 3 === 0 ? 90 : 60,
      reminderChannels: idx % 2 === 0 ? ['SMS', 'Email'] : ['SMS'],
      reminderRecipients: 'Borrower, Assigned RM, Branch Manager',
    };
  });

  auditEvents.push({
    at: isoAt(rel(-8), 11, 45),
    userId: supUserId,
    module: 'Customer Collateral Security',
    action: 'ADD_BB_VALUATION',
    entityType: 'CollateralValuation',
    entityId: collateral_valuations[1]?.id ?? 'VAL-00002',
    description: 'Bangladesh Bank compliant periodic security valuation verified in register.',
  });

  /* ------------------------------------------------------------------ */
  /* Module 11: Rescheduling, Restructuring & OTS / Compromise Proposals*/
  /* ------------------------------------------------------------------ */
  const restructurings: Restructuring[] = input.restructurings.map((r, i) => {
    const loan = loanMap.get(r.loanId);
    const existingOutstanding = r.existingOutstanding ?? (loan ? loan.outstanding + Math.round(loan.outstanding * (r.downPaymentPct / 100)) : 0);
    const downPaymentAmount = Math.round((existingOutstanding * r.downPaymentPct) / 100);
    const gracePeriodMonths = i % 3 === 0 ? 3 : i % 3 === 1 ? 6 : 0;
    const adjustmentDate = r.requestDate;
    const graceInterestTreatment: Restructuring['graceInterestTreatment'] =
      i % 4 === 0 ? 'Capitalised' : i % 4 === 1 ? 'Deferred (Separate Ledger)' : i % 4 === 2 ? 'Payable Monthly' : 'Waived / Exempt';
    const newDisbursementAmount = r.type === 'Restructuring' && i % 2 === 1 ? 500000 : 0;
    const rescheduleCount = (i % 2) + 1;
    const proj = projectProposalFinancials({
      type: r.type,
      existingOutstanding,
      downPaymentAmount,
      newDisbursementAmount,
      gracePeriodMonths,
      graceInterestTreatment,
      interestRate: r.newInterestRate,
      tenureMonths: r.newTenureMonths,
      adjustmentDate,
    });
    return {
      ...r,
      existingOutstanding,
      proposedTerms: r.proposedTerms ?? proj.recommendedTermsSummary,
      gracePeriodMonths,
      gracePeriodExpiryDate: addMonths(adjustmentDate, gracePeriodMonths),
      graceInterestTreatment,
      newDisbursementAmount,
      rescheduleCount,
      downPaymentAmount,
      adjustmentDate,
      remarks: r.remarks ?? r.reason,
      memoRef: `NCC/REC/MEMO/2026/${r.id}`,
      memoGeneratedAt: ['Approved', 'Implemented'].includes(r.status) ? isoAt(addDays(r.requestDate, 12), 16, 0) : undefined,
      approvedAt: ['Approved', 'Implemented', 'Rejected'].includes(r.status) ? isoAt(addDays(r.requestDate, 12), 15, 30) : undefined,
      simulatedExecutedAt: r.status === 'Implemented' ? isoAt(addDays(r.requestDate, 35), 11, 0) : undefined,
      simulated: true,
    };
  });

  // Add 3 OTS / Compromise proposals on live overdue loans without open restructuring proposals
  const takenLoans = new Set(restructurings.map((r) => r.loanId));
  const otsPool = input.loans.filter(
    (l) => ['Active', 'In Litigation'].includes(l.status) && l.dpd >= 90 && !takenLoans.has(l.id),
  );
  const otsSpecs: { status: Restructuring['status']; daysAgo: number; offerPct: number; downPct: number; tenure: number; reason: string }[] = [
    { status: 'Under Review', daysAgo: 8, offerPct: 72, downPct: 25, tenure: 6, reason: 'Borrower offered 72% one-time settlement from third-party property sale (Simulated).' },
    { status: 'Approved', daysAgo: 19, offerPct: 68, downPct: 30, tenure: 4, reason: 'Compromise OTS proposal approved by supervisor committee subject to 4-month schedule (Simulated).' },
    { status: 'Draft', daysAgo: 3, offerPct: 75, downPct: 20, tenure: 9, reason: 'Draft OTS compromise offer under branch negotiation (Simulated).' },
  ];

  otsSpecs.forEach((sp, i) => {
    const loan = otsPool[i];
    if (!loan) return;
    const reqDate = rel(-sp.daysAgo);
    const idNum = restructurings.length + 1;
    const id = `RES-${String(idNum).padStart(5, '0')}`;
    const existingOutstanding = loan.outstanding;
    const otsOfferAmount = Math.round((existingOutstanding * sp.offerPct) / 100);
    const downPaymentAmount = Math.round((existingOutstanding * sp.downPct) / 100);
    const proj = projectProposalFinancials({
      type: 'OTS / Compromise',
      existingOutstanding,
      downPaymentAmount,
      newDisbursementAmount: 0,
      gracePeriodMonths: 0,
      graceInterestTreatment: 'Waived / Exempt',
      interestRate: 0,
      tenureMonths: sp.tenure,
      adjustmentDate: reqDate,
      otsOfferAmount,
    });

    restructurings.push({
      ...base('restructurings', idNum, sp.daysAgo),
      loanId: loan.id,
      type: 'OTS / Compromise',
      requestDate: reqDate,
      existingOutstanding,
      proposedTerms: proj.recommendedTermsSummary,
      gracePeriodMonths: 0,
      gracePeriodExpiryDate: reqDate,
      graceInterestTreatment: 'Waived / Exempt',
      newDisbursementAmount: 0,
      rescheduleCount: 1,
      downPaymentAmount,
      downPaymentPct: proj.downPaymentPct,
      adjustmentDate: reqDate,
      newTenureMonths: sp.tenure,
      newInterestRate: 0,
      newEmi: proj.installmentAmount,
      otsOfferAmount,
      otsWaiverAmount: proj.otsWaiverAmount,
      reason: sp.reason,
      remarks: sp.reason,
      status: sp.status,
      approver: sp.status === 'Approved' ? 'Dr. Farhana Akter' : undefined,
      approvedAt: sp.status === 'Approved' ? isoAt(addDays(reqDate, 5), 15, 0) : undefined,
      approvalRemarks: sp.status === 'Approved' ? 'Approved (Simulated) – original loan balance remains unchanged until cash settlement.' : undefined,
      memoRef: `NCC/REC/MEMO/2026/${id}`,
      memoGeneratedAt: sp.status === 'Approved' ? isoAt(addDays(reqDate, 5), 15, 10) : undefined,
      simulated: true,
    });
  });

  auditEvents.push({
    at: isoAt(rel(-3), 12, 0),
    userId: supUserId,
    module: 'Rescheduling & Restructuring',
    action: 'APPROVE_PROPOSAL',
    entityType: 'Restructuring',
    entityId: restructurings.find((r) => r.type === 'OTS / Compromise' && r.status === 'Approved')?.id ?? restructurings[0]?.id ?? 'RES-00001',
    description: '[SIMULATED] OTS / Compromise proposal approved in queue; original loan balance preserved unchanged.',
  });

  return {
    bot_campaigns,
    bot_call_logs,
    repayment_scores,
    write_offs,
    write_off_expenses,
    write_off_followups,
    write_off_imports,
    collaterals,
    collateral_valuations,
    restructurings,
    auditEvents,
  };
}
