import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileUp, Landmark, Play, RotateCcw, Save, Search, Upload } from 'lucide-react';
import type { RescheduledLoanInput, RescheduledScheduleRow } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { useCollection, useRefs } from '../../hooks/useData';
import { useVisibleLoans } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import {
  applyRescheduledUpload,
  buildRescheduledSampleCsv,
  getScheduleFromCbs,
  MAX_RESCHEDULED_FILE_KB,
  previewCbsSchedule,
  RESCHEDULED_OPTIONAL_COLUMNS,
  RESCHEDULED_REQUIRED_COLUMNS,
  reverseRescheduledInput,
  saveManualRescheduledLoan,
  scheduleCsv,
  validateRescheduledFile,
  type CbsScheduleResult,
  type RescheduledValidation,
} from '../../services/rescheduledLoanOps';
import { downloadBlob } from '../../utils/export';
import { formatBDT, formatDate, formatDateTime, todayISO } from '../../utils/format';
import { cn } from '../../utils/cn';
import { assignedRmOptions, matchesAssignedRm } from '../../utils/rmFilter';

function ScheduleTable({ rows, limit = 12 }: { rows: RescheduledScheduleRow[]; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, limit);
  if (!rows.length) return <p className="text-xs text-slate-500">No schedule rows were returned by CBS.</p>;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-1.5">No</th>
              <th className="px-2 py-1.5">Due date</th>
              <th className="px-2 py-1.5 text-right">Principal</th>
              <th className="px-2 py-1.5 text-right">Interest</th>
              <th className="px-2 py-1.5 text-right">Installment</th>
              <th className="px-2 py-1.5 text-right">Balance after</th>
              <th className="px-2 py-1.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.installmentNo} className={cn('border-t border-slate-100', r.status === 'Overdue' && 'bg-red-50', r.status === 'Due' && 'bg-amber-50')}>
                <td className="px-2 py-1">{r.installmentNo}</td>
                <td className="px-2 py-1">{formatDate(r.dueDate)}</td>
                <td className="px-2 py-1 text-right">{formatBDT(r.principal)}</td>
                <td className="px-2 py-1 text-right">{formatBDT(r.interest)}</td>
                <td className="px-2 py-1 text-right">{formatBDT(r.installmentAmount)}</td>
                <td className="px-2 py-1 text-right">{formatBDT(r.balanceAfter)}</td>
                <td className="px-2 py-1"><StatusBadge status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <button type="button" className="mt-2 text-xs font-medium text-navy-700 hover:underline" onClick={() => setAll((v) => !v)}>
          {all ? 'Show first installments only' : `Show all ${rows.length} installments`}
        </button>
      )}
    </div>
  );
}

export function RescheduledLoanInputTab() {
  const toast = useToast();
  const { can } = useAuth();
  const canWrite = can('restructuring', 'create') || can('restructuring', 'edit');
  const loans = useVisibleLoans();
  const rms = useCollection('rms');
  const inputs = useCollection('rescheduled_loan_inputs');
  const imports = useCollection('rescheduled_loan_imports');
  const refs = useRefs();
  const inputRef = useRef<HTMLInputElement>(null);

  const [loaded, setLoaded] = useState<{ text: string; fileName: string; size: number; source: 'Manual upload' | 'Sample file' } | null>(null);
  const [validation, setValidation] = useState<RescheduledValidation | null>(null);
  const [drag, setDrag] = useState(false);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rmFilter, setRmFilter] = useState('');
  const [query, setQuery] = useState('');

  const [loanId, setLoanId] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState(todayISO());
  const [tenure, setTenure] = useState('36');
  const [rate, setRate] = useState('9');
  const [emi, setEmi] = useState('');
  const [downPayment, setDownPayment] = useState('0');
  const [outstanding, setOutstanding] = useState('');
  const [count, setCount] = useState('1');
  const [grace, setGrace] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [preview, setPreview] = useState<CbsScheduleResult | null>(null);

  const [fetchLoanId, setFetchLoanId] = useState('');
  const [fetched, setFetched] = useState<RescheduledLoanInput | null>(null);

  const loanOptions = useMemo(
    () => loans
      .filter((l) => matchesAssignedRm(l.rmId, rmFilter))
      .map((l) => ({ value: l.id, label: `${l.accountNo} – ${refs.customerName(l.customerId)} · ${l.status} · ${formatBDT(l.outstanding)}` })),
    [loans, rmFilter, refs],
  );

  const visibleInputs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inputs
      .filter((r) => {
        const loan = loans.find((l) => l.id === r.loanId);
        if (rmFilter && loan && !matchesAssignedRm(loan.rmId, rmFilter)) return false;
        if (!q) return true;
        return `${r.accountNo} ${r.cif} ${r.scheduleRef} ${r.source} ${refs.customerName(loan?.customerId)}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }, [inputs, loans, rmFilter, query, refs]);

  const openRecord = inputs.find((r) => r.id === openId) ?? null;
  const selectedLoan = loans.find((l) => l.id === loanId);

  const load = (text: string, fileName: string, size: number, source: 'Manual upload' | 'Sample file') => {
    setLoaded({ text, fileName, size, source });
    setValidation(validateRescheduledFile(text, fileName, size));
    setAppliedId(null);
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_RESCHEDULED_FILE_KB * 1024) {
      toast.error('File too large', `Uploads are accepted up to ${MAX_RESCHEDULED_FILE_KB / 1024} MB.`);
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
    const text = buildRescheduledSampleCsv();
    load(text, `RESCHEDULED_LOANS_${todayISO().replace(/-/g, '')}.csv`, new Blob([text]).size, 'Sample file');
  };

  const downloadSample = () => {
    downloadBlob('\ufeff' + buildRescheduledSampleCsv(), 'ncc_rescheduled_loans_sample.csv', 'text/csv;charset=utf-8');
    toast.info('Sample downloaded', 'Edit the fictional rescheduled-loan file and upload it back.');
  };

  const runUpload = () => {
    if (!loaded) return;
    try {
      const fresh = validateRescheduledFile(loaded.text, loaded.fileName, loaded.size);
      setValidation(fresh);
      const record = applyRescheduledUpload(fresh, loaded.source);
      setAppliedId(record.id);
      if (record.status === 'Failed') toast.error('Upload rejected', record.remarks);
      else toast.success('Rescheduled loans uploaded', record.remarks);
    } catch (e) {
      toast.error('Upload not completed', (e as Error).message);
    }
  };

  const fillLoan = (id: string) => {
    setLoanId(id);
    setPreview(null);
    const loan = loans.find((l) => l.id === id);
    if (!loan) return;
    setTenure(String(loan.tenureMonths || 36));
    setRate(String(loan.interestRate ?? 9));
    setOutstanding(String(Math.round(loan.outstanding)));
    setEmi('');
  };

  const manualTerms = () => ({
    rescheduleDate,
    newTenureMonths: Number(tenure),
    newInterestRate: Number(rate),
    newEmi: emi.trim() === '' ? 0 : Number(emi),
    downPaymentAmount: Number(downPayment || 0),
    outstandingAtReschedule: outstanding.trim() === '' ? undefined : Number(outstanding),
    rescheduleCount: Number(count || 1),
    gracePeriodMonths: Number(grace || 0),
    remarks,
  });

  const getPreview = () => {
    if (!loanId) {
      toast.error('Select an account', 'Choose the loan account before retrieving the CBS schedule.');
      return;
    }
    try {
      setPreview(previewCbsSchedule(loanId, manualTerms()));
      toast.success('CBS schedule retrieved', 'The repayment schedule was returned by CBS for these rescheduled terms.');
    } catch (e) {
      setPreview(null);
      toast.error('CBS schedule not retrieved', (e as Error).message);
    }
  };

  const saveManual = () => {
    if (!loanId) {
      toast.error('Select an account', 'Choose the loan account before saving.');
      return;
    }
    try {
      const record = saveManualRescheduledLoan(loanId, manualTerms());
      setOpenId(record.id);
      setPreview({
        scheduleRef: record.scheduleRef,
        fetchedAt: record.scheduleFetchedAt,
        financedAmount: record.financedAmount,
        installmentAmount: record.newEmi,
        maturityDate: record.newMaturityDate,
        firstDueDate: record.schedule[0]?.dueDate ?? '',
        rows: record.schedule,
      });
      toast.success('Rescheduled loan saved', `${record.accountNo} was stored with CBS schedule ${record.scheduleRef}.`);
    } catch (e) {
      toast.error('Manual input not saved', (e as Error).message);
    }
  };

  const fetchSchedule = () => {
    if (!fetchLoanId) {
      toast.error('Select an account', 'Choose the loan account whose CBS schedule should be retrieved.');
      return;
    }
    try {
      const record = getScheduleFromCbs(fetchLoanId);
      setFetched(record);
      setOpenId(record.id);
      toast.success('Schedule retrieved from CBS', `${record.accountNo}: ${record.schedule.length} installment(s), ${record.scheduleRef}.`);
    } catch (e) {
      toast.error('CBS schedule not retrieved', (e as Error).message);
    }
  };

  const reverse = (record: RescheduledLoanInput) => {
    try {
      reverseRescheduledInput(record.id);
      toast.success('Previous terms restored', `${record.accountNo} was returned to the terms held before this manual input.`);
    } catch (e) {
      toast.error('Could not restore previous terms', (e as Error).message);
    }
  };

  const downloadSchedule = (record: RescheduledLoanInput) => {
    downloadBlob('\ufeff' + scheduleCsv(record), `${record.accountNo}_cbs_schedule.csv`, 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4" data-manual-rescheduled-input="">
      <div className="card p-4">
        <h3 className="section-title">Manual Input for Rescheduled Loans</h3>
        <p className="mt-1 max-w-4xl text-xs text-slate-500">
          Upload rescheduled-loan data, or enter one account, and store it in the system. Each accepted account retrieves its repayment schedule from CBS and applies the rescheduled tenure, rate, installment and maturity. Down payment is stored with the record and is not deducted from the current balances.
        </p>
        {!canWrite && <p className="mt-2 text-xs text-amber-700">Your role can view rescheduled-loan input and CBS schedules. Uploading, saving and restoring require create or edit permission on Rescheduling.</p>}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600">
            RM
            <select className="input mt-1 block min-w-[180px]" value={rmFilter} onChange={(e) => setRmFilter(e.target.value)} aria-label="Filter by assigned RM">
              <option value="">All</option>
              {assignedRmOptions(rms).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-600">
            Search stored records
            <span className="relative mt-1 block">
              <Search size={14} className="pointer-events-none absolute left-2 top-2.5 text-slate-400" />
              <input className="input w-[240px] pl-7" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Account, CIF, schedule ref" aria-label="Search stored rescheduled-loan records" />
            </span>
          </label>
        </div>
      </div>

      <div className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="section-title">Upload rescheduled-loan data</h3>
            <p className="mt-1 text-xs text-slate-500">CSV columns are checked row by row. Valid rows are stored, and the CBS schedule is retrieved before the loan is updated.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={downloadSample}><Download size={14} /> Download sample CSV</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={useSample} disabled={!canWrite}>Load sample file</button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            className={cn('flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center lg:col-span-2', drag ? 'border-navy-500 bg-navy-50' : 'border-slate-300 bg-slate-50/50')}
          >
            <FileUp size={28} className="text-navy-600" />
            <p className="mt-2 text-sm font-medium text-slate-700">Drag a CSV file here, or</p>
            <button type="button" className="btn btn-primary btn-sm mt-2" disabled={!canWrite} onClick={() => inputRef.current?.click()}><Upload size={14} /> Choose CSV file</button>
            <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Upload rescheduled loan CSV file" onChange={(e) => void onFile(e.target.files?.[0])} />
            <p className="mt-2 text-[11px] text-slate-400">.csv · up to {MAX_RESCHEDULED_FILE_KB / 1024} MB · all data is fictional</p>
          </div>
          <div className="rounded-lg border border-slate-200 p-3 text-xs">
            <div className="mb-1 font-semibold text-slate-700">Required columns</div>
            <div className="flex flex-wrap gap-1">
              {RESCHEDULED_REQUIRED_COLUMNS.map((c) => <span key={c} className="rounded bg-navy-50 px-1.5 py-px font-medium text-navy-700">{c}</span>)}
            </div>
            <div className="mb-1 mt-2 font-semibold text-slate-700">Optional</div>
            <div className="flex flex-wrap gap-1">
              {RESCHEDULED_OPTIONAL_COLUMNS.map((c) => <span key={c} className="rounded bg-slate-100 px-1.5 py-px text-slate-600">{c}</span>)}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">Dates use YYYY-MM-DD. A blank NewInstallment is calculated from the CBS schedule terms. CIF must match the account.</p>
          </div>
        </div>

        {validation && loaded && (
          <div className="mt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-800">{loaded.fileName}</div>
                <div className="text-[11px] text-slate-500">{validation.fileSizeKb} KB · {validation.totalRows} data row(s) · {validation.validRows} valid · {validation.failedRows} failed · {loaded.source}</div>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLoaded(null); setValidation(null); setAppliedId(null); }}>Clear</button>
                {!appliedId && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={!canWrite || validation.fileErrors.length > 0 || validation.validRows === 0} onClick={runUpload}>
                    <Play size={14} /> Apply {validation.validRows} valid row{validation.validRows === 1 ? '' : 's'}
                  </button>
                )}
                {!appliedId && validation.validRows === 0 && validation.fileErrors.length === 0 && (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!canWrite} onClick={runUpload}>Record failed upload</button>
                )}
              </div>
            </div>
            {validation.fileErrors.length > 0 && (
              <ul className="mb-3 list-inside list-disc rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {validation.fileErrors.map((e) => <li key={e}>{e}</li>)}
              </ul>
            )}
            {validation.unknownColumns.length > 0 && <p className="mb-2 text-[11px] text-amber-700">Ignored column(s): {validation.unknownColumns.join(', ')}</p>}
            {appliedId && <p className="mb-2 text-xs text-emerald-700">Upload {appliedId} was recorded. Applied accounts now hold the CBS schedule.</p>}
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">Row</th>
                    <th className="px-2 py-1.5">Account</th>
                    <th className="px-2 py-1.5">CIF</th>
                    <th className="px-2 py-1.5">Result</th>
                    <th className="px-2 py-1.5">CBS schedule</th>
                  </tr>
                </thead>
                <tbody>
                  {validation.rows.map((r) => (
                    <tr key={r.row} className="border-t border-slate-100 align-top">
                      <td className="px-2 py-1.5">{r.row}</td>
                      <td className="px-2 py-1.5">{r.loanId ? <Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${r.loanId}`}>{r.accountNo}</Link> : r.accountNo || '—'}</td>
                      <td className="px-2 py-1.5">{r.cif || '—'}</td>
                      <td className="px-2 py-1.5"><span className={r.action === 'apply' ? 'text-emerald-700' : 'text-red-700'}>{r.action === 'apply' ? 'Ready' : 'Failed'}</span><div className="max-w-md text-slate-500">{r.action === 'error' ? r.message : ''}</div></td>
                      <td className="px-2 py-1.5 text-slate-600">{r.schedule ? `${r.schedule.rows.length} installments · first due ${formatDate(r.schedule.firstDueDate)} · ${formatBDT(r.schedule.installmentAmount)}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {validation.rows.filter((r) => r.schedule).slice(0, 1).map((r) => (
              <div key={`preview-${r.row}`} className="mt-3 rounded-lg border border-slate-200 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-700">CBS schedule preview for {r.accountNo}</div>
                <ScheduleTable rows={r.schedule!.rows} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card p-4">
          <h3 className="section-title">Enter one rescheduled loan</h3>
          <p className="mt-1 text-xs text-slate-500">Retrieve the CBS schedule for the terms, then save the rescheduled loan into the system.</p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-600 sm:col-span-2">
              Loan account
              <div className="mt-1"><SearchableSelect value={loanId} onChange={fillLoan} options={loanOptions} placeholder="Select account" aria-label="Loan account for manual rescheduled input" /></div>
            </label>
            <label className="text-xs text-slate-600">Reschedule date<input className="input mt-1 w-full" type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} /></label>
            <label className="text-xs text-slate-600">New tenure (months)<input className="input mt-1 w-full" type="number" value={tenure} onChange={(e) => setTenure(e.target.value)} /></label>
            <label className="text-xs text-slate-600">New interest rate (%)<input className="input mt-1 w-full" type="number" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
            <label className="text-xs text-slate-600">New installment (optional)<input className="input mt-1 w-full" type="number" value={emi} onChange={(e) => setEmi(e.target.value)} placeholder="Calculated if blank" /></label>
            <label className="text-xs text-slate-600">Down payment<input className="input mt-1 w-full" type="number" value={downPayment} onChange={(e) => setDownPayment(e.target.value)} /></label>
            <label className="text-xs text-slate-600">Outstanding at reschedule<input className="input mt-1 w-full" type="number" value={outstanding} onChange={(e) => setOutstanding(e.target.value)} /></label>
            <label className="text-xs text-slate-600">Reschedule count<input className="input mt-1 w-full" type="number" value={count} onChange={(e) => setCount(e.target.value)} /></label>
            <label className="text-xs text-slate-600">Grace period (months)<input className="input mt-1 w-full" type="number" value={grace} onChange={(e) => setGrace(e.target.value)} /></label>
            <label className="text-xs text-slate-600 sm:col-span-2">Remarks<input className="input mt-1 w-full" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
          </div>
          {selectedLoan && <p className="mt-2 text-[11px] text-slate-500">Current status {selectedLoan.status} · outstanding {formatBDT(selectedLoan.outstanding)} · EMI {formatBDT(selectedLoan.emi)}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={getPreview}><Landmark size={14} /> Get schedule from CBS</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={!canWrite} onClick={saveManual}><Save size={14} /> Save rescheduled loan</button>
          </div>
          {preview && (
            <div className="mt-3 rounded-lg border border-slate-200 p-3">
              <div className="mb-2 text-xs font-semibold text-slate-700">CBS schedule {preview.scheduleRef} · {preview.rows.length} installments · financed {formatBDT(preview.financedAmount)}</div>
              <ScheduleTable rows={preview.rows} />
            </div>
          )}
        </div>

        <div className="card p-4">
          <h3 className="section-title">Get schedule information from CBS</h3>
          <p className="mt-1 text-xs text-slate-500">Retrieve the repayment schedule CBS holds for an account. If rescheduled-loan data has already been stored, that data is used; otherwise the current loan terms are used.</p>
          <div className="mt-3">
            <SearchableSelect value={fetchLoanId} onChange={(id) => { setFetchLoanId(id); setFetched(null); }} options={loanOptions} placeholder="Select account" aria-label="Loan account for CBS schedule retrieval" />
          </div>
          <button type="button" className="btn btn-primary btn-sm mt-3" onClick={fetchSchedule}><Landmark size={14} /> Get schedule from CBS</button>
          {fetched && (
            <div className="mt-3 rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700">{fetched.accountNo} · {fetched.scheduleRef} · {fetched.schedule.length} installments</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => downloadSchedule(fetched)}><Download size={14} /> Download schedule</button>
              </div>
              <ScheduleTable rows={fetched.schedule} />
            </div>
          )}
        </div>
      </div>

      <div className="card p-4">
        <h3 className="section-title">Stored rescheduled-loan records</h3>
        <p className="mt-1 text-xs text-slate-500">{visibleInputs.length} record(s). Open a record to see the CBS schedule stored with it.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-1.5">Record</th>
                <th className="px-2 py-1.5">Account</th>
                <th className="px-2 py-1.5">Source</th>
                <th className="px-2 py-1.5">Reschedule date</th>
                <th className="px-2 py-1.5 text-right">Tenure</th>
                <th className="px-2 py-1.5 text-right">Rate</th>
                <th className="px-2 py-1.5 text-right">Installment</th>
                <th className="px-2 py-1.5">CBS schedule</th>
                <th className="px-2 py-1.5">State</th>
                <th className="px-2 py-1.5"></th>
              </tr>
            </thead>
            <tbody>
              {visibleInputs.length === 0 && (
                <tr><td className="px-2 py-4 text-slate-500" colSpan={10}>No rescheduled-loan data has been stored yet.</td></tr>
              )}
              {visibleInputs.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-2 py-1.5">{r.id}</td>
                  <td className="px-2 py-1.5"><Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${r.loanId}`}>{r.accountNo}</Link></td>
                  <td className="px-2 py-1.5">{r.source}</td>
                  <td className="px-2 py-1.5">{formatDate(r.rescheduleDate)}</td>
                  <td className="px-2 py-1.5 text-right">{r.newTenureMonths} m</td>
                  <td className="px-2 py-1.5 text-right">{r.newInterestRate}%</td>
                  <td className="px-2 py-1.5 text-right">{formatBDT(r.newEmi)}</td>
                  <td className="px-2 py-1.5">{r.schedule.length} · {r.scheduleRef}</td>
                  <td className="px-2 py-1.5">{r.reversed ? 'Reversed' : r.kind === 'CBS schedule' ? 'CBS schedule' : 'Applied'}</td>
                  <td className="px-2 py-1.5">
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenId(r.id)}>View schedule</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadSchedule(r)}><Download size={13} /></button>
                      {canWrite && r.kind === 'Applied data' && r.applied && !r.reversed && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => reverse(r)}><RotateCcw size={13} /> Restore previous</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {openRecord && (
          <div className="mt-3 rounded-lg border border-slate-200 p-3">
            <div className="mb-2 text-xs font-semibold text-slate-700">
              {openRecord.accountNo} · {openRecord.scheduleRef} · fetched {formatDateTime(openRecord.scheduleFetchedAt)} · {openRecord.schedule.length} installments
            </div>
            <ScheduleTable rows={openRecord.schedule} />
          </div>
        )}
      </div>

      <div className="card p-4">
        <h3 className="section-title">Upload history</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-1.5">Upload</th>
                <th className="px-2 py-1.5">File</th>
                <th className="px-2 py-1.5">When</th>
                <th className="px-2 py-1.5">By</th>
                <th className="px-2 py-1.5 text-right">Rows</th>
                <th className="px-2 py-1.5 text-right">Applied</th>
                <th className="px-2 py-1.5 text-right">Failed</th>
                <th className="px-2 py-1.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {imports.length === 0 && <tr><td className="px-2 py-4 text-slate-500" colSpan={8}>No rescheduled-loan file has been uploaded yet.</td></tr>}
              {[...imports].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)).map((imp) => (
                <tr key={imp.id} className="border-t border-slate-100 align-top">
                  <td className="px-2 py-1.5">{imp.id}</td>
                  <td className="px-2 py-1.5">{imp.fileName}<div className="text-slate-500">{imp.remarks}</div>{imp.errors.slice(0, 4).map((e) => <div key={`${imp.id}-${e.row}`} className="text-red-700">Row {e.row} {e.accountNo}: {e.message}</div>)}</td>
                  <td className="px-2 py-1.5">{formatDateTime(imp.uploadedAt)}</td>
                  <td className="px-2 py-1.5">{imp.uploadedByName}</td>
                  <td className="px-2 py-1.5 text-right">{imp.totalRows}</td>
                  <td className="px-2 py-1.5 text-right">{imp.appliedRows}</td>
                  <td className="px-2 py-1.5 text-right">{imp.failedRows}</td>
                  <td className="px-2 py-1.5"><StatusBadge status={imp.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
