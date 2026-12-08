import { useMemo } from 'react';
import { Filter } from 'lucide-react';
import { useCollection } from '../../hooks/useData';
import { EMPTY_FILTERS, hasAnyFilter, type PortfolioFilters } from '../../services/monitoring';
import { addDays, addMonths, todayISO } from '../../utils/format';
import { CLASSIFICATIONS, AGEING_BUCKETS } from '../../utils/classification';
import { lookupOptions } from '../../utils/options';
import { LOAN_SIZE_BANDS } from '../../utils/loanSize';
import { cn } from '../../utils/cn';

const BORROWER_TYPES = ['Corporate', 'SME', 'Retail', 'Cards'];

interface Props {
  value: PortfolioFilters;
  onChange: (f: PortfolioFilters) => void;
  /** show the RM and DPD-bucket selectors (used by the loan monitoring dashboard) */
  extended?: boolean;
  /** selectors that are fixed by the page (e.g. the region on a regional dashboard) */
  hide?: ('region' | 'branch')[];
  /** filter values that "Reset" must keep (the page's own scope) */
  fixed?: Partial<PortfolioFilters>;
  className?: string;
}

function presets(today: string): { key: string; label: string; from: string; to: string }[] {
  const first = `${today.slice(0, 8)}01`;
  return [
    { key: 'month', label: 'This month', from: first, to: today },
    { key: '30d', label: 'Last 30 days', from: addDays(today, -29), to: today },
    { key: '3m', label: 'Last 3 months', from: addMonths(first, -2), to: today },
    { key: '6m', label: 'Last 6 months', from: addMonths(first, -5), to: today },
    { key: 'ytd', label: 'Year to date', from: `${today.slice(0, 4)}-01-01`, to: today },
    { key: 'all', label: 'Last 12 months', from: '', to: '' },
  ];
}

/** Shared filter bar of the Head Office dashboard and the Loan Monitoring portfolio dashboard. */
export function PortfolioFilterBar({ value: f, onChange, extended, hide, fixed, className }: Props) {
  const regions = useCollection('regions');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const today = todayISO();
  const ps = useMemo(() => presets(today), [today]);
  const set = (patch: Partial<PortfolioFilters>) => onChange({ ...f, ...patch });
  const branchList = branches.filter((b) => !f.regionId || b.regionId === f.regionId);
  const rmList = rms.filter((r) => (!f.regionId || r.regionId === f.regionId) && (!f.branchId || r.branchId === f.branchId));
  const activePreset = ps.find((p) => p.from === f.from && p.to === f.to)?.key;

  return (
    <div className={cn('card mb-4 p-3', className)}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500"><Filter size={12} /> Period</span>
        {ps.map((p) => (
          <button key={p.key} type="button" onClick={() => set({ from: p.from, to: p.to })} className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition', activePreset === p.key ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400')}>
            {p.label}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-[11px] text-slate-500">
          From
          <input type="date" aria-label="From date" className="input w-auto py-1 text-xs" value={f.from} max={f.to || today} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="flex items-center gap-1 text-[11px] text-slate-500">
          To
          <input type="date" aria-label="To date" className="input w-auto py-1 text-xs" value={f.to} min={f.from || undefined} max={today} onChange={(e) => set({ to: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!hide?.includes('region') && (
          <select aria-label="Region" className="input w-auto py-1.5 text-xs" value={f.regionId} onChange={(e) => set({ regionId: e.target.value, branchId: '', rmId: '' })}>
            <option value="">Region: All</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        {!hide?.includes('branch') && (
          <select aria-label="Branch" className="input w-auto max-w-[200px] py-1.5 text-xs" value={f.branchId} onChange={(e) => set({ branchId: e.target.value, rmId: '' })}>
            <option value="">Branch: All</option>
            {branchList.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <select aria-label="Product" className="input w-auto py-1.5 text-xs" value={f.product} onChange={(e) => set({ product: e.target.value })}>
          <option value="">Product: All</option>
          {lookupOptions('Loan Product').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select aria-label="Borrower segment" className="input w-auto py-1.5 text-xs" value={f.borrowerType} onChange={(e) => set({ borrowerType: e.target.value })}>
          <option value="">Borrower segment: All</option>
          {BORROWER_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select aria-label="Loan size" className="input w-auto py-1.5 text-xs" value={f.loanSize} onChange={(e) => set({ loanSize: e.target.value })}>
          <option value="">Loan size: All</option>
          {LOAN_SIZE_BANDS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select aria-label="Loan classification" className="input w-auto py-1.5 text-xs" value={f.classification} onChange={(e) => set({ classification: e.target.value })}>
          <option value="">Classification: All</option>
          {CLASSIFICATIONS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {extended && (
          <>
            <select aria-label="Recovery manager" className="input w-auto max-w-[200px] py-1.5 text-xs" value={f.rmId} onChange={(e) => set({ rmId: e.target.value })}>
              <option value="">RM: All</option>
              {rmList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select aria-label="DPD bucket" className="input w-auto py-1.5 text-xs" value={f.dpdBucket} onChange={(e) => set({ dpdBucket: e.target.value })}>
              <option value="">DPD bucket: All</option>
              {AGEING_BUCKETS.map((b) => <option key={b} value={b}>{b} days</option>)}
            </select>
          </>
        )}
        {hasAnyFilter({ ...f, ...Object.fromEntries(Object.keys(fixed ?? {}).map((k) => [k, ''])) }) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ ...EMPTY_FILTERS, ...fixed })}>
            <Filter size={13} /> Reset filters
          </button>
        )}
      </div>
    </div>
  );
}
