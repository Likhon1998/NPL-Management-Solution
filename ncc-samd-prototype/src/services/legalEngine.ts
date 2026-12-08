/**
 * Legal Management engine (PURE – receives the data, returns numbers and lists).
 * Used by the Legal Dashboard, Legal Account Identification, Court Diary, Auction Tracking, Legal Costing,
 * Certificate 33(5) / Ownership 33(7) dashboards and the analytics reports.
 *
 * PROTOTYPE RULES (labelled as assumptions in the UI):
 *  - A loan is "identified for legal action" when it is live, has no open case, outstanding ≥ LEG_ACTION_MIN_OUTSTANDING and
 *    (DPD ≥ LEG_ACTION_DPD, or DPD > 90 with ≥ LEG_ACTION_BROKEN_PTP broken promises).
 *  - An auction is "ready" when ≥ 2 newspaper publications exist (one Bangla, one English) and the sale date is ≥ 15 days after the
 *    first publication. This is a prototype interpretation – confirm the exact notice period with the bank's legal division.
 *  - Certificate 33(5) / Ownership 33(7) stages and document checklists are prototype interpretations of the court process.
 */
import type {
  Auction,
  Collateral,
  CourtDiaryEntry,
  Customer,
  LegalCase,
  LegalCost,
  LegalNotice,
  LegalReferral,
  Loan,
  PanelLawyer,
  Ptp,
  Recovery,
  Section33Record,
  WorkOrder,
} from '../types';
import { addDays, daysBetween, monthKey, monthLabel } from '../utils/format';
import { isLiveLoan } from './derived';

export const CASE_TYPES = ['Artha Rin Adalat Suit', 'Section 138 (Cheque Dishonour)', 'Execution Case', 'Certificate Case', 'Arbitration', 'Civil Suit'];
export const COURTS = [
  'Artha Rin Adalat, Dhaka (1st Court)',
  'Artha Rin Adalat, Dhaka (2nd Court)',
  'Artha Rin Adalat, Chattogram',
  'Artha Rin Adalat, Khulna',
  'Artha Rin Adalat, Sylhet',
  'Chief Metropolitan Magistrate Court, Dhaka',
  'Chief Metropolitan Magistrate Court, Chattogram',
  'Certificate Court, Khulna',
  'District Judge Court, Gazipur',
  'Arbitration Tribunal ',
];
export const CASE_STAGES: LegalCase['stage'][] = ['Notice Issued', 'Filed', 'Summons', 'Hearing', 'Judgment', 'Execution', 'Disposed'];
export const CASE_STATUSES: LegalCase['status'][] = ['Open', 'On Hold', 'Closed'];
export const DISTRICTS = ['Dhaka', 'Chattogram', 'Khulna', 'Rajshahi', 'Sylhet', 'Gazipur', 'Narayanganj', 'Cumilla', 'Bogura', 'Barishal'];
export const COST_TYPES: LegalCost['costType'][] = ['Court Fee', 'Professional Fee', 'Miscellaneous', 'Auction-related'];
export const COST_STATUSES: LegalCost['status'][] = ['Estimated', 'Approved', 'Paid'];
export const DIARY_TYPES: CourtDiaryEntry['entryType'][] = ['Hearing', 'Order / Judgment', 'Filing deadline', 'Document submission', 'Client meeting', 'Other'];
export const AUCTION_STATUSES: Auction['status'][] = ['Planned', 'Notice Published', 'Held', 'Sold', 'Unsold', 'Postponed', 'Cancelled'];
export const AUCTION_TYPES = ['Mortgage property auction (Artha Rin)', 'Execution sale (court auction)', 'Private sale with court approval'];
export const NEWSPAPERS: { name: string; language: 'Bangla' | 'English' }[] = [
  { name: 'Daily Sangbad Pratidin ', language: 'Bangla' },
  { name: 'Dainik Janatar Kantha ', language: 'Bangla' },
  { name: 'The Daily Bangla Star ', language: 'English' },
  { name: 'The Eastern Observer ', language: 'English' },
];
export const WORK_TYPES = ['Title search & ownership verification', 'Registered mortgage documentation', 'Mutation (khatian) update', 'Re-valuation & physical verification', 'Power of attorney registration', 'Mouza map & CS/RS record collection'];
export const VENDOR_TYPES = ['Title search agency', 'Land surveyor', 'Registration agent', 'Law firm', 'Valuer'];
export const STAGES_33_5 = ['Not Started', 'Application Filed', 'Under Court Review', 'Certificate Issued'];
export const STAGES_33_7 = ['Not Started', 'Application Filed', 'Court Order Passed', 'Mutation Pending', 'Ownership Vested'];
export const DOCS_33_5 = ['Certified copy of decree', 'Auction sale proceedings record', 'Purchaser deposit receipt', 'Bank no-demand certificate', 'Mortgage deed & schedule of property', 'Application fee receipt'];
export const DOCS_33_7 = ['Unsold auction report (two attempts)', 'Court order vesting ownership', 'Property valuation report', 'Registration deed / possession certificate', 'Mutation (khatian) application', 'Land development tax receipt'];

export const stagesOf = (kind: Section33Record['kind']) => (kind === '33(5)' ? STAGES_33_5 : STAGES_33_7);
export const docsOf = (kind: Section33Record['kind']) => (kind === '33(5)' ? DOCS_33_5 : DOCS_33_7);

export interface LegalData {
  loans: Loan[];
  customers: Customer[];
  cases: LegalCase[];
  notices: LegalNotice[];
  diary: CourtDiaryEntry[];
  costs: LegalCost[];
  auctions: Auction[];
  workOrders: WorkOrder[];
  section33: Section33Record[];
  referrals: LegalReferral[];
  lawyers: PanelLawyer[];
  ptps: Ptp[];
  collaterals: Collateral[];
  recoveries: Recovery[];
}

export interface LegalParams {
  minDpd: number;
  minOutstanding: number;
  brokenPtps: number;
  hearingAlertDays: number;
}
export const DEFAULT_LEGAL_PARAMS: LegalParams = { minDpd: 180, minOutstanding: 500000, brokenPtps: 2, hearingAlertDays: 7 };

export const isOpenCase = (c: LegalCase) => c.status === 'Open' || c.status === 'On Hold';
export const isActiveCase = (c: LegalCase) => c.status === 'Open';

/* ------------------------------------------------------------------ */
/* Legal account identification                                        */
/* ------------------------------------------------------------------ */
export interface LegalCandidate {
  loan: Loan;
  customer?: Customer;
  brokenPtps: number;
  latestNotice?: LegalNotice;
  noticeStatus: string;
  securityValue: number;
  coverage: number;
  reasons: string[];
  score: number;
  recommendation: string;
  referral?: LegalReferral;
}

export interface Identification {
  candidates: LegalCandidate[];
  deferred: LegalCandidate[];
  notRequired: LegalCandidate[];
}

export function identifyLegalCandidates(d: LegalData, today: string, p: LegalParams = DEFAULT_LEGAL_PARAMS): Identification {
  const openCaseLoans = new Set(d.cases.filter(isOpenCase).map((c) => c.loanId));
  const custById = new Map(d.customers.map((c) => [c.id, c]));
  const broken = new Map<string, number>();
  d.ptps.forEach((x) => x.status === 'Broken' && broken.set(x.loanId, (broken.get(x.loanId) ?? 0) + 1));
  const collByLoan = new Map<string, Collateral[]>();
  d.collaterals.forEach((c) => c.status !== 'Released' && collByLoan.set(c.loanId, [...(collByLoan.get(c.loanId) ?? []), c]));
  const noticeByLoan = new Map<string, LegalNotice>();
  [...d.notices].sort((a, b) => (a.issuedDate < b.issuedDate ? -1 : 1)).forEach((n) => noticeByLoan.set(n.loanId, n));
  const latestReferral = new Map<string, LegalReferral>();
  [...d.referrals].sort((a, b) => (a.decidedOn < b.decidedOn ? -1 : a.decidedOn > b.decidedOn ? 1 : a.id < b.id ? -1 : 1)).forEach((r) => latestReferral.set(r.loanId, r));

  const out: Identification = { candidates: [], deferred: [], notRequired: [] };
  for (const l of d.loans) {
    if (!isLiveLoan(l) || openCaseLoans.has(l.id)) continue;
    if (l.outstanding < p.minOutstanding) continue;
    const bp = broken.get(l.id) ?? 0;
    const reasons: string[] = [];
    if (l.dpd >= p.minDpd) reasons.push(`DPD ${l.dpd} ≥ ${p.minDpd}`);
    if (l.dpd > 90 && bp >= p.brokenPtps) reasons.push(`${bp} broken promises to pay`);
    if (!reasons.length) continue;
    const coll = collByLoan.get(l.id) ?? [];
    const securityValue = coll.reduce((s, c) => s + c.forcedSaleValue, 0);
    const coverage = l.outstanding ? securityValue / l.outstanding : 0;
    const notice = noticeByLoan.get(l.id);
    const noticeStatus = notice ? `${notice.noticeType} – ${notice.deliveryStatus}` : 'No notice sent';
    if (l.classification === 'Bad/Loss') reasons.push('Bad/Loss classification');
    if (coverage >= 1) reasons.push('Security covers the claim');
    let recommendation = 'File recovery suit';
    if (!notice || notice.deliveryStatus === 'Draft') recommendation = 'Issue legal notice first';
    else if (notice.deliveryStatus === 'Issued' && notice.dueDate >= today) recommendation = 'Wait for notice period to lapse';
    else if (!coll.length) recommendation = 'File suit (unsecured) – consider cheque dishonour case';
    const score = Math.min(100, Math.round(Math.min(45, l.dpd / 8) + Math.min(20, bp * 8) + Math.min(20, l.outstanding / 5_000_000) + (coverage >= 1 ? 10 : coverage > 0 ? 5 : 0) + (notice?.deliveryStatus === 'Served' ? 5 : 0)));
    const cand: LegalCandidate = { loan: l, customer: custById.get(l.customerId), brokenPtps: bp, latestNotice: notice, noticeStatus, securityValue, coverage, reasons, score, recommendation, referral: latestReferral.get(l.id) };
    const r = cand.referral;
    if (r?.decision === 'Not required') out.notRequired.push(cand);
    else if (r?.decision === 'Defer' && (r.deferUntil ?? '') >= today) out.deferred.push(cand);
    else out.candidates.push(cand);
  }
  const byScore = (a: LegalCandidate, b: LegalCandidate) => b.score - a.score;
  out.candidates.sort(byScore);
  out.deferred.sort(byScore);
  out.notRequired.sort(byScore);
  return out;
}

/* ------------------------------------------------------------------ */
/* Case helpers                                                        */
/* ------------------------------------------------------------------ */
export interface CaseSummary {
  c: LegalCase;
  loan?: Loan;
  customer?: Customer;
  ageDays: number;
  daysToHearing?: number;
  hearingOverdue: boolean;
  totalCost: number;
  paidCost: number;
  pendingCost: number;
  recoveredSinceFiling: number;
  pendingDiary: number;
}

export function summarizeCases(d: LegalData, today: string): CaseSummary[] {
  const loanById = new Map(d.loans.map((l) => [l.id, l]));
  const custById = new Map(d.customers.map((c) => [c.id, c]));
  const costs = new Map<string, LegalCost[]>();
  d.costs.forEach((c) => costs.set(c.caseId, [...(costs.get(c.caseId) ?? []), c]));
  const diary = new Map<string, number>();
  d.diary.forEach((e) => e.status === 'Scheduled' && diary.set(e.caseId, (diary.get(e.caseId) ?? 0) + 1));
  const recsByLoan = new Map<string, Recovery[]>();
  d.recoveries.forEach((r) => recsByLoan.set(r.loanId, [...(recsByLoan.get(r.loanId) ?? []), r]));
  return d.cases.map((c) => {
    const loan = loanById.get(c.loanId);
    const mine = costs.get(c.id) ?? [];
    const open = isOpenCase(c);
    return {
      c,
      loan,
      customer: loan ? custById.get(loan.customerId) : undefined,
      ageDays: Math.max(0, daysBetween(c.filingDate, c.closedOn ?? today)),
      daysToHearing: c.nextHearingDate ? daysBetween(today, c.nextHearingDate) : undefined,
      hearingOverdue: open && !!c.nextHearingDate && c.nextHearingDate < today,
      totalCost: mine.reduce((s, x) => s + x.amount, 0),
      paidCost: mine.filter((x) => x.status === 'Paid').reduce((s, x) => s + x.amount, 0),
      pendingCost: mine.filter((x) => x.status !== 'Paid').reduce((s, x) => s + x.amount, 0),
      recoveredSinceFiling: (recsByLoan.get(c.loanId) ?? []).filter((r) => r.date >= c.filingDate).reduce((s, r) => s + r.amount, 0),
      pendingDiary: diary.get(c.id) ?? 0,
    };
  });
}

/** Earliest scheduled hearing of a case (the date that must sit in LegalCase.nextHearingDate). */
export function nextScheduledHearing(diary: CourtDiaryEntry[], caseId: string): string | undefined {
  return diary
    .filter((e) => e.caseId === caseId && e.status === 'Scheduled' && e.entryType === 'Hearing')
    .map((e) => e.date)
    .sort()[0];
}

/* ------------------------------------------------------------------ */
/* Lawyers                                                             */
/* ------------------------------------------------------------------ */
export interface LawyerStat {
  lawyer: PanelLawyer;
  openCases: number;
  closedCases: number;
  claim: number;
  upcomingHearings: number;
  overdueHearings: number;
  costsPaid: number;
  avgCaseAge: number;
  noticeCount: number;
  workload: 'Light' | 'Balanced' | 'Heavy';
}

export function lawyerStats(d: LegalData, today: string): LawyerStat[] {
  const sums = summarizeCases(d, today);
  return d.lawyers.map((lawyer) => {
    const mine = sums.filter((s) => s.c.lawyerId === lawyer.id);
    const open = mine.filter((s) => isOpenCase(s.c));
    const profFees = d.costs.filter((c) => c.costType === 'Professional Fee' && c.status === 'Paid' && mine.some((s) => s.c.id === c.caseId));
    const horizon = addDays(today, 30);
    return {
      lawyer,
      openCases: open.length,
      closedCases: mine.length - open.length,
      claim: open.reduce((s, x) => s + x.c.claimAmount, 0),
      upcomingHearings: open.filter((s) => s.c.nextHearingDate && s.c.nextHearingDate >= today && s.c.nextHearingDate <= horizon).length,
      overdueHearings: open.filter((s) => s.hearingOverdue).length,
      costsPaid: profFees.reduce((s, c) => s + c.amount, 0),
      avgCaseAge: open.length ? Math.round(open.reduce((s, x) => s + x.ageDays, 0) / open.length) : 0,
      noticeCount: d.notices.filter((n) => n.lawyerId === lawyer.id).length,
      workload: open.length >= 8 ? 'Heavy' : open.length >= 4 ? 'Balanced' : 'Light',
    };
  });
}

/* ------------------------------------------------------------------ */
/* Auctions                                                            */
/* ------------------------------------------------------------------ */
export interface AuctionReadiness {
  ok: boolean;
  issues: string[];
  daysToAuction: number;
}

/** Prototype rule: two newspaper publications (one Bangla, one English), the first at least 15 days before the sale. */
export function auctionReadiness(a: Auction, today: string): AuctionReadiness {
  const issues: string[] = [];
  const pubs = a.publications;
  if (pubs.length < 2) issues.push(`${2 - pubs.length} more newspaper publication(s) required`);
  if (pubs.length && !pubs.some((p) => p.language === 'Bangla')) issues.push('No Bangla newspaper notice');
  if (pubs.length && !pubs.some((p) => p.language === 'English')) issues.push('No English newspaper notice');
  const first = pubs.map((p) => p.publishedOn).sort()[0];
  if (first && daysBetween(first, a.auctionDate) < 15) issues.push('First notice is less than 15 days before the auction');
  return { ok: issues.length === 0, issues, daysToAuction: daysBetween(today, a.auctionDate) };
}

export const isOpenAuction = (a: Auction) => a.status === 'Planned' || a.status === 'Notice Published' || a.status === 'Postponed' || a.status === 'Held';

export function auctionSummary(d: LegalData, today: string) {
  const open = d.auctions.filter(isOpenAuction);
  const sold = d.auctions.filter((a) => a.status === 'Sold');
  return {
    total: d.auctions.length,
    open: open.length,
    upcoming30: open.filter((a) => a.auctionDate >= today && a.auctionDate <= addDays(today, 30)).length,
    notReady: open.filter((a) => a.status !== 'Held' && !auctionReadiness(a, today).ok).length,
    sold: sold.length,
    unsold: d.auctions.filter((a) => a.status === 'Unsold').length,
    reserveInPlay: open.reduce((s, a) => s + a.reservePrice, 0),
    soldValue: sold.reduce((s, a) => s + (a.soldAmount ?? 0), 0),
    proceedsPending: sold.reduce((s, a) => s + Math.max(0, (a.soldAmount ?? 0) - (a.proceedsPosted ?? 0)), 0),
    publicationCost: d.auctions.reduce((s, a) => s + a.publications.reduce((x, p) => x + p.cost, 0), 0),
  };
}

/* ------------------------------------------------------------------ */
/* Work orders                                                         */
/* ------------------------------------------------------------------ */
export interface WorkOrderFinance {
  w: WorkOrder;
  paid: number;
  advance: number;
  remaining: number;
  overdue: boolean;
  daysOverdue: number;
  payState: 'Unpaid' | 'Advance paid' | 'Part paid' | 'Fully paid';
}

export function workOrderFinance(w: WorkOrder, today: string): WorkOrderFinance {
  const paid = w.payments.reduce((s, p) => s + p.amount, 0);
  const advance = w.payments.filter((p) => p.kind === 'Advance').reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, w.totalFee - paid);
  const open = w.status === 'Issued' || w.status === 'In Progress';
  const overdue = open && w.dueDate < today;
  return {
    w,
    paid,
    advance,
    remaining,
    overdue,
    daysOverdue: overdue ? daysBetween(w.dueDate, today) : 0,
    payState: paid <= 0 ? 'Unpaid' : remaining <= 0 ? 'Fully paid' : paid === advance ? 'Advance paid' : 'Part paid',
  };
}

export function workOrderSummary(list: WorkOrder[], today: string) {
  const fin = list.map((w) => workOrderFinance(w, today));
  const live = fin.filter((f) => f.w.status !== 'Cancelled');
  return {
    total: list.length,
    open: fin.filter((f) => f.w.status === 'Issued' || f.w.status === 'In Progress').length,
    overdue: fin.filter((f) => f.overdue).length,
    totalFee: live.reduce((s, f) => s + f.w.totalFee, 0),
    advancePaid: live.reduce((s, f) => s + f.advance, 0),
    paid: live.reduce((s, f) => s + f.paid, 0),
    remaining: live.reduce((s, f) => s + f.remaining, 0),
    completedUnpaid: fin.filter((f) => f.w.status === 'Completed' && f.remaining > 0).length,
  };
}

/* ------------------------------------------------------------------ */
/* Section 33(5) / 33(7)                                                */
/* ------------------------------------------------------------------ */
export interface Section33Progress {
  r: Section33Record;
  stageIndex: number;
  stageCount: number;
  complete: boolean;
  docsReceived: number;
  docsTotal: number;
  pending: string[];
  pct: number;
  ageDays?: number;
}

export function section33Progress(r: Section33Record, today: string): Section33Progress {
  const stages = stagesOf(r.kind);
  const idx = Math.max(0, stages.indexOf(r.stage));
  const received = r.pendingDocs.filter((x) => x.received).length;
  const complete = idx >= stages.length - 1;
  return {
    r,
    stageIndex: idx,
    stageCount: stages.length,
    complete,
    docsReceived: received,
    docsTotal: r.pendingDocs.length,
    pending: r.pendingDocs.filter((x) => !x.received).map((x) => x.name),
    pct: Math.round(((idx / (stages.length - 1)) * 0.6 + (r.pendingDocs.length ? (received / r.pendingDocs.length) * 0.4 : 0.4)) * 100),
    ageDays: r.applicationDate ? daysBetween(r.applicationDate, r.issuedDate ?? today) : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Costs                                                               */
/* ------------------------------------------------------------------ */
export function costSummary(costs: LegalCost[]) {
  const byType = COST_TYPES.map((t) => {
    const mine = costs.filter((c) => c.costType === t);
    return { type: t, total: mine.reduce((s, c) => s + c.amount, 0), paid: mine.filter((c) => c.status === 'Paid').reduce((s, c) => s + c.amount, 0), count: mine.length };
  });
  return {
    byType,
    total: costs.reduce((s, c) => s + c.amount, 0),
    paid: costs.filter((c) => c.status === 'Paid').reduce((s, c) => s + c.amount, 0),
    approved: costs.filter((c) => c.status === 'Approved').reduce((s, c) => s + c.amount, 0),
    estimated: costs.filter((c) => c.status === 'Estimated').reduce((s, c) => s + c.amount, 0),
    recoverable: costs.filter((c) => c.recoverable).reduce((s, c) => s + c.amount, 0),
  };
}

/* ------------------------------------------------------------------ */
/* Legal dashboard                                                     */
/* ------------------------------------------------------------------ */
export interface LegalDashboard {
  kpi: {
    openCases: number;
    onHold: number;
    closed: number;
    claimInLitigation: number;
    hearingsNext7: number;
    overdueHearings: number;
    candidates: number;
    candidateExposure: number;
    avgCaseAge: number;
    legalCostPaid: number;
    recoveredOnLitigated: number;
    openAuctions: number;
    woOpen: number;
    woRemaining: number;
    s33Pending: number;
    s335Issued: number;
    s337Vested: number;
  };
  byStage: { stage: string; count: number; claim: number }[];
  byType: { name: string; value: number }[];
  byCourt: { name: string; value: number }[];
  byLawyer: { name: string; open: number; claim: number }[];
  costByType: { name: string; value: number }[];
  costTrend: { month: string; value: number }[];
  upcoming: CaseSummary[];
  overdue: CaseSummary[];
  stuck: CaseSummary[];
}

export function legalDashboard(d: LegalData, today: string, p: LegalParams = DEFAULT_LEGAL_PARAMS): LegalDashboard {
  const sums = summarizeCases(d, today);
  const open = sums.filter((s) => isOpenCase(s.c));
  const horizon = addDays(today, p.hearingAlertDays);
  const id = identifyLegalCandidates(d, today, p);
  const s33 = d.section33.map((r) => section33Progress(r, today));
  const cs = costSummary(d.costs);
  const group = <T,>(items: T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    items.forEach((i) => m.set(key(i), [...(m.get(key(i)) ?? []), i]));
    return m;
  };
  const byStage = CASE_STAGES.map((stage) => {
    const mine = open.filter((s) => s.c.stage === stage);
    return { stage, count: mine.length, claim: mine.reduce((s, x) => s + x.c.claimAmount, 0) };
  });
  const lawyerName = new Map(d.lawyers.map((l) => [l.id, l.name]));
  const months = new Map<string, number>();
  d.costs.forEach((c) => months.set(monthKey(c.date), (months.get(monthKey(c.date)) ?? 0) + c.amount));
  const costMonths = [...months.keys()].sort().slice(-8);
  return {
    kpi: {
      openCases: sums.filter((s) => s.c.status === 'Open').length,
      onHold: sums.filter((s) => s.c.status === 'On Hold').length,
      closed: sums.filter((s) => s.c.status === 'Closed').length,
      claimInLitigation: open.reduce((s, x) => s + x.c.claimAmount, 0),
      hearingsNext7: open.filter((s) => s.c.status === 'Open' && s.c.nextHearingDate && s.c.nextHearingDate >= today && s.c.nextHearingDate <= horizon).length,
      overdueHearings: open.filter((s) => s.hearingOverdue && s.c.status === 'Open').length,
      candidates: id.candidates.length,
      candidateExposure: id.candidates.reduce((s, c) => s + c.loan.outstanding, 0),
      avgCaseAge: open.length ? Math.round(open.reduce((s, x) => s + x.ageDays, 0) / open.length) : 0,
      legalCostPaid: cs.paid,
      recoveredOnLitigated: sums.reduce((s, x) => s + x.recoveredSinceFiling, 0),
      openAuctions: d.auctions.filter(isOpenAuction).length,
      woOpen: d.workOrders.filter((w) => w.status === 'Issued' || w.status === 'In Progress').length,
      woRemaining: workOrderSummary(d.workOrders, today).remaining,
      s33Pending: s33.filter((x) => !x.complete).length,
      s335Issued: s33.filter((x) => x.r.kind === '33(5)' && x.complete).length,
      s337Vested: s33.filter((x) => x.r.kind === '33(7)' && x.complete).length,
    },
    byStage,
    byType: [...group(open, (s) => s.c.caseType)].map(([name, v]) => ({ name, value: v.length })).sort((a, b) => b.value - a.value),
    byCourt: [...group(open, (s) => s.c.court.split(',')[0])].map(([name, v]) => ({ name, value: v.length })).sort((a, b) => b.value - a.value).slice(0, 6),
    byLawyer: [...group(open, (s) => lawyerName.get(s.c.lawyerId ?? '') ?? s.c.lawyer)].map(([name, v]) => ({ name, open: v.length, claim: v.reduce((s, x) => s + x.c.claimAmount, 0) })).sort((a, b) => b.open - a.open),
    costByType: cs.byType.map((t) => ({ name: t.type, value: t.total })),
    costTrend: costMonths.map((k) => ({ month: monthLabel(k), value: months.get(k) ?? 0 })),
    upcoming: open
      .filter((s) => s.c.status === 'Open' && s.c.nextHearingDate && s.c.nextHearingDate >= today)
      .sort((a, b) => (a.c.nextHearingDate! < b.c.nextHearingDate! ? -1 : 1))
      .slice(0, 8),
    overdue: open.filter((s) => s.hearingOverdue && s.c.status === 'Open').sort((a, b) => (a.c.nextHearingDate! < b.c.nextHearingDate! ? -1 : 1)),
    stuck: open.filter((s) => s.c.status === 'Open' && !s.c.nextHearingDate && s.c.stage !== 'Notice Issued'),
  };
}
