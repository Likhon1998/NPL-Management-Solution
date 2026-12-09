import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Banknote, CheckCircle2, FileCheck2, PhoneCall, Printer, Receipt, ShieldCheck, XCircle } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { KV, MiniTable, Section } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { getParamNumber, getParamValue } from '../../services/derived';
import { buildWriteOffProfile } from '../../services/writeOffEngine';
import { formatBDT, formatDate, formatDateTime } from '../../utils/format';

export function WriteOffProfilePage() {
  const { writeOffId = '' } = useParams();
  const navigate = useNavigate();
  const refs = useRefs();

  const writeOffs = useCollection('write_offs');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const recoveries = useCollection('recoveries');
  const expenses = useCollection('write_off_expenses');
  const followUps = useCollection('write_off_followups');
  const collaterals = useCollection('collaterals');
  const cases = useCollection('legal_cases');
  const audits = useCollection('audit_logs');
  const fieldHistory = useCollection('field_history');

  const profile = useMemo(
    () =>
      buildWriteOffProfile(writeOffId, {
        writeOffs,
        loans,
        customers,
        branches,
        rms,
        recoveries,
        expenses,
        followUps,
        collaterals,
        cases,
        audits,
        fieldHistory,
        minDpd: getParamNumber('WO_MIN_DPD', 360),
        fullProvisionRequired: getParamValue('WO_FULL_PROVISION', 'true') === 'true',
      }),
    [writeOffId, writeOffs, loans, customers, branches, rms, recoveries, expenses, followUps, collaterals, cases, audits, fieldHistory],
  );

  if (!profile) {
    return (
      <div className="card mx-auto mt-10 max-w-lg p-10 text-center">
        <div className="text-lg font-semibold text-navy-800">Write-Off Profile Not Found</div>
        <p className="mt-1 text-sm text-slate-500">This write-off record may have been removed.</p>
        <Link to="/write-off?tab=customers" className="btn btn-primary mt-4">
          Back to Write-Off Customer List
        </Link>
      </div>
    );
  }

  const { row, compliance } = profile;
  const { writeOff: w, loan, customer, branch, rm } = row;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
        <Link to="/" className="hover:text-navy-700 hover:underline">Dashboard</Link>
        <span>/</span>
        <Link to="/write-off" className="hover:text-navy-700 hover:underline">Write-Off Management</Link>
        <span>/</span>
        <Link to="/write-off?tab=customers" className="hover:text-navy-700 hover:underline">Write-Off Customer List</Link>
        <span>/</span>
        <span className="font-medium text-slate-700">{w.id}</span>
      </div>
      <PageHeader
        title={customer?.name ?? loan.accountNo}
        titleExtra={<StatusBadge status={w.status} />}
        description={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-700">{w.id}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>A/C {loan.accountNo}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>CIF {customer?.cif ?? '—'}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{branch?.name ?? '—'}</span>
          </div>
        }
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => navigate('/write-off?tab=customers')}>
              <ArrowLeft size={14} /> Customer list
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer size={14} /> Print
            </button>
            {w.status === 'Written Off' && (
              <button className="btn btn-primary btn-sm" onClick={() => navigate(`/write-off?tab=payments&wo=${w.id}`)}>
                <Banknote size={14} /> Record payment
              </button>
            )}
            <button className="btn btn-secondary btn-sm" onClick={() => navigate(`/write-off?tab=expenses&wo=${w.id}`)}>
              <Receipt size={14} /> Track expense
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => navigate(`/write-off?tab=followups&wo=${w.id}`)}>
              <PhoneCall size={14} /> Log follow-up
            </button>
          </div>
        }
      />

      {/* 1. Quick Summary */}
      <Section title="1. Quick Summary" subtitle="Post-write-off recovery snapshot and net realisation">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Written-Off Amount" value={formatBDT(row.writtenOffAmount)} hint={`Target: ${formatBDT(row.targetRecovery)}`} icon={FileCheck2} accent="navy" />
          <StatCard label="Total Recovered" value={formatBDT(row.recovered)} hint={`${profile.recoveries.length} payment(s) since WO`} icon={Banknote} accent="emerald" />
          <StatCard label="Recovery Rate" value={`${row.recoveryRatePct}%`} hint={`Remaining: ${formatBDT(row.remaining)}`} icon={CheckCircle2} accent="sky" />
          <StatCard label="Expenses Incurred" value={formatBDT(row.expenses)} hint={`${profile.expenses.length} cost entry(ies)`} icon={Receipt} accent="amber" />
          <StatCard label="Net Recovery" value={formatBDT(row.netRecovered)} hint={`${profile.followUps.length} follow-up(s)`} icon={ShieldCheck} accent={row.netRecovered >= 0 ? 'emerald' : 'red'} />
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 2. Account Information */}
        <Section title="2. Account Information">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="Loan Account" value={<Link to={`/loan-monitoring/loans/${loan.id}`} className="font-semibold text-navy-700 hover:underline">{loan.accountNo}</Link>} />
            <KV label="Customer / CIF" value={customer ? <Link to={`/documentation/borrowers/${customer.id}`} className="font-medium text-navy-700 hover:underline">{customer.name} ({customer.cif})</Link> : '—'} />
            <KV label="Segment & Product" value={`${customer?.borrowerType ?? '—'} · ${loan.product}`} />
            <KV label="Branch" value={branch?.name ?? '—'} />
            <KV label="Assigned RM" value={rm?.name ?? '—'} />
            <KV label="Borrower Mobile" value={customer?.phone ?? '—'} />
            <KV label="Sanction Date / Amount" value={`${formatDate(loan.sanctionDate)} · ${formatBDT(loan.sanctionAmount)}`} />
            <KV label="Disbursement Date / Amount" value={`${formatDate(loan.disbursementDate)} · ${formatBDT(loan.disbursementAmount)}`} />
            <KV label="Facility Maturity Date" value={formatDate(loan.maturityDate)} />
            <KV label="Last Payment Date" value={formatDate(loan.lastPaymentDate)} />
          </div>
        </Section>

        {/* 3. Write-Off Execution Summary */}
        <Section title="3. Write-Off Execution Summary">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="Write-Off ID" value={w.id} />
            <KV label="Status" value={<StatusBadge status={w.status} />} />
            <KV label="Proposal Date" value={formatDate(w.proposedDate)} />
            <KV label="Execution / Decision Date" value={formatDate(w.approvalDate)} />
            <KV label="Written-Off Balance" value={formatBDT(w.proposedAmount)} />
            <KV label="Post-WO Recovery Target" value={formatBDT(row.targetRecovery)} />
            <KV label="Total Post-WO Collected" value={<span className="font-semibold text-emerald-700">{formatBDT(row.recovered)}</span>} />
            <KV label="Remaining Recoverable" value={formatBDT(row.remaining)} />
            <KV label="Last Recovery Date" value={formatDate(row.lastRecoveryDate)} />
            <KV label="Write-Off Reason" value={w.reason} />
          </div>
        </Section>

        {/* 4. Provision Details */}
        <Section title="4. Provision Details">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="Provision Held" value={formatBDT(w.provisionHeld)} />
            <KV label="Provision Coverage" value={`${compliance.provisionCoveragePct}%`} />
            <KV label="Interest Suspense Held" value={formatBDT(w.interestSuspense)} />
            <KV label="Off-Book Unapplied Interest" value={formatBDT(loan.unappliedInterest)} />
            <KV label="Required Classification Rate" value={`${compliance.requiredProvisionRate}%`} />
            <KV label="Held Security (FSV)" value={formatBDT(compliance.fsvHeld)} />
          </div>
        </Section>

        {/* 5. Loan Classification & Default Summary */}
        <Section title="5. Loan Classification & Default Summary">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="Current Classification" value={<StatusBadge status={loan.classification} />} />
            <KV label="Historical Worst Class" value={<StatusBadge status={loan.historicalClassification} />} />
            <KV label="Current DPD" value={`${loan.dpd} days`} />
            <KV label="Peak DPD (12m)" value={`${loan.peakDpd} days`} />
            <KV label="Current Loan Status" value={<StatusBadge status={loan.status} />} />
            <KV label="Linked Legal Cases" value={`${profile.cases.length} (${profile.cases.filter((c) => c.status !== 'Closed').length} open)`} />
            <KV label="Collateral Items" value={`${profile.collaterals.length} security item(s)`} />
            <KV label="Current Ledger Outstanding" value={formatBDT(loan.outstanding)} />
          </div>
        </Section>

        {/* 6. Approval Details */}
        <Section title="6. Approval Details">
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <KV label="Proposed By" value={w.proposedBy} />
            <KV label="Approving Authority" value={w.approver ?? 'Pending Approval'} />
            <KV label="Approval / Decision Date" value={formatDate(w.approvalDate)} />
            <KV label="Board / Committee Ref" value={w.boardRef || '—'} />
            <KV label="Approval Remarks" value={w.approvalRemarks || '—'} />
          </div>
        </Section>

        {/* 7. Compliance & Audit Details */}
        <Section title="7. Compliance & Audit Details">
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span className="flex items-center gap-2 font-medium text-slate-700">
                {compliance.dpdCompliant ? <CheckCircle2 size={15} className="text-emerald-600" /> : <XCircle size={15} className="text-red-600" />}
                Minimum DPD threshold (WO_MIN_DPD ≥ {compliance.minDpdRequired})
              </span>
              <span className="text-slate-500">Peak {loan.peakDpd} DPD</span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span className="flex items-center gap-2 font-medium text-slate-700">
                {compliance.provisionCompliant ? <CheckCircle2 size={15} className="text-emerald-600" /> : <XCircle size={15} className="text-red-600" />}
                Full Provision Rule (WO_FULL_PROVISION = {compliance.fullProvisionRequired ? 'true' : 'false'})
              </span>
              <span className="text-slate-500">{compliance.provisionCoveragePct}% held</span>
            </div>
            <div className="pt-1 text-[11px] text-slate-500">
              Audit events logged: <strong>{profile.audits.length}</strong> · Field history changes: <strong>{profile.fieldHistory.length}</strong>
            </div>
          </div>
        </Section>
      </div>

      {/* Recovery, Expense, Follow-Up & Audit Tables */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={`Post-Write-Off Payment History (${profile.recoveries.length})`}>
          <MiniTable
            rows={profile.recoveries}
            empty="No post-write-off recoveries recorded yet."
            cols={[
              { header: 'Date', cell: (r) => formatDate(r.date) },
              { header: 'Method', cell: (r) => r.mode },
              { header: 'Reference', cell: (r) => r.reference },
              { header: 'Amount', right: true, cell: (r) => <span className="font-semibold text-emerald-700">{formatBDT(r.amount)}</span> },
            ]}
          />
        </Section>

        <Section title={`Expense Tracking (${profile.expenses.length})`}>
          <MiniTable
            rows={profile.expenses}
            empty="No write-off expenses recorded."
            cols={[
              { header: 'Date', cell: (e) => formatDate(e.date) },
              { header: 'Category', cell: (e) => <StatusBadge status={e.category} /> },
              { header: 'Remarks', cell: (e) => e.remarks || '—' },
              { header: 'Amount', right: true, cell: (e) => formatBDT(e.amount) },
            ]}
          />
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={`Follow-Up History (${profile.followUps.length})`}>
          <MiniTable
            rows={profile.followUps}
            empty="No post-write-off follow-ups recorded."
            cols={[
              { header: 'Date', cell: (f) => formatDate(f.followUpDate) },
              { header: 'Method', cell: (f) => f.method },
              { header: 'Contact', cell: (f) => f.contactPerson },
              { header: 'Status', cell: (f) => <StatusBadge status={f.status} /> },
            ]}
          />
        </Section>

        <Section title={`Audit Trail (${profile.audits.length})`}>
          <MiniTable
            rows={profile.audits.slice(0, 8)}
            empty="No audit logs found."
            cols={[
              { header: 'When', cell: (a) => formatDateTime(a.timestamp) },
              { header: 'Actor', cell: (a) => a.userName },
              { header: 'Action', cell: (a) => <span className="font-mono text-[11px]">{a.action}</span> },
              { header: 'Description', cell: (a) => <span className="text-xs text-slate-600">{a.description}</span> },
            ]}
          />
        </Section>
      </div>
      <div className="text-[11px] text-slate-400">Refs loaded: {refs.branches.size} branches</div>
    </div>
  );
}
