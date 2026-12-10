import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Building2, FileText, History, IdCard, LayoutGrid, MessageSquarePlus, Pencil, Plus, Printer, ShieldOff, UserCircle2 } from 'lucide-react';
import type { Customer, Guarantor } from '../../types';
import { PageHeader } from '../../components/common/PageHeader';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { TabbedPanels } from '../../components/common/Tabs';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { DmsBanner, DocumentTable } from '../../components/docs/DocComponents';
import { TimelineView } from '../../components/docs/TimelineView';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KV, KpiGrid, MiniTable, Section, useAct, useConfirm } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useCanAccessCustomer, useVisibleLoans } from '../../hooks/useDataScope';
import { useTimelineData } from '../../hooks/useModuleData';
import { buildTimeline, CLASS_RANK, expiryState, groupExposure } from '../../services/infoEngine';
import { addGuarantor, logCommunication, releaseGuarantor, updateBorrowerProfile, verifyKyc } from '../../services/infoOps';
import { isLiveLoan } from '../../services/derived';
import { addDays, formatBDT, formatBDTCompact, formatDate, formatDateTime, todayISO } from '../../utils/format';
import { inMonth, MonthFilter, monthTitle, monthsFrom } from '../../components/common/MonthFilter';
import { OverdueMonthMark, OverdueMonthStrip } from '../../components/common/OverdueMonthStrip';
import { mergeOverdueMonths, overdueMonthMap, overdueMonthRowClass } from '../../utils/overdueMonths';
import { monthKey } from '../../utils/format';
import { resolveSubProduct } from '../../utils/subProduct';
import { toOptions } from '../../utils/options';
import { CustomerLoanSummary } from './CustomerLoanSummary';
import { RmDetailsCell } from '../../components/loan/RmDetails';

type Edit = 'personal' | 'business' | 'kyc' | 'verify' | 'guarantor' | 'comm' | null;
const KYC = ['Verified', 'Pending Review', 'Expired', 'Incomplete'];

export function BorrowerPage() {
  const { customerId = '' } = useParams();
  const nav = useNavigate();
  const act = useAct();
  const confirm = useConfirm();
  const refs = useRefs();
  const customers = useCollection('customers');
  const loans = useVisibleLoans();
  const collaterals = useCollection('collaterals');
  const guarantors = useCollection('guarantors');
  const recoveries = useCollection('recoveries');
  const ptps = useCollection('ptps');
  const visits = useCollection('visits');
  const calls = useCollection('calls');
  const cases = useCollection('legal_cases');
  const settlements = useCollection('settlements');
  const commLogs = useCollection('comm_logs');
  const reminders = useCollection('reminders');
  const documents = useCollection('documents');
  const dpdHistory = useCollection('dpd_history');
  const restructurings = useCollection('restructurings');
  const timelineData = useTimelineData();
  const [edit, setEdit] = useState<Edit>(null);
  const [recoveryMonth, setRecoveryMonth] = useState('');
  const today = todayISO();
  const allowed = useCanAccessCustomer(customerId);

  const customer = customers.find((c) => c.id === customerId);
  const myLoans = useMemo(() => loans.filter((l) => l.customerId === customerId), [loans, customerId]);
  const loanIds = useMemo(() => new Set(myLoans.map((l) => l.id)), [myLoans]);
  const events = useMemo(() => buildTimeline(timelineData, { customerId }), [timelineData, customerId]);

  if (!customer || !allowed) {
    return (
      <div className="card mx-auto mt-10 max-w-lg p-10 text-center">
        <div className="text-lg font-semibold text-navy-800">{customer && !allowed ? 'Access restricted' : 'Borrower not found'}</div>
        <p className="mt-2 text-sm text-slate-500">{customer && !allowed ? 'This borrower is not linked to accounts in your portfolio.' : undefined}</p>
        <Link to="/documentation" className="btn btn-primary mt-4">Back to borrower directory</Link>
      </div>
    );
  }
  const live = myLoans.filter(isLiveLoan);
  const myCollaterals = collaterals.filter((c) => loanIds.has(c.loanId));
  const myGuarantors = guarantors.filter((g) => g.customerId === customerId);
  const myRecoveries = recoveries.filter((r) => loanIds.has(r.loanId)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const overdueByLoan = new Map(myLoans.map((loan) => [loan.id, overdueMonthMap(loan, dpdHistory.filter((snapshot) => snapshot.loanId === loan.id))]));
  const overdueMonths = mergeOverdueMonths([...overdueByLoan.values()]);
  const recoveryState = (loanId: string, date: string) => overdueByLoan.get(loanId)?.get(monthKey(date));
  const overdueSince = myLoans.filter((loan) => loan.dpd > 0 && loan.oldestUnpaidDueDate).map((loan) => loan.oldestUnpaidDueDate as string).sort()[0];
  const myPtps = ptps.filter((p) => loanIds.has(p.loanId)).sort((a, b) => (a.promisedDate < b.promisedDate ? 1 : -1));
  const myVisits = visits.filter((v) => loanIds.has(v.loanId)).sort((a, b) => (a.visitDate < b.visitDate ? 1 : -1));
  const myCalls = calls.filter((c) => loanIds.has(c.loanId)).sort((a, b) => (a.callDate < b.callDate ? 1 : -1));
  const myCases = cases.filter((c) => loanIds.has(c.loanId));
  const mySettlements = settlements.filter((s) => loanIds.has(s.loanId));
  const myComms = [...commLogs.filter((c) => c.customerId === customerId).map((c) => ({ id: c.id, at: c.date, label: `${c.channel} (${c.direction.toLowerCase()})`, text: c.subject, extra: c.summary, loanId: c.loanId })), ...reminders.filter((r) => r.customerId === customerId).map((r) => ({ id: r.id, at: r.sentAt, label: `${r.channel} reminder`, text: r.status, extra: r.message.slice(0, 120), loanId: r.loanId }))].sort((a, b) => (a.at < b.at ? 1 : -1));
  const myDocs = documents.filter((d) => d.customerId === customerId);
  const myRestr = restructurings.filter((r) => loanIds.has(r.loanId));
  const outstanding = live.reduce((s, l) => s + l.outstanding, 0);
  const overdue = live.reduce((s, l) => s + l.overdue, 0);
  const maxDpd = live.reduce((m, l) => Math.max(m, l.dpd), 0);
  const worst = live.reduce((w, l) => (CLASS_RANK[l.classification] > CLASS_RANK[w] ? l.classification : w), 'Standard' as Customer extends never ? never : (typeof live)[number]['classification']);
  const fsv = myCollaterals.filter((c) => c.status !== 'Released' && c.status !== 'Sold').reduce((s, c) => s + c.forcedSaleValue, 0);
  const recovered = myRecoveries.reduce((s, r) => s + r.amount, 0);
  const recoveredByLoan = new Map<string, number>();
  myRecoveries.forEach((r) => recoveredByLoan.set(r.loanId, (recoveredByLoan.get(r.loanId) ?? 0) + r.amount));
  const group = customer.groupId ? groupExposure(customers, loans).get(customer.groupId) : undefined;
  const loanLabel = (id: string) => refs.loans.get(id)?.accountNo ?? id;
  const close = () => setEdit(null);

  /* ------------------------- edit forms ------------------------- */
  const personalFields: FieldDef[] = [
    { name: 'phone', label: 'Phone', type: 'tel', required: true },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Address', type: 'text', required: true, span: 2 },
    { name: 'occupation', label: 'Occupation', type: 'text' },
    { name: 'maritalStatus', label: 'Marital status', type: 'select', options: toOptions(['Single', 'Married', 'Divorced', 'Widowed']) },
    { name: 'fatherName', label: "Father's name", type: 'text' },
    { name: 'motherName', label: "Mother's name", type: 'text' },
  ];
  const businessFields: FieldDef[] = [
    { name: 'tradeLicenseNo', label: 'Trade license no.', type: 'text' },
    { name: 'tradeLicenseExpiry', label: 'Trade license expiry', type: 'date' },
    { name: 'binNo', label: 'BIN', type: 'text' },
    { name: 'annualTurnover', label: 'Annual turnover', type: 'number', min: 0, prefix: '৳' },
    { name: 'employees', label: 'Employees', type: 'number', min: 0, step: 1 },
  ];
  const kycFields: FieldDef[] = [
    { name: 'kycStatus', label: 'KYC status', type: 'select', required: true, options: toOptions(KYC) },
    { name: 'kycReviewDue', label: 'Next KYC review due', type: 'date' },
    { name: 'sourceOfFunds', label: 'Source of funds', type: 'text', span: 2 },
    { name: 'pep', label: 'Politically exposed person (PEP)', type: 'checkbox' },
  ];
  const guarantorFields: FieldDef[] = [
    { name: 'loanId', label: 'Loan account guaranteed', type: 'select', required: true, span: 2, options: myLoans.map((l) => ({ value: l.id, label: `${l.accountNo} – ${l.product}` })) },
    { name: 'name', label: 'Guarantor name', type: 'text', required: true },
    { name: 'guaranteeType', label: 'Guarantee type', type: 'select', required: true, options: toOptions(['Personal', 'Corporate', 'Third-party mortgagor']) },
    { name: 'relation', label: 'Relation to borrower', type: 'text', required: true },
    { name: 'occupation', label: 'Occupation', type: 'text' },
    { name: 'nid', label: 'NID / registration no.', type: 'text', required: true },
    { name: 'tin', label: 'TIN', type: 'text' },
    { name: 'phone', label: 'Phone', type: 'tel', required: true },
    { name: 'kycStatus', label: 'KYC status', type: 'select', required: true, options: toOptions(KYC) },
    { name: 'address', label: 'Address', type: 'text', required: true, span: 2 },
    { name: 'netWorth', label: 'Declared net worth', type: 'number', required: true, min: 0, prefix: '৳' },
    { name: 'guaranteeAmount', label: 'Guarantee amount', type: 'number', required: true, min: 1, prefix: '৳' },
  ];
  const commFields: FieldDef[] = [
    { name: 'loanId', label: 'Loan account', type: 'select', required: true, span: 2, options: myLoans.map((l) => ({ value: l.id, label: `${l.accountNo} – ${l.product}` })) },
    { name: 'channel', label: 'Channel', type: 'select', required: true, options: toOptions(['Email', 'Letter', 'In-person Meeting', 'SMS Reply', 'WhatsApp (Simulated)']) },
    { name: 'direction', label: 'Direction', type: 'select', required: true, options: toOptions(['Outbound', 'Inbound']) },
    { name: 'subject', label: 'Subject', type: 'text', required: true, span: 2 },
    { name: 'summary', label: 'Summary', type: 'textarea', required: true },
    { name: 'followUpDate', label: 'Follow-up date', type: 'date', validate: (v) => (v && v < today ? 'Must be today or later' : undefined) },
  ];
  const pick = (v: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, v[k] === '' ? undefined : v[k]]));

  const releaseG = async (g: Guarantor) => {
    const reason = await confirm({ title: 'Release guarantee', message: `Release ${g.name}'s guarantee on ${loanLabel(g.loanId)}? Not allowed while the loan is overdue.`, confirmLabel: 'Release', remarks: { label: 'Reason', required: true } });
    if (reason === null) return;
    act(() => releaseGuarantor(g.id, reason), 'Guarantee released');
  };

  /* ------------------------- profile tab ------------------------- */
  const isCorporate = customer.borrowerType === 'Corporate' || customer.borrowerType === 'SME';
  const profile = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Personal information" action={<button className="btn btn-ghost btn-sm" onClick={() => setEdit('personal')}><Pencil size={13} /> Edit</button>}>
          <KV label={isCorporate ? 'Legal name' : 'Full name'}>{customer.name}</KV>
          {customer.contactPerson && <KV label="Contact person">{customer.contactPerson}</KV>}
          <KV label="CIF">{customer.cif}</KV>
          <KV label="Segment">{customer.borrowerType}{customer.retailType ? ` · ${customer.retailType}` : ''}</KV>
          <KV label="NID">{customer.nid}</KV>
          <KV label="TIN">{customer.tin}</KV>
          <KV label="Date of birth">{customer.dateOfBirth ? formatDate(customer.dateOfBirth) : '—'}</KV>
          <KV label="Gender">{customer.gender ?? '—'}</KV>
          <KV label="Father / mother">{[customer.fatherName, customer.motherName].filter(Boolean).join(' / ') || '—'}</KV>
          <KV label="Marital status">{customer.maritalStatus ?? '—'}</KV>
          <KV label="Occupation">{customer.occupation ?? '—'}</KV>
          <KV label="Phone">{customer.phone}</KV>
          <KV label="Email">{customer.email || '—'}</KV>
          <KV label="Address">{customer.address}</KV>
          <KV label="District / division">{customer.district}, {customer.division}</KV>
          <KV label="Branch">{refs.branchName(customer.branchId)}</KV>
        </Section>
        <Section title="Business information" action={<button className="btn btn-ghost btn-sm" onClick={() => setEdit('business')}><Pencil size={13} /> Edit</button>}>
          <KV label="Business name">{customer.businessName}</KV>
          <KV label="Business type">{customer.businessType}</KV>
          <KV label="Trade license no.">{customer.tradeLicenseNo ?? '—'}</KV>
          <KV label="Trade license expiry">{customer.tradeLicenseExpiry ? <span className="flex items-center gap-1.5">{formatDate(customer.tradeLicenseExpiry)} <StatusBadge status={expiryState(customer.tradeLicenseExpiry, today).state} /></span> : '—'}</KV>
          <KV label="BIN">{customer.binNo ?? '—'}</KV>
          <KV label="Incorporated / started">{customer.incorporationDate ? formatDate(customer.incorporationDate) : '—'}</KV>
          <KV label="Annual turnover">{customer.annualTurnover ? formatBDT(customer.annualTurnover) : '—'}</KV>
          <KV label="Employees">{customer.employees ?? '—'}</KV>
          <KV label="Risk grade"><StatusBadge status={customer.riskGrade} /></KV>
          {customer.isDirectorRelated && <KV label="Related party"><span className="text-amber-700">Director related – {customer.directorName} ({customer.directorRelation})</span></KV>}
        </Section>
        <Section title="KYC information" action={<div className="flex gap-1"><button className="btn btn-ghost btn-sm" onClick={() => setEdit('kyc')}><Pencil size={13} /> Edit</button><button className="btn btn-ghost btn-sm" onClick={() => setEdit('verify')}><BadgeCheck size={13} /> Verify</button></div>}>
          <KV label="KYC status"><StatusBadge status={customer.kycStatus} /></KV>
          <KV label="Last verified">{customer.kycVerifiedOn ? formatDate(customer.kycVerifiedOn) : '—'}</KV>
          <KV label="Next review due">{customer.kycReviewDue ? <span className="flex items-center gap-1.5">{formatDate(customer.kycReviewDue)} <StatusBadge status={expiryState(customer.kycReviewDue, today).state} /></span> : '—'}</KV>
          <KV label="PEP">{customer.pep ? 'Yes' : 'No'}</KV>
          <KV label="Source of funds">{customer.sourceOfFunds ?? '—'}</KV>
          <KV label="KYC documents on file">{myDocs.filter((d) => d.category === 'KYC Documents' && d.status !== 'Archived').length}</KV>
        </Section>
      </div>

      <Section title="Guarantors" subtitle={`${myGuarantors.filter((g) => g.status === 'Active').length} active`} action={<button className="btn btn-secondary btn-sm" onClick={() => setEdit('guarantor')} disabled={!myLoans.length}><Plus size={13} /> Add guarantor</button>}>
        <MiniTable rows={myGuarantors} empty="No guarantor recorded." cols={[
          { header: 'Guarantor', cell: (g) => <div><div className="font-medium">{g.name}</div><div className="text-[10px] text-slate-500">{g.relation} · {g.occupation}</div></div> },
          { header: 'Type', cell: (g) => g.guaranteeType },
          { header: 'Loan', cell: (g) => loanLabel(g.loanId) },
          { header: 'NID', cell: (g) => g.nid },
          { header: 'Net worth', cell: (g) => formatBDTCompact(g.netWorth), right: true },
          { header: 'Guarantee', cell: (g) => formatBDTCompact(g.guaranteeAmount), right: true },
          { header: 'KYC', cell: (g) => <StatusBadge status={g.kycStatus} /> },
          { header: 'Status', cell: (g) => <StatusBadge status={g.status} /> },
          { header: '', cell: (g) => (g.status === 'Active' ? <button className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline" onClick={() => void releaseG(g)}><ShieldOff size={12} /> Release</button> : null) },
        ]} />
      </Section>

      <Section title="Collateral" subtitle={`Forced-sale value ${formatBDT(fsv)}${outstanding ? ` · covers ${Math.round((fsv / outstanding) * 100)}% of outstanding` : ''}`} action={<div className="no-print flex gap-2"><Link to="/collateral?tab=insurance" className="btn btn-ghost btn-sm">Expiry alerts</Link><Link to="/collateral?tab=add" className="btn btn-secondary btn-sm"><Plus size={13} /> Add security</Link></div>}>
        <MiniTable rows={myCollaterals} empty="No collateral registered." cols={[
          { header: 'Security', cell: (c) => <div><Link to={`/collateral/securities/${c.id}`} className="font-medium text-navy-700 hover:underline">{c.id} · {c.type}</Link><div className="max-w-[260px] truncate text-[10px] text-slate-500">{c.description}</div></div> },
          { header: 'Loan', cell: (c) => loanLabel(c.loanId) },
          { header: 'Owner', cell: (c) => c.ownerName },
          { header: 'Market value', cell: (c) => formatBDTCompact(c.marketValue), right: true },
          { header: 'Forced-sale', cell: (c) => formatBDTCompact(c.forcedSaleValue), right: true },
          { header: 'Valued', cell: (c) => formatDate(c.valuationDate) },
          { header: 'Insurance expiry', cell: (c) => (c.insuranceExpiry ? <span className="flex items-center gap-1">{formatDate(c.insuranceExpiry)} <StatusBadge status={expiryState(c.insuranceExpiry, today).state} /></span> : '—') },
          { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
        ]} />
      </Section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Group exposure" subtitle={customer.groupName ? `Borrower group: ${customer.groupName}` : 'Not part of a borrower group'}>
          {group ? (
            <>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-slate-50 p-2"><div className="text-slate-500">Group outstanding</div><div className="text-sm font-bold text-navy-800">{formatBDTCompact(group.outstanding)}</div></div>
                <div className="rounded-lg bg-slate-50 p-2"><div className="text-slate-500">Group overdue</div><div className="text-sm font-bold text-red-600">{formatBDTCompact(group.overdue)}</div></div>
                <div className="rounded-lg bg-slate-50 p-2"><div className="text-slate-500">This borrower's share</div><div className="text-sm font-bold text-navy-800">{group.outstanding ? Math.round((outstanding / group.outstanding) * 100) : 0}%</div></div>
              </div>
              <MiniTable rows={group.members.map((m) => ({ id: m.id, m, out: loans.filter((l) => l.customerId === m.id && isLiveLoan(l)).reduce((s, l) => s + l.outstanding, 0), dpd: loans.filter((l) => l.customerId === m.id && isLiveLoan(l)).reduce((x, l) => Math.max(x, l.dpd), 0) }))} empty="" cols={[
                { header: 'Member', cell: (r) => (r.m.id === customer.id ? <b>{r.m.name} (this borrower)</b> : <Link className="text-navy-700 hover:underline" to={`/documentation/borrowers/${r.m.id}`}>{r.m.name}</Link>) },
                { header: 'Outstanding', cell: (r) => formatBDTCompact(r.out), right: true },
                { header: 'Max DPD', cell: (r) => r.dpd, right: true },
              ]} />
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">This borrower has no linked group companies.</p>
          )}
        </Section>
        <Section title="Linked loan accounts" subtitle={`${live.length} live of ${myLoans.length}`}>
          <MiniTable rows={myLoans} empty="No loan accounts." cols={[
            { header: 'Account', cell: (l) => <Link className="font-medium text-navy-700 hover:underline" to={`/loan-monitoring/loans/${l.id}`}>{l.accountNo}</Link> },
            { header: 'Product', cell: (l) => `${l.product} · ${resolveSubProduct(l)}` },
            { header: 'Outstanding', cell: (l) => formatBDTCompact(l.outstanding), right: true },
            { header: 'DPD', cell: (l) => l.dpd, right: true },
            { header: 'Class', cell: (l) => <StatusBadge status={l.classification} /> },
            { header: 'Status', cell: (l) => <StatusBadge status={l.status} /> },
          ]} />
        </Section>
      </div>
    </div>
  );

  /* ------------------------- 360 tab ------------------------- */
  const top = <T,>(a: T[], n = 6) => a.slice(0, n);
  const view360 = (
    <div className="space-y-4">
      <Banner tone="info">The 360° view brings together every record linked to this borrower. Use the <b>Activity timeline</b> tab for the full chronological history.</Banner>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Related loans" subtitle={`${myLoans.length} accounts · restructurings: ${myRestr.length}`}>
          <MiniTable rows={myLoans} empty="No loans." cols={[
            { header: 'Account', cell: (l) => <Link className="font-medium text-navy-700 hover:underline" to={`/loan-monitoring/loans/${l.id}`}>{l.accountNo}</Link> },
            { header: 'Outstanding', cell: (l) => formatBDTCompact(l.outstanding), right: true },
            { header: 'Overdue', cell: (l) => formatBDTCompact(l.overdue), right: true },
            { header: 'DPD', cell: (l) => l.dpd, right: true },
            { header: 'RM', cell: (l) => <RmDetailsCell rmId={l.rmId} /> },
            { header: 'Class', cell: (l) => <StatusBadge status={l.classification} /> },
          ]} />
        </Section>
        <Section
          title="Recovery actions"
          subtitle={`${myRecoveries.length} payments · ${formatBDT(recovered)} recovered`}
          action={<MonthFilter value={recoveryMonth} months={monthsFrom(myRecoveries.map((r) => r.date))} onChange={setRecoveryMonth} overdueMonths={overdueMonths} />}
        >
          <div className="mb-3">
            <OverdueMonthStrip months={overdueMonths} selected={recoveryMonth} onSelect={setRecoveryMonth} since={overdueSince} title="Collection months" />
          </div>
          {recoveryMonth && (
            <p className="mb-2 text-xs text-slate-500">
              {myRecoveries.filter((r) => inMonth(r.date, recoveryMonth)).length} payment(s) in {monthTitle(recoveryMonth)} · {formatBDT(myRecoveries.filter((r) => inMonth(r.date, recoveryMonth)).reduce((s, r) => s + r.amount, 0))}
            </p>
          )}
          <MiniTable rows={recoveryMonth ? myRecoveries.filter((r) => inMonth(r.date, recoveryMonth)) : top(myRecoveries)} empty={recoveryMonth ? `No payments in ${monthTitle(recoveryMonth)}.` : 'No payment recorded.'} rowClassName={(r) => overdueMonthRowClass(recoveryState(r.loanId, r.date))} cols={[
            { header: 'Date', cell: (r) => <OverdueMonthMark state={recoveryState(r.loanId, r.date)} dateLabel={formatDate(r.date)} /> },
            { header: 'Loan', cell: (r) => loanLabel(r.loanId) },
            { header: 'Source', cell: (r) => r.source ?? 'Collection' },
            { header: 'Mode', cell: (r) => r.mode },
            { header: 'Amount', cell: (r) => formatBDT(r.amount), right: true },
          ]} />
        </Section>
        <Section title="Promises to pay" subtitle={`${myPtps.filter((p) => p.status === 'Kept').length} kept · ${myPtps.filter((p) => p.status === 'Broken').length} broken · ${myPtps.filter((p) => p.status === 'Pending').length} pending`}>
          <MiniTable rows={top(myPtps)} empty="No promise recorded." cols={[
            { header: 'Promised for', cell: (p) => formatDate(p.promisedDate) },
            { header: 'Loan', cell: (p) => loanLabel(p.loanId) },
            { header: 'Promised', cell: (p) => formatBDT(p.promisedAmount), right: true },
            { header: 'Received', cell: (p) => formatBDT(p.paidAmount), right: true },
            { header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
          ]} />
        </Section>
        <Section title="Visits & calls" subtitle={`${myVisits.length} visits · ${myCalls.length} calls`}>
          <MiniTable rows={top([...myVisits.map((v) => ({ id: v.id, at: v.visitDate, kind: 'Visit', detail: `${v.purpose} – ${v.outcome || v.status}`, status: v.status })), ...myCalls.map((c) => ({ id: c.id, at: c.callDate, kind: 'Call', detail: `${c.direction} – ${c.outcome}`, status: c.outcome }))].sort((a, b) => (a.at < b.at ? 1 : -1)), 8)} empty="No visit or call recorded." cols={[
            { header: 'Date', cell: (r) => formatDate(r.at) },
            { header: 'Type', cell: (r) => r.kind },
            { header: 'Detail', cell: (r) => <span className="line-clamp-1 max-w-[260px]">{r.detail}</span> },
            { header: 'Result', cell: (r) => <StatusBadge status={r.status} /> },
          ]} />
        </Section>
        <Section title="Legal cases" subtitle={`${myCases.filter((c) => c.status !== 'Closed').length} open of ${myCases.length}`}>
          <MiniTable rows={myCases} empty="No legal case." cols={[
            { header: 'Case', cell: (c) => <Link className="font-medium text-navy-700 hover:underline" to={`/legal/cases/${c.id}`}>{c.caseNo}</Link> },
            { header: 'Court', cell: (c) => <span className="text-[11px]">{c.court}</span> },
            { header: 'Stage', cell: (c) => <StatusBadge status={c.stage} /> },
            { header: 'Next hearing', cell: (c) => (c.nextHearingDate ? formatDate(c.nextHearingDate) : '—') },
            { header: 'Claim', cell: (c) => formatBDTCompact(c.claimAmount), right: true },
          ]} />
        </Section>
        <Section title="Settlements" subtitle={`${mySettlements.length} proposal(s)`}>
          <MiniTable rows={mySettlements} empty="No settlement proposal." cols={[
            { header: 'Proposed', cell: (s) => formatDate(s.proposedDate) },
            { header: 'Loan', cell: (s) => loanLabel(s.loanId) },
            { header: 'Offer', cell: (s) => formatBDTCompact(s.settlementAmount), right: true },
            { header: 'Paid', cell: (s) => formatBDTCompact(s.paidAmount), right: true },
            { header: 'Status', cell: (s) => <StatusBadge status={s.status} /> },
          ]} />
        </Section>
        <Section title="Collateral" subtitle={`${myCollaterals.length} item(s) · FSV ${formatBDTCompact(fsv)}`} action={<Link to="/collateral?tab=add" className="btn btn-ghost btn-sm">+ Add security</Link>}>
          <MiniTable rows={myCollaterals} empty="No collateral." cols={[
            { header: 'Security', cell: (c) => <Link to={`/collateral/securities/${c.id}`} className="font-medium text-navy-700 hover:underline">{c.id} · {c.type}</Link> },
            { header: 'Forced-sale', cell: (c) => formatBDTCompact(c.forcedSaleValue), right: true },
            { header: 'Lien', cell: (c) => <StatusBadge status={c.lienStatus} /> },
            { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
          ]} />
        </Section>
        <Section title="Communications" subtitle={`${myComms.length} logged`} action={<button className="btn btn-secondary btn-sm" onClick={() => setEdit('comm')} disabled={!myLoans.length}><MessageSquarePlus size={13} /> Log communication</button>}>
          <MiniTable rows={top(myComms)} empty="No communication logged." cols={[
            { header: 'When', cell: (c) => formatDateTime(c.at) },
            { header: 'Channel', cell: (c) => c.label },
            { header: 'Subject / status', cell: (c) => <div className="max-w-[260px]"><div className="font-medium">{c.text}</div><div className="line-clamp-1 text-[10px] text-slate-500">{c.extra}</div></div> },
          ]} />
        </Section>
      </div>
      <Section title="Documents" subtitle={`${myDocs.length} on file`} action={<button className="btn btn-ghost btn-sm" onClick={() => nav(`?tab=documents`, { replace: true })}>Open documents</button>}>
        <MiniTable rows={top(myDocs.filter((d) => d.status !== 'Archived'), 6)} empty="No document on file." cols={[
          { header: 'Document', cell: (d) => d.title },
          { header: 'Category', cell: (d) => d.category },
          { header: 'Expiry', cell: (d) => (d.expiryDate ? <span className="flex items-center gap-1">{formatDate(d.expiryDate)} <StatusBadge status={expiryState(d.expiryDate, today).state} /></span> : '—') },
          { header: 'DMS (simulated)', cell: (d) => <StatusBadge status={d.dmsStatus ?? 'Pending sync'} /> },
        ]} />
      </Section>
    </div>
  );

  const tabs = [
    { key: 'profile', label: 'Borrower profile', icon: IdCard },
    { key: '360', label: 'Borrower 360° view', icon: LayoutGrid },
    { key: 'documents', label: 'Documents', icon: FileText, count: myDocs.length },
    { key: 'timeline', label: 'Activity timeline', icon: History, count: events.length },
    { key: 'history', label: 'Profile audit trail', icon: UserCircle2 },
  ];

  return (
    <div>
      <PageHeader
        title={customer.name}
        icon={Building2}
        badge={customer.cif}
        description={
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-slate-700">{customer.borrowerType}</span>
            {customer.retailType && (
              <>
                <span className="text-slate-300" aria-hidden>·</span>
                <span>{customer.retailType}</span>
              </>
            )}
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{customer.businessName}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span>{refs.branchName(customer.branchId)}</span>
          </div>
        }
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>
            <button className="btn btn-ghost btn-sm" onClick={() => nav('/documentation')}><ArrowLeft size={14} /> Borrower directory</button>
          </div>
        }
      />
      <KpiGrid cols={5}>
        <StatCard label="Live loans" value={live.length} hint={`${myLoans.length} accounts in total`} icon={Building2} accent="navy" />
        <StatCard label="Outstanding" value={formatBDTCompact(outstanding)} hint={group ? `Group ${formatBDTCompact(group.outstanding)}` : undefined} icon={Building2} accent="violet" />
        <StatCard label="Overdue" value={formatBDTCompact(overdue)} hint={`Max DPD ${maxDpd}`} icon={Building2} accent={overdue ? 'red' : 'emerald'} />
        <StatCard label="Worst classification" value={worst} hint={`KYC ${customer.kycStatus ?? '—'}`} icon={BadgeCheck} accent={worst === 'Standard' ? 'emerald' : 'amber'} />
        <StatCard label="Recovered to date" value={formatBDTCompact(recovered)} hint={`Security FSV ${formatBDTCompact(fsv)}`} icon={Building2} accent="emerald" />
      </KpiGrid>
      <CustomerLoanSummary loans={myLoans} recoveredByLoan={recoveredByLoan} />
      <TabbedPanels
        tabs={tabs}
        panels={{
          profile,
          '360': view360,
          documents: (
            <div className="space-y-3">
              <DmsBanner />
              <DocumentTable docs={myDocs} hideBorrower defaults={{ customerId: customer.id }} exportName={`documents_${customer.cif}`} />
            </div>
          ),
          timeline: <TimelineView events={events} exportName={`timeline_${customer.cif}`} showBorrower={false} />,
          history: <div className="card p-4"><AuditHistoryTimeline collection="customers" recordId={customer.id} /></div>,
        }}
      />

      <FormModal open={edit === 'personal'} title="Edit personal information" fields={personalFields} defaultValues={{ ...customer }} isEdit submitLabel="Save" onClose={close}
        onSubmit={(v) => { if (act(() => updateBorrowerProfile(customer.id, pick(v, ['phone', 'email', 'address', 'occupation', 'maritalStatus', 'fatherName', 'motherName'])), 'Profile updated')) close(); }} />
      <FormModal open={edit === 'business'} title="Edit business information" fields={businessFields} defaultValues={{ ...customer }} isEdit submitLabel="Save" onClose={close}
        onSubmit={(v) => { if (act(() => updateBorrowerProfile(customer.id, pick(v, ['tradeLicenseNo', 'tradeLicenseExpiry', 'binNo', 'annualTurnover', 'employees'])), 'Business information updated')) close(); }} />
      <FormModal open={edit === 'kyc'} title="Edit KYC information" fields={kycFields} defaultValues={{ ...customer }} isEdit submitLabel="Save" onClose={close}
        onSubmit={(v) => { if (act(() => updateBorrowerProfile(customer.id, pick(v, ['kycStatus', 'kycReviewDue', 'sourceOfFunds', 'pep'])), 'KYC information updated')) close(); }} />
      <FormModal open={edit === 'verify'} title="Verify KYC" subtitle={`${customer.name} – marks KYC as Verified today and schedules the next review.`} fields={[{ name: 'note', label: 'Verification note', type: 'textarea', required: true, placeholder: 'Documents checked, method of verification…' }]} defaultValues={{}} submitLabel="Mark verified" onClose={close}
        onSubmit={(v) => { if (act(() => verifyKyc(customer.id, String(v.note)), 'KYC verified', (c) => `Next review ${formatDate(c.kycReviewDue)}`)) close(); }} />
      <FormModal open={edit === 'guarantor'} title="Add guarantor" size="lg" fields={guarantorFields} defaultValues={{ guaranteeType: 'Personal', kycStatus: 'Pending Review', loanId: live[0]?.id ?? myLoans[0]?.id }} submitLabel="Add guarantor" onClose={close}
        onSubmit={(v) => { if (act(() => addGuarantor({ loanId: String(v.loanId), name: String(v.name), relation: String(v.relation), guaranteeType: v.guaranteeType as Guarantor['guaranteeType'], nid: String(v.nid), tin: v.tin ? String(v.tin) : undefined, phone: String(v.phone), address: String(v.address), occupation: v.occupation ? String(v.occupation) : '', netWorth: Number(v.netWorth), guaranteeAmount: Number(v.guaranteeAmount), kycStatus: v.kycStatus as Guarantor['kycStatus'] }), 'Guarantor added')) close(); }} />
      <FormModal open={edit === 'comm'} title="Log communication" fields={commFields} defaultValues={{ channel: 'Email', direction: 'Outbound', loanId: live[0]?.id ?? myLoans[0]?.id, followUpDate: addDays(today, 7) }} submitLabel="Log" onClose={close}
        onSubmit={(v) => { if (act(() => logCommunication({ loanId: String(v.loanId), channel: v.channel as never, direction: v.direction as never, subject: String(v.subject), summary: String(v.summary), followUpDate: v.followUpDate ? String(v.followUpDate) : undefined }), 'Communication logged')) close(); }} />
    </div>
  );
}
