import { useMemo } from 'react';
import { useCollection } from './useData';
import { useDataScope } from './useDataScope';
import type { LegalData } from '../services/legalEngine';
import type { LegalParams } from '../services/legalEngine';
import { legalParamsNow } from '../services/legalOps';
import { expiryAlerts, type TimelineData } from '../services/infoEngine';
import { getParamNumber } from '../services/derived';
import { filterByLoanId, filterByRmId, filterCustomers, filterLoans, filterRms } from '../services/dataScope';
import { todayISO } from '../utils/format';
import { useDataVersion } from './useData';

/** Live view of every collection the Legal Management engine reads. Scoped for RM / Supervisor. */
export function useLegalData(): LegalData {
  const scope = useDataScope();
  const loansRaw = useCollection('loans');
  const customersRaw = useCollection('customers');
  const casesRaw = useCollection('legal_cases');
  const noticesRaw = useCollection('legal_notices');
  const diaryRaw = useCollection('court_diary');
  const costsRaw = useCollection('legal_costs');
  const auctionsRaw = useCollection('auctions');
  const workOrdersRaw = useCollection('work_orders');
  const section33Raw = useCollection('section33');
  const referralsRaw = useCollection('legal_referrals');
  const lawyers = useCollection('panel_lawyers');
  const ptpsRaw = useCollection('ptps');
  const collateralsRaw = useCollection('collaterals');
  const recoveriesRaw = useCollection('recoveries');
  return useMemo(() => {
    const loans = filterLoans(loansRaw, scope);
    const customers = filterCustomers(customersRaw, scope);
    const cases = filterByLoanId(casesRaw, scope);
    const notices = filterByLoanId(noticesRaw, scope);
    const diary = filterByLoanId(diaryRaw, scope);
    const costs = filterByLoanId(costsRaw, scope);
    const auctions = filterByLoanId(auctionsRaw, scope);
    const workOrders = filterByLoanId(workOrdersRaw, scope);
    const section33 = filterByLoanId(section33Raw, scope);
    const referrals = filterByLoanId(referralsRaw, scope);
    const ptps = filterByRmId(ptpsRaw, scope);
    const collaterals = filterByLoanId(collateralsRaw, scope);
    const recoveries = filterByRmId(recoveriesRaw, scope);
    return { loans, customers, cases, notices, diary, costs, auctions, workOrders, section33, referrals, lawyers, ptps, collaterals, recoveries };
  }, [
    scope,
    loansRaw,
    customersRaw,
    casesRaw,
    noticesRaw,
    diaryRaw,
    costsRaw,
    auctionsRaw,
    workOrdersRaw,
    section33Raw,
    referralsRaw,
    lawyers,
    ptpsRaw,
    collateralsRaw,
    recoveriesRaw,
  ]);
}

/** Legal thresholds from Global Parameters (re-read whenever data changes). */
export function useLegalParams(): LegalParams {
  const v = useDataVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => legalParamsNow(), [v]);
}

/** Expiry alerts for documents plus register-level expiries (insurance, valuation, trade licence, KYC review). */
export function useExpiryAlerts() {
  const scope = useDataScope();
  const documentsRaw = useCollection('documents');
  const customersRaw = useCollection('customers');
  const collateralsRaw = useCollection('collaterals');
  const loansRaw = useCollection('loans');
  const v = useDataVersion();
  return useMemo(() => {
    const loans = filterLoans(loansRaw, scope);
    const customers = filterCustomers(customersRaw, scope);
    const collaterals = filterByLoanId(collateralsRaw, scope);
    const documents = documentsRaw.filter((d) => (!d.loanId || scope.loanIds?.has(d.loanId)) && (!d.customerId || scope.customerIds?.has(d.customerId) || !scope.locked));
    const alertDays = getParamNumber('DOC_EXPIRY_ALERT_DAYS', 60);
    const valuationMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
    return { alerts: expiryAlerts({ documents, customers, collaterals, loans }, todayISO(), alertDays, valuationMonths), alertDays };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentsRaw, customersRaw, collateralsRaw, loansRaw, scope, v]);
}

/** Live view of everything the recovery activity timeline reads. */
export function useTimelineData(): TimelineData {
  const scope = useDataScope();
  const loansRaw = useCollection('loans');
  const recoveriesRaw = useCollection('recoveries');
  const ptpsRaw = useCollection('ptps');
  const callsRaw = useCollection('calls');
  const visitsRaw = useCollection('visits');
  const tasksRaw = useCollection('rm_tasks');
  const noticesRaw = useCollection('legal_notices');
  const casesRaw = useCollection('legal_cases');
  const diaryRaw = useCollection('court_diary');
  const auctionsRaw = useCollection('auctions');
  const settlementsRaw = useCollection('settlements');
  const restructuringsRaw = useCollection('restructurings');
  const writeOffsRaw = useCollection('write_offs');
  const commLogsRaw = useCollection('comm_logs');
  const remindersRaw = useCollection('reminders');
  const documentsRaw = useCollection('documents');
  const escalationsRaw = useCollection('escalations');
  const allocationsRaw = useCollection('allocations');
  const rmsRaw = useCollection('rms');
  return useMemo(() => {
    const loans = filterLoans(loansRaw, scope);
    const recoveries = filterByRmId(recoveriesRaw, scope);
    const ptps = filterByRmId(ptpsRaw, scope);
    const calls = filterByRmId(callsRaw, scope);
    const visits = filterByRmId(visitsRaw, scope);
    const tasks = filterByRmId(tasksRaw, scope);
    const notices = filterByLoanId(noticesRaw, scope);
    const cases = filterByLoanId(casesRaw, scope);
    const diary = filterByLoanId(diaryRaw, scope);
    const auctions = filterByLoanId(auctionsRaw, scope);
    const settlements = filterByLoanId(settlementsRaw, scope);
    const restructurings = filterByLoanId(restructuringsRaw, scope);
    const writeOffs = filterByLoanId(writeOffsRaw, scope);
    const commLogs = scope.locked
      ? commLogsRaw.filter((c) => (c.loanId ? scope.loanIds!.has(c.loanId) : c.customerId ? scope.customerIds!.has(c.customerId) : false))
      : commLogsRaw;
    const reminders = scope.locked
      ? remindersRaw.filter((r) => (r.loanId ? scope.loanIds!.has(r.loanId) : r.customerId ? scope.customerIds!.has(r.customerId) : false))
      : remindersRaw;
    const documents = scope.locked
      ? documentsRaw.filter((d) => (d.loanId ? scope.loanIds!.has(d.loanId) : d.customerId ? scope.customerIds!.has(d.customerId) : false))
      : documentsRaw;
    const escalations = filterByRmId(escalationsRaw, scope);
    const allocations = scope.locked
      ? allocationsRaw.filter((a) => scope.rmIds!.has(a.toRmId) || (a.fromRmId ? scope.rmIds!.has(a.fromRmId) : false) || scope.loanIds!.has(a.loanId))
      : allocationsRaw;
    const rms = filterRms(rmsRaw, scope);
    return {
      loans,
      recoveries,
      ptps,
      calls,
      visits,
      tasks,
      notices,
      cases,
      diary,
      auctions,
      settlements,
      restructurings,
      writeOffs,
      commLogs,
      reminders,
      documents,
      escalations,
      allocations,
      rmNames: new Map(rms.map((r) => [r.id, r.name])),
    };
  }, [
    scope,
    loansRaw,
    recoveriesRaw,
    ptpsRaw,
    callsRaw,
    visitsRaw,
    tasksRaw,
    noticesRaw,
    casesRaw,
    diaryRaw,
    auctionsRaw,
    settlementsRaw,
    restructuringsRaw,
    writeOffsRaw,
    commLogsRaw,
    remindersRaw,
    documentsRaw,
    escalationsRaw,
    allocationsRaw,
    rmsRaw,
  ]);
}
