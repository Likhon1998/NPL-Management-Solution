import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Landmark, RefreshCw } from 'lucide-react';
import type { ClosedAccountDetails, Loan } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection, useRefs } from '../../hooks/useData';
import { useVisibleLoans } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import {
  CLOSED_ACCOUNT_CBS_FIELDS,
  closedAccountCbsStatus,
  fetchAllClosedAccountDetails,
  fetchClosedAccountDetails,
  fetchClosedAccountDetailsByAccountNo,
  fetchClosedAccountDetailsIfMissing,
} from '../../services/closedAccountCbs';
import { downloadBlob } from '../../utils/export';
import { formatBDT, formatDate, formatDateTime } from '../../utils/format';
import { assignedRmOptions, matchesAssignedRm } from '../../utils/rmFilter';
import { loanDetailsPath } from '../../components/monitoring/links';
import { RmDetailsCell } from '../../components/loan/RmDetails';

export function ClosedAccountDetailsPanel({ loan, onFetched }: { loan: Loan; onFetched?: () => void }) {
  const toast = useToast();
  const details = loan.closedAccountDetails;

  useEffect(() => {
    if (loan.status !== 'Closed' || loan.closedAccountDetails) return;
    try {
      fetchClosedAccountDetailsIfMissing(loan.id);
    } catch {
      // The panel keeps the manual fetch action when the automatic CBS fetch cannot run.
    }
  }, [loan.id, loan.status, loan.closedAccountDetails]);
  const fetchOne = () => {
    try {
      const next = fetchClosedAccountDetails(loan.id);
      toast.success('Closed account details fetched', `${loan.accountNo} details were retrieved from the CBS API (${next.cbsRef}).`);
      onFetched?.();
    } catch (e) {
      toast.error('CBS closed-account details not fetched', (e as Error).message);
    }
  };

  if (loan.status !== 'Closed') return null;

  return (
    <div className="card p-4" data-closed-account-details="">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="section-title">Closed account details</h3>
          <p className="mt-1 text-xs text-slate-500">Fetched from the modified CBS API. Closure date, recovery, security release and NOC come from that response.</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={fetchOne}>
          <Landmark size={14} /> {details ? 'Refresh from CBS' : 'Fetch from CBS'}
        </button>
      </div>
      {!details ? (
        <p className="mt-3 text-xs text-slate-500">Closed-account details have not been fetched from CBS yet.</p>
      ) : (
        <ClosedDetailsGrid details={details} history={loan.closedAccountFetchHistory} />
      )}
    </div>
  );
}

function ClosedDetailsGrid({ details, history }: { details: ClosedAccountDetails; history?: Loan['closedAccountFetchHistory'] }) {
  const rows: [string, string][] = [
    ['CBS status', details.cbsStatus],
    ['CIF', details.cif || '—'],
    ['Closure date', formatDate(details.closureDate)],
    ['Closure mode', details.closureMode],
    ['Closure reason', details.closureReason],
    ['Closure reference', details.closureReference],
    ['Closed at branch', details.closedAtBranch],
    ['Outstanding at closure', formatBDT(details.outstandingAtClosure)],
    ['Final recovery amount', formatBDT(details.finalRecoveryAmount)],
    ['Total recovered', formatBDT(details.totalRecovered)],
    ['Last payment', details.lastPaymentDate ? `${formatDate(details.lastPaymentDate)}${details.lastPaymentAmount != null ? ` · ${formatBDT(details.lastPaymentAmount)}` : ''}` : '—'],
    ['Security released', details.securityReleased ? `Yes${details.securityReleaseDate ? ` · ${formatDate(details.securityReleaseDate)}` : ''}` : 'No'],
    ['Lien released', details.lienReleased ? 'Yes' : 'No'],
    ['NOC issued', details.nocIssued ? `Yes · ${details.nocReference ?? ''} · ${formatDate(details.nocDate)}` : 'No'],
    ['Product / sub-product', `${details.product} · ${details.subProduct}`],
    ['Sanction amount', formatBDT(details.sanctionAmount)],
    ['Disbursement date', formatDate(details.disbursementDate)],
    ['Maturity date', formatDate(details.maturityDate)],
    ['CBS reference', details.cbsRef],
    ['Fetched', `${formatDateTime(details.fetchedAt)} · ${details.source}`],
    ['API', details.apiVersion],
  ];
  return (
    <div className="mt-3">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(([label, value]) => (
          <div key={label} className="rounded-md border border-slate-100 px-2.5 py-1.5">
            <dt className="text-[11px] text-slate-500">{label}</dt>
            <dd className="text-[13px] font-medium text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
      {details.completedFields.length > 0 && (
        <p className="mt-2 text-[11px] text-slate-500">Modified CBS mapping completed: {details.completedFields.join(', ')}.</p>
      )}
      {!!history?.length && (
        <p className="mt-1 text-[11px] text-slate-500">Fetch history: {history.map((h) => `${formatDateTime(h.fetchedAt)} by ${h.fetchedBy}`).join(' · ')}</p>
      )}
    </div>
  );
}

export function ClosedAccountsTab() {
  const toast = useToast();
  const loans = useVisibleLoans();
  const rms = useCollection('rms');
  const refs = useRefs();
  const [rmFilter, setRmFilter] = useState('');
  const [query, setQuery] = useState('');
  const [accountLookup, setAccountLookup] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const closed = useMemo(
    () => loans.filter((l) => l.status === 'Closed'),
    [loans, tick],
  );
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return closed.filter((l) => {
      if (!matchesAssignedRm(l.rmId, rmFilter)) return false;
      if (!q) return true;
      const d = l.closedAccountDetails;
      return `${l.accountNo} ${refs.customerName(l.customerId)} ${refs.customers.get(l.customerId)?.cif ?? ''} ${d?.closureReference ?? ''} ${d?.cbsRef ?? ''}`.toLowerCase().includes(q);
    });
  }, [closed, rmFilter, query, refs]);

  const status = closedAccountCbsStatus();
  const open = rows.find((l) => l.id === openId) ?? closed.find((l) => l.id === openId);

  const fetchAll = () => {
    try {
      const result = fetchAllClosedAccountDetails();
      setTick((n) => n + 1);
      if (result.failed.length) toast.error('Some closed accounts were not fetched', `${result.fetched} fetched, ${result.failed.length} failed.`);
      else toast.success('Closed account details fetched', `${result.fetched} closed account(s) were retrieved from the CBS API.`);
    } catch (e) {
      toast.error('CBS closed-account details not fetched', (e as Error).message);
    }
  };

  const fetchByAccount = () => {
    try {
      const details = fetchClosedAccountDetailsByAccountNo(accountLookup);
      const loan = loans.find((l) => l.accountNo.toUpperCase() === details.accountNo.toUpperCase());
      if (loan) setOpenId(loan.id);
      setTick((n) => n + 1);
      toast.success('Closed account details fetched', `${details.accountNo} details were retrieved from the CBS API (${details.cbsRef}).`);
    } catch (e) {
      toast.error('CBS closed-account details not fetched', (e as Error).message);
    }
  };

  const fetchOne = (loan: Loan) => {
    try {
      fetchClosedAccountDetails(loan.id);
      setOpenId(loan.id);
      setTick((n) => n + 1);
      toast.success('Closed account details fetched', `${loan.accountNo} details were retrieved from the CBS API.`);
    } catch (e) {
      toast.error('CBS closed-account details not fetched', (e as Error).message);
    }
  };

  const exportRows = () => {
    const header = ['AccountNo', 'CIF', 'Borrower', 'ClosureDate', 'ClosureMode', 'ClosureReason', 'FinalRecovery', 'TotalRecovered', 'SecurityReleased', 'NocReference', 'CbsRef', 'FetchedAt'];
    const lines = [header.join(',')];
    rows.forEach((l) => {
      const d = l.closedAccountDetails;
      lines.push([
        l.accountNo,
        refs.customers.get(l.customerId)?.cif ?? '',
        `"${refs.customerName(l.customerId).replace(/"/g, '""')}"`,
        d?.closureDate ?? '',
        d?.closureMode ?? '',
        `"${(d?.closureReason ?? '').replace(/"/g, '""')}"`,
        d?.finalRecoveryAmount ?? '',
        d?.totalRecovered ?? '',
        d ? (d.securityReleased ? 'Yes' : 'No') : '',
        d?.nocReference ?? '',
        d?.cbsRef ?? '',
        d?.fetchedAt ?? '',
      ].join(','));
    });
    downloadBlob('\ufeff' + lines.join('\r\n'), 'closed_account_details.csv', 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4" data-closed-accounts="">
      <div className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="section-title">CBS API Modification for Closed Account Details</h3>
            <p className="mt-1 max-w-4xl text-xs text-slate-500">
              Closed account details are integrated by fetching them from the modified CBS API. The response includes closure date, reason, recovery, security release and NOC for each closed account.
            </p>
            <p className="mt-2 text-xs text-slate-700">{status.summary}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={fetchAll}><RefreshCw size={14} /> Fetch all from CBS</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={exportRows}><Download size={14} /> Export details</button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          {CLOSED_ACCOUNT_CBS_FIELDS.map((f) => <span key={f} className="rounded bg-navy-50 px-1.5 py-px text-[11px] font-medium text-navy-700">{f}</span>)}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600">
            RM
            <select className="input mt-1 block min-w-[180px]" value={rmFilter} onChange={(e) => setRmFilter(e.target.value)} aria-label="Filter closed accounts by assigned RM">
              <option value="">All</option>
              {assignedRmOptions(rms).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600">
            Account number
            <input className="input mt-1 block w-[200px]" value={accountLookup} onChange={(e) => setAccountLookup(e.target.value)} placeholder="e.g. 1001-112-45019" aria-label="Closed account number for CBS fetch" />
          </label>
          <button type="button" className="btn btn-secondary btn-sm" onClick={fetchByAccount}><Landmark size={14} /> Fetch account from CBS</button>
          <label className="text-xs text-slate-600">
            Search
            <input className="input mt-1 block w-[240px]" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Account, CIF, borrower, CBS ref" aria-label="Search closed accounts" />
          </label>
        </div>
      </div>

      <div className="card p-4">
        <h3 className="section-title">Closed accounts</h3>
        <p className="mt-1 text-xs text-slate-500">{rows.length} closed account(s) in this view.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-1.5">Account</th>
                <th className="px-2 py-1.5">Borrower</th>
                <th className="px-2 py-1.5">CIF</th>
                <th className="px-2 py-1.5">RM</th>
                <th className="px-2 py-1.5">Closure date</th>
                <th className="px-2 py-1.5">Mode</th>
                <th className="px-2 py-1.5 text-right">Final recovery</th>
                <th className="px-2 py-1.5">NOC</th>
                <th className="px-2 py-1.5">CBS details</th>
                <th className="px-2 py-1.5"></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td className="px-2 py-4 text-slate-500" colSpan={10}>No closed accounts in this view.</td></tr>}
              {rows.map((l) => {
                const d = l.closedAccountDetails;
                return (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="px-2 py-1.5"><Link className="font-medium text-navy-700 hover:underline" to={loanDetailsPath(l.id)}>{l.accountNo}</Link><div className="mt-0.5"><StatusBadge status={l.status} /></div></td>
                    <td className="px-2 py-1.5">{refs.customerName(l.customerId)}</td>
                    <td className="px-2 py-1.5">{refs.customers.get(l.customerId)?.cif ?? '—'}</td>
                    <td className="px-2 py-1.5"><RmDetailsCell rmId={l.rmId} /></td>
                    <td className="px-2 py-1.5">{d ? formatDate(d.closureDate) : '—'}</td>
                    <td className="px-2 py-1.5">{d?.closureMode ?? '—'}</td>
                    <td className="px-2 py-1.5 text-right">{d ? formatBDT(d.finalRecoveryAmount) : '—'}</td>
                    <td className="px-2 py-1.5">{d?.nocReference ?? '—'}</td>
                    <td className="px-2 py-1.5">{d ? 'Fetched from CBS' : 'Not fetched'}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => fetchOne(l)}><Landmark size={13} /> Fetch from CBS</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenId(l.id)}>View details</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {open && (
          <div className="mt-3">
            <div className="mb-1 text-xs font-semibold text-slate-700">{open.accountNo} · {refs.customerName(open.customerId)}</div>
            {open.closedAccountDetails
              ? <ClosedDetailsGrid details={open.closedAccountDetails} history={open.closedAccountFetchHistory} />
              : <p className="text-xs text-slate-500">Fetch this account from CBS to see the closed-account details.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
