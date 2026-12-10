import type {
  CallLog,
  Collateral,
  CommLog,
  Customer,
  DocumentRecord,
  GpsLog,
  LegalCase,
  LegalNotice,
  Loan,
  PanelLawyer,
  Ptp,
  Recovery,
  RecoveryManager,
  Restructuring,
  Settlement,
  User,
  Visit,
  WriteOff,
  Branch,
} from '../../types';
import { addDays } from '../../utils/format';
import { DEFAULT_THRESHOLDS } from '../../utils/classification';
import { seedId } from '../../utils/id';
import {
  applyPaymentToLoan,
  calculateInstallment,
  calculateSettlementAmount,
  computeLoanRecord,
  restructureLoanPatch,
  settleLoanPatch,
  type LoanContext,
} from '../../services/business';
import { base, baseOn, isoAt, rel, TODAY } from './base';
import { createRng } from './rng';
import { secured } from './core';

export interface AuditEvent {
  at: string;
  userId: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  before?: unknown;
  after?: unknown;
}

export interface FieldChange {
  collection: string;
  recordId: string;
  field: string;
  oldValue: string;
  newValue: string;
  userId: string;
  at: string;
}

export interface OpsInput {
  loans: Loan[];
  customers: Customer[];
  rms: RecoveryManager[];
  users: User[];
  branches: Branch[];
  lawyers: PanelLawyer[];
}

export interface OpsSeed {
  loans: Loan[];
  recoveries: Recovery[];
  ptps: Ptp[];
  calls: CallLog[];
  visits: Visit[];
  comm_logs: CommLog[];
  legal_cases: LegalCase[];
  legal_notices: LegalNotice[];
  collaterals: Collateral[];
  documents: DocumentRecord[];
  write_offs: WriteOff[];
  restructurings: Restructuring[];
  settlements: Settlement[];
  gps_logs: GpsLog[];
  auditEvents: AuditEvent[];
  fieldChanges: FieldChange[];
}

const roundTo = (n: number, to: number) => Math.round(n / to) * to;
const uid = (no: number) => seedId('users', no);

export function buildOperations(inp: OpsInput): OpsSeed {
  const { loans, customers, rms, branches, lawyers } = inp;
  const rng = createRng(555);
  const custById = new Map(customers.map((c) => [c.id, c]));
  const rmById = new Map(rms.map((r) => [r.id, r]));
  const branchById = new Map(branches.map((b) => [b.id, b]));
  const regionNoOf = (l: Loan) => parseInt((branchById.get(l.branchId)?.regionId ?? 'REG-00001').split('-')[1], 10);

  const auditEvents: AuditEvent[] = [];
  const fieldChanges: FieldChange[] = [];
  const ev = (date: string, hh: number, userId: string, module: string, action: string, entityType: string, entityId: string, description: string, before?: unknown, after?: unknown) =>
    auditEvents.push({ at: isoAt(date, hh, rng.int(0, 59)), userId, module, action, entityType, entityId, description, before, after });
  /** Status trail: one audit event + one field-history row per transition. */
  const trail = (collection: string, id: string, module: string, entityType: string, label: string, steps: [string, string, string, string][]) => {
    steps.forEach(([status, date, userId, action], i) => {
      const prev = i > 0 ? steps[i - 1][0] : '';
      ev(date, 9 + (i % 7), userId, module, action, entityType, id, `${label} → ${status}`, prev ? { status: prev } : undefined, { status });
      if (prev) fieldChanges.push({ collection, recordId: id, field: 'status', oldValue: prev, newValue: status, userId, at: isoAt(date, 9 + (i % 7), 15) });
    });
  };

  const shuffle = <T,>(arr: T[]): T[] => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const byDpd = [...loans].sort((a, b) => b.dpd - a.dpd);
  const shuffled = shuffle(loans);
  const used = new Set<string>();
  const take = (pred: (l: Loan) => boolean, n: number, pool: Loan[]): Loan[] => {
    const out: Loan[] = [];
    for (const l of pool) {
      if (out.length >= n) break;
      if (!used.has(l.id) && pred(l)) {
        used.add(l.id);
        out.push(l);
      }
    }
    return out;
  };
  const loanById = new Map(loans.map((l) => [l.id, l]));
  const custOf = (l: Loan) => custById.get(l.customerId)!;
  const rmOf = (l: Loan) => rmById.get(l.rmId)!;
  const rmUser = (l: Loan) => rmOf(l).userId ?? 'SYSTEM';
  const isCard = (l: Loan) => custOf(l).borrowerType === 'Cards';

  /* ----------------------- workflow loan selection ----------------------- */
  const woLoans = take((l) => l.dpd >= 360, 10, byDpd);
  const settleLoans = take((l) => l.dpd >= 60 && l.dpd < 420 && !isCard(l), 12, shuffled);
  const restrLoans = take((l) => l.dpd >= 30 && l.dpd < 270 && !isCard(l), 10, shuffled);
  const closureLoans = take((l) => l.dpd > 0 && l.dpd < 60 && l.outstanding < 9_000_000, 4, shuffled);
  const general = loans.filter((l) => !used.has(l.id));
  const generalNpl = general.filter((l) => l.dpd >= 30);
  const generalDue = general.filter((l) => l.dpd > 0);

  /* ------------------------------ timeline ------------------------------ */
  const timeline: { date: string; seq: number; run: () => void }[] = [];
  const schedule = (date: string, run: () => void) => timeline.push({ date, seq: timeline.length, run });

  const recoveries: Recovery[] = [];
  let recSeq = 0;
  const MODES: Recovery['mode'][] = ['Cash', 'Cheque', 'Bank Transfer', 'Auto-debit', 'Mobile Banking'];
  function pay(loan: Loan, amount: number, date: string, o: { source: NonNullable<Recovery['source']>; reference: string; remarks: string; mode?: Recovery['mode']; ptpId?: string }): Recovery | undefined {
    const amt = Math.min(Math.round(amount), loan.outstanding);
    if (amt <= 0) return undefined;
    const res = applyPaymentToLoan(loan, amt, date, DEFAULT_THRESHOLDS, TODAY);
    Object.assign(loan, res.patch);
    recSeq += 1;
    const rec: Recovery = {
      ...baseOn('recoveries', recSeq, date, rmUser(loan), 14),
      loanId: loan.id,
      rmId: loan.rmId,
      amount: res.applied,
      date,
      mode: o.mode ?? MODES[(recSeq * 3) % MODES.length],
      reference: o.reference,
      remarks: o.remarks,
      ptpId: o.ptpId,
      source: o.source,
      allocation: res.allocation,
    };
    recoveries.push(rec);
    if (recSeq % 2 === 0 || o.source !== 'Collection') ev(date, 14, rmUser(loan), 'RM Performance', 'CREATE', 'Recovery', rec.id, `Recovery of ৳ ${rec.amount.toLocaleString('en-IN')} collected on ${loan.accountNo} (${o.source})`, undefined, { amount: rec.amount, mode: rec.mode });
    return rec;
  }

  /* ----------------------------- general recoveries ----------------------------- */
  const REMARKS = ['Partial overdue payment', 'Collected at branch', 'Field collection by RM', 'Post-dated cheque encashed', 'Standing instruction debit', 'Online transfer received', 'bKash / Nagad payment'];
  // 12 months of collections (the dashboard trends cover the last 12 months); a few land in the current month
  for (let i = 0; i < 320; i++) {
    const loan = generalDue[(i * 7 + 3) % generalDue.length];
    const date = rel(i % 29 === 0 ? 0 : -rng.int(0, 330));
    const frac = rng.float(0.25, 1.3);
    schedule(date, () => {
      if (loan.overdue <= 0) return;
      const scale = loan.installmentFrequency === 'Bullet' ? loan.overdue * 0.18 : loan.emi;
      const amt = Math.max(1000, Math.min(roundTo(scale * frac, 1000), Math.round(loan.overdue * 0.6)));
      pay(loan, amt, date, { source: 'Collection', reference: `RCV-${rng.int(100000, 999999)}`, remarks: REMARKS[(i * 5) % REMARKS.length] });
    });
  }

  /* --------------------------------- PTPs --------------------------------- */
  const ptps: Ptp[] = [];
  const ptpCycle: Ptp['status'][] = ['Kept', 'Broken', 'Pending', 'Kept', 'Partially Kept', 'Rescheduled', 'Pending', 'Broken', 'Kept', 'Pending'];
  const PTP_REMARKS = ['Borrower promised after crop/stock sale', 'Awaiting buyer payment', 'Promised from rental income', 'Committed during field visit', 'Telephone commitment', 'Remittance expected from abroad', 'Salary credit expected'];
  for (let i = 0; i < 112; i++) {
    const loan = generalNpl[(i * 5 + 1) % generalNpl.length];
    const status = ptpCycle[i % ptpCycle.length];
    const date = status === 'Kept' || status === 'Partially Kept' ? rel(-rng.int(3, 120)) : status === 'Broken' ? rel(-rng.int(5, 100)) : status === 'Rescheduled' ? rel(rng.int(2, 20)) : rel(rng.int(-2, 12));
    const promised = Math.max(10_000, roundTo(Math.min(loan.overdue * rng.float(0.08, 0.3), loan.outstanding * 0.3), 5000));
    const proposedOn = addDays(date, -rng.int(3, 14));
    const p: Ptp = {
      ...baseOn('ptps', i + 1, proposedOn > TODAY ? addDays(TODAY, -rng.int(0, 3)) : proposedOn, rmUser(loan), 9),
      loanId: loan.id,
      rmId: loan.rmId,
      promisedDate: date,
      promisedAmount: promised,
      paidAmount: 0,
      mode: rng.pick(['Cash', 'Cheque', 'Bank Transfer', 'Mobile Banking']),
      status,
      remarks: PTP_REMARKS[(i * 3) % PTP_REMARKS.length] + (status === 'Rescheduled' ? ' | Rescheduled once at borrower request' : ''),
    };
    ptps.push(p);
    ev(p.createdAt.slice(0, 10), 10, rmUser(loan), 'PTP & Call Management', 'CREATE', 'PTP', p.id, `PTP recorded for ${loan.accountNo}: ৳ ${promised.toLocaleString('en-IN')} on ${date}`, undefined, { promisedDate: date, promisedAmount: promised });
    if (status === 'Kept' || status === 'Partially Kept') {
      schedule(date, () => {
        const cap = Math.max(1000, roundTo(loan.outstanding * 0.5, 1000));
        const full = Math.min(p.promisedAmount, cap);
        const amt = status === 'Kept' ? full : Math.max(1000, roundTo(full * 0.4, 1000));
        const rec = pay(loan, amt, date, { source: 'PTP', reference: `PTP-${p.id}`, remarks: 'Collected against promise-to-pay', ptpId: p.id });
        p.paidAmount = rec?.amount ?? 0;
        // a kept promise was paid in full; a partially kept one was promised at the original amount
        p.promisedAmount = status === 'Kept' ? p.paidAmount || full : Math.max(full, p.paidAmount + 1000);
        ev(date, 15, rmUser(loan), 'PTP & Call Management', status === 'Kept' ? 'PTP_KEPT' : 'PTP_PARTIAL', 'PTP', p.id, `PTP ${p.id} ${status === 'Kept' ? 'marked Kept' : 'partially kept'}`, { status: 'Pending' }, { status });
        fieldChanges.push({ collection: 'ptps', recordId: p.id, field: 'status', oldValue: 'Pending', newValue: status, userId: rmUser(loan), at: isoAt(date, 15, 5) });
      });
    } else if (status === 'Broken') {
      ev(addDays(date, 4), 9, 'SYSTEM', 'Scheduler Management', 'PTP_EXPIRED', 'PTP', p.id, `PTP ${p.id} auto-marked Broken (past grace period)`, { status: 'Pending' }, { status: 'Broken' });
    }
  }

  // Guarantee day-wise PTP reminder has visible "due today" sample rows for supervisors.
  ptps
    .filter((p) => p.status === 'Pending')
    .slice(0, 5)
    .forEach((p, idx) => {
      p.promisedDate = TODAY;
      p.remarks = `${p.remarks || ''} | Day-wise reminder sample (due today)`.trim();
      if (idx < 2) p.promisedAmount = Math.max(p.promisedAmount, 75_000 + idx * 25_000);
    });

  /* ------------------------ settlement / write-off / restructuring ------------------------ */
  // Settlement proposals (12)
  const settlements: Settlement[] = [];
  const setStatuses: Settlement['status'][] = ['Settled', 'Settled', 'Partially Paid', 'Partially Paid', 'Approved', 'Approved', 'Branch Approved', 'Branch Approved', 'Proposed', 'Proposed', 'Rejected', 'Rejected'];
  const SET_REASON = ['Borrower offering lump-sum against waiver.', 'Collateral value below outstanding; compromise recommended.', 'Business closed; family willing to pay from asset sale.', 'Borrower arranged funds from sale of non-mortgaged property.', 'Court-supervised compromise under Artha Rin Adalat.'];
  settleLoans.forEach((loan, i) => {
    const status = setStatuses[i];
    const id = i + 1;
    const proposed = rel(-(status === 'Settled' ? rng.int(100, 150) : status === 'Partially Paid' ? rng.int(65, 90) : status === 'Approved' ? rng.int(30, 55) : status === 'Branch Approved' ? rng.int(14, 28) : status === 'Rejected' ? rng.int(60, 110) : rng.int(2, 10)));
    const calc = calculateSettlementAmount({
      principal: loan.principalOutstanding,
      interest: loan.interest,
      penalInterest: loan.penalInterest,
      charges: loan.charges,
      interestWaiverPct: rng.pick([50, 70, 100]),
      penalWaiverPct: 100,
      minRecoveryPct: 60,
    });
    const set: Settlement = {
      ...baseOn('settlements', id, proposed, rmUser(loan), 11),
      loanId: loan.id,
      outstandingAtProposal: calc.outstanding,
      interestWaiver: calc.interestWaiver,
      penaltyWaiver: calc.penaltyWaiver,
      settlementAmount: calc.settlementAmount,
      paidAmount: 0,
      proposedDate: proposed,
      status,
      approver: ['Settled', 'Partially Paid', 'Approved', 'Rejected'].includes(status) ? 'Dr. Farhana Akter' : undefined,
      approvalRemarks: status === 'Rejected' ? 'Offer below minimum recoverable value.' : ['Settled', 'Partially Paid', 'Approved'].includes(status) ? 'Approved under One-time Exit scheme.' : undefined,
      justification: SET_REASON[i % SET_REASON.length],
    };
    settlements.push(set);
    const steps: [string, string, string, string][] = [['Proposed', proposed, rmUser(loan), 'CREATE']];
    if (['Branch Approved', 'Approved', 'Partially Paid', 'Settled'].includes(status)) steps.push(['Branch Approved', addDays(proposed, 4), loan.monitoringOfficerId, 'BRANCH_APPROVE']);
    if (['Approved', 'Partially Paid', 'Settled'].includes(status)) steps.push(['Approved', addDays(proposed, 9), uid(2), 'APPROVE']);
    if (status === 'Rejected') steps.push(['Rejected', addDays(proposed, 6), uid(2), 'REJECT']);
    if (status === 'Partially Paid' || status === 'Settled') steps.push(['Partially Paid', addDays(proposed, 20), uid(2), 'PAYMENT']);
    if (status === 'Settled') steps.push(['Settled', addDays(proposed, 33), uid(2), 'SETTLED']);
    trail('settlements', set.id, 'Settlement Management', 'Settlement', `Settlement ${set.id} (${loan.accountNo})`, steps);
    if (status === 'Partially Paid') {
      const d = addDays(proposed, 20);
      schedule(d, () => {
        const rec = pay(loan, set.settlementAmount * 0.45, d, { source: 'Settlement', reference: `SETTLE-${set.id}`, remarks: `Payment against settlement ${set.id}`, mode: 'Bank Transfer' });
        set.paidAmount = rec?.amount ?? 0;
      });
    }
    if (status === 'Settled') {
      const d1 = addDays(proposed, 20);
      const d2 = addDays(proposed, 33);
      schedule(d1, () => {
        const rec = pay(loan, set.settlementAmount * 0.6, d1, { source: 'Settlement', reference: `SETTLE-${set.id}`, remarks: `Payment against settlement ${set.id}`, mode: 'Bank Transfer' });
        set.paidAmount += rec?.amount ?? 0;
      });
      schedule(d2, () => {
        const rec = pay(loan, set.settlementAmount - set.paidAmount, d2, { source: 'Settlement', reference: `SETTLE-${set.id}`, remarks: `Final payment against settlement ${set.id}`, mode: 'Bank Transfer' });
        set.paidAmount += rec?.amount ?? 0;
        Object.assign(loan, settleLoanPatch(loan, d2));
      });
    }
  });

  // Write-off proposals (10)
  const write_offs: WriteOff[] = [];
  const woStatuses: WriteOff['status'][] = ['Written Off', 'Written Off', 'Written Off', 'Written Off', 'Approved', 'Approved', 'Under Review', 'Under Review', 'Proposed', 'Rejected'];
  const WO_REASON = ['Borrower untraceable; collateral insufficient', 'Long-standing Bad/Loss with exhausted legal remedy', 'Business closed; no recovery prospect', 'Collateral auction failed twice'];
  woLoans.forEach((loan, i) => {
    const status = woStatuses[i];
    const proposed = rel(-(status === 'Written Off' ? rng.int(150, 230) : status === 'Approved' ? rng.int(45, 70) : status === 'Under Review' ? rng.int(25, 45) : status === 'Rejected' ? rng.int(90, 130) : rng.int(5, 14)));
    const decided = status === 'Written Off' || status === 'Approved' || status === 'Rejected';
    const approvalDate = status === 'Written Off' ? addDays(proposed, rng.int(25, 45)) : status === 'Approved' ? addDays(proposed, 20) : status === 'Rejected' ? addDays(proposed, 14) : undefined;
    const w: WriteOff = {
      ...baseOn('write_offs', i + 1, proposed, uid(2), 11),
      loanId: loan.id,
      proposedAmount: loan.outstanding,
      interestSuspense: loan.interestSuspense,
      provisionHeld: loan.outstanding,
      reason: WO_REASON[i % WO_REASON.length],
      proposedDate: proposed,
      proposedBy: 'Dr. Farhana Akter',
      status,
      approver: decided ? 'Board Risk Committee ' : undefined,
      approvalDate,
      approvalRemarks: status === 'Rejected' ? 'Further recovery efforts to be exhausted before write-off.' : decided ? 'Approved as per delegation matrix.' : undefined,
      boardRef: decided ? `BRC-2026/${rng.int(10, 99)}` : undefined,
    };
    write_offs.push(w);
    const steps: [string, string, string, string][] = [['Proposed', proposed, uid(2), 'CREATE']];
    if (status !== 'Proposed') steps.push(['Under Review', addDays(proposed, 5), uid(3), 'SUBMIT']);
    if (status === 'Approved' || status === 'Written Off') steps.push(['Approved', addDays(approvalDate ?? proposed, status === 'Written Off' ? -8 : 0), uid(2), 'APPROVE']);
    if (status === 'Written Off') steps.push(['Written Off', approvalDate!, uid(2), 'WRITE_OFF']);
    if (status === 'Rejected') steps.push(['Rejected', approvalDate!, uid(2), 'REJECT']);
    trail('write_offs', w.id, 'Write-Off Management', 'Write-Off', `Write-off ${w.id} (${loan.accountNo})`, steps);
    if (status === 'Written Off') {
      loan.status = 'Written Off';
      // post write-off recoveries (recovery from written-off accounts)
      const n = rng.int(0, 3);
      for (let k = 0; k < n; k++) {
        const d = addDays(approvalDate!, rng.int(8, 40) + k * 25);
        if (d >= rel(-3)) continue;
        const amt = roundTo(w.proposedAmount * rng.float(0.004, 0.02), 1000);
        schedule(d, () => void pay(loan, amt, d, { source: 'Post Write-off', reference: `PWO-${w.id}-${k + 1}`, remarks: 'Recovery from written-off account (Legal / guarantor follow-up)', mode: 'Bank Transfer' }));
      }
    }
  });

  // Rescheduling / restructuring proposals (10)
  const restructurings: Restructuring[] = [];
  const reStatuses: Restructuring['status'][] = ['Implemented', 'Implemented', 'Implemented', 'Approved', 'Approved', 'Under Review', 'Under Review', 'Draft', 'Rejected', 'Rejected'];
  const RE_REASON = ['Temporary cash-flow stress due to supply chain disruption', 'Seasonal business loss', 'Project completion delay', 'Market contraction – export orders reduced', 'Borrower income interrupted – recovering'];
  restrLoans.forEach((loan, i) => {
    const status = reStatuses[i];
    const down = rng.pick([10, 15, 20]);
    const tenure = rng.pick([48, 60, 72, 84]);
    const rate = rng.pick([10, 10.5, 11, 11.5]);
    const request = rel(-(status === 'Implemented' ? rng.int(110, 190) : status === 'Approved' ? rng.int(30, 60) : status === 'Rejected' ? rng.int(60, 120) : rng.int(5, 30)));
    const principalAfterDown = Math.round((loan.principalOutstanding + loan.interest) * (1 - down / 100));
    const r: Restructuring = {
      ...baseOn('restructurings', i + 1, request, rmUser(loan), 11),
      loanId: loan.id,
      type: i % 2 === 0 ? 'Rescheduling' : 'Restructuring',
      requestDate: request,
      downPaymentPct: down,
      newTenureMonths: tenure,
      newInterestRate: rate,
      newEmi: calculateInstallment(principalAfterDown, rate, tenure, 'Monthly'),
      reason: RE_REASON[i % RE_REASON.length],
      status,
      approver: ['Implemented', 'Approved', 'Rejected'].includes(status) ? 'Dr. Farhana Akter' : undefined,
      approvalRemarks: status === 'Rejected' ? 'Down payment insufficient as per policy.' : ['Implemented', 'Approved'].includes(status) ? 'Approved subject to documentation.' : undefined,
    };
    restructurings.push(r);
    const steps: [string, string, string, string][] = [['Draft', request, rmUser(loan), 'CREATE']];
    if (status !== 'Draft') steps.push(['Under Review', addDays(request, 3), loan.monitoringOfficerId, 'SUBMIT']);
    if (status === 'Approved' || status === 'Implemented') steps.push(['Approved', addDays(request, 12), uid(2), 'APPROVE']);
    if (status === 'Rejected') steps.push(['Rejected', addDays(request, 12), uid(2), 'REJECT']);
    if (status === 'Implemented') steps.push(['Implemented', addDays(request, 40 + i * 3), uid(2), 'IMPLEMENT']);
    trail('restructurings', r.id, 'Rescheduling & Restructuring', 'Restructuring', `Restructuring ${r.id} (${loan.accountNo})`, steps);
    if (status === 'Implemented') {
      const d = addDays(request, 40 + i * 3);
      schedule(d, () => {
        const down$ = roundTo(loan.outstanding * (down / 100), 1000);
        pay(loan, down$, d, { source: 'Restructuring', reference: `RESTR-${r.id}`, remarks: `Down payment for ${r.type.toLowerCase()} ${r.id}`, mode: 'Bank Transfer' });
        Object.assign(loan, restructureLoanPatch(loan, { newTenureMonths: tenure, newInterestRate: rate }, d));
        r.newEmi = loan.emi;
      });
    }
  });

  // Closed accounts (fully recovered)
  closureLoans.forEach((loan, i) => {
    const d1 = rel(-rng.int(25, 60));
    const d2 = rel(-rng.int(3, 18));
    schedule(d1, () => void pay(loan, loan.outstanding * 0.6, d1, { source: 'Collection', reference: `RCV-${rng.int(100000, 999999)}`, remarks: 'Substantial payment after notice', mode: 'Bank Transfer' }));
    schedule(d2, () => void pay(loan, loan.outstanding, d2, { source: 'Collection', reference: `RCV-${rng.int(100000, 999999)}`, remarks: `Full and final repayment (${i + 1})`, mode: 'Bank Transfer' }));
  });

  /* ------------------------------ run the timeline ------------------------------ */
  timeline.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
  timeline.forEach((t) => t.run());
  settlements.forEach((s) => {
    const loan = loanById.get(s.loanId)!;
    if (s.status === 'Settled') loan.status = 'Settled';
  });

  /* -------------------------------- legal cases -------------------------------- */
  const woSet = new Set(woLoans.map((l) => l.id));
  const restrSet = new Set(restrLoans.map((l) => l.id));
  const closureSet = new Set(closureLoans.map((l) => l.id));
  const legalPool = [...woLoans.filter((l) => l.status === 'Written Off').slice(0, 4), ...byDpd.filter((l) => l.dpd >= 120 && !woSet.has(l.id) && !restrSet.has(l.id) && !closureSet.has(l.id))].slice(0, 28);
  const COURTS: Record<number, { t: string; court: string; pre: string }[]> = {
    1: [
      { t: 'Artha Rin Adalat Suit', court: 'Artha Rin Adalat, Dhaka (1st Court)', pre: 'ARA Suit No.' },
      { t: 'Artha Rin Adalat Suit', court: 'Artha Rin Adalat, Dhaka (2nd Court)', pre: 'ARA Suit No.' },
      { t: 'Section 138 (Cheque Dishonour)', court: 'Chief Metropolitan Magistrate Court, Dhaka', pre: 'CR Case No.' },
      { t: 'Execution Case', court: 'Artha Rin Adalat, Dhaka (2nd Court)', pre: 'Execution Case No.' },
    ],
    2: [
      { t: 'Artha Rin Adalat Suit', court: 'Artha Rin Adalat, Chattogram', pre: 'ARA Suit No.' },
      { t: 'Execution Case', court: 'Artha Rin Adalat, Chattogram', pre: 'Execution Case No.' },
    ],
    3: [
      { t: 'Certificate Case', court: 'Certificate Court, Khulna', pre: 'Certificate Case No.' },
      { t: 'Arbitration', court: 'Arbitration Tribunal ', pre: 'Arb. Case No.' },
    ],
  };
  const stageCycle: LegalCase['stage'][] = ['Hearing', 'Filed', 'Summons', 'Hearing', 'Judgment', 'Execution', 'Notice Issued', 'Hearing', 'Summons', 'Disposed', 'Filed', 'Execution', 'Hearing', 'Judgment'];
  const CASE_NOTES = ['Written statement filed by defendant.', 'Awaiting service of summons.', 'Evidence stage.', 'Auction of mortgaged property pending.', 'Compromise discussion ongoing.', 'Decree passed – execution petition to be filed.'];
  const legal_cases: LegalCase[] = legalPool.map((loan, i) => {
    const rn = regionNoOf(loan);
    const court = COURTS[rn][i % COURTS[rn].length];
    const written = loan.status === 'Written Off';
    const settled = loan.status === 'Settled';
    const stage: LegalCase['stage'] = settled ? 'Disposed' : written ? (i % 2 ? 'Execution' : 'Judgment') : stageCycle[i % stageCycle.length];
    const lawyer: PanelLawyer = rn === 1 ? lawyers[i % 3] : rn === 2 ? lawyers[3] : lawyers[i % 2 ? 4 : 3];
    const officer = rn === 1 ? uid(i % 2 ? 9 : 8) : rn === 2 ? uid(10) : uid(9);
    const filing = rel(-rng.int(60, 800));
    return {
      ...baseOn('legal_cases', i + 1, filing, officer, 12),
      caseNo: `${court.pre} ${rng.int(20, 480)}/${2024 + (i % 3)}`,
      loanId: loan.id,
      caseType: court.t,
      court: court.court,
      filingDate: filing,
      stage,
      lawyer: lawyer.name,
      lawyerId: lawyer.id,
      legalOfficerId: officer,
      claimAmount: loan.totalClaim,
      // guarantee hearings inside the 7-day alert window and one overdue for sample purposes
      nextHearingDate: stage === 'Disposed' ? undefined : rel(i === 0 ? 3 : i === 1 ? -4 : i === 2 ? 6 : i === 3 ? 1 : rng.int(8, 55)),
      status: stage === 'Disposed' ? 'Closed' : written || i === 8 ? 'On Hold' : 'Open',
      remarks: CASE_NOTES[i % CASE_NOTES.length],
    };
  });
  legal_cases.forEach((c) => {
    ev(c.filingDate, 12, c.legalOfficerId ?? uid(8), 'Legal Management', 'CREATE', 'Legal Case', c.id, `Legal case ${c.caseNo} filed – ${c.caseType} (${c.lawyer})`, undefined, { stage: 'Filed', claimAmount: c.claimAmount });
    if (c.stage !== 'Filed' && c.stage !== 'Notice Issued') {
      fieldChanges.push({ collection: 'legal_cases', recordId: c.id, field: 'stage', oldValue: 'Filed', newValue: c.stage, userId: c.legalOfficerId ?? uid(8), at: isoAt(addDays(c.filingDate, 45), 11, 20) });
      ev(addDays(c.filingDate, 45), 11, c.legalOfficerId ?? uid(8), 'Legal Management', 'HEARING_RECORDED', 'Legal Case', c.id, `Hearing outcome recorded for ${c.caseNo}`, { stage: 'Filed' }, { stage: c.stage });
    }
  });

  const legal_notices: LegalNotice[] = [];
  const noticeTypes = ['Demand Notice', 'Legal Notice (Pre-suit)', 'Section 138 Notice', 'Auction Notice', 'Final Reminder Notice'];
  const noticeLoans = byDpd.filter((l) => l.dpd >= 60 && !closureSet.has(l.id)).slice(0, 34);
  noticeLoans.forEach((loan, i) => {
    const rn = regionNoOf(loan);
    const lawyer: PanelLawyer = rn === 1 ? lawyers[(i + 1) % 3] : rn === 2 ? lawyers[3] : lawyers[i % 2 ? 4 : 3];
    const status: LegalNotice['deliveryStatus'] = (['Served', 'Issued', 'Draft', 'Returned', 'Served'] as const)[i % 5];
    const issued = rel(-rng.int(5, 140));
    legal_notices.push({
      ...baseOn('legal_notices', i + 1, issued, uid(8 + (i % 3)), 12),
      loanId: loan.id,
      noticeType: noticeTypes[i % noticeTypes.length],
      issuedDate: issued,
      dueDate: addDays(issued, 15),
      deliveryStatus: status,
      lawyer: lawyer.name,
      lawyerId: lawyer.id,
      remarks: status === 'Returned' ? 'Returned undelivered – address verification needed.' : 'Dispatched by registered post (simulated).',
    });
  });

  /* ------------------------------ collaterals + insurance ------------------------------ */
  const collaterals: Collateral[] = [];
  const COLL: Record<string, [string, string, string][]> = {
    Corporate: [
      ['Land & Building', 'Registered Mortgage', 'Commercial plot with 4-storey building'],
      ['Industrial Plot', 'Registered Mortgage', 'Industrial land with factory shed'],
      ['Machinery', 'Hypothecation', 'Imported production machinery'],
      ['Stock & Inventory', 'Pledge', 'Stock of finished goods'],
      ['FDR / Lien', 'Lien', 'Lien on fixed deposit receipt'],
    ],
    SME: [
      ['Land & Building', 'Registered Mortgage', 'Shop-cum-residential building'],
      ['Stock & Inventory', 'Pledge', 'Trading stock and receivables'],
      ['Machinery', 'Hypothecation', 'Workshop machinery'],
      ['Vehicle', 'Hypothecation', 'Commercial delivery vehicles'],
      ['FDR / Lien', 'Lien', 'Lien on fixed deposit receipt'],
    ],
    Home: [['Apartment', 'Registered Mortgage', 'Residential flat (1,450 sft)'], ['Land & Building', 'Registered Mortgage', 'Residential plot with house']],
    Car: [['Vehicle', 'Hypothecation', 'Financed passenger car']],
    Personal: [['FDR / Lien', 'Lien', 'Lien on fixed deposit receipt']],
  };
  const INSURERS = ['Green Delta Insurance ', 'Pragati General Insurance ', 'Eastern Insurance ', 'Delta General Insurance '];
  const insurable = ['Land & Building', 'Industrial Plot', 'Machinery', 'Vehicle', 'Stock & Inventory', 'Apartment'];
  let cn = 0;
  loans.forEach((loan, idx) => {
    const cust = custOf(loan);
    if (!secured(loan.product)) {
      if (!(loan.retailType === 'Personal' && idx % 7 === 0)) return;
    }
    const catalog = cust.borrowerType === 'Retail' ? COLL[loan.retailType ?? 'Personal'] : COLL[cust.borrowerType];
    if (!catalog) return;
    const count = cust.borrowerType === 'Corporate' ? (idx % 3 === 2 ? 1 : 2) : cust.borrowerType === 'SME' ? (idx % 2 ? 2 : 1) : 1;
    for (let k = 0; k < count; k++) {
      cn += 1;
      const ct = catalog[(idx + k * 2) % catalog.length];
      const mv = roundTo(loan.disbursementAmount * rng.float(0.6, 1.8) * (count > 1 ? 0.6 : 1), 10000);
      const canInsure = insurable.includes(ct[0]);
      const valuation = rel(-rng.int(40, 1100));
      collaterals.push({
        ...baseOn('collaterals', cn, valuation, uid(8 + (idx % 3)), 11),
        loanId: loan.id,
        type: ct[0],
        description: `${ct[2]} – ${cust.district}`,
        ownerName: rng.chance(0.8) ? (cust.contactPerson ?? cust.name) : `${(cust.contactPerson ?? cust.name).split(' ')[0]} (Guarantor)`,
        location: cust.address,
        marketValue: mv,
        forcedSaleValue: Math.round(mv * 0.75),
        valuationDate: valuation,
        valuer: rng.pick(['Prime Valuers & Surveyors ', 'Delta Valuation Services ', 'Apex Surveyors Ltd. ']),
        mortgageType: ct[1],
        lienStatus: rng.pick(['Registered', 'Registered', 'Registered', 'Pending'] as const),
        insuranceExpiry: canInsure ? rel(rng.int(-40, 300)) : undefined,
        insuranceCompany: canInsure ? INSURERS[(cn + idx) % INSURERS.length] : undefined,
        insurancePolicyNo: canInsure ? `POL-${String(100000 + cn * 37)}` : undefined,
        insuredValue: canInsure ? roundTo(mv * rng.float(0.8, 1), 10000) : undefined,
        status: 'Held',
      });
    }
  });
  // consistent with litigation / closure
  collaterals
    .filter((c) => legal_cases.some((lc) => lc.loanId === c.loanId && ['Execution', 'Judgment'].includes(lc.stage)) && loanById.get(c.loanId)!.status !== 'Written Off')
    .slice(0, 4)
    .forEach((c) => (c.status = 'Under Auction'));
  collaterals.forEach((c) => {
    const l = loanById.get(c.loanId)!;
    if (l.status === 'Settled' || closureSet.has(l.id)) {
      c.status = 'Released';
      c.lienStatus = 'Released';
    }
  });

  /* ------------------------------ finalise loans ------------------------------ */
  const ctx: LoanContext = {
    collaterals: new Map(),
    ptps,
    legal: legal_cases,
    settlements,
    writeOffs: write_offs,
    restructurings,
  };
  collaterals.forEach((c) => ctx.collaterals.set(c.loanId, [...(ctx.collaterals.get(c.loanId) ?? []), c]));
  legal_cases.forEach((c) => {
    const l = loanById.get(c.loanId)!;
    if (l.status === 'Active' && c.status !== 'Closed') l.status = 'In Litigation';
  });
  loans.forEach((l, i) => {
    const done = computeLoanRecord(l, {}, ctx, TODAY, DEFAULT_THRESHOLDS);
    Object.assign(loans[i], done);
  });
  legal_cases.forEach((c) => {
    const l = loanById.get(c.loanId)!;
    if (c.status !== 'Closed') c.claimAmount = l.status === 'Written Off' ? Math.round(l.totalClaim) : l.totalClaim;
  });

  /* -------------------------------- calls -------------------------------- */
  const calls: CallLog[] = [];
  const outcomes: CallLog['outcome'][] = ['Other', 'Callback Requested', 'No Response', 'Commitment', 'No Response', 'Refused', 'Wrong Number', 'Other', 'No Response', 'Commitment'];
  const CALL_NOTES = ['Discussed overdue instalments', 'Borrower requested more time', 'Asked to submit revised cash-flow', 'Agreed to visit branch', 'Disputed interest amount', 'Follow-up scheduled', 'Borrower promised partial payment this week'];
  const callLoans = loans.filter((l) => l.dpd > 0 && l.status !== 'Written Off');
  for (let i = 0; i < 225; i++) {
    const loan = callLoans[(i * 5 + 1) % callLoans.length];
    const outcome = outcomes[i % outcomes.length];
    const day = rel(-rng.int(0, 60));
    calls.push({
      ...baseOn('calls', i + 1, day, rmUser(loan), 10),
      loanId: loan.id,
      rmId: loan.rmId,
      callDate: isoAt(day, rng.int(9, 17), rng.pick([0, 10, 20, 30, 40, 50])),
      direction: rng.chance(0.15) ? 'Inbound' : 'Outbound',
      outcome,
      durationSec: ['No Response', 'Wrong Number'].includes(outcome) ? 0 : rng.int(35, 540),
      notes: CALL_NOTES[(i * 3) % CALL_NOTES.length],
      nextActionDate: rng.chance(0.5) ? addDays(day, rng.int(2, 10)) : undefined,
    });
  }

  /* -------------------------------- visits -------------------------------- */
  const visits: Visit[] = [];
  const purposes = ['Borrower meeting', 'Collateral inspection', 'Business premises verification', 'Demand notice delivery', 'Settlement negotiation'];
  const visitLoans = loans.filter((l) => l.dpd >= 30 && l.status !== 'Settled' && l.status !== 'Closed');
  for (let i = 0; i < 112; i++) {
    const loan = visitLoans[(i * 4 + 2) % visitLoans.length];
    const future = i % 9 === 0;
    const missed = i % 11 === 5;
    const date = future ? rel(rng.int(1, 12)) : rel(-rng.int(0, 70));
    visits.push({
      ...baseOn('visits', i + 1, future ? rel(-rng.int(1, 6)) : date, rmUser(loan), 9),
      loanId: loan.id,
      rmId: loan.rmId,
      visitDate: date,
      purpose: purposes[i % purposes.length],
      outcome: future ? 'Scheduled' : missed ? 'Borrower unavailable' : rng.pick(['Borrower met, commitment obtained', 'Premises found operational', 'Premises found closed', 'Collateral verified', 'Notice handed over']),
      notes: rng.pick(['Visited with branch officer.', 'Photos captured (simulated).', 'Borrower cooperative.', 'Neighbour confirmed business activity.']),
      gpsVerified: !future && !missed && rng.chance(0.8),
      status: future ? 'Planned' : missed ? 'Missed' : 'Completed',
    });
  }

  /* --------------------------- communication logs --------------------------- */
  const comm_logs: CommLog[] = [];
  const COMM: [CommLog['channel'], CommLog['direction'], string, string][] = [
    ['Email', 'Outbound', 'Overdue statement sent', 'Statement of overdue instalments emailed to borrower.'],
    ['Letter', 'Outbound', 'Demand letter dispatched', 'Demand letter sent by registered post (simulated).'],
    ['In-person Meeting', 'Outbound', 'Meeting at branch', 'Met borrower at branch; repayment plan discussed.'],
    ['SMS Reply', 'Inbound', 'Borrower replied to reminder', 'Borrower replied asking for 10 more days.'],
    ['Email', 'Inbound', 'Borrower cash-flow submission', 'Borrower emailed revised cash-flow projection.'],
    ['WhatsApp (Simulated)', 'Outbound', 'Payment link / account details shared', 'Payment instructions shared with borrower (simulated).'],
    ['Letter', 'Inbound', 'Request for interest waiver', 'Borrower applied in writing for interest waiver.'],
    ['In-person Meeting', 'Inbound', 'Guarantor visited branch', 'Guarantor visited and agreed to assist in settlement.'],
  ];
  const commLoans = loans.filter((l) => l.dpd > 0 || l.status === 'Rescheduled' || l.status === 'Settled');
  for (let i = 0; i < 170; i++) {
    const loan = commLoans[(i * 7 + 2) % commLoans.length];
    const t = COMM[(i * 3 + Math.floor(i / 8)) % COMM.length];
    const day = rel(-rng.int(1, 120));
    comm_logs.push({
      ...baseOn('comm_logs', i + 1, day, rmUser(loan), 15),
      loanId: loan.id,
      customerId: loan.customerId,
      rmId: loan.rmId,
      date: isoAt(day, rng.int(9, 17), rng.pick([0, 15, 30, 45])),
      channel: t[0],
      direction: t[1],
      subject: t[2],
      summary: t[3],
      followUpDate: rng.chance(0.4) ? addDays(day, rng.int(3, 14)) : undefined,
      loggedBy: rmOf(loan).name,
    });
  }

  /* -------------------------------- documents -------------------------------- */
  const docDefs: [string, string, string, number, string][] = [
    ['Recovery Policy 2026 ', 'Policy', 'Active', 3, 'recovery,policy'],
    ['Loan Classification & Provisioning Guideline', 'Policy', 'Active', 2, 'classification,provisioning'],
    ['Circular: Special Waiver for One-time Exit', 'Circular', 'Active', 1, 'circular,settlement'],
    ['Circular: Rescheduling Eligibility Criteria', 'Circular', 'Active', 2, 'circular,rescheduling'],
    ['Legal Proceedings Standard Operating Procedure', 'SOP', 'Active', 4, 'legal,sop'],
    ['Field Visit & GPS Check-in SOP', 'SOP', 'Draft', 1, 'gps,field'],
    ['Write-off Approval Matrix', 'Policy', 'Active', 2, 'write-off,delegation'],
    ['Borrower Correspondence Template Pack', 'Correspondence', 'Active', 1, 'letters,templates'],
    ['Board Minutes – NPL Review (Q3)', 'Policy', 'Archived', 1, 'board,npl'],
    ['Audit Observation Response', 'Correspondence', 'Draft', 1, 'audit'],
  ];
  const linkedDefs: [string, string, string][] = [
    ['Valuation Report', 'Valuation Report', 'valuation'],
    ['Sanction Letter & Terms', 'Loan Document', 'sanction'],
    ['Mortgage Deed Copy', 'Legal Document', 'mortgage,deed'],
    ['Legal Notice Bundle', 'Legal Document', 'notice,legal'],
    ['Demand Notice Copy', 'Correspondence', 'demand'],
  ];
  const documents: DocumentRecord[] = [];
  const UPLOADERS = ['Dr. Farhana Akter', 'Barrister Tanvir Hossain', 'Nusrat Jahan', 'Md. Rafiqul Islam'];
  docDefs.forEach((d, i) => {
    documents.push({
      ...base('documents', i + 1, 100 - i * 4),
      title: d[0],
      category: d[1],
      version: d[3],
      fileName: `${d[0].replace(/[^A-Za-z0-9]+/g, '_').slice(0, 36)}_v${d[3]}.pdf`,
      fileSizeKb: rng.int(120, 4200),
      status: d[2] as DocumentRecord['status'],
      tags: d[4],
      description: 'Fictional document entry for prototype simulation. No real file is stored.',
      uploadedBy: UPLOADERS[i % UPLOADERS.length],
    });
  });
  const docLoans = [...legalPool, ...byDpd.filter((l) => l.dpd >= 60)].filter((l, i, a) => a.findIndex((x) => x.id === l.id) === i).slice(0, 24);
  docLoans.forEach((loan, i) => {
    const d = linkedDefs[i % linkedDefs.length];
    const n = documents.length + 1;
    documents.push({
      ...base('documents', n, 90 - (i % 40)),
      title: `${d[0]} – ${loan.accountNo}`,
      category: d[1],
      loanId: loan.id,
      version: 1 + (i % 3 === 0 ? 1 : 0),
      fileName: `${d[0].replace(/[^A-Za-z0-9]+/g, '_').slice(0, 24)}_${loan.accountNo.replace(/[^0-9A-Z]/g, '')}.pdf`,
      fileSizeKb: rng.int(150, 3600),
      status: 'Active',
      tags: d[2],
      description: 'Fictional document linked to the loan account for simulation.',
      uploadedBy: UPLOADERS[(i + 1) % UPLOADERS.length],
    });
  });

  /* --------------------------------- GPS logs --------------------------------- */
  const gps_logs: GpsLog[] = [];
  let g = 0;
  const hours = [9, 10, 11, 13, 14, 15, 16, 17];
  rms.forEach((rm, ri) => {
    const branch = branchById.get(rm.branchId)!;
    const myLoans = loans.filter((l) => l.rmId === rm.id && l.dpd > 0);
    for (let day = 0; day < 4; day++) {
      const date = addDays(TODAY, -day);
      const sequence: GpsLog['event'][] = ['Check-in', 'Visit', 'Travel', 'Visit', 'Check-out'];
      sequence.forEach((event, si) => {
        g += 1;
        const loan = event === 'Visit' && myLoans.length ? myLoans[(si + day + ri) % myLoans.length] : undefined;
        const cust = loan ? custOf(loan) : undefined;
        const jitter = event === 'Visit' ? 0.04 : 0.012;
        const dist = event === 'Visit' ? rng.int(10, 380) : rng.int(5, 120);
        gps_logs.push({
          ...base('gps_logs', g, day),
          rmId: rm.id,
          loanId: loan?.id,
          timestamp: isoAt(date, hours[si + (si > 2 ? 2 : 0)], rng.int(0, 55)),
          lat: +(branch.lat + rng.float(-jitter, jitter)).toFixed(5),
          lng: +(branch.lng + rng.float(-jitter, jitter)).toFixed(5),
          accuracyM: rng.int(6, 40),
          event,
          locationLabel: event === 'Visit' && cust ? `${cust.name}, ${cust.district}` : event === 'Travel' ? `En route – ${branch.district}` : `${branch.name} Branch`,
          distanceFromTargetM: dist,
          verified: dist < 200,
        });
      });
    }
  });

  return { loans, recoveries, ptps, calls, visits, comm_logs, legal_cases, legal_notices, collaterals, documents, write_offs, restructurings, settlements, gps_logs, auditEvents, fieldChanges };
}
