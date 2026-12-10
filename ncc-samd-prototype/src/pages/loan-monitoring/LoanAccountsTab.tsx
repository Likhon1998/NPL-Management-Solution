import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Banknote, Eye, MoreVertical, Pencil, Plus, RefreshCw } from 'lucide-react';
import type { Loan } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useRefs } from '../../hooks/useData';
import { useVisibleLoans } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import { cn } from '../../utils/cn';
import { AGEING_BUCKETS, ageingBucket, CLASSIFICATIONS } from '../../utils/classification';
import { formatBDT } from '../../utils/format';
import { LOAN_SIZE_BANDS, loanSizeBand } from '../../utils/loanSize';
import { lookupOptions, toOptions } from '../../utils/options';
import { resolveSubProduct, subProductFilterOptions } from '../../utils/subProduct';
import { isLiveLoan } from '../../services/derived';
import { reclassify } from '../../services/loanOps';
import { getItem } from '../../services/storage';
import { loanDetailsPath } from '../../components/monitoring/links';
import { RecordRecoveryModal } from './RecordRecoveryModal';
import { LoanFormModal } from './loanForm';
import { RmDetailsCell, RmDetailsPanel, rmDetailsText } from '../../components/loan/RmDetails';
import { useDataScope } from '../../hooks/useDataScope';

type View = 'all' | 'live' | 'overdue' | 'sma' | 'npl' | 'closed';
const VIEWS: { key: View; label: string; test: (l: Loan) => boolean }[] = [
  { key: 'all', label: 'All accounts', test: () => true },
  { key: 'live', label: 'Live', test: isLiveLoan },
  { key: 'overdue', label: 'Overdue', test: (l) => isLiveLoan(l) && l.overdue > 0 },
  { key: 'sma', label: 'SMA', test: (l) => isLiveLoan(l) && l.classification === 'SMA' },
  { key: 'npl', label: 'NPL (SS / DF / BL)', test: (l) => isLiveLoan(l) && ['Sub-Standard', 'Doubtful', 'Bad/Loss'].includes(l.classification) },
  { key: 'closed', label: 'Closed', test: (l) => l.status === 'Closed' },
];

const BORROWER_TYPES = ['Corporate', 'SME', 'Retail', 'Cards'];

/** Loan Account List – 19 columns, search by borrower / CIF / account, 7 filters, links to the loan details page. */
export function LoanAccountsTab() {
  const loans = useVisibleLoans();
  const refs = useRefs();
  const scope = useDataScope();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<View>((VIEWS.find((v) => v.key === params.get('view'))?.key ?? 'all') as View);
  const [recoverFor, setRecoverFor] = useState<Loan | null>(null);
  const [formTarget, setFormTarget] = useState<Loan | 'new' | null>(null);

  const selectView = (next: View) => {
    setView(next);
    const p = new URLSearchParams(params);
    if (next === 'all') p.delete('view');
    else p.set('view', next);
    setParams(p, { replace: true });
  };

  useEffect(() => {
    const fromUrl = (VIEWS.find((v) => v.key === params.get('view'))?.key ?? 'all') as View;
    setView((cur) => (cur === fromUrl ? cur : fromUrl));
  }, [params]);

  const initial = useMemo(() => {
    const m: Record<string, string> = {};
    (['region', 'branch', 'product', 'sub', 'btype', 'lsize', 'rm', 'bucket', 'class'] as const).forEach((k) => {
      const v = params.get(k);
      if (v) m[k] = v;
    });
    return m;
    // read once per mount; the table is re-keyed when the incoming filters change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const tableKey = ['region', 'branch', 'product', 'sub', 'btype', 'lsize', 'rm', 'bucket', 'class', 'view'].map((k) => params.get(k) ?? '').join('|');

  const data = useMemo(() => loans.filter(VIEWS.find((v) => v.key === view)!.test), [loans, view]);
  const count = (v: View) => loans.filter(VIEWS.find((x) => x.key === v)!.test).length;

  const btype = (l: Loan) => refs.customers.get(l.customerId)?.borrowerType ?? '';
  const money = (get: (l: Loan) => number, danger = false): Pick<Column<Loan>, 'accessor' | 'render' | 'align'> => ({ align: 'right', accessor: get, render: (l) => <span className={danger && get(l) > 0 ? 'font-medium text-red-600' : ''}>{formatBDT(get(l))}</span> });

  const columns: Column<Loan>[] = [
    { key: 'accountNo', header: 'Account', width: '8.5rem', render: (l) => <div className="min-w-0"><Link to={loanDetailsPath(l.id)} className="block truncate font-semibold text-navy-700 hover:underline" onClick={(e) => e.stopPropagation()}>{l.accountNo}</Link>{!isLiveLoan(l) && <div className="mt-0.5"><StatusBadge status={l.status} /></div>}</div> },
    { key: 'cif', header: 'CIF', width: '5.5rem', accessor: (l) => refs.customers.get(l.customerId)?.cif ?? '', render: (l) => <span className="truncate">{refs.customers.get(l.customerId)?.cif ?? '—'}</span> },
    { key: 'borrower', header: 'Borrower', width: '9rem', accessor: (l) => refs.customerName(l.customerId), render: (l) => <span className="line-clamp-2 font-medium text-slate-800">{refs.customerName(l.customerId)}</span> },
    { key: 'btype', header: 'Type', width: '6.5rem', accessor: (l) => `${btype(l)}${l.retailType ? ` · ${l.retailType}` : ''}`, render: (l) => <span className="line-clamp-2 text-[11px]">{`${btype(l)}${l.retailType ? ` · ${l.retailType}` : ''}`}</span> },
    { key: 'product', header: 'Product', width: '7rem', render: (l) => <span className="line-clamp-2 text-[11px]">{l.product}</span> },
    { key: 'subProduct', header: 'Sub-product', width: '8rem', accessor: (l) => resolveSubProduct(l), render: (l) => <span className="line-clamp-2 text-[11px]" data-sub-product={resolveSubProduct(l)}>{resolveSubProduct(l)}</span> },
    { key: 'branch', header: 'Branch', width: '7rem', accessor: (l) => refs.branchName(l.branchId), render: (l) => <span className="line-clamp-2 text-[11px]">{refs.branchName(l.branchId)}</span> },
    { key: 'rm', header: 'RM', width: '9.5rem', accessor: (l) => rmDetailsText(l.rmId ? refs.rms.get(l.rmId) : undefined, l.rmId), render: (l) => <RmDetailsCell rmId={l.rmId} /> },
    { key: 'principal', header: 'Principal', width: '6.5rem', ...money((l) => l.principalOutstanding) },
    { key: 'interest', header: 'Interest', width: '5.75rem', ...money((l) => l.interest) },
    { key: 'penal', header: 'Penal', width: '5.5rem', ...money((l) => l.penalInterest) },
    { key: 'charges', header: 'Charges', width: '5.5rem', ...money((l) => l.charges) },
    { key: 'suspense', header: 'Suspense', width: '5.75rem', ...money((l) => l.interestSuspense) },
    { key: 'unapplied', header: 'Unapplied', width: '5.75rem', ...money((l) => l.unappliedInterest) },
    { key: 'outstanding', header: 'Outstanding', width: '6.75rem', ...money((l) => l.outstanding) },
    { key: 'claim', header: 'Claim', width: '6.5rem', align: 'right', accessor: (l) => l.totalClaim, render: (l) => <span className="font-semibold text-navy-800">{formatBDT(l.totalClaim)}</span> },
    { key: 'overdue', header: 'Overdue', width: '6.5rem', ...money((l) => l.overdue, true) },
    { key: 'dpd', header: 'DPD', width: '3.5rem', align: 'right', accessor: (l) => l.dpd, render: (l) => <span className={cn('font-semibold tabular-nums', l.dpd >= 90 ? 'text-red-600' : l.dpd >= 30 ? 'text-amber-600' : 'text-slate-700')}>{l.dpd}</span> },
    { key: 'classification', header: 'Class', width: '6.5rem', render: (l) => <StatusBadge status={l.classification} />, accessor: (l) => l.classification },
  ];

  const filters: FilterDef<Loan>[] = [
    { key: 'region', label: 'Region', options: [...refs.regions.values()].map((r) => ({ value: r.id, label: r.name })), accessor: (l) => refs.branches.get(l.branchId)?.regionId },
    { key: 'branch', label: 'Branch', options: [...refs.branches.values()].map((b) => ({ value: b.id, label: b.name })), accessor: (l) => l.branchId },
    { key: 'product', label: 'Product', options: lookupOptions('Loan Product'), accessor: (l) => l.product },
    { key: 'sub', label: 'Sub-product', options: subProductFilterOptions(data), accessor: (l) => resolveSubProduct(l) },
    { key: 'btype', label: 'Borrower type', options: toOptions(BORROWER_TYPES), accessor: btype },
    { key: 'lsize', label: 'Loan size', options: toOptions([...LOAN_SIZE_BANDS]), accessor: (l) => loanSizeBand(l.sanctionAmount) },
    { key: 'rm', label: 'RM', options: [...refs.rms.values()].map((r) => ({ value: r.id, label: r.name })), accessor: (l) => l.rmId },
    { key: 'bucket', label: 'DPD bucket', options: AGEING_BUCKETS.map((b) => ({ value: b, label: `${b} days` })), accessor: (l) => ageingBucket(l.dpd) },
    { key: 'class', label: 'Classification', options: toOptions(CLASSIFICATIONS), accessor: (l) => l.classification },
  ];

  return (
    <>
      {scope.mode === 'rm' && scope.selfRmId && (
        <div className="mb-3">
          <RmDetailsPanel rmId={scope.selfRmId} title="RM details" />
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick view">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" onClick={() => selectView(v.key)} className={cn('rounded-full border px-3 py-1 text-xs font-medium transition', view === v.key ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400')}>
            {v.label} <span className={cn('ml-1 text-[10px]', view === v.key ? 'text-white/80' : 'text-slate-400')}>{count(v.key)}</span>
          </button>
        ))}
      </div>
      <DataTable<Loan>
        key={tableKey}
        data={data}
        columns={columns}
        filters={filters}
        initialFilters={initial}
        searchPlaceholder="Search by borrower name, CIF or account number…"
        searchText={(l) => `${refs.customerName(l.customerId)} ${refs.customers.get(l.customerId)?.cif ?? ''} ${l.accountNo} ${l.product} ${resolveSubProduct(l)} ${rmDetailsText(l.rmId ? refs.rms.get(l.rmId) : undefined, l.rmId)}`}
        exportName="loan_accounts"
        exportModule="Loan Monitoring"
        defaultSort={{ key: 'dpd', dir: 'desc' }}
        pageSize={25}
        emptyTitle="No loan accounts"
        actionsWidth="7.25rem"
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setFormTarget('new')}><Plus size={14} /> New loan account</button>}
        actions={(l) => (
          <div className="flex items-center justify-end gap-0.5">
            <Link to={loanDetailsPath(l.id)} className="btn-icon" title="View loan details" aria-label={`View ${l.accountNo}`}><Eye size={16} /></Link>
            <button className="btn-icon" title="Edit" aria-label={`Edit ${l.accountNo}`} onClick={() => setFormTarget(l)}><Pencil size={15} /></button>
            <PopoverMenu
              width={240}
              items={[
                { label: 'Record recovery', icon: <Banknote size={15} />, disabled: l.outstanding <= 0, onClick: () => setRecoverFor(l) },
                {
                  label: 'Recalculate DPD & balances',
                  icon: <RefreshCw size={15} />,
                  onClick: () => {
                    const before = getItem('loans', l.id) ?? l;
                    return reclassify(l) ? toast.success('Classification updated', `${l.accountNo}: ${before.classification} → recalculated from DPD ${l.dpd}`) : toast.info('Recalculated', 'All derived fields are up to date; classification unchanged.');
                  },
                },
              ]}
              trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" onClick={toggle} aria-label="More actions" title="More actions"><MoreVertical size={16} /></button>}
            />
          </div>
        )}
      />
      <RecordRecoveryModal loan={recoverFor} onClose={() => setRecoverFor(null)} />
      <LoanFormModal target={formTarget} onClose={() => setFormTarget(null)} />
    </>
  );
}
