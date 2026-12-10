import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudDownload, Eye, Upload } from 'lucide-react';
import type { DocumentRecord, Loan } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { Banner, useAct, useCan } from '../rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { BORROWER_DOC_CATEGORIES, CONFIDENTIALITY, DOC_TYPES } from '../../services/infoEngine';
import {
  SCANNED_ACCEPT,
  documentSourceLabel,
  fetchEdocDocumentsForLoan,
  isScannedDocumentFile,
  registerDocumentWithEdoc,
  uploadScannedDocument,
} from '../../services/scannedDocumentOps';
import { formatDate } from '../../utils/format';
import { DocumentPreviewModal } from './DocComponents';

const fieldClass = 'input';

export function LoanDocumentsPanel({ loan, docs, allowLoanPick = false }: { loan?: Loan; docs: DocumentRecord[]; allowLoanPick?: boolean }) {
  const refs = useRefs();
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const act = useAct();
  const can = useCan();
  const canManage = can('documentation', 'create') || can('documentation', 'edit');
  const [loanId, setLoanId] = useState(loan?.id ?? '');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Loan Documents');
  const [docType, setDocType] = useState('Sanction Letter');
  const [referenceNo, setReferenceNo] = useState('');
  const [confidentiality, setConfidentiality] = useState<NonNullable<DocumentRecord['confidentiality']>>('Internal');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<DocumentRecord | null>(null);
  const [sourceFilter, setSourceFilter] = useState('');

  const selected = loan ?? loans.find((l) => l.id === loanId);
  const types = DOC_TYPES[category] ?? [];
  const visible = useMemo(() => {
    const rows = allowLoanPick ? (selected ? docs.filter((d) => d.loanId === selected.id) : []) : docs;
    return sourceFilter ? rows.filter((d) => documentSourceLabel(d) === sourceFilter) : rows;
  }, [allowLoanPick, docs, selected, sourceFilter]);

  const pickFile = (next: File | null) => {
    setFileError('');
    if (!next) {
      setFile(null);
      return;
    }
    if (!isScannedDocumentFile(next.name, next.type)) {
      setFile(null);
      setFileError(`"${next.name}" is not a scanned document. Upload a PDF or an image scan (JPG, PNG, TIFF, WEBP or BMP).`);
      return;
    }
    setFile(next);
    if (!title.trim()) setTitle(next.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
  };

  const upload = async () => {
    setBusy(true);
    try {
      const targetId = selected?.id ?? '';
      const saved = await uploadScannedDocument(targetId, file, { title, category, docType, referenceNo, description, confidentiality });
      setTitle('');
      setReferenceNo('');
      setDescription('');
      setFile(null);
      act(() => saved, 'Scanned document uploaded', (d) => `${d.title} stored against loan ${selected?.accountNo ?? ''}`);
    } catch (e) {
      act(() => { throw e; }, 'Scanned document uploaded');
    } finally {
      setBusy(false);
    }
  };

  const accountLabel = selected ? `${selected.accountNo} – ${customers.find((c) => c.id === selected.customerId)?.name ?? refs.customerName?.(selected.customerId) ?? ''}` : '';

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Scanned documents against a loan" dismissKey="scanned-loan-docs">
        Upload a scanned PDF or image against one loan account. As an alternative, documents held by the bank can be managed through the eDOC API. This prototype simulates that bank API and stores the returned documents against the loan.
      </Banner>

      {canManage ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Upload scanned document against a loan</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {allowLoanPick ? (
              <label className="block text-xs font-medium text-slate-600 md:col-span-2">
                Loan account
                <select className={`${fieldClass} mt-1`} value={loanId} onChange={(e) => setLoanId(e.target.value)} aria-label="Loan account">
                  <option value="">Select the loan account</option>
                  {loans.map((l) => (
                    <option key={l.id} value={l.id}>{l.accountNo} – {customers.find((c) => c.id === l.customerId)?.name ?? l.customerId}</option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="text-xs text-slate-600 md:col-span-2">
                Loan account <span className="font-semibold text-navy-800">{selected?.accountNo ?? '—'}</span>
                {selected && <span className="text-slate-500"> · documents are stored against this account</span>}
              </div>
            )}
            <label className="block text-xs font-medium text-slate-600">
              Document title
              <input className={`${fieldClass} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sanction letter scan" aria-label="Document title" />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Reference / document no.
              <input className={`${fieldClass} mt-1`} value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} placeholder="Optional" aria-label="Reference number" />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Category
              <select className={`${fieldClass} mt-1`} value={category} onChange={(e) => { setCategory(e.target.value); setDocType((DOC_TYPES[e.target.value] ?? [])[0] ?? ''); }} aria-label="Document category">
                {BORROWER_DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Document type
              <select className={`${fieldClass} mt-1`} value={docType} onChange={(e) => setDocType(e.target.value)} aria-label="Document type">
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Confidentiality
              <select className={`${fieldClass} mt-1`} value={confidentiality} onChange={(e) => setConfidentiality(e.target.value as NonNullable<DocumentRecord['confidentiality']>)} aria-label="Confidentiality">
                {CONFIDENTIALITY.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Scanned document file
              <input
                className="mt-1 block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-navy-700 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-white"
                type="file"
                accept={SCANNED_ACCEPT}
                aria-label="Scanned document file"
                onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
              />
              <span className="mt-1 block text-[11px] font-normal text-slate-500">PDF, JPG, PNG, TIFF, WEBP or BMP. {file ? `Selected: ${file.name}` : 'A file is required.'}</span>
              {fileError && <span className="mt-1 block text-[11px] font-normal text-red-600">{fileError}</span>}
            </label>
            <label className="block text-xs font-medium text-slate-600 md:col-span-2">
              Description
              <input className={`${fieldClass} mt-1`} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional note" aria-label="Document description" />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void upload()}>
              <Upload size={14} /> Upload scanned document
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!selected}
              onClick={() => {
                if (!selected) {
                  act(() => { throw new Error('Select the loan account this scanned document belongs to.'); }, 'eDOC fetch');
                  return;
                }
                act(() => fetchEdocDocumentsForLoan(selected.id), 'eDOC documents retrieved', (r) => r.message);
              }}
            >
              <CloudDownload size={14} /> Fetch documents from eDOC API
            </button>
            {allowLoanPick && selected && (
              <Link to={`/loan-monitoring/loans/${selected.id}?tab=documents`} className="text-xs font-medium text-navy-600 hover:underline">
                Open documents for {selected.accountNo}
              </Link>
            )}
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500">
          Scanned document upload and eDOC document management require document create or edit permission.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-500">
          {selected ? `${visible.length} document(s) against ${accountLabel || selected.accountNo}` : 'Select a loan account to see its documents.'}
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          Source
          <select className="input !w-auto !py-1 text-xs" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Document source">
            <option value="">All sources</option>
            <option value="Scanned upload">Scanned upload</option>
            <option value="eDOC API">eDOC API</option>
            <option value="Document register">Document register</option>
          </select>
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">No document is attached to this account.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-max border-collapse">
            <thead>
              <tr>
                {['Title', 'Category', 'Source', 'File', 'eDOC', 'Uploaded', 'Status', ''].map((h) => <th key={h || 'actions'} className="th">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {visible.map((x) => (
                <tr key={x.id} className="hover:bg-slate-50">
                  <td className="td">
                    <button type="button" className="text-left font-medium text-navy-800 hover:underline" onClick={() => setPreview(x)}>{x.title}</button>
                    {x.docType && <div className="text-[11px] text-slate-500">{x.docType}</div>}
                  </td>
                  <td className="td">{x.category}</td>
                  <td className="td text-xs">{documentSourceLabel(x)}{x.scanned ? ' · scan' : ''}</td>
                  <td className="td text-xs text-slate-500">{x.fileName} · {x.fileSizeKb} KB</td>
                  <td className="td text-xs">
                    {x.edocRef ? (
                      <div>
                        <div className="font-medium text-slate-700">{x.edocRef}</div>
                        <StatusBadge status={x.edocStatus ?? 'Retrieved'} />
                      </div>
                    ) : canManage && x.loanId ? (
                      <button type="button" className="text-xs font-medium text-navy-600 hover:underline" onClick={() => act(() => registerDocumentWithEdoc(x.id), 'Registered with eDOC', (d) => d.edocRef)}>
                        Register with eDOC
                      </button>
                    ) : '—'}
                  </td>
                  <td className="td">{formatDate(x.createdAt)}</td>
                  <td className="td"><StatusBadge status={x.status} /></td>
                  <td className="td">
                    <button type="button" className="btn-icon" aria-label={`Preview ${x.title}`} onClick={() => setPreview(x)}><Eye size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
