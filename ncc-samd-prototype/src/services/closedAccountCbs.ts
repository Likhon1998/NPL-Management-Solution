/**
 * Simulated CBS API modification for closed account details.
 * The modified CBS API returns the closure record for a closed loan account.
 * Missing optional fields are completed from the account so the details can still be integrated.
 */
import type { ClosedAccountDetails, Loan } from '../types';
import { assertAnyModulePermission } from './auth';
import { isLoanInScope, resolveDataScope } from './dataScope';
import { updateLoanAndRefreshRelatedData } from './loanService';
import { createAuditLog } from './repository';
import { getActor } from './session';
import { getAll, getItem } from './storage';
import { resolveSubProduct } from '../utils/subProduct';

export const CLOSED_ACCOUNT_CBS_FIELDS = [
  'AccountNo',
  'CIF',
  'CbsStatus',
  'ClosureDate',
  'ClosureReason',
  'ClosureMode',
  'ClosureReference',
  'ClosedAtBranch',
  'OutstandingAtClosure',
  'FinalRecoveryAmount',
  'TotalRecovered',
  'LastPaymentDate',
  'LastPaymentAmount',
  'SecurityReleased',
  'SecurityReleaseDate',
  'LienReleased',
  'NocIssued',
  'NocReference',
  'NocDate',
  'Product',
  'SubProductName',
  'SanctionAmount',
  'DisbursementDate',
  'MaturityDate',
] as const;

export interface CbsClosedAccountResponse {
  ok: boolean;
  message: string;
  details?: ClosedAccountDetails;
  completedFields: string[];
}

function branchName(branchId: string): string {
  return getItem('branches', branchId)?.name ?? branchId;
}

function closureMode(loan: Loan): ClosedAccountDetails['closureMode'] {
  const settled = getAll('settlements').some((s) => s.loanId === loan.id && s.status === 'Settled');
  if (settled) return 'Settlement';
  const written = getAll('write_offs').some((w) => w.loanId === loan.id && ['Written Off', 'Closed'].includes(w.status));
  if (written || loan.status === 'Written Off') return 'Write-off closure';
  return 'Full repayment';
}

function closureReason(mode: ClosedAccountDetails['closureMode']): string {
  if (mode === 'Settlement') return 'Account closed after settlement of the outstanding claim.';
  if (mode === 'Write-off closure') return 'Account closed after write-off recovery was completed.';
  if (mode === 'Transfer / adjustment') return 'Account closed by transfer or adjustment.';
  return 'Account closed after full and final repayment.';
}

/**
 * Modified CBS API: returns closed-account details for one account number.
 * Only accounts with status Closed are returned as closed.
 */
export function requestCbsClosedAccountDetails(accountNo: string): CbsClosedAccountResponse {
  const loan = getAll('loans').find((l) => l.accountNo.toUpperCase() === accountNo.trim().toUpperCase());
  if (!loan) return { ok: false, message: `CBS API has no account ${accountNo}.`, completedFields: [] };
  if (loan.status !== 'Closed') {
    return { ok: false, message: `CBS API reports ${loan.accountNo} is ${loan.status}, not a closed account.`, completedFields: [] };
  }
  const customer = getItem('customers', loan.customerId);
  const recoveries = getAll('recoveries').filter((r) => r.loanId === loan.id).sort((a, b) => a.date.localeCompare(b.date));
  const last = recoveries[recoveries.length - 1];
  const totalRecovered = Math.round(recoveries.reduce((s, r) => s + r.amount, 0));
  const collaterals = getAll('collaterals').filter((c) => c.loanId === loan.id);
  const completedFields: string[] = [];
  const closureDate = loan.lastPaymentDate || last?.date || loan.updatedAt.slice(0, 10);
  if (!loan.lastPaymentDate) completedFields.push('ClosureDate');
  const mode = closureMode(loan);
  const securityHeld = collaterals.length > 0;
  const securityReleased = true;
  const releaseDate = securityHeld ? closureDate : undefined;
  if (!securityHeld) completedFields.push('SecurityReleaseDate');
  const nocDate = closureDate;
  const details: ClosedAccountDetails = {
    accountNo: loan.accountNo,
    cif: customer?.cif ?? '',
    cbsStatus: 'CLOSED',
    closureDate,
    closureReason: closureReason(mode),
    closureMode: mode,
    closureReference: `CBS-CLS-${loan.accountNo}`,
    closedAtBranch: branchName(loan.branchId),
    outstandingAtClosure: loan.outstanding,
    finalRecoveryAmount: last?.amount ?? 0,
    totalRecovered,
    lastPaymentDate: loan.lastPaymentDate || last?.date,
    lastPaymentAmount: last?.amount,
    securityReleased,
    securityReleaseDate: releaseDate,
    lienReleased: true,
    nocIssued: true,
    nocReference: `NOC-${loan.accountNo}`,
    nocDate,
    product: loan.product,
    subProduct: resolveSubProduct(loan),
    sanctionAmount: loan.sanctionAmount,
    disbursementDate: loan.disbursementDate,
    maturityDate: loan.maturityDate,
    fetchedAt: new Date().toISOString(),
    cbsRef: `CBS-CLS-${loan.accountNo}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`,
    source: 'CBS API',
    apiVersion: 'CBS closed-account details v1',
    completedFields,
  };
  if (!details.cif) {
    details.cif = customer?.cif ?? '';
    completedFields.push('CIF');
  }
  return {
    ok: true,
    message: completedFields.length
      ? `CBS API returned closed-account details for ${loan.accountNo}. The modified mapping completed ${completedFields.join(', ')}.`
      : `CBS API returned closed-account details for ${loan.accountNo}.`,
    details,
    completedFields,
  };
}

function assertCanFetch() {
  assertAnyModulePermission('loan-monitoring', ['view', 'edit', 'create'], 'fetch closed account details from CBS');
}

function storeDetails(loan: Loan, details: ClosedAccountDetails): Loan {
  const actor = getActor();
  const history = [...(loan.closedAccountFetchHistory ?? []), { fetchedAt: details.fetchedAt, cbsRef: details.cbsRef, fetchedBy: actor.name }].slice(-10);
  const updated = updateLoanAndRefreshRelatedData(loan.id, {
    closedAccountDetails: details,
    closedAccountFetchHistory: history,
  }, {
    action: 'CBS_CLOSED_ACCOUNT',
    description: `Closed account details fetched from CBS API for ${loan.accountNo}: closed ${details.closureDate}, ${details.closureMode}, reference ${details.cbsRef}.`,
  });
  createAuditLog({
    module: 'Loan Monitoring',
    action: 'CBS_CLOSED_ACCOUNT',
    entityType: 'Loan',
    entityId: loan.id,
    fieldChanged: 'closedAccountDetails',
    oldValue: loan.closedAccountDetails?.cbsRef ?? '',
    newValue: details.cbsRef,
    description: `CBS API closed-account details stored for ${loan.accountNo} (${details.closureReference}).`,
    after: {
      closureDate: details.closureDate,
      closureMode: details.closureMode,
      closureReason: details.closureReason,
      finalRecoveryAmount: details.finalRecoveryAmount,
      nocReference: details.nocReference,
      cbsRef: details.cbsRef,
    },
  });
  return updated ?? { ...loan, closedAccountDetails: details, closedAccountFetchHistory: history };
}

const fetchingMissing = new Set<string>();

/** Fetch closed-account details for one loan from the modified CBS API and store them. */
export function fetchClosedAccountDetails(loanId: string): ClosedAccountDetails {
  assertCanFetch();
  const loan = getItem('loans', loanId);
  if (!loan) throw new Error('Loan account was not found.');
  if (!isLoanInScope(loan.id)) throw new Error('This account is outside your portfolio.');
  const response = requestCbsClosedAccountDetails(loan.accountNo);
  if (!response.ok || !response.details) throw new Error(response.message);
  storeDetails(loan, response.details);
  return response.details;
}

/** Integrate stored details for a closed account, fetching from CBS when they are not stored yet. */
export function fetchClosedAccountDetailsIfMissing(loanId: string): ClosedAccountDetails | undefined {
  const loan = getItem('loans', loanId);
  if (!loan || loan.status !== 'Closed') return undefined;
  if (loan.closedAccountDetails?.source === 'CBS API') return loan.closedAccountDetails;
  if (fetchingMissing.has(loanId)) return undefined;
  fetchingMissing.add(loanId);
  try {
    return fetchClosedAccountDetails(loanId);
  } finally {
    fetchingMissing.delete(loanId);
  }
}

/** Fetch closed-account details by account number through the modified CBS API. */
export function fetchClosedAccountDetailsByAccountNo(accountNo: string): ClosedAccountDetails {
  assertCanFetch();
  const loan = getAll('loans').find((l) => l.accountNo.toUpperCase() === accountNo.trim().toUpperCase());
  if (!loan) throw new Error(`No loan account ${accountNo.trim()} was found.`);
  return fetchClosedAccountDetails(loan.id);
}

/** Fetch closed-account details for every closed account in the signed-in portfolio. */
export function fetchAllClosedAccountDetails(): { fetched: number; failed: { accountNo: string; message: string }[] } {
  assertCanFetch();
  const scope = resolveDataScope();
  const closed = getAll('loans').filter((l) => l.status === 'Closed' && (!scope.locked || !scope.loanIds || scope.loanIds.has(l.id)));
  const failed: { accountNo: string; message: string }[] = [];
  let fetched = 0;
  for (const loan of closed) {
    try {
      fetchClosedAccountDetails(loan.id);
      fetched += 1;
    } catch (e) {
      failed.push({ accountNo: loan.accountNo, message: e instanceof Error ? e.message : String(e) });
    }
  }
  createAuditLog({
    module: 'Loan Monitoring',
    action: 'CBS_CLOSED_ACCOUNT',
    entityType: 'Loan',
    entityId: 'CLOSED-ACCOUNTS',
    fieldChanged: 'closedAccountDetails',
    oldValue: '',
    newValue: `${fetched} fetched`,
    description: `Closed account details fetched from CBS API for ${fetched} closed account(s). ${failed.length} failed.`,
  });
  return { fetched, failed };
}

export function closedAccountCbsStatus() {
  const scope = resolveDataScope();
  const closed = getAll('loans').filter((l) => l.status === 'Closed' && (!scope.locked || !scope.loanIds || scope.loanIds.has(l.id)));
  const fetched = closed.filter((l) => l.closedAccountDetails?.source === 'CBS API').length;
  return {
    closed: closed.length,
    fetched,
    pending: closed.length - fetched,
    summary: `CBS API modification for closed account details: ${fetched} of ${closed.length} closed account(s) have details fetched from CBS. ${closed.length - fetched} still need to be fetched.`,
  };
}
