import { useRef, useState, type DragEvent } from 'react';
import { CheckCircle2, Download, FileUp, Play, Sparkles, Upload, X, XCircle } from 'lucide-react';
import type { WriteOffImport } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, MiniTable, Section } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { cn } from '../../utils/cn';
import { downloadBlob } from '../../utils/export';
import { formatDateTime } from '../../utils/format';
import {
  applyWriteOffBulkImport,
  buildWriteOffCsvTemplate,
  buildWriteOffSampleCsv,
  validateWriteOffCsv,
  type WoCsvValidation,
  type WriteOffImportType,
} from '../../services/writeOffOps';

export function WriteOffBulkUploadTab() {
  const imports = useCollection('write_off_imports');
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [importType, setImportType] = useState<WriteOffImportType>('Write-Off Payments');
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
    const fname = importType === 'Write-Off Payments' ? 'ncc_wo_payments_template.csv' : 'ncc_wo_proposals_template.csv';
    downloadBlob('\ufeff' + csv, fname, 'text/csv;charset=utf-8');
    toast.info('Template downloaded', `Edit ${fname} and upload it back to validate & simulate import.`);
  };

  const loadSample = () => {
    const csv = buildWriteOffSampleCsv(importType);
    const fname = importType === 'Write-Off Payments' ? 'SAMPLE_WO_PAYMENTS.csv' : 'SAMPLE_WO_PROPOSALS.csv';
    loadCsv(csv, fname, importType);
  };

  const simulateImport = () => {
    if (!csvText || !fileName) return;
    const fresh = validateWriteOffCsv(csvText, fileName, importType);
    const rec = applyWriteOffBulkImport(fresh);
    setValidation(fresh);
    setResult(rec);
    if (rec.status === 'Failed') toast.error('Import rejected', rec.remarks);
    else toast.success('Simulated bulk import completed', rec.remarks);
  };

  const reset = () => {
    setCsvText('');
    setFileName('');
    setValidation(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const sortedHistory = [...imports].sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1));

  return (
    <div className="space-y-4">
      <Banner
        tone="info"
        title="Simulated Write-Off Bulk Upload"
        action={
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={downloadTemplate}>
              <Download size={14} /> Download CSV template
            </button>
            <button className="btn btn-secondary btn-sm" onClick={loadSample}>
              <Sparkles size={14} /> Load sample CSV
            </button>
          </div>
        }
      >
        Download a CSV template, upload &amp; preview rows, validate against LocalStorage accounts and business rules, and simulate import to immediately update Write-Off Dashboard metrics.
      </Banner>

      <Section title="1. Select Upload Type & Upload CSV">
        <div className="mb-3 flex flex-wrap gap-2">
          {(['Write-Off Payments', 'Write-Off Proposals'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                importType === m ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={cn(
            'flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center transition',
            drag ? 'border-navy-500 bg-navy-50' : 'border-slate-300 bg-slate-50/50',
          )}
        >
          <FileUp size={28} className="text-navy-600" />
          <p className="mt-2 text-sm font-medium text-slate-700">Drag &amp; drop a {importType} CSV here, or</p>
          <button className="btn btn-primary btn-sm mt-2" onClick={() => inputRef.current?.click()}>
            <Upload size={14} /> Choose CSV file
          </button>
          <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <p className="mt-2 text-[11px] text-slate-400">
            Required columns:{' '}
            {importType === 'Write-Off Payments'
              ? 'AccountNo, Date, TransactionMethod, AmountRecovered, Reference, Remarks'
              : 'AccountNo, ProposedDate, ProposedAmount, InterestSuspense, ProvisionHeld, Reason, BoardRef'}
          </p>
        </div>
      </Section>

      {validation && (
        <Section
          title={`2. Preview & Validation — ${validation.fileName}`}
          subtitle={`${validation.rows.length} rows parsed · ${validation.validRows} valid · ${validation.failedRows} error(s)`}
          action={
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary btn-sm" onClick={reset}>
                <X size={14} /> Clear
              </button>
              <button
                className="btn btn-primary btn-sm"
                disabled={validation.fileErrors.length > 0 || validation.validRows === 0 || !!result}
                onClick={simulateImport}
              >
                <Play size={14} /> Simulate import ({validation.validRows} valid rows)
              </button>
            </div>
          }
        >
          {validation.fileErrors.length > 0 && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {validation.fileErrors.map((e) => (
                <div key={e}>{e}</div>
              ))}
            </div>
          )}

          {result && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <strong>{result.status}:</strong> {result.remarks} Dashboard figures have been updated.
            </div>
          )}

          <MiniTable
            rows={validation.rows}
            empty="No rows in CSV."
            cols={[
              { header: 'Row', cell: (r) => `#${r.row}` },
              { header: 'Account No', cell: (r) => <span className="font-medium text-navy-800">{r.accountNo}</span> },
              {
                header: 'Validation',
                cell: (r) => (
                  <span className="inline-flex items-center gap-1">
                    {r.valid ? <CheckCircle2 size={14} className="text-emerald-600" /> : <XCircle size={14} className="text-red-600" />}
                    <StatusBadge status={r.valid ? 'Valid' : 'Error'} />
                  </span>
                ),
              },
              { header: 'Preview / Validation Message', cell: (r) => <span className={r.valid ? 'text-xs text-slate-700' : 'text-xs text-red-600'}>{r.message}</span> },
            ]}
          />
        </Section>
      )}

      <Section title={`Bulk Upload History (${sortedHistory.length})`}>
        <MiniTable
          rows={sortedHistory}
          empty="No write-off bulk uploads simulated yet."
          cols={[
            { header: 'Uploaded', cell: (i) => formatDateTime(i.uploadedAt) },
            { header: 'Type', cell: (i) => i.importType },
            { header: 'File', cell: (i) => <span className="font-medium">{i.fileName}</span> },
            { header: 'Applied / Rows', right: true, cell: (i) => `${i.appliedCount} / ${i.totalRows}` },
            { header: 'Status', cell: (i) => <StatusBadge status={i.status} /> },
            { header: 'Remarks', cell: (i) => <span className="text-xs text-slate-600">{i.remarks}</span> },
          ]}
        />
      </Section>
    </div>
  );
}
