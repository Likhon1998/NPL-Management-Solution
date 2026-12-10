import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, FileSpreadsheet, FileUp, History, Play, Sparkles, Upload, X, XCircle } from 'lucide-react';
import type { CbsImport } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useToast } from '../../hooks/useToast';
import { cn } from '../../utils/cn';
import { downloadBlob } from '../../utils/export';
import { applyCbsImport, buildSampleCsv, CBS_NEW_ACCOUNT_COLUMNS, CBS_OPTIONAL_COLUMNS, CBS_REQUIRED_COLUMNS, MAX_FILE_KB, validateCbsFile, verifyCbsSubProducts, type CbsRowAction, type CbsValidation } from '../../services/cbsImport';

interface Loaded {
  text: string;
  fileName: string;
  size: number;
  source: CbsImport['source'];
}

const ACTION_BADGE: Record<CbsRowAction, { label: string; cls: string }> = {
  update: { label: 'Update', cls: 'bg-sky-50 text-sky-700 ring-sky-600/20' },
  create: { label: 'New account', cls: 'bg-violet-50 text-violet-700 ring-violet-600/20' },
  unchanged: { label: 'No change', cls: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
  error: { label: 'Failed', cls: 'bg-red-50 text-red-700 ring-red-600/20' },
};

const num = (v: string) => (v === '' || Number.isNaN(Number(v)) ? v : Number(v).toLocaleString('en-IN'));

/** CBS data import simulation: upload a fictional CSV, preview, validate, then import into the loan portfolio. */
export function CbsImportTab() {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [validation, setValidation] = useState<CbsValidation | null>(null);
  const [drag, setDrag] = useState(false);
  const [filter, setFilter] = useState<'all' | CbsRowAction>('all');
  const [showAll, setShowAll] = useState(false);
  const [result, setResult] = useState<{ record: CbsImport; reclassified: number } | null>(null);

  const load = (text: string, fileName: string, size: number, source: Loaded['source']) => {
    setLoaded({ text, fileName, size, source });
    setValidation(validateCbsFile(text, fileName, size));
    setFilter('all');
    setShowAll(false);
    setResult(null);
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_FILE_KB * 1024) {
      toast.error('File too large', `The simulated gateway accepts files up to ${MAX_FILE_KB / 1024} MB.`);
      return;
    }
    load(await file.text(), file.name, file.size, 'Manual upload');
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void onFile(e.dataTransfer.files?.[0]);
  };

  const useSample = () => {
    const text = buildSampleCsv();
    load(text, `CBS_LOAN_EXTRACT_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.csv`, new Blob([text]).size, 'Sample file');
  };

  const downloadSample = () => {
    downloadBlob('\ufeff' + buildSampleCsv(), 'ncc_cbs_loan_sample.csv', 'text/csv;charset=utf-8');
    toast.info('Sample downloaded', 'A fictional CBS extract built from the current loan balances. Edit it and upload it back.');
  };

  const reset = () => {
    setLoaded(null);
    setValidation(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const runImport = () => {
    if (!loaded) return;
    // re-validate against the current data so the import never applies stale decisions
    const fresh = validateCbsFile(loaded.text, loaded.fileName, loaded.size);
    const res = applyCbsImport(fresh, loaded.source);
    setResult(res);
    setValidation(fresh);
    if (res.record.status === 'Failed') toast.error('Import rejected', res.record.remarks);
    else toast.success('CBS import completed', res.record.remarks);
  };

  const v = validation;
  const cbsCheck = verifyCbsSubProducts();
  const rows = v ? v.rows.filter((r) => filter === 'all' || r.action === filter) : [];
  const shown = showAll ? rows : rows.slice(0, 12);
  const canImport = !!v && !result && v.fileErrors.length === 0 && v.validRows > 0;

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="section-title">Core Banking System (CBS) data import – simulation</h3>
            <p className="mt-1 max-w-3xl text-xs text-slate-500">
              Upload a fictional CBS loan extract (CSV). The file is validated column by column and row by row; only valid rows are applied. Applying a file updates the loan balances in LocalStorage, recalculates DPD, classification and total claim, takes DPD-history snapshots, re-runs the early-warning rules and writes the upload history and audit log.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={downloadSample}><Download size={14} /> Download sample CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={useSample}><Sparkles size={14} /> Load sample file</button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={onDrop}
              className={cn('flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center transition', drag ? 'border-navy-500 bg-navy-50' : 'border-slate-300 bg-slate-50/50')}
            >
              <FileUp size={28} className="text-navy-600" />
              <p className="mt-2 text-sm font-medium text-slate-700">Drag a CSV file here, or</p>
              <button className="btn btn-primary btn-sm mt-2" onClick={() => inputRef.current?.click()}><Upload size={14} /> Choose CSV file</button>
              <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Upload CBS CSV file" onChange={(e) => void onFile(e.target.files?.[0])} />
              <p className="mt-2 text-[11px] text-slate-400">.csv · up to {MAX_FILE_KB / 1024} MB · all data is fictional</p>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 text-xs">
            <div className="mb-1 font-semibold text-slate-700">Expected columns</div>
            <div className="flex flex-wrap gap-1">
              {CBS_REQUIRED_COLUMNS.map((c) => <span key={c} className="rounded bg-navy-50 px-1.5 py-px font-medium text-navy-700">{c}</span>)}
            </div>
            <div className="mb-1 mt-2 font-semibold text-slate-700">Optional</div>
            <div className="flex flex-wrap gap-1">
              {CBS_OPTIONAL_COLUMNS.map((c) => <span key={c} className={cn('rounded px-1.5 py-px', c === 'SubProductName' ? 'bg-emerald-50 font-medium text-emerald-800' : CBS_NEW_ACCOUNT_COLUMNS.includes(c) ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-600')}>{c}</span>)}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">Violet columns are required only for accounts that do not exist yet (they are created). Dates use YYYY-MM-DD.</p>
            <p className="mt-2 text-[11px] text-slate-500">SubProductName is supplied by the modified CBS API and is verified on every import. If a row has no sub-product name, the modified CBS mapping completes it from the product catalogue.</p>
          </div>
        </div>
      </div>

      <div className="card p-4" data-cbs-subproduct-check="">
        <h3 className="section-title">CBS sub-product verification</h3>
        <p className="mt-1 text-xs text-slate-600">{cbsCheck.summary}</p>
        <p className="mt-1 text-[11px] text-slate-500">Loan type filtering uses the CBS sub-product name. The simulated CBS feed includes SubProductName. Rows without that name are completed so every account can still be filtered.</p>
        {v && (
          <p className="mt-2 text-xs text-slate-700">{v.subProductCheck}</p>
        )}
      </div>

      {v && loaded && (
        <div className="card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet size={18} className="text-emerald-600" />
              <div>
                <div className="text-sm font-semibold text-slate-800">{loaded.fileName}</div>
                <div className="text-[11px] text-slate-500">{v.fileSizeKb} KB · {v.totalRows} data row(s) · {loaded.source}</div>
              </div>
            </div>
            <div className="flex gap-2">
              <button className="btn btn-ghost btn-sm" onClick={reset}><X size={14} /> Clear</button>
              {!result && <button className="btn btn-primary btn-sm" disabled={!canImport} onClick={runImport}><Play size={14} /> Import {v.validRows} valid row{v.validRows === 1 ? '' : 's'}</button>}
              {!result && v.validRows === 0 && <button className="btn btn-secondary btn-sm" onClick={runImport}>Reject &amp; log failed upload</button>}
            </div>
          </div>

          {v.fileErrors.length > 0 && (
            <div className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <div className="mb-1 flex items-center gap-1.5 font-semibold"><XCircle size={14} /> File validation failed</div>
              <ul className="list-inside list-disc">{v.fileErrors.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          )}

          <div className="mb-3 flex flex-wrap gap-1.5 text-[11px]">
            {CBS_REQUIRED_COLUMNS.map((c) => {
              const ok = !v.missingColumns.includes(c);
              return <span key={c} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ring-inset', ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-red-50 text-red-700 ring-red-600/20')}>{ok ? <CheckCircle2 size={11} /> : <XCircle size={11} />}{c}</span>;
            })}
            {v.unknownColumns.map((c) => <span key={c} className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20" title="Unknown column – ignored">{c} (ignored)</span>)}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Total rows', v.totalRows, 'text-slate-800', 'all'],
              ['Successful (valid)', v.validRows, 'text-emerald-700', null],
              ['Failed', v.failedRows, 'text-red-700', 'error'],
              ['Loans to update', v.updates, 'text-sky-700', 'update'],
              ['New accounts', v.creates, 'text-violet-700', 'create'],
              ['No change', v.unchanged, 'text-slate-600', 'unchanged'],
            ].map(([label, n, tone, f]) => (
              <button key={label as string} disabled={!f} onClick={() => f && setFilter(f as 'all' | CbsRowAction)} className={cn('rounded-lg border bg-slate-50 p-2.5 text-left transition', !!f && filter === f ? 'border-navy-500 ring-1 ring-navy-500' : 'border-slate-200', !!f && 'hover:border-navy-300')}>
                <div className={cn('text-xl font-semibold tabular-nums', tone as string)}>{n as number}</div>
                <div className="text-[11px] text-slate-500">{label as string}</div>
              </button>
            ))}
          </div>

          {result && (
            <div className={cn('mt-3 rounded-md border p-3 text-xs', result.record.status === 'Failed' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')}>
              <div className="flex flex-wrap items-center gap-2 font-semibold"><StatusBadge status={result.record.status} /> Import {result.record.id}</div>
              <p className="mt-1">{result.record.remarks}{result.reclassified ? ` ${result.reclassified} loan(s) changed classification.` : ''} DPD history, early warnings, dashboards and the audit log were updated.</p>
              <div className="mt-2 flex flex-wrap gap-3 font-medium">
                <Link to="/loan-monitoring?tab=history" className="inline-flex items-center gap-1 text-navy-700 hover:underline"><History size={13} /> View upload history</Link>
                <Link to="/loan-monitoring?tab=accounts" className="text-navy-700 hover:underline">Open loan account list</Link>
                <Link to="/loan-monitoring?tab=alerts" className="text-navy-700 hover:underline">Open early warnings</Link>
                <Link to="/audit-log" className="text-navy-700 hover:underline">Audit log</Link>
              </div>
            </div>
          )}

          {v.rows.length > 0 && (
            <>
              <h4 className="section-title mb-2 mt-4">File preview &amp; validation ({rows.length} row{rows.length === 1 ? '' : 's'}{filter !== 'all' ? ` · ${ACTION_BADGE[filter].label}` : ''})</h4>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-max border-collapse">
                  <thead>
                    <tr><th className="th">#</th><th className="th">AccountNo</th><th className="th">CIF</th><th className="th text-right">Principal</th><th className="th text-right">Interest</th><th className="th text-right">Penal</th><th className="th text-right">Charges</th><th className="th text-right">Unapplied</th><th className="th">Overdue since</th><th className="th">Sub-product</th><th className="th">Result</th><th className="th">Detail</th></tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.row} className={r.action === 'error' ? 'bg-red-50/40' : undefined}>
                        <td className="td text-slate-400">{r.row}</td>
                        <td className="td font-medium">{r.raw.AccountNo || '—'}</td>
                        <td className="td">{r.raw.CIF || '—'}</td>
                        <td className="td text-right tabular-nums">{num(r.raw.PrincipalOutstanding)}</td>
                        <td className="td text-right tabular-nums">{num(r.raw.Interest)}</td>
                        <td className="td text-right tabular-nums">{num(r.raw.PenalInterest)}</td>
                        <td className="td text-right tabular-nums">{num(r.raw.Charges)}</td>
                        <td className="td text-right tabular-nums">{num(r.raw.UnappliedInterest)}</td>
                        <td className="td">{r.raw.OverdueSince || '—'}</td>
                        <td className="td text-[11px]">{r.subProduct ? <span>{r.subProduct}<span className="block text-[10px] text-slate-400">{r.subProductStatus === 'supplied' ? 'From CBS' : r.subProductStatus === 'completed' ? 'Completed by CBS mapping' : ''}</span></span> : '—'}</td>
                        <td className="td"><span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', ACTION_BADGE[r.action].cls)}>{ACTION_BADGE[r.action].label}</span></td>
                        <td className={cn('td max-w-[420px] whitespace-normal text-xs', r.action === 'error' ? 'text-red-700' : 'text-slate-500')}>{r.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length > 12 && <button className="btn btn-ghost btn-sm mt-2" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show first 12 rows' : `Show all ${rows.length} rows`}</button>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

