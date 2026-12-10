import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Banknote, CalendarCheck, ChevronRight, ClipboardList, Footprints, History, MessageSquare, MoreHorizontal, Pencil, PhoneCall, Plus, Printer, RefreshCw, UserCheck } from 'lucide-react';
import type { EarlyWarning, Loan } from '../../types';
import { PageHeader } from '../../components/common/PageHeader';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/States';
import { Tabs, useTabParam, type TabDef } from '../../components/common/Tabs';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { DetailGrid } from '../../components/modals/DetailDrawer';
import { FormModal } from '../../components/modals/FormModal';
import { useCollection, useRefs } from '../../hooks/useData';
import { useCanAccessLoan } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import { ageingBucket } from '../../utils/classification';
import { formatBDT, formatDate, formatDateTime, formatNumber, timeAgo } from '../../utils/format';
import { inMonth, MonthFilter, monthTitle, monthsFrom } from '../../components/common/MonthFilter';
import { OverdueMonthMark, OverdueMonthStrip } from '../../components/common/OverdueMonthStrip';
import { overdueMonthMap, overdueMonthRowClass } from '../../utils/overdueMonths';
import { monthKey } from '../../utils/format';
import { calculatePTPKeptRatio } from '../../services/business';
import { getProvisionRate } from '../../services/derived';
import { reclassify } from '../../services/loanOps';
import { acknowledgeWarning } from '../../services/monitoringOps';
import { allocateLoans } from '../../services/rmOps';
import { getItem } from '../../services/storage';
import { cn } from '../../utils/cn';
import { resolveSubProduct } from '../../utils/subProduct';
import { RecordRecoveryModal } from './RecordRecoveryModal';
import { RmDetailsPanel } from '../../components/loan/RmDetails';
import { formatEID } from '../../utils/format';
import { ClosedAccountDetailsPanel } from './ClosedAccountsTab';
import { LoanDocumentsPanel } from '../../components/docs/LoanDocumentsPanel';
import { LoanFormModal } from './loanForm';
import { DpdHistoryPanel } from './DpdHistoryPanel';
import { SendSmsModal } from './SendSmsModal';
import { RecordCallModal } from '../ptp-calls/CallModals';

const TABS: TabDef[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'contract', label: 'Loan Contract' },
  { key: 'financial', label: 'Financial Details' },
  { key: 'borrower', label: 'Borrower Information' },
  { key: 'collateral', label: 'Collateral & Security' },
  { key: 'recoveries', label: 'Recovery Activities' },
  { key: 'ptp', label: 'PTP & Calls' },
  { key: 'legal', label: 'Legal Cases' },
  { key: 'documents', label: 'Documents' },
  { key: 'settlement', label: 'Settlement' },
  { key: 'audit', label: 'Audit History' },
];

function Money({ label, value, op, strong, tone }: { label: string; value: number; op?: string; strong?: boolean; tone?: 'red' }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
      <span className={cn('text-slate-600', strong && 'font-semibold text-slate-800')}>{op && <span className="mr-1.5 inline-block w-3 text-center font-bold text-slate-400">{op}</span>}{label}</span>
      <span className={cn('tabular-nums', strong ? 'font-bold text-navy-900' : 'text-slate-800', tone === 'red' && 'text-red-600')}>{formatBDT(value)}</span>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <h3 className="section-title min-w-0">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function SimpleTable<T extends { id: string }>({ rows, cols, empty, rowClassName }: { rows: T[]; cols: { header: string; cell: (r: T) => ReactNode; right?: boolean }[]; empty: string; rowClassName?: (row: T) => string | undefined }) {
  if (!rows.length) return <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-max border-collapse">
        <thead><tr>{cols.map((c) => <th key={c.header} className={cn('th', c.right && 'text-right')}>{c.header}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className={cn('hover:bg-slate-50', rowClassName?.(r))}>{cols.map((c) => <td key={c.header} className={cn('td', c.right && 'text-right tabular-nums')}>{c.cell(r)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Loan Account Details page – one loan joined with every module through its id. */
export function LoanDetailsPage() {
  const { loanId = '' } = useParams();
  const refs = useRefs();
  const toast = useToast();
  const allowed = useCanAccessLoan(loanId);
  const loan = allowed ? (refs.loans.get(loanId) ?? getItem('loans', loanId)) : undefined;
  const exists = Boolean(getItem('loans', loanId));
  const [tab, setTab] = useTabParam(TABS, 'overview');
  const [recoverFor, setRecoverFor] = useState<Loan | null>(null);
  const [formTarget, setFormTarget] = useState<Loan | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [recoveryMonth, setRecoveryMonth] = useState('');

  const ptps = useCollection('ptps');
  const calls = useCollection('calls');
  const visits = useCollection('visits');
  const rms = useCollection('rms');
  const recoveries = useCollection('recoveries');
  const collaterals = useCollection('collaterals');
  const cases = useCollection('legal_cases');
  const notices = useCollection('legal_notices');
  const docs = useCollection('documents');
  const settlements = useCollection('settlements');
  const writeOffs = useCollection('write_offs');
  const restructurings = useCollection('restructurings');
  const rescheduledInputs = useCollection('rescheduled_loan_inputs');
  const warnings = useCollection('early_warnings');
  const audits = useCollection('audit_logs');
  const comm = useCollection('comm_logs');
  const dpdHistory = useCollection('dpd_history');

  const d = useMemo(() => {
    const by = <T extends { loanId: string }>(a: T[]) => a.filter((x) => x.loanId === loanId);
    return {
      ptps: by(ptps).sort((a, b) => (a.promisedDate < b.promisedDate ? 1 : -1)),
      calls: by(calls).sort((a, b) => (a.callDate < b.callDate ? 1 : -1)),
      visits: by(visits).sort((a, b) => (a.visitDate < b.visitDate ? 1 : -1)),
      recoveries: by(recoveries).sort((a, b) => (a.date < b.date ? 1 : -1)),
      collaterals: by(collaterals),
      cases: by(cases),
      notices: by(notices),
      docs: docs.filter((x) => x.loanId === loanId),
      settlements: by(settlements),
      writeOffs: by(writeOffs),
      restructurings: by(restructurings),
      rescheduledInputs: by(rescheduledInputs).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      warnings: by(warnings).filter((w) => w.status !== 'Resolved').sort((a, b) => (a.severity < b.severity ? -1 : 1)),
      comm: by(comm),
    };
  }, [loanId, ptps, calls, visits, recoveries, collaterals, cases, notices, docs, settlements, writeOffs, restructurings, rescheduledInputs, warnings, comm]);

  if (!allowed || !loan) {
    return (
      <div>
        <PageHeader title={exists && !allowed ? 'Access restricted' : 'Loan account not found'} description={exists && !allowed ? 'This account is not assigned to your portfolio.' : `No loan with id "${loanId}" exists in LocalStorage.`} />
        <div className="card"><EmptyState title={exists && !allowed ? 'Not in your portfolio' : 'Loan not found'} message={exists && !allowed ? 'Recovery Managers can only open accounts assigned to them.' : 'It may have been deleted, or the link is outdated.'} action={<Link to="/loan-monitoring?tab=accounts" className="btn btn-primary btn-sm">Back to loan accounts</Link>} /></div>
      </div>
    );
  }

  const cust = refs.customers.get(loan.customerId);
  const rm = refs.rms.get(loan.rmId);
  const kept = calculatePTPKeptRatio(d.ptps);
  const collected = d.recoveries.reduce((s, r) => s + r.amount, 0);
  const recoveryMonths = monthsFrom(d.recoveries.map((r) => r.date));
  const monthRecoveries = d.recoveries.filter((r) => inMonth(r.date, recoveryMonth));
  const monthCollected = monthRecoveries.reduce((s, r) => s + r.amount, 0);
  const held = d.collaterals.filter((c) => c.status === 'Held' || c.status === 'Under Auction');
  const fsv = held.reduce((s, c) => s + c.forcedSaleValue, 0);
  const mv = held.reduce((s, c) => s + c.marketValue, 0);
  const provisionRate = getProvisionRate(loan.classification);
  const related = audits.filter((a) => a.entityId === loan.id || a.description.includes(loan.accountNo)).sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1)).slice(0, 40);
  const counts: Record<string, number> = { collateral: d.collaterals.length, recoveries: d.recoveries.length, ptp: d.ptps.length + d.calls.length + d.visits.length, legal: d.cases.length + d.notices.length, documents: d.docs.length, settlement: d.settlements.length + d.writeOffs.length + d.restructurings.length };
  const tabs = TABS.map((t) => (counts[t.key] !== undefined ? { ...t, count: counts[t.key] } : t));

  const recalc = () => {
    const before = loan.classification;
    reclassify(loan) ? toast.success('Classification updated', `${loan.accountNo}: ${before} → recalculated from DPD ${loan.dpd}`) : toast.info('Recalculated', 'All derived fields are up to date; classification unchanged.');
  };

  const panels: Record<string, ReactNode> = {
    overview: (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Section title="Delinquency & classification">
            <dl className="space-y-1.5 text-[13px]">
              {[
                ['Current DPD', <b key="d" className={cn(loan.dpd >= 90 ? 'text-red-600' : loan.dpd >= 30 ? 'text-amber-600' : '')}>{loan.dpd} days</b>],
                ['DPD bucket', `${ageingBucket(loan.dpd)} days`],
                ['Classification', <StatusBadge key="c" status={loan.classification} />],
                ['Worst class (12 m)', <StatusBadge key="h" status={loan.historicalClassification} />],
                ['Peak DPD (12 m)', `${loan.peakDpd} days`],
                ['Overdue since', formatDate(loan.oldestUnpaidDueDate)],
                ['Overdue installments', `${loan.overdueInstallments} (${loan.installmentFrequency})`],
                ['Recovery status', <StatusBadge key="r" status={loan.recoveryStatus} />],
              ].map(([k, v], i) => <div key={i} className="flex items-center justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right">{v}</dd></div>)}
            </dl>
          </Section>
          <Section title="Key facts">
            <dl className="space-y-1.5 text-[13px]">
              {[
                ['Product', `${loan.product}${loan.retailType ? ` · ${loan.retailType}` : ''}`],
                ['Sub-product', resolveSubProduct(loan)],
                ['Branch / region', `${refs.branchName(loan.branchId)} / ${refs.branchRegionName(loan.branchId)}`],
                ['Recovery manager', rm ? `${rm.name} · ${formatEID(rm.employeeId)}` : 'Unassigned'],
                ['Relationship officer', loan.relationshipOfficer || '—'],
                ['Monitoring officer', refs.userName(loan.monitoringOfficerId)],
                ['Expiry date', formatDate(loan.maturityDate)],
                ['Last payment', formatDate(loan.lastPaymentDate)],
                ['Total collected', formatBDT(collected)],
              ].map(([k, v], i) => <div key={i} className="flex items-center justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-800">{v}</dd></div>)}
            </dl>
          </Section>
          <Section title={`Early warnings (${d.warnings.length})`}>
            {d.warnings.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">No active early-warning alerts for this account.</p> : (
              <ul className="space-y-2">
                {d.warnings.map((w: EarlyWarning) => (
                  <li key={w.id} className="rounded-md border border-slate-200 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2"><span className="font-semibold text-slate-800">{w.ruleName}</span><StatusBadge status={w.severity} /></div>
                    <p className="mt-0.5 text-slate-500">{w.message}</p>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400"><span>Raised {formatDate(w.raisedOn)} · {w.status}</span>{w.status === 'Open' && <button className="font-medium text-navy-600 hover:underline" onClick={() => { acknowledgeWarning(w.id, ''); toast.success('Alert acknowledged', w.ruleName); }}>Acknowledge</button>}</div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <RmDetailsPanel rmId={loan.rmId} />
        <DpdHistoryPanel key={loan.id} initialLoanId={loan.id} fixed />
        <ClosedAccountDetailsPanel loan={loan} />
      </div>
    ),

    contract: (
      <Section title="Loan contract">
        <DetailGrid
          items={[
            { label: 'Loan account no.', value: loan.accountNo },
            { label: 'Record ID', value: loan.id },
            { label: 'Loan product', value: loan.product },
            { label: 'Sub-product', value: resolveSubProduct(loan) },
            { label: 'Loan status', value: <StatusBadge status={loan.status} /> },
            { label: 'Sanction date', value: formatDate(loan.sanctionDate) },
            { label: 'Sanctioned amount', value: formatBDT(loan.sanctionAmount) },
            { label: 'Disbursement date', value: formatDate(loan.disbursementDate) },
            { label: 'Disbursed amount', value: formatBDT(loan.disbursementAmount) },
            { label: 'Expiry date', value: formatDate(loan.maturityDate) },
            { label: 'Tenure', value: `${loan.tenureMonths} months` },
            { label: 'Interest rate (p.a.)', value: `${loan.interestRate}%` },
            { label: 'Installment', value: `${formatBDT(loan.emi)} · ${loan.installmentFrequency}` },
            { label: 'Branch', value: refs.branchName(loan.branchId) },
            { label: 'Recovery Manager', value: rm ? `${rm.name} · ${formatEID(rm.employeeId)} · ${rm.designation} · ${rm.phone}` : 'Unassigned' },
            { label: 'Relationship officer', value: loan.relationshipOfficer || '—' },
            { label: 'monitoring officer', value: refs.userName(loan.monitoringOfficerId) },
            { label: 'Created', value: formatDateTime(loan.createdAt) },
            { label: 'Last updated', value: `${formatDateTime(loan.updatedAt)} (${timeAgo(loan.updatedAt)})` },
            ...(loan.status === 'Closed' ? [
              { label: 'CBS closure date', value: loan.closedAccountDetails ? formatDate(loan.closedAccountDetails.closureDate) : 'Not fetched from CBS' },
              { label: 'CBS closure mode', value: loan.closedAccountDetails?.closureMode ?? 'Not fetched from CBS' },
              { label: 'CBS closure reference', value: loan.closedAccountDetails?.closureReference ?? 'Not fetched from CBS' },
            ] : []),
          ]}
        />
      </Section>
    ),

    financial: (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Balance build-up">
          <Money label="Principal outstanding" value={loan.principalOutstanding} />
          <Money label="Interest" value={loan.interest} op="+" />
          <Money label="Penal interest" value={loan.penalInterest} op="+" />
          <Money label="Charges" value={loan.charges} op="+" />
          <div className="my-1 border-t border-slate-200" />
          <Money label="Total outstanding" value={loan.outstanding} op="=" strong />
          <Money label="Unapplied interest" value={loan.unappliedInterest} op="+" />
          <div className="my-1 border-t-2 border-navy-200" />
          <Money label="Total claim" value={loan.totalClaim} op="=" strong />
          <p className="mt-2 text-[11px] text-slate-500">Interest suspense ({formatBDT(loan.interestSuspense)}) is a memo balance and is not part of the claim.</p>
        </Section>
        <Section title="Overdue, provision & security">
          <Money label="Overdue amount" value={loan.overdue} tone={loan.overdue > 0 ? 'red' : undefined} strong />
          <Money label="Due amount (current installment)" value={loan.dueAmount} />
          <Money label="Installment credit carried" value={loan.installmentCredit} />
          <Money label={`Provision required (${provisionRate}% · ${loan.classification})`} value={Math.round((loan.outstanding * provisionRate) / 100)} />
          <Money label="Market value of held security" value={mv} />
          <Money label="Forced-sale value (FSV)" value={fsv} />
          <div className="flex items-center justify-between py-1.5 text-[13px]"><span className="text-slate-600">FSV cover of total outstanding</span><b className={cn(fsv >= loan.outstanding ? 'text-emerald-600' : 'text-red-600')}>{loan.outstanding ? `${((fsv / loan.outstanding) * 100).toFixed(0)}%` : '—'}</b></div>
          <Money label="Total recovered to date" value={collected} />
        </Section>
      </div>
    ),

    borrower: (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section title="Borrower information">
            {cust ? (
              <DetailGrid
                items={[
                  { label: 'Borrower name', value: <Link to={`/documentation/borrowers/${cust.id}`} className="font-medium text-navy-700 hover:underline">{cust.name} – profile &amp; 360° view</Link> },
                  { label: 'CIF', value: cust.cif },
                  { label: 'Borrower type', value: `${cust.borrowerType}${cust.retailType ? ` · ${cust.retailType}` : ''}` },
                  { label: 'Risk grade', value: <StatusBadge status={cust.riskGrade} /> },
                  { label: 'Business / company', value: cust.businessName },
                  { label: 'Business type', value: cust.businessType },
                  { label: 'Contact person', value: cust.contactPerson || '—' },
                  { label: 'Mobile', value: cust.phone },
                  { label: 'Email', value: cust.email || '—' },
                  { label: 'NID', value: cust.nid },
                  { label: 'TIN', value: cust.tin || '—' },
                  { label: 'Home branch', value: refs.branchName(cust.branchId) },
                  { label: 'District / division', value: `${cust.district} / ${cust.division}` },
                  { label: 'Address', value: cust.address, wide: true },
                ]}
              />
            ) : <p className="text-xs text-slate-400">Borrower record missing.</p>}
          </Section>
        </div>
        <Section title="Other loans of this borrower">
          <ul className="divide-y divide-slate-100 text-xs">
            {[...refs.loans.values()].filter((l) => l.customerId === loan.customerId).map((l) => (
              <li key={l.id}>
                <Link to={`/loan-monitoring/loans/${l.id}`} className={cn('flex items-center justify-between gap-2 py-2 hover:bg-slate-50', l.id === loan.id && 'font-semibold')}>
                  <div><div className="text-navy-800">{l.accountNo}{l.id === loan.id && ' (this)'}</div><div className="text-slate-500">{l.product} · {l.dpd} DPD</div></div>
                  <div className="text-right"><div>{formatBDT(l.totalClaim)}</div><StatusBadge status={l.classification} /></div>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    ),

    collateral: (
      <Section title="Collateral & security" action={<Link to="/collateral" className="text-xs font-medium text-navy-600 hover:underline">Collateral module</Link>}>
        <p className="mb-3 text-xs text-slate-500">{loan.collateralSummary || 'No collateral recorded'}</p>
        <SimpleTable
          rows={d.collaterals}
          empty="No collateral is linked to this account (unsecured)."
          cols={[
            { header: 'Type', cell: (c) => <div><Link to={`/collateral/securities/${c.id}`} className="font-medium text-navy-700 hover:underline">{c.id} · {c.type}</Link><div className="text-[11px] text-slate-500">{c.mortgageType}</div></div> },
            { header: 'Description', cell: (c) => <span className="block max-w-[260px] whitespace-normal text-xs">{c.description}</span> },
            { header: 'Owner', cell: (c) => c.ownerName },
            { header: 'Market value', right: true, cell: (c) => formatBDT(c.marketValue) },
            { header: 'FSV', right: true, cell: (c) => formatBDT(c.forcedSaleValue) },
            { header: 'Valuation', cell: (c) => formatDate(c.valuationDate) },
            { header: 'Lien', cell: (c) => <StatusBadge status={c.lienStatus} /> },
            { header: 'Insurance expiry', cell: (c) => <span className={c.insuranceExpiry && c.insuranceExpiry < new Date().toISOString().slice(0, 10) ? 'font-medium text-red-600' : ''}>{formatDate(c.insuranceExpiry)}</span> },
            { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
          ]}
        />
      </Section>
    ),

    recoveries: (
      <Section
        title={`Recovery activities · ${formatBDT(collected)} collected`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <MonthFilter value={recoveryMonth} months={recoveryMonths} onChange={setRecoveryMonth} />
            <button className="btn btn-primary btn-sm" disabled={loan.outstanding <= 0} onClick={() => setRecoverFor(loan)}><Plus size={14} /> Record recovery</button>
          </div>
        }
      >
        {recoveryMonth && (
          <p className="mb-2 text-xs text-slate-500">
            {monthRecoveries.length} collection{monthRecoveries.length === 1 ? '' : 's'} in {monthTitle(recoveryMonth)} · {formatBDT(monthCollected)}
          </p>
        )}
        <SimpleTable
          rows={monthRecoveries}
          empty="No recoveries recorded yet."
          cols={[
            { header: 'Date', cell: (r) => formatDate(r.date) },
            { header: 'Amount', right: true, cell: (r) => <b className="text-emerald-700">{formatBDT(r.amount)}</b> },
            { header: 'Mode', cell: (r) => r.mode },
            { header: 'Source', cell: (r) => r.source ?? 'Collection' },
            { header: 'Reference', cell: (r) => r.reference },
            { header: 'Recovery manager', cell: (r) => refs.rmName(r.rmId) },
            { header: 'Applied to (charges / penal / interest / principal)', cell: (r) => (r.allocation ? <span className="text-xs text-slate-600">{[r.allocation.charges, r.allocation.penalInterest, r.allocation.interest, r.allocation.principal].map((n) => formatNumber(Math.round(n))).join(' / ')}</span> : '—') },
            { header: 'Remarks', cell: (r) => <span className="block max-w-[220px] truncate text-xs text-slate-500" title={r.remarks}>{r.remarks || '—'}</span> },
          ]}
        />
      </Section>
    ),

    ptp: (
      <div className="space-y-4">
        <div className="no-print flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <span className="text-xs font-semibold text-navy-800">Recovery workflow quick actions:</span>
          <button className="btn btn-secondary btn-sm" onClick={() => setAssignOpen(true)}><UserCheck size={13} /> Assign RM</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setCallOpen(true)}><PhoneCall size={13} /> Log call</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setSmsOpen(true)}><MessageSquare size={13} /> Send SMS</button>
          <Link to={`/ptp-calls?tab=new&loan=${loan.id}`} className="btn btn-secondary btn-sm"><CalendarCheck size={13} /> Record PTP</Link>
          <Link to={`/rm-performance?tab=tasks&loan=${loan.id}&new=1`} className="btn btn-secondary btn-sm"><ClipboardList size={13} /> New task</Link>
          <Link to={`/rm-performance?tab=visits&loan=${loan.id}&new=1`} className="btn btn-secondary btn-sm"><Footprints size={13} /> Schedule visit</Link>
          <Link to={`/documentation/borrowers/${loan.customerId}?tab=timeline`} className="btn btn-ghost btn-sm ml-auto"><History size={13} /> Recovery timeline</Link>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[['PTPs given', kept.total], ['Closed / pending', `${kept.closed} / ${kept.pending}`], ['Kept ratio', kept.closed ? `${kept.keptRatioPct.toFixed(0)}%` : '—'], ['Paid ÷ promised', kept.promised ? `${kept.amountRatioPct.toFixed(0)}%` : '—']].map(([l, v]) => (
            <div key={l as string} className="card p-3"><div className="text-[11px] text-slate-500">{l}</div><div className="text-lg font-semibold text-navy-900">{v}</div></div>
          ))}
        </div>
        <Section title="Promises to pay" action={<div className="flex gap-3"><Link to={`/ptp-calls?tab=new&loan=${loan.id}`} className="text-xs font-medium text-navy-600 hover:underline">+ New PTP</Link><Link to="/ptp-calls?tab=list" className="text-xs font-medium text-navy-600 hover:underline">PTP module</Link></div>}>
          <SimpleTable rows={d.ptps} empty="No promises to pay recorded." cols={[
            { header: 'Promised date', cell: (p) => formatDate(p.promisedDate) },
            { header: 'Promised', right: true, cell: (p) => formatBDT(p.promisedAmount) },
            { header: 'Paid', right: true, cell: (p) => formatBDT(p.paidAmount) },
            { header: 'Mode', cell: (p) => p.mode },
            { header: 'RM', cell: (p) => refs.rmName(p.rmId) },
            { header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
            { header: 'Remarks', cell: (p) => <span className="block max-w-[220px] truncate text-xs text-slate-500">{p.remarks || '—'}</span> },
          ]} />
        </Section>
        <Section title="Calls">
          <SimpleTable rows={d.calls.slice(0, 15)} empty="No calls logged." cols={[
            { header: 'When', cell: (c) => formatDateTime(c.callDate) },
            { header: 'Direction', cell: (c) => c.direction },
            { header: 'Outcome', cell: (c) => <StatusBadge status={c.outcome} /> },
            { header: 'Duration', right: true, cell: (c) => `${Math.round(c.durationSec / 60)} min` },
            { header: 'RM', cell: (c) => refs.rmName(c.rmId) },
            { header: 'Notes', cell: (c) => <span className="block max-w-[260px] truncate text-xs text-slate-500">{c.notes || '—'}</span> },
          ]} />
        </Section>
        <Section title="Field visits">
          <SimpleTable rows={d.visits.slice(0, 15)} empty="No visits recorded." cols={[
            { header: 'Date', cell: (v) => formatDate(v.visitDate) },
            { header: 'Purpose', cell: (v) => v.purpose },
            { header: 'Outcome', cell: (v) => v.outcome },
            { header: 'GPS', cell: (v) => <StatusBadge status={v.gpsVerified} /> },
            { header: 'RM', cell: (v) => refs.rmName(v.rmId) },
            { header: 'Status', cell: (v) => <StatusBadge status={v.status} /> },
          ]} />
        </Section>
      </div>
    ),

    legal: (
      <div className="space-y-4">
        <Section title="Legal cases" action={<Link to="/legal" className="text-xs font-medium text-navy-600 hover:underline">Legal module</Link>}>
          <SimpleTable rows={d.cases} empty="No legal case has been filed for this account." cols={[
            { header: 'Case no.', cell: (c) => <Link to={`/legal/cases/${c.id}`} className="font-semibold text-navy-700 hover:underline">{c.caseNo}</Link> },
            { header: 'Type', cell: (c) => c.caseType },
            { header: 'Court', cell: (c) => c.court },
            { header: 'Filed', cell: (c) => formatDate(c.filingDate) },
            { header: 'Stage', cell: (c) => <StatusBadge status={c.stage} /> },
            { header: 'Claim', right: true, cell: (c) => formatBDT(c.claimAmount) },
            { header: 'Next hearing', cell: (c) => formatDate(c.nextHearingDate) },
            { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
          ]} />
        </Section>
        <Section title="Legal notices">
          <SimpleTable rows={d.notices} empty="No legal notice issued." cols={[
            { header: 'Notice', cell: (n) => n.noticeType },
            { header: 'Issued', cell: (n) => formatDate(n.issuedDate) },
            { header: 'Due', cell: (n) => formatDate(n.dueDate) },
            { header: 'Lawyer', cell: (n) => n.lawyer },
            { header: 'Delivery', cell: (n) => <StatusBadge status={n.deliveryStatus} /> },
          ]} />
        </Section>
      </div>
    ),

    documents: (
      <Section title="Documents" action={<Link to={`/documentation/borrowers/${loan.customerId}?tab=documents`} className="text-xs font-medium text-navy-600 hover:underline">Borrower documents</Link>}>
        <LoanDocumentsPanel loan={loan} docs={d.docs} />
      </Section>
    ),

    settlement: (
      <div className="space-y-4">
        <Section title="Settlement proposals" action={<Link to="/settlement" className="text-xs font-medium text-navy-600 hover:underline">Settlement module</Link>}>
          <SimpleTable rows={d.settlements} empty="No settlement proposal." cols={[
            { header: 'Proposed', cell: (s) => formatDate(s.proposedDate) },
            { header: 'Outstanding then', right: true, cell: (s) => formatBDT(s.outstandingAtProposal) },
            { header: 'Interest waiver', right: true, cell: (s) => formatBDT(s.interestWaiver) },
            { header: 'Penalty waiver', right: true, cell: (s) => formatBDT(s.penaltyWaiver) },
            { header: 'Settlement amount', right: true, cell: (s) => <b>{formatBDT(s.settlementAmount)}</b> },
            { header: 'Paid', right: true, cell: (s) => formatBDT(s.paidAmount) },
            { header: 'Status', cell: (s) => <StatusBadge status={s.status} /> },
          ]} />
        </Section>
        <Section title="Rescheduling / restructuring">
          <SimpleTable rows={d.restructurings} empty="No rescheduling request." cols={[
            { header: 'Type', cell: (r) => r.type },
            { header: 'Requested', cell: (r) => formatDate(r.requestDate) },
            { header: 'Down payment', right: true, cell: (r) => `${r.downPaymentPct}%` },
            { header: 'New tenure', right: true, cell: (r) => `${r.newTenureMonths} m` },
            { header: 'New rate', right: true, cell: (r) => `${r.newInterestRate}%` },
            { header: 'New installment', right: true, cell: (r) => formatBDT(r.newEmi) },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]} />
        </Section>
        <Section title="Manually entered rescheduled-loan data" action={<Link to="/restructuring?tab=manual-input" className="text-xs font-medium text-navy-600 hover:underline">Manual Input for Rescheduled Loans</Link>}>
          <SimpleTable rows={d.rescheduledInputs} empty="No manually uploaded rescheduled-loan data or CBS schedule is stored for this account." cols={[
            { header: 'Record', cell: (r) => r.id },
            { header: 'Source', cell: (r) => r.source },
            { header: 'Reschedule date', cell: (r) => formatDate(r.rescheduleDate) },
            { header: 'Tenure', right: true, cell: (r) => `${r.newTenureMonths} m` },
            { header: 'Rate', right: true, cell: (r) => `${r.newInterestRate}%` },
            { header: 'Installment', right: true, cell: (r) => formatBDT(r.newEmi) },
            { header: 'CBS schedule', cell: (r) => `${r.schedule.length} installment(s) · ${r.scheduleRef}` },
            { header: 'State', cell: (r) => <StatusBadge status={r.reversed ? 'Reversed' : r.kind === 'CBS schedule' ? 'CBS schedule' : 'Applied'} /> },
          ]} />
          {d.rescheduledInputs[0] && (
            <div className="mt-3 overflow-x-auto">
              <div className="mb-1 text-xs font-semibold text-slate-600">Latest CBS schedule · {d.rescheduledInputs[0].scheduleRef}</div>
              <table className="min-w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">No</th>
                    <th className="px-2 py-1.5">Due date</th>
                    <th className="px-2 py-1.5 text-right">Principal</th>
                    <th className="px-2 py-1.5 text-right">Interest</th>
                    <th className="px-2 py-1.5 text-right">Installment</th>
                    <th className="px-2 py-1.5 text-right">Balance after</th>
                    <th className="px-2 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rescheduledInputs[0].schedule.slice(0, 12).map((row) => (
                    <tr key={row.installmentNo} className={row.status === 'Overdue' ? 'border-t border-slate-100 bg-red-50' : 'border-t border-slate-100'}>
                      <td className="px-2 py-1">{row.installmentNo}</td>
                      <td className="px-2 py-1">{formatDate(row.dueDate)}</td>
                      <td className="px-2 py-1 text-right">{formatBDT(row.principal)}</td>
                      <td className="px-2 py-1 text-right">{formatBDT(row.interest)}</td>
                      <td className="px-2 py-1 text-right">{formatBDT(row.installmentAmount)}</td>
                      <td className="px-2 py-1 text-right">{formatBDT(row.balanceAfter)}</td>
                      <td className="px-2 py-1"><StatusBadge status={row.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {d.rescheduledInputs[0].schedule.length > 12 && <p className="mt-1 text-[11px] text-slate-500">Showing the first 12 of {d.rescheduledInputs[0].schedule.length} installments. The full schedule is on Manual Input for Rescheduled Loans.</p>}
            </div>
          )}
        </Section>
        <Section title="Write-off proposals">
          <SimpleTable rows={d.writeOffs} empty="No write-off proposal." cols={[
            { header: 'Proposed', cell: (w) => formatDate(w.proposedDate) },
            { header: 'Amount', right: true, cell: (w) => formatBDT(w.proposedAmount) },
            { header: 'Interest suspense', right: true, cell: (w) => formatBDT(w.interestSuspense) },
            { header: 'Provision held', right: true, cell: (w) => formatBDT(w.provisionHeld) },
            { header: 'Reason', cell: (w) => <span className="block max-w-[260px] truncate text-xs text-slate-500">{w.reason}</span> },
            { header: 'Status', cell: (w) => <StatusBadge status={w.status} /> },
          ]} />
        </Section>
      </div>
    ),

    audit: (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Field-level modification history"><AuditHistoryTimeline collection="loans" recordId={loan.id} /></Section>
        <Section title={`Activity log mentioning ${loan.accountNo}`}>
          {related.length === 0 ? <p className="text-xs text-slate-400">No audit entries.</p> : (
            <ul className="max-h-[520px] divide-y divide-slate-100 overflow-auto text-xs">
              {related.map((a) => (
                <li key={a.id} className="py-2">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold text-slate-700">{a.action}</span><span className="text-[11px] text-slate-400">{formatDateTime(a.timestamp)}</span></div>
                  <div className="text-slate-600">{a.description}</div>
                  <div className="text-[11px] text-slate-400">{a.userName} · {a.module}</div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    ),
  };

  return (
    <div>
      <div className="mb-3 flex items-center gap-1 text-xs text-slate-500">
        <Link to="/loan-monitoring?tab=accounts" className="inline-flex items-center gap-1 font-medium text-navy-600 hover:underline"><ArrowLeft size={13} /> Loan Account List</Link>
        <ChevronRight size={12} /> <span>{loan.accountNo}</span>
      </div>
      <PageHeader
        title={loan.accountNo}
        titleExtra={
          <>
            <StatusBadge status={loan.classification} />
            <StatusBadge status={loan.status} />
          </>
        }
        description={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-700">{cust?.name ?? '—'}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>CIF {cust?.cif ?? '—'}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{loan.product}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{refs.branchName(loan.branchId)}</span>
          </div>
        }
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => setAssignOpen(true)}><UserCheck size={14} /> Assign RM</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setCallOpen(true)}><PhoneCall size={14} /> Log call</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setSmsOpen(true)}><MessageSquare size={14} /> Send SMS</button>
            <Link to={`/ptp-calls?tab=new&loan=${loan.id}`} className="btn btn-secondary btn-sm"><CalendarCheck size={14} /> Record PTP</Link>
            <button className="btn btn-secondary btn-sm" disabled={loan.outstanding <= 0} onClick={() => setRecoverFor(loan)}><Banknote size={14} /> Record recovery</button>
            <PopoverMenu
              width={200}
              items={[
                { label: 'Edit loan', icon: <Pencil size={15} />, onClick: () => setFormTarget(loan) },
                { label: 'Recalculate', icon: <RefreshCw size={15} />, onClick: recalc },
                { label: 'Print', icon: <Printer size={15} />, onClick: () => window.print() },
              ]}
              trigger={({ toggle, ref }) => (
                <button ref={ref} type="button" className="btn btn-secondary btn-sm" onClick={toggle}>
                  <MoreHorizontal size={14} /> More
                </button>
              )}
            />
          </div>
        }
      />

      <div className="card mb-4 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-3">
          <div className="border-b border-slate-200 p-4 lg:col-span-2 lg:border-b-0 lg:border-r">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">Claim breakdown</div>
            <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-4">
              {[['Principal', loan.principalOutstanding, ''], ['Interest', loan.interest, '+'], ['Penal interest', loan.penalInterest, '+'], ['Charges', loan.charges, '+']].map(([l, v, op]) => (
                <div key={l as string}><div className="text-[11px] text-slate-500">{op && <span className="mr-1 font-bold">{op as string}</span>}{l as string}</div><div className="text-sm font-semibold tabular-nums text-slate-800">{formatBDT(v as number)}</div></div>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3"><div className="text-[11px] text-slate-500">= Total outstanding</div><div className="text-base font-bold tabular-nums text-navy-900">{formatBDT(loan.outstanding)}</div></div>
              <div className="rounded-lg bg-violet-50 p-3"><div className="text-[11px] text-violet-700">+ Unapplied interest</div><div className="text-base font-bold tabular-nums text-violet-900">{formatBDT(loan.unappliedInterest)}</div></div>
              <div className="rounded-lg bg-navy-700 p-3 text-white"><div className="text-[11px] text-white/80">= TOTAL CLAIM</div><div className="text-lg font-bold tabular-nums">{formatBDT(loan.totalClaim)}</div></div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 p-4">
            {[
              ['Overdue amount', formatBDT(loan.overdue), loan.overdue > 0 ? 'text-red-600' : 'text-slate-800'],
              ['DPD', `${loan.dpd} days`, loan.dpd >= 90 ? 'text-red-600' : loan.dpd >= 30 ? 'text-amber-600' : 'text-slate-800'],
              ['DPD bucket', `${ageingBucket(loan.dpd)}`, 'text-slate-800'],
              ['Interest suspense (memo)', formatBDT(loan.interestSuspense), 'text-slate-800'],
            ].map(([l, v, tone]) => (
              <div key={l}><div className="text-[11px] text-slate-500">{l}</div><div className={cn('text-sm font-semibold tabular-nums', tone)}>{v}</div></div>
            ))}
          </div>
        </div>
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      <div key={tab}>{panels[tab]}</div>

      <RecordRecoveryModal loan={recoverFor} onClose={() => setRecoverFor(null)} />
      <LoanFormModal target={formTarget} onClose={() => setFormTarget(null)} />
      <RecordCallModal open={callOpen} presetLoanId={loan.id} onClose={() => setCallOpen(false)} />
      <SendSmsModal open={smsOpen} presetLoanId={loan.id} onClose={() => setSmsOpen(false)} />
      <FormModal
        open={assignOpen}
        title="Assign / Reassign Recovery Manager"
        subtitle={`${loan.accountNo} · Current RM: ${rm?.name ?? 'Unassigned'}`}
        fields={[
          {
            name: 'toRmId',
            label: 'Target Recovery Manager',
            type: 'select',
            required: true,
            span: 2,
            options: rms.filter((r) => r.status === 'Active').map((r) => ({ value: r.id, label: `${r.name} · ${refs.branchName(r.branchId)}` })),
          },
          { name: 'reason', label: 'Assignment reason', type: 'textarea', required: true, placeholder: 'Reason for RM assignment or portfolio transfer…' },
          { name: 'moveOpenItems', label: 'Move open tasks, pending PTPs and planned visits to the new RM', type: 'checkbox' },
        ]}
        defaultValues={{ toRmId: loan.rmId, moveOpenItems: true }}
        submitLabel="Assign RM"
        onClose={() => setAssignOpen(false)}
        onSubmit={(v) => {
          try {
            const toRmId = String(v.toRmId);
            if (!toRmId) throw new Error('Select a Recovery Manager.');
            allocateLoans([loan.id], toRmId, {
              method: loan.rmId ? 'Reassignment' : 'Manual',
              reason: String(v.reason ?? ''),
              moveOpenItems: Boolean(v.moveOpenItems),
            });
            toast.success('RM assigned', `${loan.accountNo} assigned to ${refs.rmName(toRmId)}`);
            setAssignOpen(false);
          } catch (e) {
            toast.error('Cannot assign RM', e instanceof Error ? e.message : 'Unexpected error');
          }
        }}
      />
    </div>
  );
}
