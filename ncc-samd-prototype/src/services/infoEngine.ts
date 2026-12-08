/**
 * Information Management & Documentation engine (PURE).
 * Borrower directory, Borrower 360, document expiry alerts and the recovery activity timeline.
 *
 * DMS NOTE: the document management system is SIMULATED. Documents carry a generated DMS reference (DMS-NCC-…) and a
 * "Synced / Pending sync" flag, but no connection is made to any external DMS. Small files are kept in LocalStorage only.
 */
import type {
  Allocation,
  Auction,
  CallLog,
  Collateral,
  CommLog,
  CourtDiaryEntry,
  Customer,
  DocumentRecord,
  Escalation,
  Guarantor,
  LegalCase,
  LegalNotice,
  Loan,
  LoanClassification,
  Ptp,
  Recovery,
  Reminder,
  Restructuring,
  RmTask,
  Settlement,
  Visit,
  WriteOff,
} from '../types';
import { daysBetween } from '../utils/format';
import { isLiveLoan } from './derived';

export const DOC_CATEGORY_LIST = ['Loan Documents', 'Security Documents', 'Valuation Documents', 'Insurance Documents', 'Legal Documents', 'KYC Documents', 'Policy & Circular'];
export const BORROWER_DOC_CATEGORIES = DOC_CATEGORY_LIST.slice(0, 6);
export const DOC_TYPES: Record<string, string[]> = {
  'Loan Documents': ['Sanction Letter', 'Loan Agreement', 'Facility Renewal', 'Repayment Schedule', 'Demand Promissory Note', 'Other loan document'],
  'Security Documents': ['Mortgage Deed', 'Hypothecation Deed', 'Lien Letter', 'Power of Attorney', 'Title Deed', 'Other security document'],
  'Valuation Documents': ['Valuation Report', 'Physical Verification Report', 'Re-valuation Report'],
  'Insurance Documents': ['Insurance Policy', 'Insurance Renewal', 'Claim Settlement'],
  'Legal Documents': ['Legal Notice', 'Plaint', 'Written Statement', 'Decree', 'Court Order', 'Auction Notice', 'Other legal document'],
  'KYC Documents': ['National ID', 'Passport', 'Trade License', 'TIN Certificate', 'KYC Form', 'Utility Bill', 'Other KYC document'],
  'Policy & Circular': ['Policy', 'Circular', 'SOP'],
};
export const CONFIDENTIALITY = ['Internal', 'Confidential', 'Restricted'] as const;
export const CLASS_RANK: Record<LoanClassification, number> = { Standard: 0, SMA: 1, 'Sub-Standard': 2, Doubtful: 3, 'Bad/Loss': 4 };

/* ------------------------------------------------------------------ */
/* Expiry                                                              */
/* ------------------------------------------------------------------ */
export type ExpiryState = 'No expiry' | 'Valid' | 'Expiring soon' | 'Expired';

export function expiryState(expiryDate: string | undefined, today: string, alertDays = 60): { state: ExpiryState; daysLeft?: number } {
  if (!expiryDate) return { state: 'No expiry' };
  const daysLeft = daysBetween(today, expiryDate);
  if (daysLeft < 0) return { state: 'Expired', daysLeft };
  if (daysLeft <= alertDays) return { state: 'Expiring soon', daysLeft };
  return { state: 'Valid', daysLeft };
}

export interface ExpiryAlert {
  key: string;
  kind: 'Document' | 'Insurance' | 'Valuation' | 'Trade License' | 'KYC review';
  title: string;
  customerId?: string;
  loanId?: string;
  docId?: string;
  collateralId?: string;
  category: string;
  dueDate: string;
  daysLeft: number;
  state: 'Expired' | 'Expiring soon';
  severity: 'Critical' | 'High' | 'Medium';
  acknowledged: boolean;
  ackNote?: string;
  /** record has no document behind it – the alert comes from the borrower / collateral register */
  derived: boolean;
}

export interface ExpiryData {
  documents: DocumentRecord[];
  customers: Customer[];
  collaterals: Collateral[];
  loans: Loan[];
}

/** Documents with an expiry date inside the alert window or already past, plus register-level expiries without a document. */
export function expiryAlerts(d: ExpiryData, today: string, alertDays = 60, valuationMonths = 36): ExpiryAlert[] {
  const out: ExpiryAlert[] = [];
  const sev = (daysLeft: number): ExpiryAlert['severity'] => (daysLeft < 0 ? (daysLeft < -30 ? 'Critical' : 'High') : daysLeft <= 15 ? 'High' : 'Medium');
  const mk = (a: Omit<ExpiryAlert, 'daysLeft' | 'state' | 'severity'>): ExpiryAlert | null => {
    const e = expiryState(a.dueDate, today, alertDays);
    if (e.state !== 'Expired' && e.state !== 'Expiring soon') return null;
    return { ...a, daysLeft: e.daysLeft!, state: e.state, severity: sev(e.daysLeft!) };
  };
  const live = d.documents.filter((x) => x.status !== 'Archived' && x.status !== 'Draft');
  const covered = new Set<string>();
  for (const doc of live) {
    if (!doc.expiryDate) continue;
    if (doc.docType === 'Insurance Policy' && doc.collateralId) covered.add(`ins:${doc.collateralId}`);
    if (doc.docType === 'Valuation Report' && doc.collateralId) covered.add(`val:${doc.collateralId}`);
    if (doc.docType === 'Trade License' && doc.customerId) covered.add(`tl:${doc.customerId}`);
    if (doc.docType === 'KYC Form' && doc.customerId) covered.add(`kyc:${doc.customerId}`);
    const a = mk({ key: doc.id, kind: 'Document', title: doc.title, customerId: doc.customerId, loanId: doc.loanId, docId: doc.id, collateralId: doc.collateralId, category: doc.category, dueDate: doc.expiryDate, acknowledged: !!doc.alertAckAt && doc.alertAckFor === doc.expiryDate, ackNote: doc.alertAckNote, derived: false });
    if (a) out.push(a);
  }
  const loanById = new Map(d.loans.map((l) => [l.id, l]));
  for (const c of d.collaterals) {
    const loan = loanById.get(c.loanId);
    if (!loan || !isLiveLoan(loan) || c.status === 'Released' || c.status === 'Sold') continue;
    if (c.insuranceExpiry && !covered.has(`ins:${c.id}`)) {
      const a = mk({ key: `ins:${c.id}`, kind: 'Insurance', title: `Insurance – ${c.type} (${c.insurancePolicyNo ?? 'policy'})`, customerId: loan.customerId, loanId: loan.id, collateralId: c.id, category: 'Insurance Documents', dueDate: c.insuranceExpiry, acknowledged: false, derived: true });
      if (a) out.push(a);
    }
    if (!covered.has(`val:${c.id}`)) {
      const due = new Date(`${c.valuationDate}T00:00:00`);
      due.setMonth(due.getMonth() + valuationMonths);
      const iso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
      const a = mk({ key: `val:${c.id}`, kind: 'Valuation', title: `Valuation validity – ${c.type}`, customerId: loan.customerId, loanId: loan.id, collateralId: c.id, category: 'Valuation Documents', dueDate: iso, acknowledged: false, derived: true });
      if (a) out.push(a);
    }
  }
  const liveCust = new Set(d.loans.filter(isLiveLoan).map((l) => l.customerId));
  for (const cu of d.customers) {
    if (!liveCust.has(cu.id)) continue;
    if (cu.tradeLicenseExpiry && !covered.has(`tl:${cu.id}`)) {
      const a = mk({ key: `tl:${cu.id}`, kind: 'Trade License', title: `Trade license – ${cu.name}`, customerId: cu.id, category: 'KYC Documents', dueDate: cu.tradeLicenseExpiry, acknowledged: false, derived: true });
      if (a) out.push(a);
    }
    if (cu.kycReviewDue && !covered.has(`kyc:${cu.id}`)) {
      const a = mk({ key: `kyc:${cu.id}`, kind: 'KYC review', title: `KYC review due – ${cu.name}`, customerId: cu.id, category: 'KYC Documents', dueDate: cu.kycReviewDue, acknowledged: false, derived: true });
      if (a) out.push(a);
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/* ------------------------------------------------------------------ */
/* Borrower directory                                                  */
/* ------------------------------------------------------------------ */
export interface BorrowerRow {
  customer: Customer;
  loans: Loan[];
  liveLoans: number;
  outstanding: number;
  overdue: number;
  maxDpd: number;
  worstClass: LoanClassification;
  docCount: number;
  expiredDocs: number;
  expiringDocs: number;
  openCases: number;
  groupExposure: number;
  guarantors: number;
}

export interface DirectoryData {
  customers: Customer[];
  loans: Loan[];
  documents: DocumentRecord[];
  cases: LegalCase[];
  guarantors: Guarantor[];
}

export function groupExposure(customers: Customer[], loans: Loan[]): Map<string, { members: Customer[]; outstanding: number; overdue: number; loans: number }> {
  const out = new Map<string, { members: Customer[]; outstanding: number; overdue: number; loans: number }>();
  const byCust = new Map<string, Loan[]>();
  loans.filter(isLiveLoan).forEach((l) => byCust.set(l.customerId, [...(byCust.get(l.customerId) ?? []), l]));
  customers.forEach((c) => {
    if (!c.groupId) return;
    const g = out.get(c.groupId) ?? { members: [], outstanding: 0, overdue: 0, loans: 0 };
    const ls = byCust.get(c.id) ?? [];
    g.members.push(c);
    g.outstanding += ls.reduce((s, l) => s + l.outstanding, 0);
    g.overdue += ls.reduce((s, l) => s + l.overdue, 0);
    g.loans += ls.length;
    out.set(c.groupId, g);
  });
  return out;
}

export function borrowerDirectory(d: DirectoryData, today: string, alertDays = 60): BorrowerRow[] {
  const loansBy = new Map<string, Loan[]>();
  d.loans.forEach((l) => loansBy.set(l.customerId, [...(loansBy.get(l.customerId) ?? []), l]));
  const docsBy = new Map<string, DocumentRecord[]>();
  d.documents.forEach((x) => x.customerId && docsBy.set(x.customerId, [...(docsBy.get(x.customerId) ?? []), x]));
  const loanCust = new Map(d.loans.map((l) => [l.id, l.customerId]));
  const casesBy = new Map<string, number>();
  d.cases.forEach((c) => (c.status === 'Open' || c.status === 'On Hold') && casesBy.set(loanCust.get(c.loanId) ?? '', (casesBy.get(loanCust.get(c.loanId) ?? '') ?? 0) + 1));
  const guaBy = new Map<string, number>();
  d.guarantors.forEach((g) => g.status === 'Active' && guaBy.set(g.customerId, (guaBy.get(g.customerId) ?? 0) + 1));
  const groups = groupExposure(d.customers, d.loans);
  return d.customers.map((customer) => {
    const loans = loansBy.get(customer.id) ?? [];
    const live = loans.filter(isLiveLoan);
    const docs = (docsBy.get(customer.id) ?? []).filter((x) => x.status !== 'Archived');
    const worst = live.reduce<LoanClassification>((w, l) => (CLASS_RANK[l.classification] > CLASS_RANK[w] ? l.classification : w), 'Standard');
    return {
      customer,
      loans,
      liveLoans: live.length,
      outstanding: live.reduce((s, l) => s + l.outstanding, 0),
      overdue: live.reduce((s, l) => s + l.overdue, 0),
      maxDpd: live.reduce((m, l) => Math.max(m, l.dpd), 0),
      worstClass: worst,
      docCount: docs.length,
      expiredDocs: docs.filter((x) => expiryState(x.expiryDate, today, alertDays).state === 'Expired').length,
      expiringDocs: docs.filter((x) => expiryState(x.expiryDate, today, alertDays).state === 'Expiring soon').length,
      openCases: casesBy.get(customer.id) ?? 0,
      groupExposure: customer.groupId ? groups.get(customer.groupId)?.outstanding ?? 0 : 0,
      guarantors: guaBy.get(customer.id) ?? 0,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Recovery activity timeline                                          */
/* ------------------------------------------------------------------ */
export type TimelineKind = 'Payment' | 'PTP' | 'Call' | 'Visit' | 'Task' | 'Notice' | 'Legal' | 'Auction' | 'Settlement' | 'Restructuring' | 'Write-off' | 'Communication' | 'Document' | 'Escalation' | 'Allocation';
export const TIMELINE_KINDS: TimelineKind[] = ['Payment', 'PTP', 'Call', 'Visit', 'Task', 'Notice', 'Legal', 'Auction', 'Settlement', 'Restructuring', 'Write-off', 'Communication', 'Document', 'Escalation', 'Allocation'];

export interface TimelineEvent {
  id: string;
  at: string;
  kind: TimelineKind;
  loanId?: string;
  customerId?: string;
  title: string;
  detail: string;
  amount?: number;
  actor?: string;
  tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
}

export interface TimelineData {
  loans: Loan[];
  recoveries: Recovery[];
  ptps: Ptp[];
  calls: CallLog[];
  visits: Visit[];
  tasks?: RmTask[];
  notices: LegalNotice[];
  cases: LegalCase[];
  diary: CourtDiaryEntry[];
  auctions: Auction[];
  settlements: Settlement[];
  restructurings: Restructuring[];
  writeOffs: WriteOff[];
  commLogs: CommLog[];
  reminders: Reminder[];
  documents: DocumentRecord[];
  escalations: Escalation[];
  allocations: Allocation[];
  rmNames: Map<string, string>;
}

const atDate = (d: string, hh = 12) => (d.length > 10 ? d : `${d}T${String(hh).padStart(2, '0')}:00:00`);

export function buildTimeline(d: TimelineData, scope: { customerId?: string; loanId?: string } = {}): TimelineEvent[] {
  const loanCust = new Map(d.loans.map((l) => [l.id, l.customerId]));
  const acct = new Map(d.loans.map((l) => [l.id, l.accountNo]));
  const inScope = (loanId?: string, customerId?: string) => {
    if (scope.loanId) return loanId === scope.loanId;
    if (scope.customerId) return (customerId ?? (loanId ? loanCust.get(loanId) : undefined)) === scope.customerId;
    return true;
  };
  const rm = (id?: string) => (id ? d.rmNames.get(id) ?? id : undefined);
  const ev: TimelineEvent[] = [];
  const push = (e: Omit<TimelineEvent, 'customerId'> & { customerId?: string }) => {
    if (!inScope(e.loanId, e.customerId)) return;
    ev.push({ ...e, customerId: e.customerId ?? (e.loanId ? loanCust.get(e.loanId) : undefined) });
  };
  const A = (loanId?: string) => (loanId ? acct.get(loanId) ?? loanId : '');

  d.recoveries.forEach((r) => push({ id: r.id, at: atDate(r.date, 11), kind: 'Payment', loanId: r.loanId, title: `Payment received – ${r.source ?? 'Collection'}`, detail: `${r.mode}, ref ${r.reference}. ${r.remarks}`, amount: r.amount, actor: rm(r.rmId), tone: 'success' }));
  d.ptps.forEach((p) => {
    push({ id: `${p.id}-m`, at: p.createdAt, kind: 'PTP', loanId: p.loanId, title: `Promise to pay recorded (${p.promisedDate})`, detail: `Promised ৳ ${p.promisedAmount.toLocaleString('en-IN')} by ${p.promisedDate} via ${p.mode}. ${p.remarks}`, amount: p.promisedAmount, actor: rm(p.rmId), tone: 'info' });
    if (p.status === 'Broken') push({ id: `${p.id}-b`, at: atDate(p.promisedDate, 18), kind: 'PTP', loanId: p.loanId, title: 'Promise to pay broken', detail: `No payment was received against the promise of ${p.promisedDate}.`, actor: rm(p.rmId), tone: 'danger' });
    if (p.status === 'Kept' || p.status === 'Partially Kept') push({ id: `${p.id}-k`, at: atDate(p.promisedDate, 17), kind: 'PTP', loanId: p.loanId, title: p.status === 'Kept' ? 'Promise to pay kept' : 'Promise to pay partially kept', detail: `Received ৳ ${p.paidAmount.toLocaleString('en-IN')} of ৳ ${p.promisedAmount.toLocaleString('en-IN')}.`, amount: p.paidAmount, actor: rm(p.rmId), tone: p.status === 'Kept' ? 'success' : 'warning' });
  });
  d.calls.forEach((c) => push({ id: c.id, at: c.callDate, kind: 'Call', loanId: c.loanId, title: `${c.direction} call – ${c.outcome}`, detail: c.notes || `Duration ${Math.round(c.durationSec / 60)} min.`, actor: rm(c.rmId), tone: c.outcome === 'Commitment' ? 'success' : c.outcome === 'No Response' || c.outcome === 'Refused' || c.outcome === 'Wrong Number' ? 'warning' : 'info' }));
  d.visits.filter((v) => v.status === 'Completed' || v.status === 'Missed').forEach((v) => push({ id: v.id, at: v.completedAt ?? atDate(v.visitDate, 14), kind: 'Visit', loanId: v.loanId, title: `Field visit ${v.status.toLowerCase()} – ${v.purpose}`, detail: `${v.outcome || '—'}${v.borrowerMet === false ? ' (borrower not met)' : ''}${v.gpsVerified ? ' · GPS verified' : v.status === 'Completed' ? ' · GPS not verified' : ''}. ${v.notes}`, actor: rm(v.rmId), tone: v.status === 'Missed' ? 'danger' : v.gpsVerified ? 'success' : 'warning' }));
  (d.tasks ?? []).forEach((t) => push({ id: t.id, at: t.completedAt ?? atDate(t.dueDate, 10), kind: 'Task', loanId: t.loanId, title: `Recovery task (${t.status}) – ${t.title}`, detail: `${t.category} · Priority ${t.priority} · Due ${t.dueDate}.${t.completionNotes ? ` ${t.completionNotes}` : t.description ? ` ${t.description}` : ''}`, actor: rm(t.rmId), tone: t.status === 'Completed' ? 'success' : t.priority === 'Critical' || t.priority === 'High' ? 'warning' : 'info' }));
  d.notices.forEach((n) => push({ id: n.id, at: atDate(n.issuedDate, 10), kind: 'Notice', loanId: n.loanId, title: `${n.noticeType} – ${n.deliveryStatus}`, detail: `Through ${n.lawyer}. Reply due ${n.dueDate}. ${n.remarks}`, tone: n.deliveryStatus === 'Returned' ? 'warning' : 'info' }));
  d.cases.forEach((c) => {
    push({ id: `${c.id}-f`, at: atDate(c.filingDate, 10), kind: 'Legal', loanId: c.loanId, title: `Case filed – ${c.caseNo}`, detail: `${c.caseType} at ${c.court}. Lawyer ${c.lawyer}.`, amount: c.claimAmount, tone: 'warning' });
    if (c.closedOn) push({ id: `${c.id}-c`, at: atDate(c.closedOn, 16), kind: 'Legal', loanId: c.loanId, title: `Case closed – ${c.caseNo}`, detail: c.closureReason ?? '', tone: 'neutral' });
  });
  const caseLoan = new Map(d.cases.map((c) => [c.id, c]));
  d.diary
    .filter((e) => e.entryType === 'Hearing' && (e.status === 'Completed' || e.status === 'Adjourned'))
    .forEach((e) => push({ id: e.id, at: atDate(e.date, 11), kind: 'Legal', loanId: e.loanId, title: `${e.title} ${e.status.toLowerCase()} – ${caseLoan.get(e.caseId)?.caseNo ?? ''}`, detail: e.outcome ?? '', tone: e.status === 'Adjourned' ? 'warning' : 'info' }));
  d.auctions
    .filter((a) => a.status !== 'Planned')
    .forEach((a) => push({ id: a.id, at: atDate(a.saleDate ?? a.publications[0]?.publishedOn ?? a.auctionDate, 12), kind: 'Auction', loanId: a.loanId, title: `Auction ${a.auctionNo} – ${a.status}`, detail: `${a.auctionType}; reserve ৳ ${a.reservePrice.toLocaleString('en-IN')}${a.soldAmount ? `; sold for ৳ ${a.soldAmount.toLocaleString('en-IN')}` : ''}.`, amount: a.soldAmount, tone: a.status === 'Sold' ? 'success' : a.status === 'Unsold' || a.status === 'Cancelled' ? 'warning' : 'info' }));
  d.settlements.forEach((s) => push({ id: s.id, at: atDate(s.proposedDate, 12), kind: 'Settlement', loanId: s.loanId, title: `Settlement ${s.status.toLowerCase()}`, detail: `Offer ৳ ${s.settlementAmount.toLocaleString('en-IN')}; paid ৳ ${s.paidAmount.toLocaleString('en-IN')}. ${s.justification}`, amount: s.settlementAmount, tone: s.status === 'Rejected' ? 'danger' : s.status === 'Settled' ? 'success' : 'info' }));
  d.restructurings.forEach((r) => push({ id: r.id, at: atDate(r.requestDate, 12), kind: 'Restructuring', loanId: r.loanId, title: `${r.type} – ${r.status}`, detail: `${r.newTenureMonths} months at ${r.newInterestRate}% (EMI ৳ ${r.newEmi.toLocaleString('en-IN')}). ${r.reason}`, tone: r.status === 'Rejected' ? 'danger' : r.status === 'Implemented' ? 'success' : 'info' }));
  d.writeOffs.forEach((w) => push({ id: w.id, at: atDate(w.approvalDate ?? w.proposedDate, 12), kind: 'Write-off', loanId: w.loanId, title: `Write-off ${w.status.toLowerCase()}`, detail: w.reason, amount: w.proposedAmount, tone: w.status === 'Rejected' ? 'neutral' : 'danger' }));
  d.commLogs.forEach((c) => push({ id: c.id, at: atDate(c.date, 12), kind: 'Communication', loanId: c.loanId, customerId: c.customerId, title: `${c.channel} (${c.direction.toLowerCase()}) – ${c.subject}`, detail: c.summary, actor: rm(c.rmId), tone: 'neutral' }));
  d.reminders.forEach((r) => push({ id: r.id, at: atDate(r.sentAt, 9), kind: 'Communication', loanId: r.loanId, customerId: r.customerId, title: `${r.channel} reminder – ${r.status}`, detail: r.failureReason ?? r.message.slice(0, 140), tone: r.status === 'Failed' ? 'warning' : 'neutral' }));
  d.documents.forEach((x) => (x.loanId || x.customerId) && push({ id: x.id, at: atDate(x.createdAt, 10), kind: 'Document', loanId: x.loanId, customerId: x.customerId, title: `Document filed – ${x.title}`, detail: `${x.category}${x.docType ? ` · ${x.docType}` : ''}, v${x.version}${x.expiryDate ? `, expires ${x.expiryDate}` : ''}.`, actor: x.uploadedBy, tone: 'neutral' }));
  d.escalations.forEach((e) => e.loanId && push({ id: e.id, at: atDate(e.raisedOn, 9), kind: 'Escalation', loanId: e.loanId, title: `Escalation – ${e.title}`, detail: e.description, actor: e.raisedByName, tone: e.severity === 'Critical' ? 'danger' : 'warning' }));
  d.allocations.forEach((a) => push({ id: a.id, at: a.createdAt, kind: 'Allocation', loanId: a.loanId, title: `Account ${a.method.toLowerCase()} allocation`, detail: `${a.fromRmId ? `${rm(a.fromRmId)} → ` : ''}${rm(a.toRmId)}. ${a.reason}`, actor: a.allocatedByName, tone: 'neutral' }));
  void A;
  return ev.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}
