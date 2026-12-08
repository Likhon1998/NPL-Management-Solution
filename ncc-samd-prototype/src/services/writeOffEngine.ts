/**
 * Module 9 — Write-Off Management engine (PURE).
 * Dashboard metrics, target vs actual, product & branch breakdowns,
 * customer write-off profile builder, and interest/recovery calculator.
 */
import type {
  AuditLog,
  Branch,
  Collateral,
  Customer,
  FieldHistory,
  LegalCase,
  Loan,
  Recovery,
  RecoveryManager,
  WriteOff,
  WriteOffExpense,
  WriteOffFollowUp,
} from '../types';
import { calculateWriteOffRecovery } from './business';
import { getProvisionRate } from './derived';

export interface WriteOffCustomerRow {
  writeOff: WriteOff;
  loan: Loan;
  customer?: Customer;
  branch?: Branch;
  rm?: RecoveryManager;
  writtenOffAmount: number;
  targetRecovery: number;
  recovered: number;
  remaining: number;
  recoveryRatePct: number;
  expenses: number;
  netRecovered: number;
  followUpCount: number;
  lastRecoveryDate?: string;
  lastFollowUpDate?: string;
  isActiveCase: boolean;
}

export interface WriteOffDashboardSummary {
  totalWrittenOff: number;
  totalRecovered: number;
  recoveryRatePct: number;
  totalTarget: number;
  targetAchievementPct: number;
  activeWriteOffCases: number;
  totalWrittenOffCount: number;
  pipelineCount: number;
  pipelineAmount: number;
  totalExpenses: number;
  netRecovery: number;
  targetVsActual: { label: string; target: number; actual: number; expenses: number }[];
  loanTypeDistribution: { product: string; count: number; writtenOff: number; recovered: number; ratePct: number }[];
  branchPerformance: { branchId: string; branch: string; count: number; writtenOff: number; target: number; recovered: number; ratePct: number; expenses: number }[];
  rows: WriteOffCustomerRow[];
}

export function buildWriteOffCustomerRows(
  writeOffs: WriteOff[],
  loans: Loan[],
  customers: Customer[],
  branches: Branch[],
  rms: RecoveryManager[],
  recoveries: Recovery[],
  expenses: WriteOffExpense[],
  followUps: WriteOffFollowUp[],
): WriteOffCustomerRow[] {
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const rmMap = new Map(rms.map((r) => [r.id, r]));

  const expByWo = new Map<string, number>();
  for (const e of expenses) {
    expByWo.set(e.writeOffId, (expByWo.get(e.writeOffId) ?? 0) + e.amount);
  }
  const fupByWo = new Map<string, WriteOffFollowUp[]>();
  for (const f of followUps) {
    const arr = fupByWo.get(f.writeOffId);
    if (arr) arr.push(f);
    else fupByWo.set(f.writeOffId, [f]);
  }

  return writeOffs
    .map((w) => {
      const loan = loanMap.get(w.loanId);
      if (!loan) return null;
      const rec = calculateWriteOffRecovery(w, recoveries);
      const targetRecovery = w.targetRecoveryAmount ?? Math.round(w.proposedAmount * 0.3);
      const exp = expByWo.get(w.id) ?? 0;
      const myFups = fupByWo.get(w.id) ?? [];
      const lastFollowUpDate = myFups.map((f) => f.followUpDate).sort().pop();
      const row: WriteOffCustomerRow = {
        writeOff: w,
        loan,
        customer: custMap.get(loan.customerId),
        branch: branchMap.get(loan.branchId),
        rm: rmMap.get(loan.rmId),
        writtenOffAmount: w.proposedAmount,
        targetRecovery,
        recovered: rec.recovered,
        remaining: rec.remaining,
        recoveryRatePct: rec.recoveryRate,
        expenses: exp,
        netRecovered: rec.recovered - exp,
        followUpCount: myFups.length,
        lastRecoveryDate: rec.lastRecoveryDate,
        lastFollowUpDate,
        isActiveCase: w.status === 'Written Off' && rec.remaining > 0,
      };
      return row;
    })
    .filter((r): r is WriteOffCustomerRow => r !== null);
}

export function summarizeWriteOffDashboard(
  writeOffs: WriteOff[],
  loans: Loan[],
  customers: Customer[],
  branches: Branch[],
  rms: RecoveryManager[],
  recoveries: Recovery[],
  expenses: WriteOffExpense[],
  followUps: WriteOffFollowUp[],
): WriteOffDashboardSummary {
  const allRows = buildWriteOffCustomerRows(writeOffs, loans, customers, branches, rms, recoveries, expenses, followUps);
  const writtenRows = allRows.filter((r) => r.writeOff.status === 'Written Off');
  const pipelineRows = allRows.filter((r) => ['Proposed', 'Under Review', 'Approved'].includes(r.writeOff.status));

  const totalWrittenOff = writtenRows.reduce((s, r) => s + r.writtenOffAmount, 0);
  const totalRecovered = writtenRows.reduce((s, r) => s + r.recovered, 0);
  const totalTarget = writtenRows.reduce((s, r) => s + r.targetRecovery, 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const recoveryRatePct = totalWrittenOff > 0 ? Math.round((totalRecovered / totalWrittenOff) * 1000) / 10 : 0;
  const targetAchievementPct = totalTarget > 0 ? Math.round((totalRecovered / totalTarget) * 1000) / 10 : 0;
  const activeWriteOffCases = writtenRows.filter((r) => r.isActiveCase).length;

  // Loan Type (Product) Distribution
  const byProduct = new Map<string, { product: string; count: number; writtenOff: number; recovered: number }>();
  for (const r of writtenRows) {
    const prod = r.loan.product || 'Other';
    const cur = byProduct.get(prod) ?? { product: prod, count: 0, writtenOff: 0, recovered: 0 };
    cur.count += 1;
    cur.writtenOff += r.writtenOffAmount;
    cur.recovered += r.recovered;
    byProduct.set(prod, cur);
  }
  const loanTypeDistribution = [...byProduct.values()]
    .map((p) => ({
      ...p,
      ratePct: p.writtenOff > 0 ? Math.round((p.recovered / p.writtenOff) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.writtenOff - a.writtenOff);

  // Branch-wise Recovery Performance
  const byBranch = new Map<string, { branchId: string; branch: string; count: number; writtenOff: number; target: number; recovered: number; expenses: number }>();
  for (const r of writtenRows) {
    const bid = r.loan.branchId;
    const bname = r.branch?.name ?? bid;
    const cur = byBranch.get(bid) ?? { branchId: bid, branch: bname, count: 0, writtenOff: 0, target: 0, recovered: 0, expenses: 0 };
    cur.count += 1;
    cur.writtenOff += r.writtenOffAmount;
    cur.target += r.targetRecovery;
    cur.recovered += r.recovered;
    cur.expenses += r.expenses;
    byBranch.set(bid, cur);
  }
  const branchPerformance = [...byBranch.values()]
    .map((b) => ({
      ...b,
      ratePct: b.writtenOff > 0 ? Math.round((b.recovered / b.writtenOff) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.recovered - a.recovered);

  const targetVsActual = branchPerformance.map((b) => ({
    label: b.branch,
    target: b.target,
    actual: b.recovered,
    expenses: b.expenses,
  }));

  return {
    totalWrittenOff,
    totalRecovered,
    recoveryRatePct,
    totalTarget,
    targetAchievementPct,
    activeWriteOffCases,
    totalWrittenOffCount: writtenRows.length,
    pipelineCount: pipelineRows.length,
    pipelineAmount: pipelineRows.reduce((s, r) => s + r.writtenOffAmount, 0),
    totalExpenses,
    netRecovery: totalRecovered - totalExpenses,
    targetVsActual,
    loanTypeDistribution,
    branchPerformance,
    rows: allRows,
  };
}

export type WriteOffCalcMethod = 'Simple Interest' | 'Compound (Monthly)' | 'Compound (Quarterly)' | 'Flat Rate';

export interface WriteOffCalcInput {
  outstanding: number;
  annualRatePct: number;
  interestMethod: WriteOffCalcMethod;
  tenureMonths: number;
}

export interface WriteOffCalcResult {
  outstanding: number;
  annualRatePct: number;
  interestMethod: WriteOffCalcMethod;
  tenureMonths: number;
  totalInterestAccrual: number;
  totalRecoveryPayable: number;
  proposedMonthlyRecovery: number;
  effectiveInterestPct: number;
  schedule: { month: number; openingBalance: number; interestPart: number; principalPart: number; installment: number; closingBalance: number }[];
}

export function calculateWriteOffPayable(input: WriteOffCalcInput): WriteOffCalcResult {
  const P = Math.max(0, Number(input.outstanding) || 0);
  const annualRate = Math.max(0, Number(input.annualRatePct) || 0);
  const months = Math.max(1, Math.min(360, Math.round(Number(input.tenureMonths) || 1)));
  const r = annualRate / 100;
  const years = months / 12;

  let totalInterestAccrual = 0;
  let totalRecoveryPayable = P;
  let proposedMonthlyRecovery = Math.round(P / months);

  const schedule: WriteOffCalcResult['schedule'] = [];

  if (input.interestMethod === 'Simple Interest' || input.interestMethod === 'Flat Rate') {
    totalInterestAccrual = Math.round(P * r * years);
    totalRecoveryPayable = Math.round(P + totalInterestAccrual);
    proposedMonthlyRecovery = Math.round(totalRecoveryPayable / months);
    let rem = totalRecoveryPayable;
    const monthlyPrincipal = P / months;
    const monthlyInterest = totalInterestAccrual / months;
    for (let m = 1; m <= months; m++) {
      const openingBalance = Math.max(0, Math.round(rem));
      const inst = m === months ? openingBalance : proposedMonthlyRecovery;
      const closingBalance = Math.max(0, openingBalance - inst);
      schedule.push({
        month: m,
        openingBalance,
        interestPart: Math.round(monthlyInterest),
        principalPart: Math.round(monthlyPrincipal),
        installment: inst,
        closingBalance,
      });
      rem = closingBalance;
    }
  } else if (input.interestMethod === 'Compound (Monthly)') {
    const monthlyRate = r / 12;
    if (monthlyRate === 0) {
      totalInterestAccrual = 0;
      totalRecoveryPayable = Math.round(P);
      proposedMonthlyRecovery = Math.round(P / months);
    } else {
      const f = Math.pow(1 + monthlyRate, months);
      const emi = (P * monthlyRate * f) / (f - 1);
      proposedMonthlyRecovery = Math.round(emi);
      let bal = P;
      let accInt = 0;
      for (let m = 1; m <= months; m++) {
        const openingBalance = Math.round(bal);
        const intPart = Math.round(bal * monthlyRate);
        const inst = m === months ? Math.round(bal + intPart) : proposedMonthlyRecovery;
        const princPart = Math.max(0, inst - intPart);
        const closingBalance = Math.max(0, Math.round(bal + intPart - inst));
        accInt += intPart;
        schedule.push({
          month: m,
          openingBalance,
          interestPart: intPart,
          principalPart: princPart,
          installment: inst,
          closingBalance,
        });
        bal = Math.max(0, bal + intPart - inst);
      }
      totalInterestAccrual = accInt;
      totalRecoveryPayable = Math.round(P + accInt);
    }
  } else {
    // Compound (Quarterly)
    const qRate = r / 4;
    const quarters = months / 3;
    const compoundedTotal = qRate === 0 ? P : P * Math.pow(1 + qRate, quarters);
    totalInterestAccrual = Math.max(0, Math.round(compoundedTotal - P));
    totalRecoveryPayable = Math.round(P + totalInterestAccrual);
    proposedMonthlyRecovery = Math.round(totalRecoveryPayable / months);
    let rem = totalRecoveryPayable;
    const monthlyInterest = totalInterestAccrual / months;
    const monthlyPrincipal = P / months;
    for (let m = 1; m <= months; m++) {
      const openingBalance = Math.max(0, Math.round(rem));
      const inst = m === months ? openingBalance : proposedMonthlyRecovery;
      const closingBalance = Math.max(0, openingBalance - inst);
      schedule.push({
        month: m,
        openingBalance,
        interestPart: Math.round(monthlyInterest),
        principalPart: Math.round(monthlyPrincipal),
        installment: inst,
        closingBalance,
      });
      rem = closingBalance;
    }
  }

  return {
    outstanding: P,
    annualRatePct: annualRate,
    interestMethod: input.interestMethod,
    tenureMonths: months,
    totalInterestAccrual,
    totalRecoveryPayable,
    proposedMonthlyRecovery,
    effectiveInterestPct: P > 0 ? Math.round((totalInterestAccrual / P) * 1000) / 10 : 0,
    schedule,
  };
}

export interface WriteOffProfileData {
  row: WriteOffCustomerRow;
  recoveries: Recovery[];
  expenses: WriteOffExpense[];
  followUps: WriteOffFollowUp[];
  collaterals: Collateral[];
  cases: LegalCase[];
  audits: AuditLog[];
  fieldHistory: FieldHistory[];
  compliance: {
    minDpdRequired: number;
    dpdCompliant: boolean;
    fullProvisionRequired: boolean;
    provisionCompliant: boolean;
    provisionCoveragePct: number;
    requiredProvisionRate: number;
    fsvHeld: number;
  };
}

export function buildWriteOffProfile(
  writeOffId: string,
  all: {
    writeOffs: WriteOff[];
    loans: Loan[];
    customers: Customer[];
    branches: Branch[];
    rms: RecoveryManager[];
    recoveries: Recovery[];
    expenses: WriteOffExpense[];
    followUps: WriteOffFollowUp[];
    collaterals: Collateral[];
    cases: LegalCase[];
    audits: AuditLog[];
    fieldHistory: FieldHistory[];
    minDpd: number;
    fullProvisionRequired: boolean;
  },
): WriteOffProfileData | undefined {
  const rows = buildWriteOffCustomerRows(
    all.writeOffs,
    all.loans,
    all.customers,
    all.branches,
    all.rms,
    all.recoveries,
    all.expenses,
    all.followUps,
  );
  const row = rows.find((r) => r.writeOff.id === writeOffId);
  if (!row) return undefined;
  const w = row.writeOff;
  const since = w.status === 'Written Off' ? w.approvalDate ?? w.proposedDate : undefined;
  const recs = since
    ? all.recoveries.filter((r) => r.loanId === w.loanId && r.date >= since).sort((a, b) => (a.date < b.date ? 1 : -1))
    : [];
  const exps = all.expenses.filter((e) => e.writeOffId === w.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const fups = all.followUps.filter((f) => f.writeOffId === w.id).sort((a, b) => (a.followUpDate < b.followUpDate ? 1 : -1));
  const cols = all.collaterals.filter((c) => c.loanId === w.loanId);
  const cases = all.cases.filter((c) => c.loanId === w.loanId);
  const audits = all.audits
    .filter((a) => (a.entityId === w.id || a.entityId === w.loanId || a.description.includes(w.id)))
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
  const fieldHistory = all.fieldHistory
    .filter((f) => (f.collection === 'write_offs' && f.recordId === w.id) || (f.collection === 'loans' && f.recordId === w.loanId))
    .sort((a, b) => (a.changedAt < b.changedAt ? 1 : -1));

  const fsvHeld = cols.filter((c) => c.status === 'Held' || c.status === 'Under Auction').reduce((s, c) => s + c.forcedSaleValue, 0);
  const provisionCoveragePct = w.proposedAmount > 0 ? Math.round((w.provisionHeld / w.proposedAmount) * 1000) / 10 : 0;

  return {
    row,
    recoveries: recs,
    expenses: exps,
    followUps: fups,
    collaterals: cols,
    cases,
    audits,
    fieldHistory,
    compliance: {
      minDpdRequired: all.minDpd,
      dpdCompliant: row.loan.peakDpd >= all.minDpd || row.loan.dpd >= all.minDpd,
      fullProvisionRequired: all.fullProvisionRequired,
      provisionCompliant: !all.fullProvisionRequired || w.provisionHeld >= w.proposedAmount,
      provisionCoveragePct,
      requiredProvisionRate: getProvisionRate(row.loan.classification),
      fsvHeld,
    },
  };
}
