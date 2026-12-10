import { useEffect, useMemo, useRef, useState } from 'react';
import { Filter, RotateCcw } from 'lucide-react';
import { SearchableSelect } from '../common/SearchableSelect';
import { useCollection } from '../../hooks/useData';
import { EMPTY_FILTERS, formatBorrowerFilterLabel, hasAnyFilter, type PortfolioFilters } from '../../services/monitoring';
import { addDays, addMonths, todayISO } from '../../utils/format';
import { CLASSIFICATIONS, AGEING_BUCKETS } from '../../utils/classification';
import { lookupOptions } from '../../utils/options';
import { LOAN_SIZE_BANDS } from '../../utils/loanSize';
import { subProductFilterOptions } from '../../utils/subProduct';
import { cn } from '../../utils/cn';

const BORROWER_TYPES = ['Corporate', 'SME', 'Retail', 'Cards'] as const;
const FILTER_CTL = 'input portfolio-filter-ctl w-full min-w-0';

function parseSegments(value: string) {
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

function encodeSegments(selected: string[]) {
  return BORROWER_TYPES.filter((t) => selected.includes(t)).join(',');
}

function segmentTriggerLabel(value: string) {
  if (!value) return 'Segment: All';
  return `Segment: ${formatBorrowerFilterLabel(value)}`;
}

/** Multi-select for borrower segments (SME + Corporate together, etc.). */
function BorrowerSegmentFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = useMemo(() => parseSegments(value), [value]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (type: string) => {
    const next = selected.includes(type) ? selected.filter((s) => s !== type) : [...selected, type];
    onChange(encodeSegments(next));
  };

  return (
    <div ref={wrapRef} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Borrower segment"
        title={segmentTriggerLabel(value)}
        onClick={() => setOpen((o) => !o)}
        className={cn(FILTER_CTL, 'portfolio-ms-trigger', open && 'is-open', selected.length > 0 && 'border-navy-400')}
      >
        <span className="min-w-0 truncate">{segmentTriggerLabel(value)}</span>
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" aria-label="Borrower segments" className="portfolio-ms-menu">
          <button
            type="button"
            role="option"
            aria-selected={selected.length === 0}
            className={cn('portfolio-ms-option', !selected.length && 'is-selected')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
          >
            All segments
          </button>
          {BORROWER_TYPES.map((t) => {
            const checked = selected.includes(t);
            return (
              <button
                key={t}
                type="button"
                role="option"
                aria-selected={checked}
                className={cn('portfolio-ms-option', checked && 'is-selected')}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => toggle(t)}
              >
                {t}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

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
    { key: '30d', label: '30 days', from: addDays(today, -29), to: today },
    { key: '3m', label: '3 months', from: addMonths(first, -2), to: today },
    { key: '6m', label: '6 months', from: addMonths(first, -5), to: today },
    { key: 'ytd', label: 'YTD', from: `${today.slice(0, 4)}-01-01`, to: today },
    { key: 'all', label: '12 months', from: '', to: '' },
  ];
}

/** Shared filter bar — two tidy rows, no scroll. */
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
  const dirty = hasAnyFilter({ ...f, ...Object.fromEntries(Object.keys(fixed ?? {}).map((k) => [k, ''])) });

  const dimCols = extended
    ? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-8'
    : hide?.includes('region') && hide?.includes('branch')
      ? 'grid-cols-2 sm:grid-cols-4'
      : hide?.includes('region') || hide?.includes('branch')
        ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
        : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-6';

  return (
    <div className={cn('portfolio-filter-bar mb-3 rounded-lg border border-slate-200 bg-white p-2 shadow-sm', className)}>
      {/* Row 1 — period */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex h-8 items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
          <Filter size={11} /> Period
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {ps.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => set({ from: p.from, to: p.to })}
              className={cn(
                'h-8 rounded-md border px-2.5 text-[11px] font-medium transition',
                activePreset === p.key
                  ? 'border-navy-700 bg-navy-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-navy-300 hover:bg-white',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="From date"
            className="input portfolio-filter-ctl w-[9rem]"
            value={f.from}
            max={f.to || today}
            onChange={(e) => set({ from: e.target.value })}
          />
          <span className="text-[11px] text-slate-400">to</span>
          <input
            type="date"
            aria-label="To date"
            className="input portfolio-filter-ctl w-[9rem]"
            value={f.to}
            min={f.from || undefined}
            max={today}
            onChange={(e) => set({ to: e.target.value })}
          />
        </div>
        {dirty && (
          <button
            type="button"
            className="ml-auto inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-[11px] font-medium text-slate-600 hover:border-navy-300 hover:bg-slate-50"
            onClick={() => onChange({ ...EMPTY_FILTERS, ...fixed })}
          >
            <RotateCcw size={12} /> Reset
          </button>
        )}
      </div>

      {/* Row 2 — dimensions, equal columns, fill width */}
      <div className={cn('mt-2 grid gap-1.5', dimCols)}>
        {!hide?.includes('region') && (
          <SearchableSelect
            aria-label="Region"
            size="sm"
            className={FILTER_CTL}
            value={f.regionId}
            placeholder="Region: All"
            options={regions.map((r) => ({ value: r.id, label: r.name }))}
            onChange={(regionId) => set({ regionId, branchId: '', rmId: '' })}
          />
        )}
        {!hide?.includes('branch') && (
          <SearchableSelect
            aria-label="Branch"
            size="sm"
            className={FILTER_CTL}
            value={f.branchId}
            placeholder="Branch: All"
            options={branchList.map((b) => ({ value: b.id, label: b.name }))}
            onChange={(branchId) => set({ branchId, rmId: '' })}
          />
        )}
        <SearchableSelect
          aria-label="Product"
          size="sm"
          className={FILTER_CTL}
          value={f.product}
          placeholder="Product: All"
          options={lookupOptions('Loan Product')}
          onChange={(product) => set({ product, subProduct: '' })}
        />
        <SearchableSelect
          aria-label="Sub-product"
          size="sm"
          className={FILTER_CTL}
          value={f.subProduct ?? ''}
          placeholder="Sub-product: All"
          options={subProductFilterOptions(undefined, f.product || undefined)}
          onChange={(subProduct) => set({ subProduct })}
        />
        <BorrowerSegmentFilter value={f.borrowerType} onChange={(borrowerType) => set({ borrowerType })} />
        <SearchableSelect
          aria-label="Loan size"
          size="sm"
          className={FILTER_CTL}
          value={f.loanSize}
          placeholder="Loan size: All"
          options={LOAN_SIZE_BANDS.map((t) => ({ value: t, label: t }))}
          onChange={(loanSize) => set({ loanSize })}
          searchThreshold={0}
        />
        <SearchableSelect
          aria-label="Loan classification"
          size="sm"
          className={FILTER_CTL}
          value={f.classification}
          placeholder="Classification: All"
          options={CLASSIFICATIONS.map((c) => ({ value: c, label: c }))}
          onChange={(classification) => set({ classification })}
          searchThreshold={0}
        />
        {extended && (
          <>
            <SearchableSelect
              aria-label="Recovery manager"
              size="sm"
              className={FILTER_CTL}
              value={f.rmId}
              placeholder="RM: All"
              options={rmList.map((r) => ({ value: r.id, label: r.name }))}
              onChange={(rmId) => set({ rmId })}
            />
            <SearchableSelect
              aria-label="DPD bucket"
              size="sm"
              className={FILTER_CTL}
              value={f.dpdBucket}
              placeholder="DPD: All"
              options={AGEING_BUCKETS.map((b) => ({ value: b, label: `${b} days` }))}
              onChange={(dpdBucket) => set({ dpdBucket })}
              searchThreshold={0}
            />
          </>
        )}
      </div>
    </div>
  );
}
