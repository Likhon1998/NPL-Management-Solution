import { useMemo } from 'react';
import { useCollection } from './useData';
import type { LegalData } from '../services/legalEngine';
import type { LegalParams } from '../services/legalEngine';
import { legalParamsNow } from '../services/legalOps';
import { expiryAlerts, type TimelineData } from '../services/infoEngine';
import { getParamNumber } from '../services/derived';
import { todayISO } from '../utils/format';
import { useDataVersion } from './useData';

/** Live view of every collection the Legal Management engine reads. */
export function useLegalData(): LegalData {
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const cases = useCollection('legal_cases');
  const notices = useCollection('legal_notices');
  const diary = useCollection('court_diary');
  const costs = useCollection('legal_costs');
  const auctions = useCollection('auctions');
  const workOrders = useCollection('work_orders');
  const section33 = useCollection('section33');
  const referrals = useCollection('legal_referrals');
  const lawyers = useCollection('panel_lawyers');
  const ptps = useCollection('ptps');
  const collaterals = useCollection('collaterals');
  const recoveries = useCollection('recoveries');
  return useMemo(
    () => ({ loans, customers, cases, notices, diary, costs, auctions, workOrders, section33, referrals, lawyers, ptps, collaterals, recoveries }),
    [loans, customers, cases, notices, diary, costs, auctions, workOrders, section33, referrals, lawyers, ptps, collaterals, recoveries],
  );
}

/** Legal thresholds from Global Parameters (re-read whenever data changes). */
export function useLegalParams(): LegalParams {
  const v = useDataVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => legalParamsNow(), [v]);
}

/** Expiry alerts for documents plus register-level expiries (insurance, valuation, trade licence, KYC review). */
export function useExpiryAlerts() {
  const documents = useCollection('documents');
  const customers = useCollection('customers');
  const collaterals = useCollection('collaterals');
  const loans = useCollection('loans');
  const v = useDataVersion();
  return useMemo(() => {
    const alertDays = getParamNumber('DOC_EXPIRY_ALERT_DAYS', 60);
    const valuationMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
    return { alerts: expiryAlerts({ documents, customers, collaterals, loans }, todayISO(), alertDays, valuationMonths), alertDays };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documents, customers, collaterals, loans, v]);
}

/** Live view of everything the recovery activity timeline reads. */
export function useTimelineData(): TimelineData {
  const loans = useCollection('loans');
  const recoveries = useCollection('recoveries');
  const ptps = useCollection('ptps');
  const calls = useCollection('calls');
  const visits = useCollection('visits');
  const tasks = useCollection('rm_tasks');
  const notices = useCollection('legal_notices');
  const cases = useCollection('legal_cases');
  const diary = useCollection('court_diary');
  const auctions = useCollection('auctions');
  const settlements = useCollection('settlements');
  const restructurings = useCollection('restructurings');
  const writeOffs = useCollection('write_offs');
  const commLogs = useCollection('comm_logs');
  const reminders = useCollection('reminders');
  const documents = useCollection('documents');
  const escalations = useCollection('escalations');
  const allocations = useCollection('allocations');
  const rms = useCollection('rms');
  return useMemo(
    () => ({ loans, recoveries, ptps, calls, visits, tasks, notices, cases, diary, auctions, settlements, restructurings, writeOffs, commLogs, reminders, documents, escalations, allocations, rmNames: new Map(rms.map((r) => [r.id, r.name])) }),
    [loans, recoveries, ptps, calls, visits, tasks, notices, cases, diary, auctions, settlements, restructurings, writeOffs, commLogs, reminders, documents, escalations, allocations, rms],
  );
}
