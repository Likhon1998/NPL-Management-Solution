/**
 * Report engine – every report is calculated from LocalStorage data at the moment it is generated.
 *
 * Common filters (all reports): date range, region, branch, product, loan size band, borrower segment, classification,
 * recovery manager, DPD bucket. "Dynamic" reports additionally take a group-by dimension.
 *
 * ASSUMPTIONS (also shown on the Report Center):
 *  - Flow reports (collections, calls, visits, cases …) use the chosen date range; with no dates they use the last 12 months.
 *  - Point-in-time reports (classified lists, CL reporting) use the end date as "as of" – earlier dates are read from the DPD
 *    history snapshots, so they reflect the classification the loan had on that day.
 *  - Targets = sum of the Recovery Managers' monthly targets in scope × months in the period. They are not shown when product,
 *    segment, loan size, classification or DPD filters are active (the target is not defined at that level).
 *  - "CL" = Classified Loan (Sub-Standard, Doubtful, Bad/Loss). "Existing CL" = already classified at the opening date;
 *    "Global CL" = bank-wide consolidated by borrower. "CL Reporting" uses the bank SAM statement format (not the BB statutory return).
 *  - Bank templates: Report Center runs against bank_report_templates (SAM-RPT-xxx). Export/print use the bank letterhead layout.
 *  - Export: bank-format CSV (Excel-compatible), JSON, and Print/PDF via the bank paper settings. Native .xlsx is not generated.
 */
import type { LoanClassification, Loan, Customer, Recovery } from '../types';
import { getAll } from './storage';
import { calculatePTPKeptRatio } from './business';
import { getParamNumber, getProvisionRate, isLiveLoan } from './derived';
import { AGEING_BUCKETS, ageingBucket, CLASSIFICATIONS } from '../utils/classification';
import { addDays, addMonths, daysBetween, formatBDT, formatDate, monthKey, monthLabel, todayISO } from '../utils/format';
import { loanSizeBand } from '../utils/loanSize';
import { formatBorrowerFilterLabel, matchesBorrowerFilter, stockAsOf, type MonitoringData, type PortfolioFilters } from './monitoring';
import { matchesSubProduct, resolveSubProduct } from '../utils/subProduct';

/* ------------------------------------------------------------------ */
/* Catalog                                                             */
/* ------------------------------------------------------------------ */
export interface ReportDef {
  type: string;
  group: string;
  description: string;
  /** range = from/to period · asof = point in time at the end date · none = current snapshot */
  dateMode: 'range' | 'asof' | 'none';
  groupBy?: string[];
  topN?: boolean;
}

const DETAIL = 'None (detail list)';

export const REPORT_CATALOG: ReportDef[] = [
  { type: 'Dynamic Recovery Report', group: 'Recovery & collection', description: 'Collections by any dimension, or the receipt-level list, with collection vs target and variance.', dateMode: 'range', groupBy: [DETAIL, 'Region', 'Branch', 'Recovery Manager', 'Product', 'Borrower segment', 'Loan size', 'Classification', 'Month', 'Payment mode', 'Source'] },
  { type: 'Dynamic Write-Off Recovery Report', group: 'Recovery & collection', description: 'Recoveries made after a loan was written off, against the written-off amount.', dateMode: 'range', groupBy: [DETAIL, 'Region', 'Branch', 'Product', 'Borrower segment', 'Month'] },
  { type: 'Recovery Report', group: 'Recovery & collection', description: 'Month-wise collection vs target with variance, achievement, cumulative recovery and recovery effectiveness.', dateMode: 'range' },
  { type: 'Top RM Performance', group: 'Recovery & collection', description: 'Recovery Managers ranked by collection with target, variance, calls, visits and PTP results.', dateMode: 'range', topN: true },
  { type: 'Dynamic Call Report', group: 'Field & call activity', description: 'Call logs by outcome, RM, branch, month and more.', dateMode: 'range', groupBy: [DETAIL, 'Recovery Manager', 'Branch', 'Region', 'Outcome', 'Direction', 'Sentiment', 'Month'] },
  { type: 'Dynamic Visit Report', group: 'Field & call activity', description: 'Field visits with GPS verification and borrower-met results.', dateMode: 'range', groupBy: [DETAIL, 'Recovery Manager', 'Branch', 'Region', 'Status', 'Purpose', 'Month', 'GPS result'] },
  { type: 'Dynamic BOT Call Report', group: 'Field & call activity', description: 'Automated (BOT) call reminders: delivery status, source and failures.', dateMode: 'range', groupBy: [DETAIL, 'Status', 'Source', 'Branch', 'Region', 'Month'] },
  { type: 'Dynamic Case Report', group: 'Legal', description: 'Legal cases by court, district, type, stage, lawyer or branch with costs and recovery since filing.', dateMode: 'range', groupBy: [DETAIL, 'Court', 'District', 'Case type', 'Stage', 'Status', 'Panel lawyer', 'Branch', 'Region', 'Product'] },
  { type: 'Classified Loan List', group: 'Classified loans', description: 'All Sub-Standard / Doubtful / Bad-Loss loans as of the end date with provision required.', dateMode: 'asof' },
  { type: 'Existing CL List', group: 'Classified loans', description: 'Loans already classified at the opening date and where they stand now.', dateMode: 'asof' },
  { type: 'Global CL List', group: 'Classified loans', description: 'Classified borrowers consolidated across every branch and facility (bank-wide exposure).', dateMode: 'none' },
  { type: 'CL Reporting', group: 'Classified loans', description: 'Classification statement: opening vs closing by category with provision required (bank SAM format).', dateMode: 'asof' },
  { type: 'Probable Write-Off Loan', group: 'Classified loans', description: 'Bad/Loss loans that meet the write-off DPD rule with provision, security and legal status.', dateMode: 'none' },
  { type: 'Director\'s Loan List', group: 'Portfolio', description: 'Facilities of borrowers linked to a bank director / related party.', dateMode: 'none' },
  { type: 'Rescheduled Account List', group: 'Portfolio', description: 'Rescheduled and restructured accounts with their new terms.', dateMode: 'none' },
  { type: 'Recovery Performance', group: 'Performance', description: 'Department scorecard for the bank and for each region.', dateMode: 'range' },
  { type: 'Loan Portfolio', group: 'Portfolio', description: 'Every loan with balances, DPD and classification.', dateMode: 'none' },
  { type: 'Classification Summary', group: 'Portfolio', description: 'Accounts, outstanding and provision by classification.', dateMode: 'none' },
  { type: 'Recovery Collection', group: 'Recovery & collection', description: 'Receipt-level collection list.', dateMode: 'range' },
  { type: 'Branch Performance', group: 'Performance', description: 'Branch-wise portfolio, NPL ratio and recovery.', dateMode: 'range' },
  { type: 'PTP Performance', group: 'Performance', description: 'Promise-to-pay results by Recovery Manager.', dateMode: 'range' },
  { type: 'Legal Case Status', group: 'Legal', description: 'Case-level status listing.', dateMode: 'range' },
  { type: 'Collateral Coverage', group: 'Portfolio', description: 'Security cover and shortfall per loan.', dateMode: 'none' },
];

export const REPORT_TYPES = REPORT_CATALOG.map((r) => r.type);
export type ReportType = string;
export const reportDef = (type: string) => REPORT_CATALOG.find((r) => r.type === type);

export interface ReportParams extends Partial<PortfolioFilters> {
  reportType: string;
  groupBy?: string;
  topN?: number;
}

export interface ReportColumn {
  key: string;
  header: string;
  numeric?: boolean;
}

export type ReportRow = Record<string, string | number> & { id: string };

export interface ReportResult {
  columns: ReportColumn[];
  rows: ReportRow[];
  title: string;
  /** period and filter description printed under the title */
  subtitle?: string;
  /** assumptions / caveats of this report */
  notes?: string[];
  /** headline figures */
  summary?: { label: string; value: string }[];
}

/* ------------------------------------------------------------------ */
/* Context                                                             */
/* ------------------------------------------------------------------ */
const NPL: LoanClassification[] = ['Sub-Standard', 'Doubtful', 'Bad/Loss'];
const isNpl = (c: LoanClassification) => NPL.includes(c);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const col = (key: string, header: string, numeric = false): ReportColumn => ({ key, header, numeric });

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let cur = `${from.slice(0, 7)}-01`;
  const end = `${to.slice(0, 7)}-01`;
  while (cur <= end && out.length < 60) {
    out.push(monthKey(cur));
    cur = addMonths(cur, 1);
  }
  return out;
}

export function monitoringSnapshot(): MonitoringData {
  return {
    loans: getAll('loans'),
    customers: getAll('customers'),
    branches: getAll('branches'),
    rms: getAll('rms'),
    recoveries: getAll('recoveries'),
    ptps: getAll('ptps'),
    legal: getAll('legal_cases'),
    writeOffs: getAll('write_offs'),
    visits: getAll('visits'),
    calls: getAll('calls'),
    audits: [],
    history: getAll('dpd_history'),
    collaterals: getAll('collaterals'),
  };
}

interface Ctx {
  p: ReportParams;
  today: string;
  /** effective window (explicit dates or the last 12 months) */
  from: string;
  to: string;
  explicit: boolean;
  months: string[];
  loans: Loan[];
  loanMap: Map<string, Loan>;
  customers: Map<string, Customer>;
  branchMap: Map<string, ReturnType<typeof getAll<'branches'>>[number]>;
  regionName: (id?: string) => string;
  branchName: (id?: string) => string;
  branchRegion: (branchId?: string) => string;
  rmMap: Map<string, ReturnType<typeof getAll<'rms'>>[number]>;
  lawyerName: Map<string, string>;
  /** loan passes every loan-level filter (dimensions + classification + bucket) */
  inScope: (l: Loan | undefined) => boolean;
  /** loan passes the dimension filters only (region, branch, product, segment, size, rm) */
  inDims: (l: Loan | undefined) => boolean;
  inWindow: (d: string | undefined) => boolean;
  loanFilterActive: boolean;
  seg: (l: Loan) => string;
  subtitle: string;
}

function makeCtx(p: ReportParams, today: string): Ctx {
  const loans = getAll('loans');
  const customers = new Map(getAll('customers').map((c) => [c.id, c]));
  const branches = getAll('branches');
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const regions = new Map(getAll('regions').map((r) => [r.id, r]));
  const rmMap = new Map(getAll('rms').map((r) => [r.id, r]));
  const explicit = !!(p.from || p.to);
  const to = p.to || today;
  const from = p.from || addMonths(`${today.slice(0, 8)}01`, -11);
  const regionOfBranch = (id?: string) => (id ? branchMap.get(id)?.regionId : undefined);
  const inDims = (l: Loan | undefined) => {
    if (!l) return false;
    const cu = customers.get(l.customerId);
    if (p.regionId && regionOfBranch(l.branchId) !== p.regionId) return false;
    if (p.branchId && l.branchId !== p.branchId) return false;
    if (p.product && l.product !== p.product) return false;
    if (p.subProduct && !matchesSubProduct(l, p.subProduct)) return false;
    if (!matchesBorrowerFilter(p.borrowerType ?? '', cu?.borrowerType)) return false;
    if (p.loanSize && loanSizeBand(l.sanctionAmount) !== p.loanSize) return false;
    if (p.rmId && l.rmId !== p.rmId) return false;
    return true;
  };
  const inScope = (l: Loan | undefined) => inDims(l) && (!p.classification || l!.classification === p.classification) && (!p.dpdBucket || ageingBucket(l!.dpd) === p.dpdBucket);
  const bits: string[] = [];
  if (p.regionId) bits.push(`Region: ${regions.get(p.regionId)?.name ?? p.regionId}`);
  if (p.branchId) bits.push(`Branch: ${branchMap.get(p.branchId)?.name ?? p.branchId}`);
  if (p.product) bits.push(`Product: ${p.product}`);
  if (p.subProduct) bits.push(`Sub-product: ${p.subProduct}`);
  if (p.borrowerType) bits.push(`Segment: ${formatBorrowerFilterLabel(p.borrowerType)}`);
  if (p.loanSize) bits.push(`Loan size: ${p.loanSize}`);
  if (p.classification) bits.push(`Class: ${p.classification}`);
  if (p.dpdBucket) bits.push(`DPD: ${p.dpdBucket}`);
  if (p.rmId) bits.push(`RM: ${rmMap.get(p.rmId)?.name ?? p.rmId}`);
  return {
    p,
    today,
    from,
    to,
    explicit,
    months: monthsBetween(from, to),
    loans,
    loanMap: new Map(loans.map((l) => [l.id, l])),
    customers,
    branchMap,
    regionName: (id) => (id ? regions.get(id)?.name ?? id : '—'),
    branchName: (id) => (id ? branchMap.get(id)?.name ?? id : '—'),
    branchRegion: (id) => (id ? regions.get(regionOfBranch(id) ?? '')?.name ?? '—' : '—'),
    rmMap,
    lawyerName: new Map(getAll('panel_lawyers').map((l) => [l.id, l.name])),
    inScope,
    inDims,
    inWindow: (d) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= to,
    loanFilterActive: !!(p.product || p.subProduct || p.borrowerType || p.loanSize || p.classification || p.dpdBucket),
    seg: (l) => customers.get(l.customerId)?.borrowerType ?? '—',
    subtitle: bits.length ? bits.join(' · ') : 'All loans',
  };
}

const periodText = (c: Ctx) => `Period: ${formatDate(c.from)} – ${formatDate(c.to)}${c.explicit ? '' : ' (default: last 12 months)'}`;
const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);

/** Group items by key; returns entries in key order of first appearance. */
function group<T>(items: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  items.forEach((i) => {
    const k = key(i);
    const a = m.get(k);
    if (a) a.push(i);
    else m.set(k, [i]);
  });
  return m;
}

/** Targets of the RMs in scope for the window (months × monthly target). */
function rmTargets(c: Ctx) {
  const rms = getAll('rms').filter((r) => r.status === 'Active' && (!c.p.regionId || r.regionId === c.p.regionId) && (!c.p.branchId || r.branchId === c.p.branchId) && (!c.p.rmId || r.id === c.p.rmId));
  const n = c.months.length;
  return { rms, perMonth: sum(rms, (r) => r.monthlyTarget), months: n, total: sum(rms, (r) => r.monthlyTarget) * n, targetOf: (pred: (r: (typeof rms)[number]) => boolean) => sum(rms.filter(pred), (r) => r.monthlyTarget) * n };
}

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */
export function runReport(p: ReportParams): ReportResult {
  const today = todayISO();
  const c = makeCtx(p, today);
  switch (p.reportType) {
    case 'Dynamic Recovery Report': return dynamicRecovery(c);
    case 'Dynamic Write-Off Recovery Report': return dynamicWriteOffRecovery(c);
    case 'Recovery Report': return recoveryReport(c);
    case 'Top RM Performance': return topRm(c);
    case 'Dynamic Call Report': return dynamicCalls(c);
    case 'Dynamic Visit Report': return dynamicVisits(c);
    case 'Dynamic BOT Call Report': return dynamicBot(c);
    case 'Dynamic Case Report': return dynamicCases(c);
    case 'Classified Loan List': return classifiedList(c);
    case 'Existing CL List': return existingCl(c);
    case 'Global CL List': return globalCl(c);
    case 'CL Reporting': return clReporting(c);
    case 'Probable Write-Off Loan': return probableWriteOff(c);
    case "Director's Loan List": return directorList(c);
    case 'Rescheduled Account List': return rescheduledList(c);
    case 'Recovery Performance': return recoveryPerformance(c);
    case 'Loan Portfolio': return loanPortfolio(c);
    case 'Classification Summary': return classificationSummary(c);
    case 'Recovery Collection': return recoveryCollection(c);
    case 'Branch Performance': return branchPerformance(c);
    case 'PTP Performance': return ptpPerformance(c);
    case 'Legal Case Status': return legalStatus(c);
    case 'Collateral Coverage': return collateralCoverage(c);
    default: return { title: 'Report', columns: [], rows: [] };
  }
}

/* ------------------------------------------------------------------ */
/* Recovery & collection                                               */
/* ------------------------------------------------------------------ */
function recoveryRows(c: Ctx): Recovery[] {
  return getAll('recoveries').filter((r) => c.inWindow(r.date) && c.inScope(c.loanMap.get(r.loanId)));
}

function dynamicRecovery(c: Ctx): ReportResult {
  const by = c.p.groupBy || DETAIL;
  const recs = recoveryRows(c);
  const notes = ['Collections are the receipts recorded in the Recovery module (including PTP, settlement, auction and post-write-off receipts).'];
  const base = { title: 'Dynamic Recovery Report', subtitle: `${periodText(c)} · ${c.subtitle} · Grouped by: ${by}`, notes };
  const l = (r: Recovery) => c.loanMap.get(r.loanId)!;
  if (by === DETAIL) {
    return {
      ...base,
      summary: [{ label: 'Receipts', value: String(recs.length) }, { label: 'Collected', value: formatBDT(sum(recs, (r) => r.amount)) }],
      columns: [col('date', 'Date'), col('reference', 'Reference'), col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('rm', 'Recovery Manager'), col('mode', 'Mode'), col('source', 'Source'), col('amount', 'Amount (BDT)', true)],
      rows: recs
        .map((r) => ({ id: r.id, date: r.date, reference: r.reference, account: l(r)?.accountNo ?? '', borrower: c.customers.get(l(r)?.customerId ?? '')?.name ?? '', branch: c.branchName(l(r)?.branchId), rm: c.rmMap.get(r.rmId)?.name ?? '', mode: r.mode, source: r.source ?? 'Collection', amount: r.amount }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    };
  }
  const keyOf: Record<string, (r: Recovery) => string> = {
    Region: (r) => c.branchRegion(l(r)?.branchId),
    Branch: (r) => c.branchName(l(r)?.branchId),
    'Recovery Manager': (r) => c.rmMap.get(r.rmId)?.name ?? r.rmId,
    Product: (r) => l(r)?.product ?? '—',
    'Borrower segment': (r) => (l(r) ? c.seg(l(r)) : '—'),
    'Loan size': (r) => (l(r) ? loanSizeBand(l(r).sanctionAmount) : '—'),
    Classification: (r) => l(r)?.classification ?? '—',
    Month: (r) => monthLabel(monthKey(r.date)),
    'Payment mode': (r) => r.mode,
    Source: (r) => r.source ?? 'Collection',
  };
  const key = keyOf[by] ?? keyOf.Branch;
  const t = rmTargets(c);
  const withTarget = !c.loanFilterActive && ['Region', 'Branch', 'Recovery Manager', 'Month'].includes(by);
  const targetFor = (k: string): number => {
    if (!withTarget) return 0;
    if (by === 'Month') return t.perMonth;
    if (by === 'Region') return t.targetOf((r) => c.regionName(r.regionId) === k);
    if (by === 'Branch') return t.targetOf((r) => c.branchName(r.branchId) === k);
    return t.targetOf((r) => r.name === k);
  };
  const total = sum(recs, (r) => r.amount);
  const grouped = group(recs, key);
  // groups with a target but no collections must still appear (that is the point of variance)
  if (withTarget && by !== 'Month') {
    const names = by === 'Region' ? t.rms.map((r) => c.regionName(r.regionId)) : by === 'Branch' ? t.rms.map((r) => c.branchName(r.branchId)) : t.rms.map((r) => r.name);
    names.forEach((n) => !grouped.has(n) && grouped.set(n, []));
  }
  if (by === 'Month') c.months.forEach((m) => !grouped.has(monthLabel(m)) && grouped.set(monthLabel(m), []));
  let rows = [...grouped.entries()].map(([k, v]) => {
    const amount = sum(v, (r) => r.amount);
    const tg = targetFor(k);
    return { id: k, group: k, receipts: v.length, accounts: new Set(v.map((r) => r.loanId)).size, amount, share: pct(amount, total), ...(withTarget ? { target: Math.round(tg), variance: Math.round(amount - tg), achievement: pct(amount, tg) } : {}) } as ReportRow;
  });
  rows = by === 'Month' ? rows.sort((a, b) => c.months.map(monthLabel).indexOf(String(a.group)) - c.months.map(monthLabel).indexOf(String(b.group))) : rows.sort((a, b) => Number(b.amount) - Number(a.amount));
  return {
    ...base,
    notes: [...notes, withTarget ? 'Target = Recovery Managers\' monthly targets in scope × months in the period. Variance = collected − target.' : 'Targets are not shown for this grouping or while product / segment / size / class / DPD filters are active.'],
    summary: [{ label: 'Receipts', value: String(recs.length) }, { label: 'Collected', value: formatBDT(total) }, ...(withTarget ? [{ label: 'Target', value: formatBDT(Math.round(t.total)) }, { label: 'Variance', value: formatBDT(Math.round(total - t.total)) }] : [])],
    columns: [col('group', by), col('receipts', 'Receipts', true), col('accounts', 'Accounts', true), col('amount', 'Collected (BDT)', true), col('share', 'Share (%)', true), ...(withTarget ? [col('target', 'Target (BDT)', true), col('variance', 'Variance (BDT)', true), col('achievement', 'Achievement (%)', true)] : [])],
    rows,
  };
}

function dynamicWriteOffRecovery(c: Ctx): ReportResult {
  const by = c.p.groupBy || DETAIL;
  const wos = getAll('write_offs').filter((w) => w.status === 'Written Off');
  const recs = getAll('recoveries');
  const items = wos
    .map((w) => {
      const loan = c.loanMap.get(w.loanId);
      const since = w.approvalDate ?? w.proposedDate;
      const after = recs.filter((r) => r.loanId === w.loanId && (r.source === 'Post Write-off' || r.date > since));
      const inWin = after.filter((r) => c.inWindow(r.date));
      return { w, loan, since, recovered: sum(after, (r) => r.amount), inPeriod: sum(inWin, (r) => r.amount), count: inWin.length, recs: inWin };
    })
    .filter((x) => c.inDims(x.loan));
  const base = { title: 'Dynamic Write-Off Recovery Report', subtitle: `${periodText(c)} · ${c.subtitle} · Grouped by: ${by}`, notes: ['Written-off amount is the amount approved for write-off. Recovered = receipts posted on the account after the write-off date (source "Post Write-off" or dated after approval).'] };
  const summary = [{ label: 'Written-off accounts', value: String(items.length) }, { label: 'Written off', value: formatBDT(sum(items, (x) => x.w.proposedAmount)) }, { label: 'Recovered in period', value: formatBDT(sum(items, (x) => x.inPeriod)) }];
  if (by === DETAIL) {
    return {
      ...base,
      summary,
      columns: [col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('product', 'Product'), col('wodate', 'Write-off date'), col('written', 'Written off (BDT)', true), col('recovered', 'Recovered since (BDT)', true), col('inPeriod', 'Recovered in period (BDT)', true), col('rate', 'Recovery rate (%)', true), col('remaining', 'Still to recover (BDT)', true)],
      rows: items.map((x) => ({ id: x.w.id, account: x.loan?.accountNo ?? '', borrower: c.customers.get(x.loan?.customerId ?? '')?.name ?? '', branch: c.branchName(x.loan?.branchId), product: x.loan?.product ?? '', wodate: x.since, written: x.w.proposedAmount, recovered: x.recovered, inPeriod: x.inPeriod, rate: pct(x.recovered, x.w.proposedAmount), remaining: Math.max(0, x.w.proposedAmount - x.recovered) })).sort((a, b) => Number(b.written) - Number(a.written)),
    };
  }
  const keyOf: Record<string, (x: (typeof items)[number]) => string> = {
    Region: (x) => c.branchRegion(x.loan?.branchId),
    Branch: (x) => c.branchName(x.loan?.branchId),
    Product: (x) => x.loan?.product ?? '—',
    'Borrower segment': (x) => (x.loan ? c.seg(x.loan) : '—'),
    Month: (x) => monthLabel(monthKey(x.since)),
  };
  const key = keyOf[by] ?? keyOf.Branch;
  return {
    ...base,
    summary,
    columns: [col('group', by === 'Month' ? 'Write-off month' : by), col('accounts', 'Accounts', true), col('written', 'Written off (BDT)', true), col('recovered', 'Recovered since (BDT)', true), col('inPeriod', 'Recovered in period (BDT)', true), col('rate', 'Recovery rate (%)', true)],
    rows: [...group(items, key).entries()].map(([k, v]) => ({ id: k, group: k, accounts: v.length, written: sum(v, (x) => x.w.proposedAmount), recovered: sum(v, (x) => x.recovered), inPeriod: sum(v, (x) => x.inPeriod), rate: pct(sum(v, (x) => x.recovered), sum(v, (x) => x.w.proposedAmount)) })).sort((a, b) => Number(b.written) - Number(a.written)),
  };
}

/** Collected ÷ (collected + still overdue): the share of overdue money that has been brought in. */
function effectiveness(collected: number, overdue: number) {
  return pct(collected, collected + overdue);
}

function recoveryReport(c: Ctx): ReportResult {
  const recs = recoveryRows(c);
  const t = rmTargets(c);
  const withTarget = !c.loanFilterActive;
  let cum = 0;
  const rows: ReportRow[] = c.months.map((m) => {
    const mine = recs.filter((r) => monthKey(r.date) === m);
    const amount = sum(mine, (r) => r.amount);
    cum += amount;
    return { id: m, month: monthLabel(m), receipts: mine.length, collected: amount, ...(withTarget ? { target: Math.round(t.perMonth), variance: Math.round(amount - t.perMonth), achievement: pct(amount, t.perMonth) } : {}), cumulative: cum };
  });
  const live = c.loans.filter((l) => isLiveLoan(l) && c.inScope(l));
  const overdue = sum(live, (l) => l.overdue);
  const total = sum(recs, (r) => r.amount);
  return {
    title: 'Recovery Report',
    subtitle: `${periodText(c)} · ${c.subtitle}`,
    notes: ['Recovery effectiveness = collected ÷ (collected + overdue still outstanding). Target = RMs\' monthly targets in scope × months.'],
    summary: [{ label: 'Collected', value: formatBDT(total) }, ...(withTarget ? [{ label: 'Target', value: formatBDT(Math.round(t.total)) }, { label: 'Variance', value: formatBDT(Math.round(total - t.total)) }, { label: 'Achievement', value: `${pct(total, t.total)}%` }] : []), { label: 'Overdue still outstanding', value: formatBDT(overdue) }, { label: 'Recovery effectiveness', value: `${effectiveness(total, overdue)}%` }],
    columns: [col('month', 'Month'), col('receipts', 'Receipts', true), col('collected', 'Collected (BDT)', true), ...(withTarget ? [col('target', 'Target (BDT)', true), col('variance', 'Variance (BDT)', true), col('achievement', 'Achievement (%)', true)] : []), col('cumulative', 'Cumulative (BDT)', true)],
    rows,
  };
}

function topRm(c: Ctx): ReportResult {
  const recs = recoveryRows(c);
  const months = c.months.length;
  const calls = getAll('calls').filter((x) => c.inWindow(x.callDate) && c.inDims(c.loanMap.get(x.loanId)));
  const visits = getAll('visits').filter((x) => x.status === 'Completed' && c.inWindow(x.visitDate) && c.inDims(c.loanMap.get(x.loanId)));
  const ptps = getAll('ptps').filter((x) => c.inWindow(x.promisedDate) && c.inDims(c.loanMap.get(x.loanId)));
  const live = c.loans.filter((l) => isLiveLoan(l) && c.inScope(l));
  const rms = getAll('rms').filter((r) => (!c.p.regionId || r.regionId === c.p.regionId) && (!c.p.branchId || r.branchId === c.p.branchId) && (!c.p.rmId || r.id === c.p.rmId));
  const rows = rms
    .map((r) => {
      const got = sum(recs.filter((x) => x.rmId === r.id), (x) => x.amount);
      const target = r.monthlyTarget * months;
      const k = calculatePTPKeptRatio(ptps.filter((x) => x.rmId === r.id));
      const mine = live.filter((l) => l.rmId === r.id);
      return { id: r.id, rm: r.name, branch: c.branchName(r.branchId), accounts: mine.length, npl: sum(mine.filter((l) => isNpl(l.classification)), (l) => l.outstanding), collected: got, target, variance: got - target, achievement: pct(got, target), calls: calls.filter((x) => x.rmId === r.id).length, visits: visits.filter((x) => x.rmId === r.id).length, ptpRatio: Math.round(k.keptRatioPct * 10) / 10 };
    })
    .sort((a, b) => b.collected - a.collected)
    .map((r, i) => ({ ...r, rank: i + 1 }));
  const top = c.p.topN && c.p.topN > 0 ? rows.slice(0, c.p.topN) : rows;
  return {
    title: c.p.topN ? `Top ${c.p.topN} RM Performance` : 'Top RM Performance',
    subtitle: `${periodText(c)} · ${c.subtitle}`,
    notes: ['Ranked by collections in the period. Target = monthly target × months in the period. PTP kept % = kept + partially kept ÷ closed promises.'],
    columns: [col('rank', 'Rank', true), col('rm', 'Recovery Manager'), col('branch', 'Branch'), col('accounts', 'Accounts', true), col('npl', 'NPL handled (BDT)', true), col('collected', 'Collected (BDT)', true), col('target', 'Target (BDT)', true), col('variance', 'Variance (BDT)', true), col('achievement', 'Achievement (%)', true), col('calls', 'Calls', true), col('visits', 'Visits', true), col('ptpRatio', 'PTP kept (%)', true)],
    rows: top,
  };
}

/* ------------------------------------------------------------------ */
/* Field & call activity                                               */
/* ------------------------------------------------------------------ */
function dynamicCalls(c: Ctx): ReportResult {
  const by = c.p.groupBy || DETAIL;
  const calls = getAll('calls').filter((x) => c.inWindow(x.callDate) && c.inScope(c.loanMap.get(x.loanId)));
  const base = { title: 'Dynamic Call Report', subtitle: `${periodText(c)} · ${c.subtitle} · Grouped by: ${by}`, notes: ['Commitment = a call that produced a commitment to pay. Duration is call time in minutes.'] };
  const l = (x: (typeof calls)[number]) => c.loanMap.get(x.loanId);
  if (by === DETAIL) {
    return {
      ...base,
      summary: [{ label: 'Calls', value: String(calls.length) }, { label: 'Commitments', value: String(calls.filter((x) => x.outcome === 'Commitment').length) }],
      columns: [col('date', 'Date & time'), col('account', 'Loan account'), col('borrower', 'Borrower'), col('rm', 'Recovery Manager'), col('direction', 'Direction'), col('outcome', 'Outcome'), col('sentiment', 'Sentiment'), col('minutes', 'Minutes', true), col('next', 'Next action'), col('notes', 'Notes')],
      rows: calls.map((x) => ({ id: x.id, date: x.callDate.replace('T', ' ').slice(0, 16), account: l(x)?.accountNo ?? '', borrower: c.customers.get(l(x)?.customerId ?? '')?.name ?? '', rm: c.rmMap.get(x.rmId)?.name ?? '', direction: x.direction, outcome: x.outcome, sentiment: x.sentiment ?? '—', minutes: Math.round(x.durationSec / 6) / 10, next: x.nextActionDate ?? '—', notes: x.notes })).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }
  const keyOf: Record<string, (x: (typeof calls)[number]) => string> = {
    'Recovery Manager': (x) => c.rmMap.get(x.rmId)?.name ?? x.rmId,
    Branch: (x) => c.branchName(l(x)?.branchId),
    Region: (x) => c.branchRegion(l(x)?.branchId),
    Outcome: (x) => x.outcome,
    Direction: (x) => x.direction,
    Sentiment: (x) => x.sentiment ?? 'Not recorded',
    Month: (x) => monthLabel(monthKey(x.callDate)),
  };
  const grouped = group(calls, keyOf[by] ?? keyOf.Outcome);
  if (by === 'Month') c.months.forEach((m) => !grouped.has(monthLabel(m)) && grouped.set(monthLabel(m), []));
  const rows = [...grouped.entries()].map(([k, v]) => ({ id: k, group: k, calls: v.length, accounts: new Set(v.map((x) => x.loanId)).size, commitments: v.filter((x) => x.outcome === 'Commitment').length, commitRate: pct(v.filter((x) => x.outcome === 'Commitment').length, v.length), noResponse: v.filter((x) => x.outcome === 'No Response' || x.outcome === 'Wrong Number').length, minutes: Math.round(sum(v, (x) => x.durationSec) / 60), avg: v.length ? Math.round((sum(v, (x) => x.durationSec) / v.length / 60) * 10) / 10 : 0 })) as ReportRow[];
  return {
    ...base,
    summary: [{ label: 'Calls', value: String(calls.length) }, { label: 'Commitment rate', value: `${pct(calls.filter((x) => x.outcome === 'Commitment').length, calls.length)}%` }],
    columns: [col('group', by), col('calls', 'Calls', true), col('accounts', 'Accounts', true), col('commitments', 'Commitments', true), col('commitRate', 'Commitment rate (%)', true), col('noResponse', 'No response / wrong no.', true), col('minutes', 'Total minutes', true), col('avg', 'Avg minutes', true)],
    rows: by === 'Month' ? rows.sort((a, b) => c.months.map(monthLabel).indexOf(String(a.group)) - c.months.map(monthLabel).indexOf(String(b.group))) : rows.sort((a, b) => Number(b.calls) - Number(a.calls)),
  };
}

function dynamicVisits(c: Ctx): ReportResult {
  const by = c.p.groupBy || DETAIL;
  const visits = getAll('visits').filter((x) => c.inWindow(x.visitDate) && c.inScope(c.loanMap.get(x.loanId)));
  const l = (x: (typeof visits)[number]) => c.loanMap.get(x.loanId);
  const base = { title: 'Dynamic Visit Report', subtitle: `${periodText(c)} · ${c.subtitle} · Grouped by: ${by}`, notes: ['GPS verified = the simulated check-in fell inside the configured geofence radius. Borrower met % is shown for completed visits.'] };
  if (by === DETAIL) {
    return {
      ...base,
      summary: [{ label: 'Visits', value: String(visits.length) }, { label: 'Completed', value: String(visits.filter((x) => x.status === 'Completed').length) }],
      columns: [col('date', 'Date'), col('account', 'Loan account'), col('borrower', 'Borrower'), col('rm', 'Recovery Manager'), col('purpose', 'Purpose'), col('status', 'Status'), col('gps', 'GPS'), col('met', 'Borrower met'), col('distance', 'Distance (m)', true), col('outcome', 'Outcome')],
      rows: visits.map((x) => ({ id: x.id, date: x.visitDate, account: l(x)?.accountNo ?? '', borrower: c.customers.get(l(x)?.customerId ?? '')?.name ?? '', rm: c.rmMap.get(x.rmId)?.name ?? '', purpose: x.purpose, status: x.status, gps: x.status === 'Completed' ? (x.gpsVerified ? 'Verified' : 'Not verified') : '—', met: x.status === 'Completed' ? (x.borrowerMet === false ? 'No' : 'Yes') : '—', distance: x.distanceM ?? 0, outcome: x.outcome || '—' })).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }
  const gps = (x: (typeof visits)[number]) => (x.status !== 'Completed' ? 'Not checked in' : x.gpsVerified ? 'Verified' : 'Not verified');
  const keyOf: Record<string, (x: (typeof visits)[number]) => string> = {
    'Recovery Manager': (x) => c.rmMap.get(x.rmId)?.name ?? x.rmId,
    Branch: (x) => c.branchName(l(x)?.branchId),
    Region: (x) => c.branchRegion(l(x)?.branchId),
    Status: (x) => x.status,
    Purpose: (x) => x.purpose,
    Month: (x) => monthLabel(monthKey(x.visitDate)),
    'GPS result': gps,
  };
  const grouped = group(visits, keyOf[by] ?? keyOf.Status);
  if (by === 'Month') c.months.forEach((m) => !grouped.has(monthLabel(m)) && grouped.set(monthLabel(m), []));
  const rows = [...grouped.entries()].map(([k, v]) => {
    const done = v.filter((x) => x.status === 'Completed');
    return { id: k, group: k, visits: v.length, completed: done.length, missed: v.filter((x) => x.status === 'Missed').length, planned: v.filter((x) => x.status === 'Planned').length, gpsPct: pct(done.filter((x) => x.gpsVerified).length, done.length), metPct: pct(done.filter((x) => x.borrowerMet !== false).length, done.length), flagged: v.filter((x) => x.flagged).length } as ReportRow;
  });
  return {
    ...base,
    summary: [{ label: 'Visits', value: String(visits.length) }, { label: 'GPS verified', value: `${pct(visits.filter((x) => x.status === 'Completed' && x.gpsVerified).length, visits.filter((x) => x.status === 'Completed').length)}%` }],
    columns: [col('group', by), col('visits', 'Visits', true), col('completed', 'Completed', true), col('missed', 'Missed', true), col('planned', 'Planned', true), col('gpsPct', 'GPS verified (%)', true), col('metPct', 'Borrower met (%)', true), col('flagged', 'Flagged check-ins', true)],
    rows: by === 'Month' ? rows.sort((a, b) => c.months.map(monthLabel).indexOf(String(a.group)) - c.months.map(monthLabel).indexOf(String(b.group))) : rows.sort((a, b) => Number(b.visits) - Number(a.visits)),
  };
}

function dynamicBot(c: Ctx): ReportResult {
  const by = c.p.groupBy || DETAIL;
  const items = getAll('reminders').filter((x) => x.channel === 'BOT Call' && c.inWindow(x.sentAt) && c.inScope(c.loanMap.get(x.loanId)));
  const l = (x: (typeof items)[number]) => c.loanMap.get(x.loanId);
  const base = { title: 'Dynamic BOT Call Report', subtitle: `${periodText(c)} · ${c.subtitle} · Grouped by: ${by}`, notes: ['BOT calls are simulated automated reminder calls; no real calls are placed. Delivery rate = delivered ÷ (delivered + sent + failed).'] };
  const done = (v: typeof items) => v.filter((x) => x.status === 'Delivered').length;
  if (by === DETAIL) {
    return {
      ...base,
      summary: [{ label: 'BOT calls', value: String(items.length) }, { label: 'Delivered', value: String(done(items)) }, { label: 'Failed', value: String(items.filter((x) => x.status === 'Failed').length) }],
      columns: [col('date', 'Date & time'), col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('status', 'Status'), col('source', 'Source'), col('reason', 'Failure reason'), col('message', 'Message')],
      rows: items.map((x) => ({ id: x.id, date: x.sentAt.replace('T', ' ').slice(0, 16), account: l(x)?.accountNo ?? '', borrower: c.customers.get(x.customerId)?.name ?? '', branch: c.branchName(l(x)?.branchId), status: x.status, source: x.source, reason: x.failureReason ?? '—', message: x.message.slice(0, 110) })).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }
  const keyOf: Record<string, (x: (typeof items)[number]) => string> = {
    Status: (x) => x.status,
    Source: (x) => x.source,
    Branch: (x) => c.branchName(l(x)?.branchId),
    Region: (x) => c.branchRegion(l(x)?.branchId),
    Month: (x) => monthLabel(monthKey(x.sentAt)),
  };
  const grouped = group(items, keyOf[by] ?? keyOf.Status);
  if (by === 'Month') c.months.forEach((m) => !grouped.has(monthLabel(m)) && grouped.set(monthLabel(m), []));
  const rows = [...grouped.entries()].map(([k, v]) => ({ id: k, group: k, total: v.length, delivered: done(v), sent: v.filter((x) => x.status === 'Sent').length, failed: v.filter((x) => x.status === 'Failed').length, rate: pct(done(v), v.length), accounts: new Set(v.map((x) => x.loanId)).size })) as ReportRow[];
  return {
    ...base,
    summary: [{ label: 'BOT calls', value: String(items.length) }, { label: 'Delivery rate', value: `${pct(done(items), items.length)}%` }],
    columns: [col('group', by), col('total', 'BOT calls', true), col('delivered', 'Delivered', true), col('sent', 'Sent (unconfirmed)', true), col('failed', 'Failed', true), col('rate', 'Delivery rate (%)', true), col('accounts', 'Accounts', true)],
    rows: by === 'Month' ? rows.sort((a, b) => c.months.map(monthLabel).indexOf(String(a.group)) - c.months.map(monthLabel).indexOf(String(b.group))) : rows.sort((a, b) => Number(b.total) - Number(a.total)),
  };
}

/* ------------------------------------------------------------------ */
/* Legal                                                               */
/* ------------------------------------------------------------------ */
function dynamicCases(c: Ctx): ReportResult {
  const by = c.p.groupBy || DETAIL;
  const cases = getAll('legal_cases').filter((x) => c.inWindow(x.filingDate) && c.inScope(c.loanMap.get(x.loanId)));
  const costs = getAll('legal_costs');
  const recs = getAll('recoveries');
  const l = (x: (typeof cases)[number]) => c.loanMap.get(x.loanId);
  const info = (x: (typeof cases)[number]) => ({ cost: sum(costs.filter((k) => k.caseId === x.id && k.status === 'Paid'), (k) => k.amount), rec: sum(recs.filter((r) => r.loanId === x.loanId && r.date >= x.filingDate), (r) => r.amount), age: Math.max(0, daysBetween(x.filingDate, x.closedOn ?? c.today)) });
  const base = { title: 'Dynamic Case Report', subtitle: `Cases filed ${formatDate(c.from)} – ${formatDate(c.to)}${c.explicit ? '' : ' (default: last 12 months)'} · ${c.subtitle} · Grouped by: ${by}`, notes: ['Legal cost = paid costs recorded in Legal Costing. Recovered = receipts on the loan after the filing date.'] };
  if (by === DETAIL) {
    return {
      ...base,
      summary: [{ label: 'Cases', value: String(cases.length) }, { label: 'Claim', value: formatBDT(sum(cases, (x) => x.claimAmount)) }],
      columns: [col('caseNo', 'Case no.'), col('account', 'Loan account'), col('borrower', 'Borrower'), col('court', 'Court'), col('district', 'District'), col('type', 'Case type'), col('lawyer', 'Panel lawyer'), col('filed', 'Filed'), col('hearing', 'Next hearing'), col('stage', 'Stage'), col('status', 'Status'), col('claim', 'Claim (BDT)', true), col('cost', 'Legal cost paid (BDT)', true), col('recovered', 'Recovered since filing (BDT)', true), col('age', 'Age (days)', true), col('remarks', 'Remarks')],
      rows: cases.map((x) => { const i = info(x); return { id: x.id, caseNo: x.caseNo, account: l(x)?.accountNo ?? '', borrower: c.customers.get(l(x)?.customerId ?? '')?.name ?? '', court: x.court, district: x.district ?? '—', type: x.caseType, lawyer: x.lawyer, filed: x.filingDate, hearing: x.nextHearingDate ?? '—', stage: x.stage, status: x.status, claim: x.claimAmount, cost: i.cost, recovered: i.rec, age: i.age, remarks: x.remarks }; }),
    };
  }
  const keyOf: Record<string, (x: (typeof cases)[number]) => string> = {
    Court: (x) => x.court.split(',')[0],
    District: (x) => x.district ?? '—',
    'Case type': (x) => x.caseType,
    Stage: (x) => x.stage,
    Status: (x) => x.status,
    'Panel lawyer': (x) => c.lawyerName.get(x.lawyerId ?? '') ?? x.lawyer,
    Branch: (x) => c.branchName(l(x)?.branchId),
    Region: (x) => c.branchRegion(l(x)?.branchId),
    Product: (x) => l(x)?.product ?? '—',
  };
  const rows = [...group(cases, keyOf[by] ?? keyOf.Stage).entries()].map(([k, v]) => ({ id: k, group: k, cases: v.length, open: v.filter((x) => x.status === 'Open').length, closed: v.filter((x) => x.status === 'Closed').length, claim: sum(v, (x) => x.claimAmount), cost: sum(v, (x) => info(x).cost), recovered: sum(v, (x) => info(x).rec), avgAge: v.length ? Math.round(sum(v, (x) => info(x).age) / v.length) : 0 })) as ReportRow[];
  return {
    ...base,
    summary: [{ label: 'Cases', value: String(cases.length) }, { label: 'Claim', value: formatBDT(sum(cases, (x) => x.claimAmount)) }, { label: 'Recovered since filing', value: formatBDT(sum(cases, (x) => info(x).rec)) }],
    columns: [col('group', by), col('cases', 'Cases', true), col('open', 'Open', true), col('closed', 'Closed', true), col('claim', 'Claim (BDT)', true), col('cost', 'Legal cost paid (BDT)', true), col('recovered', 'Recovered since filing (BDT)', true), col('avgAge', 'Avg age (days)', true)],
    rows: rows.sort((a, b) => Number(b.claim) - Number(a.claim)),
  };
}

/* ------------------------------------------------------------------ */
/* Classified loans                                                    */
/* ------------------------------------------------------------------ */
function asOfDate(c: Ctx) {
  return c.p.to && c.p.to < c.today ? c.p.to : c.today;
}
function dimsOnly(c: Ctx): PortfolioFilters {
  return { from: '', to: '', regionId: c.p.regionId ?? '', branchId: c.p.branchId ?? '', product: c.p.product ?? '', subProduct: c.p.subProduct ?? '', borrowerType: c.p.borrowerType ?? '', loanSize: c.p.loanSize ?? '', classification: '', rmId: c.p.rmId ?? '', dpdBucket: '' };
}

function securityOf(loanId: string) {
  return sum(getAll('collaterals').filter((x) => x.loanId === loanId && x.status !== 'Released'), (x) => x.forcedSaleValue);
}

function classifiedList(c: Ctx): ReportResult {
  const asOf = asOfDate(c);
  const data = monitoringSnapshot();
  const filt = { ...dimsOnly(c), classification: c.p.classification ?? '', dpdBucket: c.p.dpdBucket ?? '' };
  const rows = stockAsOf(data, filt, c.today, asOf).filter((r) => isNpl(r.classification));
  const caseLoans = new Set(getAll('legal_cases').filter((x) => x.status !== 'Closed').map((x) => x.loanId));
  const out: ReportRow[] = rows
    .map((r) => {
      const rate = getProvisionRate(r.classification);
      return { id: r.loan.id, account: r.loan.accountNo, borrower: r.customerName, branch: c.branchName(r.loan.branchId), product: r.loan.product, segment: r.borrowerType, classification: r.classification, dpd: r.dpd, outstanding: r.outstanding, overdue: r.overdue, suspense: r.loan.interestSuspense, security: securityOf(r.loan.id), rate, provision: Math.round((r.outstanding * rate) / 100), legal: caseLoans.has(r.loan.id) ? 'Case open' : 'No case', rm: c.rmMap.get(r.loan.rmId)?.name ?? '' };
    })
    .sort((a, b) => Number(b.outstanding) - Number(a.outstanding));
  return {
    title: 'Classified Loan List',
    subtitle: `As of ${formatDate(asOf)}${asOf < c.today ? ' (from DPD history snapshots)' : ' (live)'} · ${c.subtitle}`,
    notes: ['Classified = Sub-Standard, Doubtful or Bad/Loss. Provision = outstanding × the rate in Global Parameters (no security deduction in this prototype).'],
    summary: [{ label: 'Classified accounts', value: String(out.length) }, { label: 'Outstanding', value: formatBDT(sum(out, (r) => Number(r.outstanding))) }, { label: 'Provision required', value: formatBDT(sum(out, (r) => Number(r.provision))) }],
    columns: [col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('product', 'Product'), col('segment', 'Segment'), col('classification', 'Classification'), col('dpd', 'DPD', true), col('outstanding', 'Outstanding (BDT)', true), col('overdue', 'Overdue (BDT)', true), col('suspense', 'Interest suspense (BDT)', true), col('security', 'Security FSV (BDT)', true), col('rate', 'Provision rate (%)', true), col('provision', 'Provision required (BDT)', true), col('legal', 'Legal'), col('rm', 'Recovery Manager')],
    rows: out,
  };
}

function existingCl(c: Ctx): ReportResult {
  const openAsOf = addDays(c.explicit ? c.from : `${c.today.slice(0, 8)}01`, -1);
  const data = monitoringSnapshot();
  const open = stockAsOf(data, { ...dimsOnly(c), classification: '', dpdBucket: '' }, c.today, openAsOf).filter((r) => isNpl(r.classification));
  const rank: Record<LoanClassification, number> = { Standard: 0, SMA: 1, 'Sub-Standard': 2, Doubtful: 3, 'Bad/Loss': 4 };
  const rows: ReportRow[] = open
    .map((r) => {
      const l = r.loan;
      const gone = l.status === 'Settled' || l.status === 'Closed' || l.status === 'Written Off';
      const movement = gone ? (l.status === 'Written Off' ? 'Written off' : 'Settled / closed') : rank[l.classification] > rank[r.classification] ? 'Downgraded' : rank[l.classification] < rank[r.classification] ? (rank[l.classification] < 2 ? 'Regularised' : 'Upgraded') : 'No change';
      return { id: l.id, account: l.accountNo, borrower: r.customerName, branch: c.branchName(l.branchId), openClass: r.classification, openDpd: r.dpd, openOut: r.outstanding, nowClass: gone ? l.status : l.classification, nowDpd: gone ? 0 : l.dpd, nowOut: gone ? 0 : l.outstanding, change: (gone ? 0 : l.outstanding) - r.outstanding, movement, status: l.status };
    })
    .filter((r) => !c.p.classification || r.openClass === c.p.classification)
    .sort((a, b) => Number(b.openOut) - Number(a.openOut));
  const still = rows.filter((r) => r.movement === 'No change' || r.movement === 'Downgraded').length;
  return {
    title: 'Existing CL List',
    subtitle: `Classified at ${formatDate(openAsOf)} (opening) and their position on ${formatDate(c.today)} · ${c.subtitle}`,
    notes: ['The opening date is the day before the From date (default: day before the start of this month), read from DPD history snapshots. Movement compares the classification then and now.'],
    summary: [{ label: 'CLs at opening', value: String(rows.length) }, { label: 'Opening outstanding', value: formatBDT(sum(rows, (r) => Number(r.openOut))) }, { label: 'Still classified', value: String(still) }, { label: 'Outstanding now', value: formatBDT(sum(rows, (r) => Number(r.nowOut))) }],
    columns: [col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('openClass', 'Class at opening'), col('openDpd', 'DPD at opening', true), col('openOut', 'Outstanding at opening (BDT)', true), col('nowClass', 'Class now'), col('nowDpd', 'DPD now', true), col('nowOut', 'Outstanding now (BDT)', true), col('change', 'Change (BDT)', true), col('movement', 'Movement')],
    rows,
  };
}

function globalCl(c: Ctx): ReportResult {
  const live = c.loans.filter((l) => isLiveLoan(l) && c.inDims(l));
  const byCust = group(live, (l) => l.customerId);
  const rows: ReportRow[] = [];
  byCust.forEach((ls, cid) => {
    const cl = ls.filter((l) => isNpl(l.classification));
    if (!cl.length) return;
    if (c.p.classification && !cl.some((l) => l.classification === c.p.classification)) return;
    const cu = c.customers.get(cid);
    const worst = cl.reduce((w, l) => (CLASSIFICATIONS.indexOf(l.classification) > CLASSIFICATIONS.indexOf(w) ? l.classification : w), cl[0].classification);
    rows.push({ id: cid, borrower: cu?.name ?? cid, cif: cu?.cif ?? '', segment: cu?.borrowerType ?? '', group: cu?.groupName ?? '—', branches: new Set(ls.map((l) => l.branchId)).size, facilities: ls.length, clAccounts: cl.length, totalOut: sum(ls, (l) => l.outstanding), clOut: sum(cl, (l) => l.outstanding), worst, maxDpd: Math.max(...cl.map((l) => l.dpd)), provision: Math.round(sum(ls, (l) => (l.outstanding * getProvisionRate(l.classification)) / 100)), director: cu?.isDirectorRelated ? 'Yes' : 'No' });
  });
  rows.sort((a, b) => Number(b.totalOut) - Number(a.totalOut));
  return {
    title: 'Global CL List',
    subtitle: `Bank-wide consolidation by borrower · ${c.subtitle}`,
    notes: ['Each borrower with at least one classified facility is listed once, with ALL its live facilities across branches. Group = borrower group from the Borrower Profile.'],
    summary: [{ label: 'Borrowers with CL', value: String(rows.length) }, { label: 'Total exposure', value: formatBDT(sum(rows, (r) => Number(r.totalOut))) }, { label: 'Classified exposure', value: formatBDT(sum(rows, (r) => Number(r.clOut))) }],
    columns: [col('borrower', 'Borrower'), col('cif', 'CIF'), col('segment', 'Segment'), col('group', 'Borrower group'), col('branches', 'Branches', true), col('facilities', 'Live facilities', true), col('clAccounts', 'Classified facilities', true), col('totalOut', 'Total outstanding (BDT)', true), col('clOut', 'Classified outstanding (BDT)', true), col('worst', 'Worst class'), col('maxDpd', 'Max DPD', true), col('provision', 'Provision required (BDT)', true), col('director', 'Director-related')],
    rows,
  };
}

function clReporting(c: Ctx): ReportResult {
  const openAsOf = addDays(c.explicit ? c.from : `${c.today.slice(0, 8)}01`, -1);
  const closeAsOf = asOfDate(c);
  const data = monitoringSnapshot();
  const f = { ...dimsOnly(c), classification: '', dpdBucket: '' };
  const open = stockAsOf(data, f, c.today, openAsOf);
  const close = stockAsOf(data, f, c.today, closeAsOf);
  const totalClose = sum(close, (r) => r.outstanding);
  const rows: ReportRow[] = CLASSIFICATIONS.map((k) => {
    const o = open.filter((r) => r.classification === k);
    const e = close.filter((r) => r.classification === k);
    const rate = getProvisionRate(k);
    const eo = sum(e, (r) => r.outstanding);
    return { id: k, classification: k, openAcc: o.length, openOut: sum(o, (r) => r.outstanding), closeAcc: e.length, closeOut: eo, change: eo - sum(o, (r) => r.outstanding), overdue: sum(e, (r) => r.overdue), share: pct(eo, totalClose), rate, provision: Math.round((eo * rate) / 100) };
  });
  const totals: ReportRow = { id: 'TOTAL', classification: 'Total', openAcc: sum(rows, (r) => Number(r.openAcc)), openOut: sum(rows, (r) => Number(r.openOut)), closeAcc: sum(rows, (r) => Number(r.closeAcc)), closeOut: sum(rows, (r) => Number(r.closeOut)), change: sum(rows, (r) => Number(r.change)), overdue: sum(rows, (r) => Number(r.overdue)), share: 100, rate: 0, provision: sum(rows, (r) => Number(r.provision)) };
  const nplOut = sum(rows.filter((r) => isNpl(r.classification as LoanClassification)), (r) => Number(r.closeOut));
  return {
    title: 'CL Reporting (bank SAM format)',
    subtitle: `Opening ${formatDate(openAsOf)} → Closing ${formatDate(closeAsOf)} · ${c.subtitle}`,
    notes: ['Bank SAM Division statement format (template SAM-RPT-012) – not the Bangladesh Bank statutory return. Opening/closing figures come from DPD history snapshots; provision = closing outstanding × the Global Parameter rate for the category.'],
    summary: [{ label: 'Classified (SS+DF+BL) outstanding', value: formatBDT(nplOut) }, { label: 'NPL ratio', value: `${pct(nplOut, totalClose)}%` }, { label: 'Total provision required', value: formatBDT(Number(totals.provision)) }],
    columns: [col('classification', 'Classification'), col('openAcc', 'Opening accounts', true), col('openOut', 'Opening outstanding (BDT)', true), col('closeAcc', 'Closing accounts', true), col('closeOut', 'Closing outstanding (BDT)', true), col('change', 'Change (BDT)', true), col('overdue', 'Overdue (BDT)', true), col('share', 'Share of portfolio (%)', true), col('rate', 'Provision rate (%)', true), col('provision', 'Provision required (BDT)', true)],
    rows: [...rows, totals],
  };
}

function probableWriteOff(c: Ctx): ReportResult {
  const minDpd = getParamNumber('WO_MIN_DPD', 360);
  const woByLoan = group(getAll('write_offs'), (w) => w.loanId);
  const caseLoans = group(getAll('legal_cases'), (x) => x.loanId);
  const rows: ReportRow[] = c.loans
    .filter((l) => isLiveLoan(l) && c.inDims(l) && l.classification === 'Bad/Loss' && l.dpd >= minDpd && (!c.p.classification || c.p.classification === 'Bad/Loss'))
    .map((l) => {
      const wo = (woByLoan.get(l.id) ?? []).filter((w) => w.status !== 'Rejected')[0];
      const cases = (caseLoans.get(l.id) ?? []).filter((x) => x.status !== 'Closed');
      const sec = securityOf(l.id);
      const required = Math.round(l.outstanding);
      const net = Math.max(0, l.outstanding - sec);
      return { id: l.id, account: l.accountNo, borrower: c.customers.get(l.customerId)?.name ?? '', branch: c.branchName(l.branchId), dpd: l.dpd, outstanding: l.outstanding, suspense: l.interestSuspense, provision: required, security: sec, net, legal: cases.length ? `Case open (${cases[0].stage})` : 'No case', proposal: wo ? wo.status : 'Not proposed', ready: wo ? (wo.status === 'Written Off' ? 'Already written off' : 'Proposal in process') : cases.length || sec > 0 ? 'Review – recovery avenues open' : 'Ready to propose' };
    })
    .sort((a, b) => Number(b.outstanding) - Number(a.outstanding));
  return {
    title: 'Probable Write-Off Loan',
    subtitle: `Bad/Loss loans with DPD ≥ ${minDpd} (parameter WO_MIN_DPD) · ${c.subtitle}`,
    notes: ['Provision required = 100% for Bad/Loss (parameter-driven). Net exposure = outstanding − security forced-sale value. Readiness is an indicator only; the Write-Off module governs the approval.'],
    summary: [{ label: 'Probable write-offs', value: String(rows.length) }, { label: 'Outstanding', value: formatBDT(sum(rows, (r) => Number(r.outstanding))) }, { label: 'Net exposure after security', value: formatBDT(sum(rows, (r) => Number(r.net))) }],
    columns: [col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('dpd', 'DPD', true), col('outstanding', 'Outstanding (BDT)', true), col('suspense', 'Interest suspense (BDT)', true), col('provision', 'Provision required (BDT)', true), col('security', 'Security FSV (BDT)', true), col('net', 'Net exposure (BDT)', true), col('legal', 'Legal'), col('proposal', 'Write-off proposal'), col('ready', 'Readiness')],
    rows,
  };
}

/* ------------------------------------------------------------------ */
/* Portfolio lists                                                     */
/* ------------------------------------------------------------------ */
function directorList(c: Ctx): ReportResult {
  const rows: ReportRow[] = c.loans
    .filter((l) => c.inScope(l) && c.customers.get(l.customerId)?.isDirectorRelated)
    .map((l) => {
      const cu = c.customers.get(l.customerId)!;
      const sec = securityOf(l.id);
      return { id: l.id, borrower: cu.name, director: cu.directorName ?? '—', relation: cu.directorRelation ?? '—', account: l.accountNo, branch: c.branchName(l.branchId), product: l.product, sanction: l.sanctionAmount, outstanding: l.outstanding, overdue: l.overdue, dpd: l.dpd, classification: l.classification, status: l.status, coverage: l.outstanding ? pct(sec, l.outstanding) : 0 };
    })
    .sort((a, b) => Number(b.outstanding) - Number(a.outstanding));
  return {
    title: "Director's Loan List",
    subtitle: c.subtitle,
    notes: ['Lists every facility (any status) of borrowers flagged as director / related-party in the Borrower Profile. Director names are fictional sample data.'],
    summary: [{ label: 'Facilities', value: String(rows.length) }, { label: 'Outstanding', value: formatBDT(sum(rows, (r) => Number(r.outstanding))) }, { label: 'Overdue', value: formatBDT(sum(rows, (r) => Number(r.overdue))) }],
    columns: [col('borrower', 'Borrower'), col('director', 'Director / related party'), col('relation', 'Relation'), col('account', 'Loan account'), col('branch', 'Branch'), col('product', 'Product'), col('sanction', 'Sanctioned (BDT)', true), col('outstanding', 'Outstanding (BDT)', true), col('overdue', 'Overdue (BDT)', true), col('dpd', 'DPD', true), col('classification', 'Classification'), col('status', 'Status'), col('coverage', 'FSV coverage (%)', true)],
    rows,
  };
}

function rescheduledList(c: Ctx): ReportResult {
  const rs = getAll('restructurings');
  const byLoan = group(rs, (r) => r.loanId);
  const rows: ReportRow[] = c.loans
    .filter((l) => c.inScope(l) && (l.status === 'Rescheduled' || (byLoan.get(l.id) ?? []).some((r) => r.status === 'Implemented' || r.status === 'Approved')))
    .map((l) => {
      const r = (byLoan.get(l.id) ?? []).sort((a, b) => (a.requestDate < b.requestDate ? 1 : -1))[0];
      return { id: l.id, account: l.accountNo, borrower: c.customers.get(l.customerId)?.name ?? '', branch: c.branchName(l.branchId), type: r?.type ?? 'Rescheduled', requested: r?.requestDate ?? '—', rstatus: r?.status ?? '—', tenure: r?.newTenureMonths ?? l.tenureMonths, rate: r?.newInterestRate ?? l.interestRate, emi: r?.newEmi ?? l.emi, down: r?.downPaymentPct ?? 0, outstanding: l.outstanding, dpd: l.dpd, classification: l.classification, status: l.status, reason: r?.reason ?? '—' };
    })
    .sort((a, b) => Number(b.outstanding) - Number(a.outstanding));
  return {
    title: 'Rescheduled Account List',
    subtitle: c.subtitle,
    notes: ['Includes loans with status Rescheduled and loans with an Approved / Implemented restructuring application.'],
    summary: [{ label: 'Accounts', value: String(rows.length) }, { label: 'Outstanding', value: formatBDT(sum(rows, (r) => Number(r.outstanding))) }],
    columns: [col('account', 'Loan account'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('type', 'Type'), col('requested', 'Request date'), col('rstatus', 'Application status'), col('tenure', 'New tenure (months)', true), col('rate', 'New rate (%)', true), col('emi', 'New EMI (BDT)', true), col('down', 'Down payment (%)', true), col('outstanding', 'Outstanding (BDT)', true), col('dpd', 'DPD', true), col('classification', 'Classification'), col('status', 'Loan status'), col('reason', 'Reason')],
    rows,
  };
}

/* ------------------------------------------------------------------ */
/* Recovery performance                                                    */
/* ------------------------------------------------------------------ */
function recoveryPerformance(c: Ctx): ReportResult {
  const regions = getAll('regions');
  const recsAll = getAll('recoveries').filter((r) => c.inWindow(r.date));
  const calls = getAll('calls').filter((x) => c.inWindow(x.callDate));
  const visits = getAll('visits').filter((x) => c.inWindow(x.visitDate));
  const ptps = getAll('ptps').filter((x) => c.inWindow(x.promisedDate));
  const cases = getAll('legal_cases');
  const costs = getAll('legal_costs').filter((x) => x.status === 'Paid' && c.inWindow(x.paidOn ?? x.date));
  const auctions = getAll('auctions');
  const settlements = getAll('settlements');
  const restr = getAll('restructurings');
  const wos = getAll('write_offs').filter((w) => w.status === 'Written Off' && c.inWindow(w.approvalDate ?? w.proposedDate));
  const months = c.months.length;
  type Row = [string, string, string];
  const metrics = (regionId?: string): Row[] => {
    const inReg = (l: Loan | undefined) => !!l && c.inScope(l) && (!regionId || c.branchMap.get(l.branchId)?.regionId === regionId);
    const live = c.loans.filter((l) => isLiveLoan(l) && inReg(l));
    const loanOf = (id: string) => c.loanMap.get(id);
    const recs = recsAll.filter((r) => inReg(loanOf(r.loanId)));
    const rms = getAll('rms').filter((r) => r.status === 'Active' && (!regionId || r.regionId === regionId) && (!c.p.regionId || r.regionId === c.p.regionId) && (!c.p.branchId || r.branchId === c.p.branchId) && (!c.p.rmId || r.id === c.p.rmId));
    const target = c.loanFilterActive ? 0 : sum(rms, (r) => r.monthlyTarget) * months;
    const got = sum(recs, (r) => r.amount);
    const out = sum(live, (l) => l.outstanding);
    const npl = sum(live.filter((l) => isNpl(l.classification)), (l) => l.outstanding);
    const v = visits.filter((x) => inReg(loanOf(x.loanId)));
    const vd = v.filter((x) => x.status === 'Completed');
    const pt = ptps.filter((x) => inReg(loanOf(x.loanId)));
    const k = calculatePTPKeptRatio(pt);
    const cs = cases.filter((x) => inReg(loanOf(x.loanId)));
    const caseIds = new Set(cs.map((x) => x.id));
    return [
      ['Live loan accounts', String(live.length), 'count'],
      ['Portfolio outstanding', formatBDT(out), 'BDT'],
      ['Classified (NPL) outstanding', formatBDT(npl), 'BDT'],
      ['NPL ratio', `${pct(npl, out)}%`, '%'],
      ['SMA accounts', String(live.filter((l) => l.classification === 'SMA').length), 'count'],
      ['Collections in period', formatBDT(got), 'BDT'],
      ['Target for period', c.loanFilterActive ? '—' : formatBDT(target), 'BDT'],
      ['Variance (collected − target)', c.loanFilterActive ? '—' : formatBDT(got - target), 'BDT'],
      ['Target achievement', c.loanFilterActive || !target ? '—' : `${pct(got, target)}%`, '%'],
      ['Recovery effectiveness', `${effectiveness(got, sum(live, (l) => l.overdue))}%`, '%'],
      ['Calls made', String(calls.filter((x) => inReg(loanOf(x.loanId))).length), 'count'],
      ['Field visits completed', String(vd.length), 'count'],
      ['GPS-verified visits', `${pct(vd.filter((x) => x.gpsVerified).length, vd.length)}%`, '%'],
      ['Promises to pay due in period', String(pt.length), 'count'],
      ['PTP kept ratio', `${Math.round(k.keptRatioPct * 10) / 10}%`, '%'],
      ['Open legal cases', String(cs.filter((x) => x.status !== 'Closed').length), 'count'],
      ['Cases filed in period', String(cs.filter((x) => c.inWindow(x.filingDate)).length), 'count'],
      ['Legal cost paid in period', formatBDT(sum(costs.filter((x) => caseIds.has(x.caseId)), (x) => x.amount)), 'BDT'],
      ['Auctions sold', String(auctions.filter((a) => a.status === 'Sold' && inReg(loanOf(a.loanId))).length), 'count'],
      ['Settlements settled', String(settlements.filter((s) => s.status === 'Settled' && inReg(loanOf(s.loanId))).length), 'count'],
      ['Restructurings implemented', String(restr.filter((r) => r.status === 'Implemented' && inReg(loanOf(r.loanId))).length), 'count'],
      ['Write-offs approved in period', formatBDT(sum(wos.filter((w) => inReg(loanOf(w.loanId))), (w) => w.proposedAmount)), 'BDT'],
    ];
  };
  const bank = metrics();
  const perRegion = regions.map((r) => ({ r, m: metrics(r.id) }));
  const rows: ReportRow[] = bank.map((b, i) => {
    const row: ReportRow = { id: `M${i + 1}`, metric: b[0], bank: b[1] };
    perRegion.forEach(({ r, m }) => { row[`r_${r.id}`] = m[i][1]; });
    return row;
  });
  return {
    title: 'Recovery Performance',
    subtitle: `${periodText(c)} · ${c.subtitle}`,
    notes: ['Department scorecard. Recovery effectiveness = collected ÷ (collected + overdue still outstanding). Region columns cover the loans of that region\'s branches.'],
    columns: [col('metric', 'Metric'), col('bank', 'Bank total', true), ...regions.map((r) => col(`r_${r.id}`, r.name, true))],
    rows,
  };
}

/* ------------------------------------------------------------------ */
/* Original reports (kept, now with the common filters)                */
/* ------------------------------------------------------------------ */
function loanPortfolio(c: Ctx): ReportResult {
  return {
    title: 'Loan Portfolio Report',
    subtitle: c.subtitle,
    columns: [col('account', 'Account no.'), col('borrower', 'Borrower'), col('branch', 'Branch'), col('product', 'Product'), col('subProduct', 'Sub-product'), col('segment', 'Segment'), col('size', 'Loan size'), col('outstanding', 'Outstanding (BDT)', true), col('overdue', 'Overdue (BDT)', true), col('dpd', 'DPD', true), col('classification', 'Classification'), col('status', 'Status')],
    rows: c.loans.filter((l) => c.inScope(l)).map((l) => ({ id: l.id, account: l.accountNo, borrower: c.customers.get(l.customerId)?.name ?? '', branch: c.branchName(l.branchId), product: l.product, subProduct: resolveSubProduct(l), segment: c.seg(l), size: loanSizeBand(l.sanctionAmount), outstanding: l.outstanding, overdue: l.overdue, dpd: l.dpd, classification: l.classification, status: l.status })),
  };
}

function classificationSummary(c: Ctx): ReportResult {
  return {
    title: 'Classification & Provision Summary',
    subtitle: c.subtitle,
    columns: [col('classification', 'Classification'), col('accounts', 'Accounts', true), col('outstanding', 'Outstanding (BDT)', true), col('overdue', 'Overdue (BDT)', true), col('rate', 'Provision rate (%)', true), col('provision', 'Provision required (BDT)', true)],
    rows: CLASSIFICATIONS.map((k) => {
      const mine = c.loans.filter((l) => c.inScope(l) && l.classification === k && isLiveLoan(l));
      const out = sum(mine, (l) => l.outstanding);
      const rate = getProvisionRate(k);
      return { id: k, classification: k, accounts: mine.length, outstanding: out, overdue: sum(mine, (l) => l.overdue), rate, provision: Math.round((out * rate) / 100) };
    }),
  };
}

function recoveryCollection(c: Ctx): ReportResult {
  const inRng = (d: string) => (!c.p.from && !c.p.to) || c.inWindow(d) || (!c.p.from && d <= c.to) || (!c.p.to && d >= c.from);
  const hasRange = !!(c.p.from || c.p.to);
  return {
    title: 'Recovery Collection Report',
    subtitle: `${hasRange ? periodText(c) : 'All dates'} · ${c.subtitle}`,
    columns: [col('date', 'Date'), col('reference', 'Reference'), col('account', 'Loan account'), col('borrower', 'Borrower'), col('rm', 'Recovery Manager'), col('mode', 'Mode'), col('amount', 'Amount (BDT)', true)],
    rows: getAll('recoveries')
      .filter((r) => (!hasRange || inRng(r.date)) && c.inScope(c.loanMap.get(r.loanId)))
      .map((r) => ({ id: r.id, date: r.date, reference: r.reference, account: c.loanMap.get(r.loanId)?.accountNo ?? '', borrower: c.customers.get(c.loanMap.get(r.loanId)?.customerId ?? '')?.name ?? '', rm: c.rmMap.get(r.rmId)?.name ?? '', mode: r.mode, amount: r.amount }))
      .sort((a, b) => b.date.localeCompare(a.date)),
  };
}

function branchPerformance(c: Ctx): ReportResult {
  const recs = getAll('recoveries').filter((r) => (!c.explicit || c.inWindow(r.date)));
  return {
    title: 'Branch Performance Report',
    subtitle: `${c.explicit ? periodText(c) : 'All dates'} · ${c.subtitle}`,
    columns: [col('branch', 'Branch'), col('region', 'Region'), col('accounts', 'Accounts', true), col('outstanding', 'Outstanding (BDT)', true), col('overdue', 'Overdue (BDT)', true), col('classified', 'Classified (BDT)', true), col('npl', 'NPL ratio (%)', true), col('recovered', 'Recovered in period (BDT)', true)],
    rows: [...c.branchMap.values()]
      .filter((b) => (!c.p.branchId || b.id === c.p.branchId) && (!c.p.regionId || b.regionId === c.p.regionId))
      .map((b) => {
        const mine = c.loans.filter((l) => l.branchId === b.id && isLiveLoan(l) && c.inScope(l));
        const out = sum(mine, (l) => l.outstanding);
        const cls = sum(mine.filter((l) => isNpl(l.classification)), (l) => l.outstanding);
        return { id: b.id, branch: b.name, region: c.regionName(b.regionId), accounts: mine.length, outstanding: out, overdue: sum(mine, (l) => l.overdue), classified: cls, npl: pct(cls, out), recovered: sum(recs.filter((r) => c.loanMap.get(r.loanId)?.branchId === b.id && c.inScope(c.loanMap.get(r.loanId))), (r) => r.amount) };
      }),
  };
}

function ptpPerformance(c: Ctx): ReportResult {
  return {
    title: 'PTP Performance by Recovery Manager',
    subtitle: `${c.explicit ? periodText(c) : 'All dates'} · ${c.subtitle}`,
    columns: [col('rm', 'Recovery Manager'), col('total', 'Total PTPs', true), col('kept', 'Kept', true), col('partial', 'Partially kept', true), col('broken', 'Broken', true), col('pending', 'Open', true), col('ratio', 'Kept ratio (%)', true), col('promised', 'Promised (BDT)', true), col('paid', 'Paid (BDT)', true)],
    rows: getAll('rms')
      .filter((r) => (!c.p.rmId || r.id === c.p.rmId) && (!c.p.regionId || r.regionId === c.p.regionId))
      .map((r) => {
        const mine = getAll('ptps').filter((x) => x.rmId === r.id && (!c.explicit || c.inWindow(x.promisedDate)) && c.inScope(c.loanMap.get(x.loanId)));
        const s = calculatePTPKeptRatio(mine);
        return { id: r.id, rm: r.name, total: s.total, kept: s.kept, partial: s.partial, broken: s.broken, pending: s.pending, ratio: Math.round(s.keptRatioPct * 10) / 10, promised: sum(mine, (x) => x.promisedAmount), paid: sum(mine, (x) => x.paidAmount) };
      }),
  };
}

function legalStatus(c: Ctx): ReportResult {
  return {
    title: 'Legal Case Status Report',
    subtitle: `${c.explicit ? `Filed ${formatDate(c.from)} – ${formatDate(c.to)}` : 'All cases'} · ${c.subtitle}`,
    columns: [col('caseNo', 'Case no.'), col('borrower', 'Borrower'), col('type', 'Case type'), col('court', 'Court'), col('stage', 'Stage'), col('status', 'Status'), col('hearing', 'Next hearing'), col('claim', 'Claim (BDT)', true)],
    rows: getAll('legal_cases')
      .filter((x) => (!c.explicit || c.inWindow(x.filingDate)) && c.inScope(c.loanMap.get(x.loanId)))
      .map((x) => ({ id: x.id, caseNo: x.caseNo, borrower: c.customers.get(c.loanMap.get(x.loanId)?.customerId ?? '')?.name ?? '', type: x.caseType, court: x.court, stage: x.stage, status: x.status, hearing: x.nextHearingDate ? formatDate(x.nextHearingDate) : '—', claim: x.claimAmount })),
  };
}

function collateralCoverage(c: Ctx): ReportResult {
  return {
    title: 'Collateral Coverage Report',
    subtitle: c.subtitle,
    columns: [col('account', 'Loan account'), col('borrower', 'Borrower'), col('outstanding', 'Outstanding (BDT)', true), col('collaterals', 'Collaterals', true), col('mv', 'Market value (BDT)', true), col('fsv', 'Forced sale value (BDT)', true), col('coverage', 'FSV coverage (%)', true), col('shortfall', 'Shortfall (BDT)', true)],
    rows: c.loans.filter((l) => c.inScope(l)).map((l) => {
      const cols = getAll('collaterals').filter((x) => x.loanId === l.id && x.status !== 'Released');
      const mv = sum(cols, (x) => x.marketValue);
      const fsv = sum(cols, (x) => x.forcedSaleValue);
      return { id: l.id, account: l.accountNo, borrower: c.customers.get(l.customerId)?.name ?? '', outstanding: l.outstanding, collaterals: cols.length, mv, fsv, coverage: l.outstanding ? pct(fsv, l.outstanding) : 0, shortfall: Math.max(0, l.outstanding - fsv) };
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */
/** Format a raw report cell for display. */
export function formatReportCell(column: ReportColumn, value: string | number | undefined): string {
  if (value === undefined || value === '') return '—';
  if (typeof value === 'number') {
    if (/BDT/.test(column.header)) return formatBDT(value);
    if (/%/.test(column.header)) return `${value.toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;
    return value.toLocaleString('en-IN');
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
  return value;
}

export { AGEING_BUCKETS };
