import { useRef, useState, type DragEvent } from 'react';
import { CheckCircle2, Download, FileUp, Play, Sparkles, Upload, X, XCircle } from 'lucide-react';
import type { WriteOffImport } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { MiniTable, Section } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { cn } from '../../utils/cn';
import { downloadBlob } from '../../utils/export';
import { formatDateTime } from '../../utils/format';
import {
  applyWriteOffBulkImport,
  BANK_WO_LOAN_TEMPLATE,
  buildWriteOffCsvTemplate,
  buildWriteOffSampleCsv,
  validateWriteOffCsv,
  type WoCsvValidation,
  type WriteOffImportType,
} from '../../services/writeOffOps';

const MODES: { key: WriteOffImportType; label: string }[] = [
  { key: 'Write-Off Loan Data', label: 'Loan data' },
  { key: 'Write-Off Payments', label: 'Payments' },
  { key: 'Write-Off Proposals', label: 'Proposals' },
];

export function WriteOffBulkUploadTab() {
  const imports = useCollection('write_off_imports');
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [importType, setImportType] = useState<WriteOffImportType>('Write-Off Loan Data');
  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [validation, setValidation] = useState<WoCsvValidation | null>(null);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<WriteOffImport | null>(null);

  const loadCsv = (text: string, name: string, type: WriteOffImportType) => {
    setCsvText(text);
    setFileName(name);
    setValidation(validateWriteOffCsv(text, name, type));
    setResult(null);
  };

  const switchMode = (type: WriteOffImportType) => {
    setImportType(type);
    setValidation(null);
    setResult(null);
    setCsvText('');
    setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    loadCsv(await file.text(), file.name, importType);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void onFile(e.dataTransfer.files?.[0]);
  };

  const downloadTemplate = () => {
    const csv = buildWriteOffCsvTemplate(importType);
    const fname =
      importType === 'Write-Off Loan Data'
        ? BANK_WO_LOAN_TEMPLATE.fileName
        : importType === 'Write-Off Payments'
          ? 'wo_payments_template.csv'
          : 'wo_proposals_template.csv';
    downloadBlob('\ufeff' + csv, fname, 'text/csv;charset=utf-8');
    toast.success('Template downloaded', fname);
  };

  const loadSample = () => {
    const csv = buildWriteOffSampleCsv(importType);
    const fname =
      importType === 'Write-Off Loan Data'
        ? 'SAMPLE_WriteOff_Loan_Data.csv'
        : importType === 'Write-Off Payments'
          ? 'SAMPLE_WO_Payments.csv'
          : 'SAMPLE_WO_Proposals.csv';
    loadCsv(csv, fname, importType);
  };

  const runImport = () => {
    if (!csvText || !fileName) return;
    const fresh = validateWriteOffCsv(csvText, fileName, importType);
    const rec = applyWriteOffBulkImport(fresh);
    setValidation(fresh);
    setResult(rec);
    if (rec.status === 'Failed') toast.error('Import failed', rec.remarks);
    else toast.success('Import completed', rec.remarks);
  };

  const reset = () => {
    setCsvText('');
    setFileName('');
    setValidation(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const history = [...imports].sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1));
  const canImport = !!validation && validation.fileErrors.length === 0 && validation.validRows > 0 && !result;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="tablist">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={importType === m.key}
              onClick={() => switchMode(m.key)}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-semibold transition',
                importType === m.key ? 'bg-navy-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="hidden h-6 w-px bg-slate-200 sm:block" />
        <button type="button" className="btn btn-primary btn-sm" onClick={downloadTemplate}>
          <Download size={14} /> Download template
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadSample}>
          <Sparkles size={14} /> Sample
        </button>
        {importType === 'Write-Off Loan Data' && (
          <span className="ml-auto text-[11px] text-slate-400">{BANK_WO_LOAN_TEMPLATE.code}</span>
        )}
      </div>

      {/* Upload */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-10 text-center transition',
          drag ? 'border-navy-500 bg-navy-50' : 'border-slate-300 bg-slate-50/40',
        )}
      >
        <FileUp size={32} className={cn(drag ? 'text-navy-700' : 'text-slate-400')} />
        <p className="mt-2 text-sm font-medium text-slate-800">Drop CSV here or choose a file</p>
        <button type="button" className="btn btn-primary btn-sm mt-3" onClick={() => inputRef.current?.click()}>
          <Upload size={14} /> Choose CSV
        </button>
        <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
        {fileName && !validation && <p className="mt-2 text-xs text-slate-500">{fileName}</p>}
      </div>

      {/* Validation */}
      {validation && (
        <Section
          title={fileName}
          subtitle={`${validation.validRows} valid · ${validation.failedRows} error · ${validation.rows.length} total`}
          action={
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
                <X size={14} /> Clear
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={!canImport} onClick={runImport}>
                <Play size={14} /> Import ({validation.validRows})
              </button>
            </div>
          }
        >
          {validation.fileErrors.length > 0 && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {validation.fileErrors.join(' · ')}
            </div>
          )}
          {result && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {result.status}: {result.remarks}
            </div>
          )}
          <MiniTable
            rows={validation.rows}
            empty="No rows."
            cols={[
              { header: '#', cell: (r) => r.row },
              { header: 'Account', cell: (r) => <span className="font-medium text-navy-800">{r.accountNo}</span> },
              {
                header: 'Status',
                cell: (r) => (
                  <span className="inline-flex items-center gap-1">
                    {r.valid ? <CheckCircle2 size={14} className="text-emerald-600" /> : <XCircle size={14} className="text-red-600" />}
                    <StatusBadge status={r.valid ? (r.alreadyWrittenOff ? 'Skip' : r.willCreateLoan ? 'Create' : 'Valid') : 'Error'} />
                  </span>
                ),
              },
              {
                header: 'Message',
                cell: (r) => <span className={cn('text-xs', r.valid ? 'text-slate-600' : 'text-red-600')}>{r.message}</span>,
              },
            ]}
          />
        </Section>
      )}

      {/* History */}
      <Section title="Upload history" subtitle={`${history.length} upload(s)`}>
        <MiniTable
          rows={history}
          empty="No uploads yet."
          cols={[
            { header: 'When', cell: (i) => formatDateTime(i.uploadedAt) },
            { header: 'Type', cell: (i) => (i.importType === 'Write-Off Loan Data' ? 'Loan data' : i.importType.replace('Write-Off ', '')) },
            { header: 'File', cell: (i) => <span className="font-medium">{i.fileName}</span> },
            { header: 'Applied', right: true, cell: (i) => `${i.appliedCount}/${i.totalRows}` },
            { header: 'Status', cell: (i) => <StatusBadge status={i.status} /> },
          ]}
        />
      </Section>
    </div>
  );
}
