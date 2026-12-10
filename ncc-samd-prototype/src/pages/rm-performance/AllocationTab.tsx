import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Play, Shuffle, UserCog, Users } from 'lucide-react';
import type { Allocation, Loan } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { Modal } from '../../components/modals/Modal';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard } from '../../components/charts/Charts';
import { Banner, LoanCell, Section, SubTabs, useAct, useRmData } from '../../components/rm/ui';
import { useRefs } from '../../hooks/useData';
import { allocateLoans, applyAutoAllocation, previewAutoAllocation } from '../../services/rmOps';
import { getActiveRecoveryConfig } from '../../services/recoveryConfigOps';
import { DEFAULT_WEIGHTS, EMPTY_SCOPE, WEIGHT_LABELS, isLiveLoan, type AllocationParams, type AllocationPlan, type AllocationWeights } from '../../services/rmEngine';
import { AGEING_BUCKETS, ageingBucket } from '../../utils/classification';
import { formatBDT, formatBDTCompact, formatDateTime } from '../../utils/format';
import { lookupOptions, toOptions } from '../../utils/options';
import { resolveSubProduct, subProductFilterOptions } from '../../utils/subProduct';
import { cn } from '../../utils/cn';
import { RmDetailsCell, rmDetailsText } from '../../components/loan/RmDetails';

type View = 'assigned' | 'auto' | 'history';
const BORROWER_TYPES = ['Corporate', 'SME', 'Retail', 'Cards'];

export function AllocationTab() {
  const [view, setView] = useState<View>('assigned');
  const data = useRmData();
  return (
    <div>
      <Banner className="mb-3" title="How allocation works">
        Moving an account changes the loan&apos;s Recovery Manager everywhere (monitoring, PTPs, tasks, visits and calls that are still open can move with it). Every move is written to the allocation history and the audit trail.
      </Banner>
      <SubTabs<View>
        tabs={[
          { key: 'assigned', label: 'Assigned accounts', count: data.loans.filter(isLiveLoan).length },
          { key: 'auto', label: 'Automatic allocation (simulation)' },
          { key: 'history', label: 'Allocation history', count: data.allocations.length },
        ]}
        active={view}
        onChange={setView}
      />
      {view === 'assigned' && <AssignedView />}
      {view === 'auto' && <AutoView />}
      {view === 'history' && <HistoryView />}
    </div>
  );
}

/* --------------------------------- assigned accounts --------------------------------- */
function AssignedView() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const [params] = useSearchParams();
  const [target, setTarget] = useState<Loan | null>(null);
  const [bulk, setBulk] = useState(false);
  const activeRms = data.rms.filter((r) => r.status === 'Active');
  const lastAlloc = useMemo(() => {
    const m = new Map<string, Allocation>();
    [...data.allocations].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)).forEach((a) => m.set(a.loanId, a));
    return m;
  }, [data.allocations]);
  const loans = data.loans.filter(isLiveLoan);
  const initialRm = params.get('rm') ?? '';

  const columns: Column<Loan>[] = [
    { key: 'loan', header: 'Loan / borrower', width: '16%', accessor: (l) => refs.loanLabel(l.id), render: (l) => <LoanCell loanId={l.id} /> },
    { key: 'product', header: 'Product', width: '11%', render: (l) => <span className="line-clamp-2 text-[11px]">{l.product}</span> },
    { key: 'subProduct', header: 'Sub-product', width: '12%', accessor: (l) => resolveSubProduct(l), render: (l) => <span className="line-clamp-2 text-[11px]">{resolveSubProduct(l)}</span> },
    { key: 'type', header: 'Type', width: '8%', accessor: (l) => refs.customers.get(l.customerId)?.borrowerType },
    { key: 'branch', header: 'Branch', width: '11%', accessor: (l) => refs.branchName(l.branchId), render: (l) => <span className="line-clamp-2 text-[11px]">{refs.branchName(l.branchId)}</span> },
    { key: 'dpd', header: 'DPD', width: '6%', align: 'right', accessor: (l) => l.dpd },
    { key: 'class', header: 'Class', width: '10%', accessor: (l) => l.classification, render: (l) => <StatusBadge status={l.classification} /> },
    { key: 'overdue', header: 'Overdue', width: '11%', align: 'right', accessor: (l) => l.overdue, render: (l) => formatBDT(l.overdue) },
    { key: 'rm', header: 'Assigned RM', width: '16%', accessor: (l) => rmDetailsText(l.rmId ? refs.rms.get(l.rmId) : undefined, l.rmId), render: (l) => <RmDetailsCell rmId={l.rmId} /> },
    { key: 'last', header: 'Last allocation', width: '13%', accessor: (l) => lastAlloc.get(l.id)?.createdAt ?? '', render: (l) => (lastAlloc.get(l.id) ? <span className="text-[11px] text-slate-500">{formatDateTime(lastAlloc.get(l.id)!.createdAt)}</span> : <span className="text-slate-400">—</span>) },
  ];
  const filters: FilterDef<Loan>[] = [
    { key: 'rm', label: 'Recovery Manager', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (l) => l.rmId },
    { key: 'bucket', label: 'DPD bucket', options: AGEING_BUCKETS.map((b) => ({ value: b, label: `${b} days` })), accessor: (l) => ageingBucket(l.dpd) },
    { key: 'region', label: 'Region', options: [...refs.regions.values()].map((r) => ({ value: r.id, label: r.name })), accessor: (l) => refs.branches.get(l.branchId)?.regionId },
    { key: 'product', label: 'Product', options: lookupOptions('Loan Product'), accessor: (l) => l.product },
    { key: 'subProduct', label: 'Sub-product', options: subProductFilterOptions(loans), accessor: (l) => resolveSubProduct(l) },
    { key: 'type', label: 'Borrower type', options: toOptions(BORROWER_TYPES), accessor: (l) => refs.customers.get(l.customerId)?.borrowerType },
  ];
  const fields: FieldDef[] = [
    { name: 'toRmId', label: 'Allocate to', type: 'select', required: true, span: 2, options: () => activeRms.filter((r) => r.id !== target?.rmId).map((r) => ({ value: r.id, label: `${r.name} – ${refs.branchName(r.branchId)} (${data.loans.filter((l) => l.rmId === r.id && isLiveLoan(l)).length} loans)` })) },
    { name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'Why is this account being moved?' },
    { name: 'moveOpenItems', label: 'Move pending PTPs, open tasks, planned visits and scheduled calls to the new RM', type: 'checkbox', span: 2 },
  ];
  return (
    <>
      <DataTable
        data={loans}
        columns={columns}
        filters={filters}
        initialFilters={initialRm ? { rm: initialRm } : undefined}
        exportName="assigned_accounts"
        searchPlaceholder="Search account, borrower, RM…"
        searchText={(l) => `${refs.loanLabel(l.id)} ${rmDetailsText(l.rmId ? refs.rms.get(l.rmId) : undefined, l.rmId)}`}
        defaultSort={{ key: 'dpd', dir: 'desc' }}
        onRowClick={(l) => setTarget(l)}
        actionsWidth="3.5rem"
        toolbar={<button className="btn btn-secondary btn-sm" onClick={() => setBulk(true)}><Users size={14} /> Bulk allocation</button>}
        actions={(l) => (
          <button
            type="button"
            className="btn-icon text-navy-800 hover:bg-navy-100"
            title="Allocate / reassign"
            aria-label={`Allocate ${l.accountNo}`}
            onClick={(e) => { e.stopPropagation(); setTarget(l); }}
          >
            <UserCog size={15} />
          </button>
        )}
      />
      <FormModal
        open={!!target}
        title={target?.rmId ? 'Allocate / reassign account' : 'Allocate account'}
        subtitle={target ? `${target.accountNo} · ${refs.loanCustomer(target.id)} · currently ${refs.rmName(target.rmId)}` : undefined}
        fields={fields}
        defaultValues={{ moveOpenItems: true }}
        submitLabel="Allocate"
        onClose={() => setTarget(null)}
        onSubmit={(v) => {
          if (!target) return;
          const ok = act(() => allocateLoans([target.id], String(v.toRmId), { method: 'Reassignment', reason: String(v.reason ?? ''), moveOpenItems: Boolean(v.moveOpenItems) }), 'Account reassigned', (r) => (r.moved ? `${target.accountNo} → ${refs.rmName(String(v.toRmId))}${r.openItemsMoved ? ` · ${r.openItemsMoved} open item(s) moved` : ''}` : r.skipped[0]?.why));
          if (ok) setTarget(null);
        }}
      />
      <BulkModal open={bulk} onClose={() => setBulk(false)} />
    </>
  );
}

const UNASSIGNED = '__unassigned__';

function BulkModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bucket, setBucket] = useState('');
  const [reason, setReason] = useState('');
  const [moveOpen, setMoveOpen] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const isUnassignedLoan = (l: Loan) => !l.rmId || !refs.rms.has(l.rmId);
  const matchesFrom = (l: Loan, fromKey: string) => (fromKey === UNASSIGNED ? isUnassignedLoan(l) : l.rmId === fromKey);

  const candidates = useMemo(
    () =>
      data.loans
        .filter((l) => isLiveLoan(l) && matchesFrom(l, from) && (!bucket || ageingBucket(l.dpd) === bucket))
        .sort((a, b) => b.outstanding - a.outstanding || a.accountNo.localeCompare(b.accountNo)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs.rms identity is stable enough for this modal
    [data.loans, from, bucket, refs.rms],
  );

  const unassignedCount = useMemo(
    () => data.loans.filter((l) => isLiveLoan(l) && isUnassignedLoan(l)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.loans, refs.rms],
  );

  const syncSelection = (fromKey: string, dpdBucket: string, keep?: Set<string>) => {
    const next = data.loans
      .filter((l) => isLiveLoan(l) && matchesFrom(l, fromKey) && (!dpdBucket || ageingBucket(l.dpd) === dpdBucket))
      .map((l) => l.id);
    if (!keep) {
      setSelected(new Set(next));
      return;
    }
    setSelected(new Set(next.filter((id) => keep.has(id))));
  };

  const ids = candidates.filter((l) => selected.has(l.id)).map((l) => l.id);
  const selectedOut = candidates.filter((l) => selected.has(l.id)).reduce((s, l) => s + l.outstanding, 0);
  const allChecked = candidates.length > 0 && ids.length === candidates.length;
  const someChecked = ids.length > 0 && ids.length < candidates.length;
  const active = data.rms.filter((r) => r.status === 'Active');
  const invalid = !from || !to || from === to || !reason.trim() || !ids.length;

  const close = () => {
    setFrom('');
    setTo('');
    setBucket('');
    setReason('');
    setMoveOpen(true);
    setSelected(new Set());
    onClose();
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allChecked) setSelected(new Set());
    else setSelected(new Set(candidates.map((l) => l.id)));
  };

  return (
    <Modal
      open={open}
      size="lg"
      onClose={close}
      title="Bulk allocation"
      subtitle="Choose a Recovery Manager or Unassigned, tick the accounts, then allocate them to an RM"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={invalid}
            onClick={() => {
              const ok = act(
                () => allocateLoans(ids, to, { method: from === UNASSIGNED ? 'Manual' : 'Reassignment', reason, moveOpenItems: moveOpen }),
                'Accounts allocated',
                (r) => `${r.moved} account(s) moved to ${refs.rmName(to)}${r.skipped.length ? ` · ${r.skipped.length} skipped` : ''}`,
              );
              if (ok) close();
            }}
          >
            Allocate {ids.length || ''} account(s)
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="bulk-from-rm">From RM <span className="text-red-500">*</span></label>
          <SearchableSelect
            id="bulk-from-rm"
            value={from}
            onChange={(rmId) => {
              setFrom(rmId);
              if (to === rmId) setTo('');
              syncSelection(rmId, bucket);
            }}
            placeholder="Select…"
            options={[
              { value: UNASSIGNED, label: `Unassigned (${unassignedCount})` },
              ...data.rms.map((r) => ({
                value: r.id,
                label: `${r.name}${r.status !== 'Active' ? ' (inactive)' : ''}`,
              })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="bulk-to-rm">To RM <span className="text-red-500">*</span></label>
          <SearchableSelect
            id="bulk-to-rm"
            value={to}
            onChange={setTo}
            placeholder="Select…"
            options={active.filter((r) => r.id !== from).map((r) => ({ value: r.id, label: r.name }))}
          />
        </div>
        <div>
          <label className="label" htmlFor="bulk-dpd">DPD bucket (optional)</label>
          <SearchableSelect
            id="bulk-dpd"
            value={bucket}
            onChange={(next) => {
              setBucket(next);
              syncSelection(from, next, selected);
            }}
            placeholder="All buckets"
            options={AGEING_BUCKETS.map((b) => ({ value: b, label: `${b} days` }))}
          />
        </div>
        <div className="flex items-end text-xs text-slate-600">
          {from ? (
            <span>
              <b>{ids.length}</b> of {candidates.length} account(s) selected
              {ids.length ? ` · ${formatBDTCompact(selectedOut)} outstanding` : ''}.
            </span>
          ) : (
            'Select an RM or “Unassigned” to load accounts.'
          )}
        </div>

        <div className="sm:col-span-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label className="label mb-0">Accounts to allocate <span className="text-red-500">*</span></label>
            {from && candidates.length > 0 && (
              <div className="flex items-center gap-2 text-[11px]">
                <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
                  {allChecked ? 'Clear all' : 'Select all'}
                </button>
              </div>
            )}
          </div>
          {!from ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">
              Choose a From RM (or Unassigned) to load accounts.
            </p>
          ) : candidates.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">
              {from === UNASSIGNED
                ? `No unassigned live accounts${bucket ? ` in the ${bucket} DPD bucket` : ''}.`
                : `No live accounts for this RM${bucket ? ` in the ${bucket} DPD bucket` : ''}.`}
            </p>
          ) : (
            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[32rem] table-fixed text-xs">
                <colgroup>
                  <col style={{ width: '2.5rem' }} />
                  <col />
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '14%' }} />
                </colgroup>
                <thead className="sticky top-0 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-slate-300"
                        checked={allChecked}
                        ref={(el) => {
                          if (el) el.indeterminate = someChecked;
                        }}
                        onChange={toggleAll}
                        aria-label="Select all accounts"
                      />
                    </th>
                    <th className="truncate px-2 py-1.5">Account / borrower</th>
                    <th className="px-2 py-1.5 text-right">Outstanding</th>
                    <th className="px-2 py-1.5 text-right">DPD</th>
                    <th className="truncate px-2 py-1.5">Class</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidates.map((l) => {
                    const checked = selected.has(l.id);
                    return (
                      <tr key={l.id} className={cn('hover:bg-navy-50/40', checked && 'bg-navy-50/30')}>
                        <td className="px-2 py-1.5 align-middle">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 rounded border-slate-300"
                            checked={checked}
                            onChange={() => toggleOne(l.id)}
                            aria-label={`Select ${l.accountNo}`}
                          />
                        </td>
                        <td className="overflow-hidden px-2 py-1.5">
                          <LoanCell loanId={l.id} />
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums font-medium text-slate-800">{formatBDT(l.outstanding)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{l.dpd}</td>
                        <td className="overflow-hidden px-2 py-1.5"><StatusBadge status={l.classification} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="sm:col-span-2">
          <label className="label" htmlFor="bulk-reason">Reason <span className="text-red-500">*</span></label>
          <textarea id="bulk-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. RM on extended leave" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
          <input type="checkbox" checked={moveOpen} onChange={(e) => setMoveOpen(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
          Move pending PTPs, open tasks, planned visits and scheduled calls too
        </label>
      </div>
    </Modal>
  );
}

/* --------------------------------- automatic (simulated) --------------------------------- */
function AutoView() {
  const data = useRmData();
  const refs = useRefs();
  const act = useAct();
  const cfgRule = getActiveRecoveryConfig()?.autoAllocationRule;
  const [weights, setWeights] = useState<AllocationWeights>(() =>
    cfgRule
      ? {
          geography: cfgRule.geographyWeight,
          borrowerType: cfgRule.borrowerTypeWeight,
          product: cfgRule.productWeight,
          dpdBucket: cfgRule.dpdBucketWeight,
          workload: cfgRule.workloadWeight,
          effectiveness: cfgRule.effectivenessWeight,
        }
      : { ...DEFAULT_WEIGHTS },
  );
  const [scope, setScope] = useState({ ...EMPTY_SCOPE });
  const [margin, setMargin] = useState(() => cfgRule?.minScoreMargin ?? 4);
  const [maxMoves, setMaxMoves] = useState(() => cfgRule?.maxMovesPerBatch ?? 25);
  const [plan, setPlan] = useState<{ plan: AllocationPlan; params: AllocationParams } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [moveOpen, setMoveOpen] = useState(() => cfgRule?.moveOpenItemsByDefault ?? true);
  const branches = data.branches.filter((b) => !scope.regionId || b.regionId === scope.regionId);

  const run = () => {
    const params: AllocationParams = { weights, scope, margin, maxMoves };
    const p = previewAutoAllocation(params);
    setPlan({ plan: p, params });
    setPicked(new Set(p.proposals.map((x) => x.loanId)));
  };
  const chosen = plan ? plan.plan.proposals.filter((p) => picked.has(p.loanId)) : [];
  const loadChart = plan
    ? plan.plan.before.map((b) => ({ name: refs.rmName(b.rmId).split(' ').slice(0, 2).join(' '), before: b.accounts, after: plan.plan.after.find((a) => a.rmId === b.rmId)?.accounts ?? 0 }))
    : [];
  const setScopeVal = (patch: Partial<typeof scope>) => { setScope((s) => ({ ...s, ...patch })); setPlan(null); };

  return (
    <div className="space-y-4">
      <Banner tone="warning" title="Simulation only">
        The automatic allocation scores every live account against every active RM using the weights below. Nothing changes until you review the proposals and press <b>Apply</b>.
      </Banner>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Criteria weights" subtitle="Higher weight = that criterion matters more in the match score (0-40)">
          <div className="space-y-2.5">
            {(Object.keys(weights) as (keyof AllocationWeights)[]).map((k) => (
              <label key={k} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 text-xs text-slate-700">
                <span>{WEIGHT_LABELS[k]}</span>
                <span className="w-8 text-right font-semibold text-navy-800">{weights[k]}</span>
                <input type="range" min={0} max={40} value={weights[k]} className="col-span-2 accent-navy-700" onChange={(e) => { setWeights({ ...weights, [k]: Number(e.target.value) }); setPlan(null); }} aria-label={WEIGHT_LABELS[k]} />
              </label>
            ))}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="text-xs text-slate-700">Move only if the new RM scores at least<input type="number" className="input mt-1" min={0} max={50} value={margin} onChange={(e) => { setMargin(Math.max(0, Number(e.target.value) || 0)); setPlan(null); }} /> points better</label>
              <label className="text-xs text-slate-700">Maximum proposals<input type="number" className="input mt-1" min={1} max={200} value={maxMoves} onChange={(e) => { setMaxMoves(Math.min(200, Math.max(1, Number(e.target.value) || 1))); setPlan(null); }} /></label>
            </div>
          </div>
        </Section>
        <Section title="Accounts to consider" subtitle="Leave blank to evaluate the whole live portfolio">
          <div className="grid gap-3 sm:grid-cols-2">
            <ScopeSelect label="Region" value={scope.regionId} onChange={(v) => setScopeVal({ regionId: v, branchId: '' })} options={[...refs.regions.values()].map((r) => ({ value: r.id, label: r.name }))} />
            <ScopeSelect label="Branch" value={scope.branchId} onChange={(v) => setScopeVal({ branchId: v })} options={branches.map((b) => ({ value: b.id, label: b.name }))} />
            <ScopeSelect label="Product" value={scope.product} onChange={(v) => setScopeVal({ product: v, subProduct: '' })} options={lookupOptions('Loan Product')} />
            <ScopeSelect label="Sub-product" value={scope.subProduct} onChange={(v) => setScopeVal({ subProduct: v })} options={subProductFilterOptions(data.loans, scope.product || undefined)} />
            <ScopeSelect label="Borrower type" value={scope.borrowerType} onChange={(v) => setScopeVal({ borrowerType: v })} options={toOptions(BORROWER_TYPES)} />
            <ScopeSelect label="DPD bucket" value={scope.dpdBucket} onChange={(v) => setScopeVal({ dpdBucket: v })} options={AGEING_BUCKETS.map((b) => ({ value: b, label: `${b} days` }))} />
            <ScopeSelect label="Currently with RM" value={scope.fromRmId} onChange={(v) => setScopeVal({ fromRmId: v })} options={data.rms.map((r) => ({ value: r.id, label: r.name }))} />
            <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-2"><input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={scope.unassignedOnly} onChange={(e) => setScopeVal({ unassignedOnly: e.target.checked })} /> Only accounts with no active RM (inactive or unassigned)</label>
          </div>
          <div className="mt-4 flex justify-end"><button className="btn btn-primary" onClick={run}><Play size={14} /> Run simulation</button></div>
        </Section>
      </div>

      {plan && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="card p-4 text-sm">
              <h3 className="section-title mb-2">Simulation result</h3>
              <div className="space-y-1 text-[13px]">
                <div className="flex justify-between"><span className="text-slate-500">Accounts evaluated</span><b>{plan.plan.evaluated}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Already best matched</span><b>{plan.plan.kept}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Proposed moves</span><b className="text-navy-800">{plan.plan.proposals.length}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Selected to apply</span><b>{chosen.length}</b></div>
              </div>
              <button className="btn btn-primary mt-3 w-full" disabled={!chosen.length} onClick={() => setConfirm(true)}><Shuffle size={14} /> Apply {chosen.length} selected move(s)</button>
            </div>
            <div className="lg:col-span-2">
              <BarChartCard title="RM workload – before and after" subtitle="Live accounts per RM if the selected proposals were applied" data={loadChart} xKey="name" series={[{ key: 'before', label: 'Before', color: '#cbd5e1' }, { key: 'after', label: 'After', color: '#173a74' }]} height={220} />
            </div>
          </div>
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <h3 className="section-title">Proposed moves</h3>
              <div className="flex gap-2 text-xs">
                <button className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set(plan.plan.proposals.map((p) => p.loanId)))}>Select all</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())}>Clear</button>
              </div>
            </div>
            {plan.plan.proposals.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-slate-500">No account would be a clearly better fit with another RM under these weights and margin. Lower the margin or change the weights to explore other outcomes.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                    <tr><th className="w-8 px-3 py-2" /><th className="px-3 py-2">Account / borrower</th><th className="px-3 py-2">Move</th><th className="px-3 py-2 text-right">Score</th><th className="px-3 py-2">Why</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {plan.plan.proposals.map((p) => (
                      <tr key={p.loanId} className={cn(picked.has(p.loanId) ? 'bg-white' : 'bg-slate-50/60 text-slate-400')}>
                        <td className="px-3 py-2"><input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={picked.has(p.loanId)} aria-label={`Select ${refs.loanAccount(p.loanId)}`} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(p.loanId); else n.delete(p.loanId); setPicked(n); }} /></td>
                        <td className="px-3 py-2"><LoanCell loanId={p.loanId} /></td>
                        <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5">{refs.rmName(p.fromRmId)} <ArrowRight size={12} /> <b className="text-navy-800">{refs.rmName(p.toRmId)}</b></span></td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.fromScore} → <b className="text-emerald-700">{p.toScore}</b></td>
                        <td className="px-3 py-2 text-slate-600">{p.reason}<div className="mt-0.5 text-[10px] text-slate-400">{p.breakdown.map((b) => `${b.label} ${b.points}`).join(' · ')}</div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <Modal
        open={confirm}
        title="Apply automatic allocation"
        subtitle={`${chosen.length} account(s) will be reassigned`}
        onClose={() => setConfirm(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setConfirm(false)}>Cancel</button>
            <button
              className="btn btn-primary"
              onClick={() => {
                if (!plan) return;
                const ok = act(() => applyAutoAllocation(chosen, plan.params, moveOpen), 'Automatic allocation applied', (r) => `${r.moved} account(s) moved${r.openItemsMoved ? ` · ${r.openItemsMoved} open item(s) moved` : ''}`);
                if (ok) { setConfirm(false); setPlan(null); setPicked(new Set()); }
              }}
            >
              Apply allocation
            </button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-600">This writes the new RM to each loan and records one allocation-history entry per account (method <b>Automatic</b>, with the score and the weights used).</p>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={moveOpen} onChange={(e) => setMoveOpen(e.target.checked)} className="h-4 w-4 rounded border-slate-300" /> Move pending PTPs, open tasks, planned visits and scheduled calls with the accounts</label>
      </Modal>
    </div>
  );
}

function ScopeSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="text-xs text-slate-700">
      {label}
      <SearchableSelect size="sm" className="mt-1" value={value} onChange={onChange} placeholder="All" options={options} />
    </label>
  );
}

/* --------------------------------- history --------------------------------- */
function HistoryView() {
  const data = useRmData();
  const refs = useRefs();
  const columns: Column<Allocation>[] = [
    { key: 'when', header: 'When', accessor: (a) => a.createdAt, render: (a) => formatDateTime(a.createdAt) },
    { key: 'loan', header: 'Loan / borrower', accessor: (a) => refs.loanLabel(a.loanId), render: (a) => <LoanCell loanId={a.loanId} /> },
    { key: 'move', header: 'From → To', accessor: (a) => `${refs.rmName(a.fromRmId)} ${refs.rmName(a.toRmId)}`, render: (a) => <span className="inline-flex items-center gap-1.5">{a.fromRmId ? refs.rmName(a.fromRmId) : <i className="text-slate-400">unassigned</i>} <ArrowRight size={12} /> <b className="text-navy-800">{refs.rmName(a.toRmId)}</b></span> },
    { key: 'method', header: 'Method', render: (a) => <StatusBadge status={a.method} /> },
    { key: 'reason', header: 'Reason', render: (a) => <span className="line-clamp-2 max-w-xs text-slate-700" title={a.criteria ?? a.reason}>{a.reason}</span> },
    { key: 'score', header: 'Score', align: 'right', accessor: (a) => a.score ?? '', render: (a) => (a.score !== undefined ? a.score : '—') },
    { key: 'items', header: 'Open items moved', align: 'right', accessor: (a) => a.movedOpenItems ?? 0 },
    { key: 'by', header: 'Allocated by', accessor: (a) => a.allocatedByName },
    { key: 'batch', header: 'Batch', accessor: (a) => a.batchId ?? '', render: (a) => <span className="text-[11px] text-slate-500">{a.batchId ?? '—'}</span> },
  ];
  const filters: FilterDef<Allocation>[] = [
    { key: 'method', label: 'Method', options: toOptions(['Manual', 'Reassignment', 'Automatic']), accessor: (a) => a.method },
    { key: 'to', label: 'New RM', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (a) => a.toRmId },
    { key: 'from', label: 'Previous RM', options: data.rms.map((r) => ({ value: r.id, label: r.name })), accessor: (a) => a.fromRmId },
  ];
  return <DataTable data={data.allocations} columns={columns} filters={filters} dateFilter={{ label: 'Allocated', accessor: (a) => a.createdAt }} exportName="allocation_history" searchPlaceholder="Search account, borrower, RM…" searchText={(a) => `${refs.loanLabel(a.loanId)} ${refs.rmName(a.toRmId)} ${refs.rmName(a.fromRmId)} ${a.reason}`} defaultSort={{ key: 'when', dir: 'desc' }} emptyMessage="No allocation has been recorded yet." />;
}
