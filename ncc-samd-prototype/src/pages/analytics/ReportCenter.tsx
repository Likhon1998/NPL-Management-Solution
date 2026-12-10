import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, Printer, Save, Upload } from 'lucide-react';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { PortfolioFilterBar } from '../../components/monitoring/PortfolioFilterBar';
import { Banner } from '../../components/rm/ui';
import { useCollection, useDataVersion } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { EMPTY_FILTERS, type PortfolioFilters } from '../../services/monitoring';
import { createRecord } from '../../services/repository';
import { reportDef, formatReportCell, runReport } from '../../services/reportEngine';
import {
  downloadBlankBankTemplate,
  downloadFilledBankReport,
  findBankTemplateByEngineType,
  hasBankExcelFile,
  printBankReport,
  uploadBankExcelTemplate,
} from '../../services/bankReportTemplates';
import type { BankReportTemplate } from '../../types';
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
  const bankTemplates = useCollection('bank_report_templates');
  const toast = useToast();
  const version = useDataVersion();
  const activeTemplates = useMemo(
    () => bankTemplates.filter((t) => t.status === 'Active').sort((a, b) => a.code.localeCompare(b.code)),
    [bankTemplates],
  );
  const [templateCode, setTemplateCode] = useState(sp.get('template') ?? '');
  const [filters, setFilters] = useState<PortfolioFilters>({ ...EMPTY_FILTERS });
  const [groupBy, setGroupBy] = useState('');
  const [topN, setTopN] = useState(10);
  const [saveOpen, setSaveOpen] = useState(false);
  const [loadedFrom, setLoadedFrom] = useState('');
  const excelInputRef = useRef<HTMLInputElement>(null);

  const tpl: BankReportTemplate | undefined =
    activeTemplates.find((t) => t.code === templateCode) ??
    activeTemplates.find((t) => t.engineReportType === (sp.get('type') ?? '')) ??
    activeTemplates[0];

  const type = tpl?.engineReportType ?? 'Dynamic Recovery Report';
  const def = reportDef(type) ?? { type, group: 'Portfolio', description: '', dateMode: 'none' as const };
  const savedId = sp.get('saved');

  useEffect(() => {
    if (!templateCode && tpl) setTemplateCode(tpl.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl?.code]);

  useEffect(() => {
    if (!savedId) return;
    const s = saved.find((r) => r.id === savedId);
    if (s) {
      const linked = s.templateCode
        ? activeTemplates.find((t) => t.code === s.templateCode)
        : findBankTemplateByEngineType(s.reportType) ?? activeTemplates.find((t) => t.engineReportType === s.reportType);
      if (linked) setTemplateCode(linked.code);
      setFilters({
        ...EMPTY_FILTERS,
        from: s.from ?? '',
        to: s.to ?? '',
        regionId: s.regionId ?? '',
        branchId: s.branchId ?? '',
        product: s.product ?? '',
        subProduct: s.subProduct ?? '',
        borrowerType: s.borrowerType ?? '',
        loanSize: s.loanSize ?? '',
        classification: s.classification ?? '',
        rmId: s.rmId ?? '',
        dpdBucket: s.dpdBucket ?? '',
      });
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

  const choose = (t: BankReportTemplate) => {
    setTemplateCode(t.code);
    setLoadedFrom('');
    const d = reportDef(t.engineReportType);
    setGroupBy(d?.groupBy?.[0] ?? '');
  };

  useEffect(() => {
    if (def.groupBy && !groupBy) setGroupBy(def.groupBy[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const effective = useMemo(
    () => ({
      reportType: type,
      ...filters,
      from: def.dateMode === 'none' ? '' : filters.from,
      to: def.dateMode === 'none' ? '' : filters.to,
      groupBy: def.groupBy ? groupBy || def.groupBy[0] : undefined,
      topN: def.topN ? topN : undefined,
    }),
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

  const groups = GROUP_ORDER.map((g) => ({
    group: g,
    items: activeTemplates.filter((t) => t.category === g),
  })).filter((g) => g.items.length);

  const onBlank = () => {
    if (!tpl) return;
    const name = downloadBlankBankTemplate(tpl, effective);
    toast.success(hasBankExcelFile(tpl) ? 'Blank bank Excel downloaded' : 'Generated Excel downloaded', name);
  };

  const onFilled = () => {
    if (!tpl) return;
    const name = downloadFilledBankReport(tpl, result);
    toast.success(hasBankExcelFile(tpl) ? 'Filled bank Excel downloaded' : 'Generated Excel downloaded', name);
  };

  const onPrint = () => {
    if (!tpl) return;
    const ok = printBankReport(tpl, result);
    if (!ok) toast.error('Pop-up blocked', 'Allow pop-ups to print the bank report layout.');
    else toast.success('Print dialog opened', tpl.code);
  };

  const onUploadExcel = async (file: File | undefined) => {
    if (!tpl || !file) return;
    try {
      const updated = await uploadBankExcelTemplate(tpl.id, file);
      toast.success('Bank Excel uploaded', updated.excelFileName ?? file.name);
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : 'Could not store bank Excel file.');
    }
  };

  if (!tpl) {
    return (
      <Banner tone="warning" title="No bank templates">
        No active bank-provided report templates are registered. Open the <b>Bank Templates</b> tab to add or activate formats issued by the bank.
      </Banner>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_1fr]">
      <aside className="card h-fit p-3 xl:sticky xl:top-2">
        <h3 className="section-title mb-1 px-1">Bank templates ({activeTemplates.length})</h3>
        <p className="mb-2 px-1 text-[10px] text-slate-500">Formats provided by SAM Division – select a template to generate.</p>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
          {groups.map((g) => (
            <div key={g.group}>
              <div className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">{g.group}</div>
              {g.items.map((t) => (
                <button
                  key={t.code}
                  type="button"
                  onClick={() => choose(t)}
                  title={t.description}
                  className={cn(
                    'mb-0.5 block w-full rounded-md px-2 py-1.5 text-left transition',
                    t.code === tpl.code ? 'bg-navy-700 text-white' : 'text-slate-700 hover:bg-slate-100',
                  )}
                >
                  <div className={cn('text-[10px] font-mono', t.code === tpl.code ? 'text-sky-200' : 'text-slate-400')}>
                    {t.code}
                    {hasBankExcelFile(t) ? ' · xlsx' : ''}
                  </div>
                  <div className="text-xs font-medium leading-snug">{t.name}</div>
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-navy-800">{tpl.name}</h2>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">Bank-provided</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{tpl.code} · v{tpl.version}</span>
            </div>
            <p className="text-xs text-slate-500">{tpl.description}</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {tpl.issuedBy} · Circular {tpl.circularRef} · {tpl.format} · {tpl.paperSize} {tpl.orientation}
            </p>
            <p className={cn('mt-0.5 text-[11px]', hasBankExcelFile(tpl) ? 'text-emerald-700' : 'text-amber-700')}>
              {hasBankExcelFile(tpl)
                ? `Bank Excel on file: ${tpl.excelFileName}`
                : 'No bank Excel uploaded yet — export will generate a system .xlsx until you upload the bank’s file.'}
            </p>
            {loadedFrom && <p className="mt-0.5 text-[11px] text-sky-700">Loaded from saved report “{loadedFrom}”.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="hidden"
              aria-label="Upload bank Excel template"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void onUploadExcel(f);
              }}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => excelInputRef.current?.click()}>
              <Upload size={14} /> Upload bank Excel
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onBlank}>
              <Download size={14} /> Blank Excel
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSaveOpen(true)}>
              <Save size={14} /> Save definition
            </button>
          </div>
        </div>

        <PortfolioFilterBar value={filters} onChange={setFilters} extended className="mb-2" />
        <div className="mb-3 flex flex-wrap items-center gap-3">
          {def.groupBy && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              Group by
              <select aria-label="Group by" className="input w-auto py-1.5 text-xs" value={groupBy || def.groupBy[0]} onChange={(e) => setGroupBy(e.target.value)}>
                {def.groupBy.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
          )}
          {def.topN && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              Show top
              <select aria-label="Top N" className="input w-auto py-1.5 text-xs" value={topN} onChange={(e) => setTopN(Number(e.target.value))}>
                {[5, 10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              RMs
            </label>
          )}
          <span className="text-[11px] text-slate-500">{DATE_HELP[def.dateMode]}</span>
        </div>

        <Banner tone="info" className="mb-3" title="Bank Excel template">
          {hasBankExcelFile(tpl) ? (
            <>
              Export fills the uploaded bank file <b>{tpl.excelFileName}</b> and downloads a real <b>.xlsx</b>. Column headers in the bank sheet are matched automatically (or set header row on the Bank Templates tab).
            </>
          ) : (
            <>
              Upload the bank’s official <b>.xlsx</b> first (button above or Bank Templates tab). Until then, export builds a generated Excel with bank letterhead. Print / PDF still uses the bank paper settings ({tpl.paperSize} {tpl.orientation}).
            </>
          )}
        </Banner>

        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="section-title">{result.title}</h3>
            {result.subtitle && <p className="text-[11px] text-slate-500">{result.subtitle}</p>}
            {def.dateMode !== 'none' && (filters.from || filters.to) && (
              <p className="text-[11px] text-slate-500">
                Requested range: {filters.from ? formatDate(filters.from) : 'start'} – {filters.to ? formatDate(filters.to) : 'today'}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">{result.rows.length} rows</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={onFilled}>
              <FileSpreadsheet size={14} /> Export Excel (.xlsx)
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onPrint}>
              <Printer size={14} /> Print bank layout
            </button>
          </div>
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

        <DataTable
          data={result.rows}
          columns={columns}
          exportName={tpl.fileName.toLowerCase()}
          exportModule="Analytics & Reporting"
          pageSize={10}
          searchPlaceholder="Filter report rows…"
        />

        {!!result.notes?.length && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <div className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
              <FileSpreadsheet size={12} /> Notes and assumptions
            </div>
            <ul className="list-disc space-y-0.5 pl-4">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <FormModal
        open={saveOpen}
        title="Save report definition"
        subtitle={`${tpl.code} – ${tpl.name}`}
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
            templateCode: tpl.code,
            from: o(effective.from ?? ''),
            to: o(effective.to ?? ''),
            regionId: o(filters.regionId),
            branchId: o(filters.branchId),
            product: o(filters.product),
            subProduct: o(filters.subProduct),
            borrowerType: o(filters.borrowerType),
            loanSize: o(filters.loanSize),
            classification: o(filters.classification),
            rmId: o(filters.rmId),
            dpdBucket: o(filters.dpdBucket),
            groupBy: effective.groupBy,
            topN: effective.topN,
          });
          toast.success('Report saved', String(v.name));
          setSaveOpen(false);
        }}
      />
    </div>
  );
}
