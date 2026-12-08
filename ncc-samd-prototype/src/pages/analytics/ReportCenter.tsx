import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, Save } from 'lucide-react';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { PortfolioFilterBar } from '../../components/monitoring/PortfolioFilterBar';
import { Banner } from '../../components/rm/ui';
import { useCollection, useDataVersion } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { EMPTY_FILTERS, type PortfolioFilters } from '../../services/monitoring';
import { createRecord } from '../../services/repository';
import { REPORT_CATALOG, formatReportCell, reportDef, runReport } from '../../services/reportEngine';
import { cn } from '../../utils/cn';
import { formatDate } from '../../utils/format';

const GROUP_ORDER = ['Recovery & collection', 'Field & call activity', 'Legal', 'Classified loans', 'Portfolio', 'Performance'];
const DATE_HELP = {
  range: 'Date range applies to this report. With no dates it covers the last 12 months.',
  asof: 'Point-in-time report: the "To" date is the as-of date (classification is read from DPD history). "From" is the opening date where a comparison is shown.',
  none: 'Current snapshot – the date range does not apply to this report.',
} as const;

export function ReportCenter() {
  const [sp, setSp] = useSearchParams();
  const saved = useCollection('saved_reports');
  const toast = useToast();
  const version = useDataVersion();
  const [type, setType] = useState(sp.get('type') ?? 'Dynamic Recovery Report');
  const [filters, setFilters] = useState<PortfolioFilters>({ ...EMPTY_FILTERS });
  const [groupBy, setGroupBy] = useState('');
  const [topN, setTopN] = useState(10);
  const [saveOpen, setSaveOpen] = useState(false);
  const [loadedFrom, setLoadedFrom] = useState('');

  const def = reportDef(type) ?? REPORT_CATALOG[0];
  const savedId = sp.get('saved');

  // Load a saved report definition (?saved=ID)
  useEffect(() => {
    if (!savedId) return;
    const s = saved.find((r) => r.id === savedId);
    if (s) {
      setType(s.reportType);
      setFilters({ ...EMPTY_FILTERS, from: s.from ?? '', to: s.to ?? '', regionId: s.regionId ?? '', branchId: s.branchId ?? '', product: s.product ?? '', borrowerType: s.borrowerType ?? '', loanSize: s.loanSize ?? '', classification: s.classification ?? '', rmId: s.rmId ?? '', dpdBucket: s.dpdBucket ?? '' });
      setGroupBy(s.groupBy ?? '');
      setTopN(s.topN ?? 10);
      setLoadedFrom(s.name);
      toast.info('Saved report loaded', s.name);
    }
    const next = new URLSearchParams(sp);
    next.delete('saved');
    setSp(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId]);

  const choose = (t: string) => {
    setType(t);
    setLoadedFrom('');
    const d = reportDef(t);
    setGroupBy(d?.groupBy?.[0] ?? '');
  };
  useEffect(() => {
    if (def.groupBy && !groupBy) setGroupBy(def.groupBy[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const effective = useMemo(
    () => ({ reportType: type, ...filters, from: def.dateMode === 'none' ? '' : filters.from, to: def.dateMode === 'none' ? '' : filters.to, groupBy: def.groupBy ? groupBy || def.groupBy[0] : undefined, topN: def.topN ? topN : undefined }),
    [type, filters, def, groupBy, topN],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => runReport(effective), [effective, version]);

  const columns: Column<(typeof result.rows)[number]>[] = result.columns.map((c) => ({
    key: c.key,
    header: c.header,
    align: c.numeric ? 'right' : 'left',
    accessor: (r) => r[c.key] as string | number,
    render: (r) => formatReportCell(c, r[c.key]),
  }));

  const groups = GROUP_ORDER.map((g) => ({ group: g, items: REPORT_CATALOG.filter((r) => r.group === g) })).filter((g) => g.items.length);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[250px_1fr]">
      <aside className="card h-fit p-3 xl:sticky xl:top-2">
        <h3 className="section-title mb-2 px-1">Reports ({REPORT_CATALOG.length})</h3>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
          {groups.map((g) => (
            <div key={g.group}>
              <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">{g.group}</div>
              {g.items.map((r) => (
                <button key={r.type} type="button" onClick={() => choose(r.type)} title={r.description} className={cn('block w-full rounded-md px-2 py-1.5 text-left text-xs transition', r.type === type ? 'bg-navy-700 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>
                  {r.type}
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-navy-800">{def.type}</h2>
            <p className="text-xs text-slate-500">{def.description}</p>
            {loadedFrom && <p className="mt-0.5 text-[11px] text-sky-700">Loaded from saved report “{loadedFrom}”.</p>}
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => setSaveOpen(true)}><Save size={14} /> Save report definition</button>
        </div>

        <PortfolioFilterBar value={filters} onChange={setFilters} extended className="mb-2" />
        <div className="mb-3 flex flex-wrap items-center gap-3">
          {def.groupBy && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              Group by
              <select aria-label="Group by" className="input w-auto py-1.5 text-xs" value={groupBy || def.groupBy[0]} onChange={(e) => setGroupBy(e.target.value)}>
                {def.groupBy.map((g) => <option key={g}>{g}</option>)}
              </select>
            </label>
          )}
          {def.topN && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              Show top
              <select aria-label="Top N" className="input w-auto py-1.5 text-xs" value={topN} onChange={(e) => setTopN(Number(e.target.value))}>
                {[5, 10, 20, 50].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              RMs
            </label>
          )}
          <span className="text-[11px] text-slate-500">{DATE_HELP[def.dateMode]}</span>
        </div>

        <Banner tone="info" className="mb-3" title="Export formats">
          Reports export as <b>CSV (Excel)</b> – a comma-separated file that opens in Excel – or <b>JSON</b>. <b>PDF</b> is produced through the browser's Print → Save as PDF. Native <code>.xlsx</code> files are not generated in this prototype.
        </Banner>

        <div className="mb-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="section-title">{result.title}</h3>
            <span className="text-xs text-slate-500">{result.rows.length} rows · generated {new Date().toLocaleTimeString('en-GB')}</span>
          </div>
          {result.subtitle && <p className="text-[11px] text-slate-500">{result.subtitle}</p>}
          {def.dateMode !== 'none' && (filters.from || filters.to) && <p className="text-[11px] text-slate-500">Requested range: {filters.from ? formatDate(filters.from) : 'start'} – {filters.to ? formatDate(filters.to) : 'today'}</p>}
        </div>
        {!!result.summary?.length && (
          <div className="mb-3 flex flex-wrap gap-2">
            {result.summary.map((s) => (
              <div key={s.label} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">{s.label}</div>
                <div className="text-sm font-semibold text-navy-800">{s.value}</div>
              </div>
            ))}
          </div>
        )}
        <DataTable data={result.rows} columns={columns} exportName={result.title.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()} exportModule="Analytics & Reporting" pageSize={10} searchPlaceholder="Filter report rows…" />
        {!!result.notes?.length && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <div className="mb-1 flex items-center gap-1 font-semibold text-slate-700"><FileSpreadsheet size={12} /> Notes and assumptions</div>
            <ul className="list-disc space-y-0.5 pl-4">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        )}
      </div>

      <FormModal
        open={saveOpen}
        title="Save report definition"
        subtitle={`${type} with the current filters`}
        size="sm"
        fields={[
          { name: 'name', label: 'Report name', type: 'text', required: true },
          { name: 'description', label: 'Description', type: 'textarea' },
        ]}
        defaultValues={{}}
        submitLabel="Save report"
        onClose={() => setSaveOpen(false)}
        onSubmit={(v) => {
          const o = (x: string) => x || undefined;
          createRecord('saved_reports', {
            name: String(v.name),
            description: String(v.description ?? ''),
            reportType: type,
            from: o(effective.from ?? ''), to: o(effective.to ?? ''),
            regionId: o(filters.regionId), branchId: o(filters.branchId), product: o(filters.product), borrowerType: o(filters.borrowerType),
            loanSize: o(filters.loanSize), classification: o(filters.classification), rmId: o(filters.rmId), dpdBucket: o(filters.dpdBucket),
            groupBy: effective.groupBy, topN: effective.topN,
          });
          toast.success('Report saved', String(v.name));
          setSaveOpen(false);
        }}
      />
    </div>
  );
}
