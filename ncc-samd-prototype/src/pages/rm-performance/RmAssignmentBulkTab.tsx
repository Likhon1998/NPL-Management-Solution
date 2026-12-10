import { useRef, useState, type DragEvent } from 'react';
import { CheckCircle2, Download, FileUp, Play, Sparkles, Upload, X, XCircle } from 'lucide-react';
import type { RmAssignmentImport } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, MiniTable, Section } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { cn } from '../../utils/cn';
import { downloadBlob } from '../../utils/export';
import { formatDateTime } from '../../utils/format';
import {
  applyRmAssignmentBulkImport,
  BANK_RM_ASSIGN_TEMPLATE,
  buildRmAssignmentCsvTemplate,
  buildRmAssignmentSampleCsv,
  validateRmAssignmentCsv,
  type RmAssignValidation,
} from '../../services/rmAssignmentBulk';

/** Bulk Upload – RM Account Assignment (bank template). */
export function RmAssignmentBulkTab() {
  const imports = useCollection('rm_assignment_imports');
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [validation, setValidation] = useState<RmAssignValidation | null>(null);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<RmAssignmentImport | null>(null);

  const loadCsv = (text: string, name: string) => {
    setCsvText(text);
    setFileName(name);
    setValidation(validateRmAssignmentCsv(text, name));
    setResult(null);
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    loadCsv(await file.text(), file.name);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void onFile(e.dataTransfer.files?.[0]);
  };

  const downloadTemplate = () => {
    downloadBlob('\ufeff' + buildRmAssignmentCsvTemplate(), BANK_RM_ASSIGN_TEMPLATE.fileName, 'text/csv;charset=utf-8');
    toast.success('Bank template downloaded', BANK_RM_ASSIGN_TEMPLATE.fileName);
  };

  const loadSample = () => {
    loadCsv(buildRmAssignmentSampleCsv(), 'SAMPLE_RM_Account_Assignment.csv');
  };

  const runImport = () => {
    if (!csvText || !fileName) return;
    const fresh = validateRmAssignmentCsv(csvText, fileName);
    const rec = applyRmAssignmentBulkImport(fresh);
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
      <Banner tone="info" title="Bulk Upload – RM Account Assignment">
        Upload the <b>bank-provided</b> CSV template to assign or reassign loan accounts to Recovery Managers. Template{' '}
        <code className="rounded bg-white/80 px-1">{BANK_RM_ASSIGN_TEMPLATE.code}</code> · {BANK_RM_ASSIGN_TEMPLATE.issuedBy}.
        Does not change CBS balances — only SAM portfolio assignment.
      </Banner>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <button type="button" className="btn btn-primary btn-sm" onClick={downloadTemplate}>
          <Download size={14} /> Download bank template
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadSample}>
          <Sparkles size={14} /> Load sample
        </button>
        <span className="ml-auto text-[11px] text-slate-400">
          {BANK_RM_ASSIGN_TEMPLATE.code} · v{BANK_RM_ASSIGN_TEMPLATE.version}
        </span>
      </div>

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
        <p className="mt-2 text-sm font-medium text-slate-800">Drop bank assignment CSV here or choose a file</p>
        <p className="mt-1 text-[11px] text-slate-500">Columns: AccountNo, RMEmployeeId, RMName, Reason, MoveOpenItems (Y/N)</p>
        <button type="button" className="btn btn-primary btn-sm mt-3" onClick={() => inputRef.current?.click()}>
          <Upload size={14} /> Choose CSV
        </button>
        <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Upload RM assignment CSV" onChange={(e) => void onFile(e.target.files?.[0])} />
        {fileName && !validation && <p className="mt-2 text-xs text-slate-500">{fileName}</p>}
      </div>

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
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{validation.fileErrors.join(' · ')}</div>
          )}
          {result && (
            <div
              className={cn(
                'mb-3 rounded-lg border px-3 py-2 text-xs',
                result.status === 'Failed' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800',
              )}
            >
              {result.status}: {result.remarks}
            </div>
          )}
          <MiniTable
            rows={validation.rows}
            empty="No rows."
            cols={[
              { header: '#', cell: (r) => r.row },
              { header: 'Account', cell: (r) => <span className="font-medium text-navy-800">{r.accountNo}</span> },
              { header: 'RM EID', cell: (r) => r.rmEmployeeId || '—' },
              {
                header: 'Status',
                cell: (r) => (
                  <span className="inline-flex items-center gap-1">
                    {r.valid ? <CheckCircle2 size={14} className="text-emerald-600" /> : <XCircle size={14} className="text-red-600" />}
                    <StatusBadge status={r.valid ? (r.alreadyAssigned ? 'Skip' : 'Valid') : 'Error'} />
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

      <Section title="Upload history" subtitle={`${history.length} upload(s)`}>
        <MiniTable
          rows={history}
          empty="No RM assignment bulk uploads yet."
          cols={[
            { header: 'When', cell: (i) => formatDateTime(i.uploadedAt) },
            { header: 'File', cell: (i) => <span className="font-medium">{i.fileName}</span> },
            { header: 'Batch', cell: (i) => <span className="font-mono text-[11px]">{i.batchId}</span> },
            { header: 'Applied', right: true, cell: (i) => `${i.appliedCount}/${i.totalRows}` },
            { header: 'Status', cell: (i) => <StatusBadge status={i.status} /> },
          ]}
        />
      </Section>
    </div>
  );
}
