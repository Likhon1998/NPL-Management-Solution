import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BadgeCheck, Banknote, Coins, CheckCircle2, Eye, FileCheck2, MoreHorizontal, PlayCircle, Plus, Trash2, Undo2, XCircle } from 'lucide-react';
import type { LegalCost, WorkOrder } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { Banner, KpiGrid, MiniTable, SubTabs, useAct, useConfirm } from '../../components/rm/ui';
import { useAuth } from '../../hooks/useAuth';
import { useCollection, useRefs } from '../../hooks/useData';
import { assignedRmFilter } from '../../utils/rmFilter';
import { COST_STATUSES, COST_TYPES, VENDOR_TYPES, WORK_TYPES, costSummary, workOrderFinance, workOrderSummary } from '../../services/legalEngine';
import { advanceLegalCost, createWorkOrder, deleteLegalCost, recordWorkOrderPayment, setWorkOrderStatus } from '../../services/legalOps';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { addDays, formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';
import { lawChamberOptions, loanOptions, toOptions, valuationVendorOptions } from '../../utils/options';
import { CostModal } from './LegalModals';

/* ------------------------------------------------------------------ */
/* Legal costs                                                         */
/* ------------------------------------------------------------------ */
export function CostManager({ caseId }: { caseId?: string }) {
  const all = useCollection('legal_costs');
  const refs = useRefs();
  const cases = useCollection('legal_cases');
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const nav = useNavigate();
  const { can } = useAuth();
  const canEditLegal = can('legal', 'edit') || can('legal', 'approve');
  const canDeleteLegal = can('legal', 'delete');
  const [adding, setAdding] = useState(false);
  const costs = useMemo(() => (caseId ? all.filter((c) => c.caseId === caseId) : all), [all, caseId]);
  const sum = useMemo(() => costSummary(costs), [costs]);
  const caseNo = (id: string) => cases.find((c) => c.id === id)?.caseNo ?? id;

  const pay = async (x: LegalCost) => {
    const v = await confirm({ title: 'Mark cost as paid', message: `${x.costType} of ${formatBDT(x.amount)} to ${x.payee}.`, confirmLabel: 'Mark paid', remarks: { label: 'Payment voucher no.', required: true } });
    if (v === null) return;
    act(() => advanceLegalCost(x.id, 'Paid', v), 'Cost marked as paid');
  };
  const remove = async (x: LegalCost) => {
    const ok = await confirm({ title: 'Delete cost entry', message: `Delete the ${x.costType} entry of ${formatBDT(x.amount)}?`, danger: true, confirmLabel: 'Delete' });
    if (ok === null) return;
    act(() => deleteLegalCost(x.id), 'Cost deleted');
  };

  const columns: Column<LegalCost>[] = [
    ...(caseId ? [] : [{ key: 'case', header: 'Case', accessor: (x: LegalCost) => caseNo(x.caseId), render: (x: LegalCost) => <button className="font-medium text-navy-700 hover:underline" onClick={() => nav(`/legal/cases/${x.caseId}`)}>{caseNo(x.caseId)}</button> } as Column<LegalCost>]),
    { key: 'date', header: 'Date', accessor: (x) => x.date, render: (x) => formatDate(x.date) },
    { key: 'costType', header: 'Cost type', render: (x) => <span className="font-medium">{x.costType}</span> },
    { key: 'description', header: 'Description', render: (x) => <span className="text-xs">{x.description}</span> },
    { key: 'payee', header: 'Paid to' },
    { key: 'amount', header: 'Amount', align: 'right', accessor: (x) => x.amount, render: (x) => formatBDT(x.amount) },
    { key: 'status', header: 'Status', render: (x) => <StatusBadge status={x.status} /> },
    { key: 'voucherNo', header: 'Voucher', accessor: (x) => x.voucherNo ?? '' },
    { key: 'recoverable', header: 'Recoverable', accessor: (x) => (x.recoverable ? 'Yes' : 'No') },
  ];
  const filters: FilterDef<LegalCost>[] = [
    { key: 'type', label: 'Type', options: toOptions(COST_TYPES), accessor: (x) => x.costType },
    { key: 'status', label: 'Status', options: toOptions(COST_STATUSES), accessor: (x) => x.status },
    assignedRmFilter(refs.rms.values(), (x) => refs.loans.get(x.loanId)?.rmId),
  ];
  return (
    <div className="space-y-4">
      <KpiGrid cols={5}>
        {sum.byType.map((t) => (
          <StatCard key={t.type} label={t.type} value={formatBDTCompact(t.total)} hint={`${formatBDTCompact(t.paid)} paid · ${t.count} entries`} icon={Coins} accent="navy" />
        ))}
        <StatCard label="Total legal cost" value={formatBDTCompact(sum.total)} hint={`${formatBDTCompact(sum.estimated + sum.approved)} not yet paid · ${formatBDTCompact(sum.recoverable)} recoverable`} icon={Banknote} accent="red" />
      </KpiGrid>
      <DataTable<LegalCost>
        data={costs}
        columns={columns}
        filters={filters}
        dateFilter={{ label: 'Cost date', accessor: (x) => x.date }}
        exportName={caseId ? 'case_legal_costs' : 'legal_costs'}
        exportModule="Legal Management"
        defaultSort={{ key: 'date', dir: 'desc' }}
        searchPlaceholder="Search case, payee, voucher…"
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><Plus size={14} /> Add cost</button>}
        actions={(x) => (
          <PopoverMenu
            items={[
              { label: 'Approve', icon: <BadgeCheck size={15} />, hidden: x.status !== 'Estimated' || !canEditLegal, onClick: () => act(() => advanceLegalCost(x.id, 'Approved'), 'Cost approved') },
              { label: 'Mark as paid', icon: <CheckCircle2 size={15} />, hidden: x.status === 'Paid' || !canEditLegal, onClick: () => void pay(x) },
              { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('legalCost', x.id), onClick: () => void stepBack('legalCost', x.id, x.costType) },
              { label: 'Delete', icon: <Trash2 size={15} />, danger: true, hidden: x.status === 'Paid' || !canDeleteLegal, onClick: () => void remove(x) },
            ]}
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Cost actions" onClick={toggle}><MoreHorizontal size={16} /></button>}
          />
        )}
      />
      <CostModal open={adding} caseId={caseId} onClose={() => setAdding(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Third-party collateral documentation work orders                    */
/* ------------------------------------------------------------------ */
type WoRow = WorkOrder & { fin: ReturnType<typeof workOrderFinance> };

export function WorkOrderManager({ caseId, loanId }: { caseId?: string; loanId?: string }) {
  const all = useCollection('work_orders');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const collaterals = useCollection('collaterals');
  const cases = useCollection('legal_cases');
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<WorkOrder | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const today = todayISO();
  const refs = useRefs();
  const list = useMemo(() => all.filter((w) => (!caseId || w.caseId === caseId) && (!loanId || w.loanId === loanId)), [all, caseId, loanId]);
  const rows: WoRow[] = useMemo(() => list.map((w) => ({ ...w, fin: workOrderFinance(w, today) })), [list, today]);
  const sum = useMemo(() => workOrderSummary(list, today), [list, today]);
  const loanOf = (id: string) => loans.find((l) => l.id === id);
  const borrower = (id: string) => customers.find((c) => c.id === loanOf(id)?.customerId)?.name ?? '—';
  const viewed = viewing ? rows.find((r) => r.id === viewing) : undefined;

  const columns: Column<WoRow>[] = [
    { key: 'workOrderNo', header: 'Work order', render: (w) => <span className="font-semibold text-navy-800">{w.workOrderNo}</span> },
    { key: 'workType', header: 'Work', render: (w) => <div className="max-w-[230px] text-xs"><div className="font-medium text-slate-800">{w.workType}</div><div className="text-slate-500">{w.vendorName} · {w.vendorType}</div></div>, accessor: (w) => `${w.workType} ${w.vendorName}` },
    { key: 'loan', header: 'Loan / borrower', accessor: (w) => `${loanOf(w.loanId)?.accountNo} ${borrower(w.loanId)}`, render: (w) => <div className="text-xs"><div className="font-medium">{loanOf(w.loanId)?.accountNo}</div><div className="text-slate-500">{borrower(w.loanId)}</div></div> },
    { key: 'due', header: 'Due', accessor: (w) => w.dueDate, render: (w) => <span className={w.fin.overdue ? 'font-semibold text-red-600' : ''}>{formatDate(w.dueDate)}{w.fin.overdue ? ` · ${w.fin.daysOverdue}d late` : ''}</span> },
    { key: 'fee', header: 'Total fee', align: 'right', accessor: (w) => w.totalFee, render: (w) => formatBDT(w.totalFee) },
    { key: 'advance', header: 'Advance paid', align: 'right', accessor: (w) => w.fin.advance, render: (w) => formatBDT(w.fin.advance) },
    { key: 'paid', header: 'Total paid', align: 'right', accessor: (w) => w.fin.paid, render: (w) => formatBDT(w.fin.paid) },
    { key: 'remaining', header: 'Remaining payment', align: 'right', accessor: (w) => w.fin.remaining, render: (w) => <b className={w.fin.remaining > 0 && w.status === 'Completed' ? 'text-red-600' : ''}>{formatBDT(w.fin.remaining)}</b> },
    { key: 'pay', header: 'Payment', accessor: (w) => w.fin.payState, render: (w) => <StatusBadge status={w.fin.payState} /> },
    { key: 'status', header: 'Status', render: (w) => <StatusBadge status={w.status} /> },
  ];
  const filters: FilterDef<WoRow>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Issued', 'In Progress', 'Completed', 'Cancelled']), accessor: (w) => w.status },
    { key: 'pay', label: 'Payment', options: toOptions(['Unpaid', 'Advance paid', 'Part paid', 'Fully paid']), accessor: (w) => w.fin.payState },
    { key: 'type', label: 'Work type', options: toOptions(WORK_TYPES), accessor: (w) => w.workType },
    { key: 'vendor', label: 'Vendor type', options: toOptions(VENDOR_TYPES), accessor: (w) => w.vendorType },
    assignedRmFilter(refs.rms.values(), (w) => loanOf(w.loanId)?.rmId),
  ];

  const complete = async (w: WorkOrder) => {
    const note = await confirm({ title: 'Complete work order', message: `${w.workOrderNo} – ${w.workType}.`, confirmLabel: 'Mark completed', remarks: { label: 'Completion note (what was delivered)', required: true } });
    if (note === null) return;
    act(() => setWorkOrderStatus(w.id, 'Completed', note), 'Work order completed');
  };
  const cancel = async (w: WorkOrder) => {
    const note = await confirm({ title: 'Cancel work order', message: `${w.workOrderNo} – cancellation is blocked while payments exist.`, danger: true, confirmLabel: 'Cancel work order', remarks: { label: 'Reason', required: true } });
    if (note === null) return;
    act(() => setWorkOrderStatus(w.id, 'Cancelled', note), 'Work order cancelled');
  };

  const createFields: FieldDef[] = [
    { name: 'loanId', label: 'Loan account', type: 'select', required: true, span: 2, options: () => loanOptions((l) => (!loanId || l.id === loanId) && !['Closed', 'Written Off', 'Settled'].includes(l.status)), disabled: !!loanId },
    { name: 'caseId', label: 'Related case', type: 'select', options: (v) => cases.filter((c) => c.loanId === (loanId ?? v.loanId)).map((c) => ({ value: c.id, label: c.caseNo })), placeholder: 'No case' },
    { name: 'collateralId', label: 'Collateral / property', type: 'select', options: (v) => collaterals.filter((c) => c.loanId === (loanId ?? v.loanId)).map((c) => ({ value: c.id, label: `${c.type} – ${c.location}` })), placeholder: 'Not property specific' },
    { name: 'workType', label: 'Type of work', type: 'select', required: true, options: toOptions(WORK_TYPES), span: 2 },
    { name: 'vendorType', label: 'Vendor type', type: 'select', required: true, options: toOptions(VENDOR_TYPES) },
    {
      name: 'registeredVendor',
      label: 'Configured vendor / chamber',
      type: 'select',
      hidden: (v) => v.vendorType !== 'Law firm' && v.vendorType !== 'Valuer',
      options: (v) => (v.vendorType === 'Law firm' ? lawChamberOptions() : valuationVendorOptions()),
      placeholder: 'Select from Module 12 registry (or enter custom below)…',
      hint: 'From Module 12 Global Parameter registries',
    },
    {
      name: 'vendorName',
      label: 'Vendor / firm name',
      type: 'text',
      hidden: (v) => (v.vendorType === 'Law firm' || v.vendorType === 'Valuer') && !!v.registeredVendor,
      validate: (v, all2) => {
        const picked = (all2.vendorType === 'Law firm' || all2.vendorType === 'Valuer') && all2.registeredVendor;
        return !picked && !String(v ?? '').trim() ? 'Vendor / firm name is required' : undefined;
      },
    },
    { name: 'orderDate', label: 'Order date', type: 'date', required: true },
    { name: 'dueDate', label: 'Due date', type: 'date', required: true, validate: (v, all2) => (all2.orderDate && v < all2.orderDate ? 'Due date cannot be before the order date' : undefined) },
    { name: 'totalFee', label: 'Total fee', type: 'number', required: true, min: 1, prefix: '৳' },
    { name: 'advance', label: 'Advance payment (optional)', type: 'number', min: 0, prefix: '৳', validate: (v, all2) => (v && all2.totalFee && v > all2.totalFee ? 'Advance cannot exceed the total fee' : undefined) },
    { name: 'advanceRef', label: 'Advance voucher no.', type: 'text', hidden: (v) => !v.advance },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];

  return (
    <div className="space-y-4">
      <KpiGrid cols={5}>
        <StatCard label="Open work orders" value={sum.open} hint={`${sum.overdue} overdue`} icon={FileCheck2} accent={sum.overdue ? 'red' : 'sky'} />
        <StatCard label="Total fee" value={formatBDTCompact(sum.totalFee)} hint={`${sum.total} orders`} icon={Banknote} accent="navy" />
        <StatCard label="Advance paid" value={formatBDTCompact(sum.advancePaid)} icon={Banknote} accent="amber" />
        <StatCard label="Total paid" value={formatBDTCompact(sum.paid)} icon={CheckCircle2} accent="emerald" />
        <StatCard label="Remaining payment" value={formatBDTCompact(sum.remaining)} hint={sum.completedUnpaid ? `${sum.completedUnpaid} completed but unpaid` : 'Balance owed to vendors'} icon={Coins} accent={sum.completedUnpaid ? 'red' : 'violet'} />
      </KpiGrid>
      <Banner tone="info">Work orders track third-party documentation work on collateral (title search, mortgage documentation, mutation…). Payments are <b>simulated vendor payments</b> – they never change a loan balance. An advance must be the first payment; a part payment must leave a balance; the final payment must clear the balance exactly.</Banner>
      <DataTable<WoRow>
        data={rows}
        columns={columns}
        filters={filters}
        exportName={caseId ? 'case_work_orders' : 'collateral_work_orders'}
        exportModule="Legal Management"
        defaultSort={{ key: 'due', dir: 'asc' }}
        searchPlaceholder="Search work order, vendor, borrower…"
        rowClassName={(w) => (w.fin.overdue ? 'bg-red-50/40' : undefined)}
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}><Plus size={14} /> New work order</button>}
        actions={(w) => (
          <PopoverMenu
            width={230}
            items={[
              { label: 'View payments', icon: <Eye size={15} />, onClick: () => setViewing(w.id) },
              { label: 'Record payment', icon: <Banknote size={15} />, hidden: w.status === 'Cancelled' || w.fin.remaining <= 0, onClick: () => setPaying(w) },
              { label: 'Start work', icon: <PlayCircle size={15} />, hidden: w.status !== 'Issued', onClick: () => act(() => setWorkOrderStatus(w.id, 'In Progress'), 'Work started') },
              { label: 'Mark completed', icon: <CheckCircle2 size={15} />, hidden: w.status === 'Completed' || w.status === 'Cancelled', onClick: () => void complete(w) },
              { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('workOrder', w.id), onClick: () => void stepBack('workOrder', w.id, w.workOrderNo) },
              { label: 'Cancel', icon: <XCircle size={15} />, danger: true, hidden: w.status === 'Completed' || w.status === 'Cancelled', onClick: () => void cancel(w) },
            ]}
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Work order actions" onClick={toggle}><MoreHorizontal size={16} /></button>}
          />
        )}
      />

      <FormModal
        open={creating}
        title="New collateral documentation work order"
        subtitle="Issue a work to a third-party vendor, optionally with an advance payment."
        size="lg"
        fields={createFields}
        defaultValues={{ loanId: loanId ?? '', caseId: caseId ?? '', orderDate: today, dueDate: addDays(today, 30), vendorType: VENDOR_TYPES[0] }}
        submitLabel="Issue work order"
        onClose={() => setCreating(false)}
        onSubmit={(v) => {
          const r = act(
            () => createWorkOrder({ loanId: String(loanId ?? v.loanId), caseId: v.caseId ? String(v.caseId) : undefined, collateralId: v.collateralId ? String(v.collateralId) : undefined, vendorName: String(v.registeredVendor || v.vendorName || ''), vendorType: String(v.vendorType), workType: String(v.workType), orderDate: String(v.orderDate), dueDate: String(v.dueDate), totalFee: Number(v.totalFee), advance: v.advance ? Number(v.advance) : undefined, advanceRef: v.advanceRef ? String(v.advanceRef) : undefined, remarks: v.remarks ? String(v.remarks) : undefined }),
            'Work order issued',
            (w) => `${w.workOrderNo} · fee ${formatBDT(w.totalFee)}`,
          );
          if (r) setCreating(false);
        }}
      />
      {paying && <PaymentModal w={paying} onClose={() => setPaying(null)} />}
      <DetailDrawer open={!!viewed} title={viewed?.workOrderNo ?? ''} subtitle={viewed?.workType} onClose={() => setViewing(null)} width="lg" headerExtra={viewed && <div className="flex gap-1.5"><StatusBadge status={viewed.status} /><StatusBadge status={viewed.fin.payState} /></div>}>
        {viewed && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Vendor', value: `${viewed.vendorName} (${viewed.vendorType})` },
                { label: 'Loan / borrower', value: `${loanOf(viewed.loanId)?.accountNo} · ${borrower(viewed.loanId)}` },
                { label: 'Order date', value: formatDate(viewed.orderDate) },
                { label: 'Due date', value: formatDate(viewed.dueDate) },
                { label: 'Total fee', value: formatBDT(viewed.totalFee) },
                { label: 'Remaining payment', value: formatBDT(viewed.fin.remaining) },
                { label: 'Completed on', value: viewed.completedOn ? formatDate(viewed.completedOn) : undefined },
                { label: 'Case', value: viewed.caseId ? cases.find((c) => c.id === viewed.caseId)?.caseNo : undefined },
                { label: 'Remarks', value: viewed.remarks, wide: true },
              ]}
            />
            <div>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Payments</h4>
              <MiniTable rows={viewed.payments} empty="No payment made yet." cols={[{ header: 'Date', cell: (p) => formatDate(p.date) }, { header: 'Type', cell: (p) => <StatusBadge status={p.kind === 'Remaining' ? 'Final payment' : p.kind === 'Part' ? 'Part payment' : 'Advance'} /> }, { header: 'Reference', cell: (p) => p.reference }, { header: 'Amount', cell: (p) => formatBDT(p.amount), right: true }]} />
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}

function PaymentModal({ w, onClose }: { w: WorkOrder; onClose: () => void }) {
  const act = useAct();
  const fin = workOrderFinance(w, todayISO());
  const first = w.payments.length === 0;
  const kinds = [...(first ? [{ value: 'Advance', label: 'Advance payment' }] : []), { value: 'Part', label: 'Part payment' }, { value: 'Remaining', label: 'Final payment (clears the balance)' }];
  const fields: FieldDef[] = [
    { name: 'kind', label: 'Payment type', type: 'select', required: true, options: kinds },
    { name: 'amount', label: 'Amount', type: 'number', required: true, min: 1, max: fin.remaining, prefix: '৳', hint: `Remaining fee: ${formatBDT(fin.remaining)}` },
    { name: 'date', label: 'Payment date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'The payment date cannot be in the future' : undefined) },
    { name: 'reference', label: 'Voucher / reference', type: 'text', hint: 'Auto-generated if blank' },
  ];
  return (
    <FormModal
      open
      title="Record work-order payment"
      subtitle={`${w.workOrderNo} · ${w.vendorName} · simulated vendor payment`}
      fields={fields}
      defaultValues={{ kind: first ? 'Advance' : 'Remaining', amount: first ? Math.round(w.totalFee * 0.3) : fin.remaining, date: todayISO() }}
      submitLabel="Record payment"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => recordWorkOrderPayment(w.id, { kind: v.kind as never, amount: Number(v.amount), date: String(v.date), reference: v.reference ? String(v.reference) : undefined }), 'Payment recorded', (x) => `Remaining ${formatBDT(workOrderFinance(x, todayISO()).remaining)}`);
        if (r) onClose();
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Tab                                                                  */
/* ------------------------------------------------------------------ */
export function CostingTab() {
  const [params] = useSearchParams();
  const [view, setView] = useState<'costs' | 'workorders'>(params.get('view') === 'workorders' ? 'workorders' : 'costs');
  const costs = useCollection('legal_costs');
  const wos = useCollection('work_orders');
  return (
    <div>
      <SubTabs tabs={[{ key: 'costs', label: 'Legal costs', count: costs.length }, { key: 'workorders', label: 'Collateral documentation work orders', count: wos.length }]} active={view} onChange={setView} />
      {view === 'costs' ? <CostManager /> : <WorkOrderManager />}
    </div>
  );
}
