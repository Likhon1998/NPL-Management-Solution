import { useEffect, useId, useMemo, useState } from 'react';
import { Archive, CloudUpload, Download, Eye, FileText, MoreHorizontal, Pencil, RefreshCw, RotateCcw, Timer, Trash2 } from 'lucide-react';
import type { DocumentRecord } from '../../types';
import { DataTable, type Column, type FilterDef } from '../tables/DataTable';
import { DynamicForm } from '../forms/DynamicForm';
import type { FieldDef } from '../forms/types';
import { Modal } from '../modals/Modal';
import { FormModal } from '../modals/FormModal';
import { PopoverMenu } from '../common/PopoverMenu';
import { StatusBadge } from '../common/StatusBadge';
import { Banner, AttachmentPicker, KV, useAct, useConfirm } from '../rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { assignedRmAnyFilter } from '../../utils/rmFilter';
import { BORROWER_DOC_CATEGORIES, CONFIDENTIALITY, DOC_CATEGORY_LIST, DOC_TYPES, expiryState } from '../../services/infoEngine';
import { addDocument, deleteDocument, renewDocument, setDocumentExpiry, setDocumentStatus, simulateDmsSync, updateDocument } from '../../services/infoOps';
import { formatDate, formatDateTime, todayISO } from '../../utils/format';
import { formatSize, type AttachmentDraft } from '../../utils/files';
import { toOptions } from '../../utils/options';

export const DMS_NOTICE = 'The DMS integration is simulated. Documents get a locally generated DMS reference and a "Synced / Pending sync" flag; nothing is sent to an external document management system. Files you upload stay in this browser (small files only).';

/* ------------------------------------------------------------------ */
/* Preview                                                             */
/* ------------------------------------------------------------------ */
function useAttachment(doc?: DocumentRecord) {
  const attachments = useCollection('attachments');
  return useMemo(() => (doc ? attachments.find((a) => a.id === doc.attachmentId) ?? attachments.find((a) => a.ownerType === 'document' && a.ownerId === doc.id) : undefined), [attachments, doc]);
}

/** Local file → blob URL (browsers refuse to render large data: URLs in frames). */
function useBlobUrl(dataUrl?: string) {
  const [url, setUrl] = useState<string>();
  const [text, setText] = useState<string>();
  useEffect(() => {
    let revoke: string | undefined;
    let cancelled = false;
    setUrl(undefined);
    setText(undefined);
    if (!dataUrl) return;
    void fetch(dataUrl)
      .then((r) => r.blob())
      .then(async (b) => {
        if (cancelled) return;
        revoke = URL.createObjectURL(b);
        setUrl(revoke);
        if (b.type.startsWith('text/') || b.type === 'application/json') setText((await b.text()).slice(0, 20000));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [dataUrl]);
  return { url, text };
}

export function DocumentPreviewModal({ doc, onClose }: { doc: DocumentRecord | null; onClose: () => void }) {
  const att = useAttachment(doc ?? undefined);
  const { url, text } = useBlobUrl(att?.contentStored ? att.dataUrl : undefined);
  const customers = useCollection('customers');
  const loans = useCollection('loans');
  if (!doc) return null;
  const mime = att?.mimeType ?? doc.mimeType ?? '';
  const exp = expiryState(doc.expiryDate, todayISO());
  return (
    <Modal open title={doc.title} subtitle={`${doc.category}${doc.docType ? ` · ${doc.docType}` : ''} · v${doc.version}`} size="xl" onClose={onClose}
      footer={<>{url && <a className="btn btn-secondary" href={url} download={doc.fileName}><Download size={15} /> Download file</a>}<button className="btn btn-primary" onClick={onClose}>Close</button></>}>
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <div className="flex min-h-[320px] items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            {att?.contentStored && att.dataUrl && att.kind === 'image' ? (
              <img src={att.dataUrl} alt={doc.title} className="max-h-[420px] max-w-full object-contain" />
            ) : url && mime === 'application/pdf' ? (
              <iframe title={doc.title} src={url} className="h-[420px] w-full" />
            ) : text !== undefined ? (
              <pre className="max-h-[420px] w-full overflow-auto whitespace-pre-wrap p-3 text-xs text-slate-700">{text}</pre>
            ) : url && att?.kind === 'video' ? (
              <video src={url} controls className="max-h-[420px] w-full" />
            ) : url && att?.kind === 'audio' ? (
              <audio src={url} controls className="w-full" />
            ) : (
              <div className="max-w-sm p-6 text-center text-sm text-slate-500">
                <FileText size={34} className="mx-auto mb-2 text-slate-400" />
                {att?.contentStored ? 'This file type cannot be previewed in the browser – use Download file.' : 'No file content is held in this browser for this record (metadata-only or seeded document, or a file above 300 KB).'}
                <div className="mt-1 text-xs text-slate-400">{doc.fileName}{doc.fileSizeKb ? ` · ${formatSize(doc.fileSizeKb)}` : ''}</div>
              </div>
            )}
          </div>
        </div>
        <div className="lg:col-span-2">
          <KV label="Borrower">{customers.find((c) => c.id === doc.customerId)?.name ?? '—'}</KV>
          <KV label="Reference no.">{doc.referenceNo ?? '—'}</KV>
          <KV label="Issue date">{doc.issueDate ? formatDate(doc.issueDate) : '—'}</KV>
          <KV label="Expiry date">{doc.expiryDate ? <span className="flex items-center gap-1.5">{formatDate(doc.expiryDate)} <StatusBadge status={exp.state} /></span> : '—'}</KV>
          <KV label="Confidentiality"><StatusBadge status={doc.confidentiality ?? 'Internal'} /></KV>
          <KV label="Status"><StatusBadge status={doc.status} /></KV>
          <KV label="File">{doc.fileName}</KV>
          <KV label="Uploaded by">{doc.uploadedBy}</KV>
          <KV label="Source">{doc.documentSource ?? (doc.scanned ? 'Scanned upload' : 'Document register')}</KV>
          <KV label="Loan account">{loans.find((l) => l.id === doc.loanId)?.accountNo ?? '—'}</KV>
          <KV label="eDOC reference">{doc.edocRef ?? '—'}</KV>
          {doc.edocStatus && <KV label="eDOC status"><StatusBadge status={doc.edocStatus} /></KV>}
          <KV label="DMS reference">{doc.dmsRef ?? '—'}</KV>
          <KV label="DMS state (simulated)"><StatusBadge status={doc.dmsStatus ?? 'Pending sync'} /></KV>
          {doc.dmsSyncedAt && <KV label="Last simulated sync">{formatDateTime(doc.dmsSyncedAt)}</KV>}
          {doc.tags && <KV label="Tags">{doc.tags}</KV>}
          {doc.description && <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600">{doc.description}</p>}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit metadata                                                 */
/* ------------------------------------------------------------------ */
export interface DocDefaults {
  customerId?: string;
  loanId?: string;
  caseId?: string;
  collateralId?: string;
  category?: string;
  docType?: string;
}

export function DocumentFormModal({ open, existing, defaults, onClose }: { open: boolean; existing?: DocumentRecord; defaults?: DocDefaults; onClose: () => void }) {
  const formId = useId().replace(/:/g, '');
  const act = useAct();
  const customers = useCollection('customers');
  const loans = useCollection('loans');
  const cases = useCollection('legal_cases');
  const collaterals = useCollection('collaterals');
  const [draft, setDraft] = useState<AttachmentDraft | null>(null);
  const isEdit = !!existing;
  const today = todayISO();
  const fixedCustomer = !!defaults?.customerId;
  const fixedLoan = !!defaults?.loanId;

  const fields: FieldDef[] = useMemo(
    () => [
      { name: 'title', label: 'Document title', type: 'text', required: true, span: 2, placeholder: 'e.g. Mortgage deed – Plot 14, Gulshan' },
      { name: 'category', label: 'Category', type: 'select', required: true, options: toOptions(fixedCustomer || defaults?.caseId ? BORROWER_DOC_CATEGORIES : DOC_CATEGORY_LIST) },
      { name: 'docType', label: 'Document type', type: 'select', required: true, options: (v) => toOptions(DOC_TYPES[v.category] ?? []) },
      { name: 'customerId', label: 'Borrower', type: 'select', required: true, span: 2, options: customers.map((c) => ({ value: c.id, label: `${c.name} – ${c.cif}` })), disabled: fixedCustomer, hidden: (v) => v.category === 'Policy & Circular' },
      { name: 'loanId', label: 'Loan account (optional)', type: 'select', options: (v) => loans.filter((l) => !v.customerId || l.customerId === v.customerId).map((l) => ({ value: l.id, label: `${l.accountNo} – ${l.product}` })), disabled: fixedLoan, placeholder: 'Not linked to a loan', hidden: (v) => v.category === 'Policy & Circular' },
      { name: 'caseId', label: 'Legal case (optional)', type: 'select', options: (v) => cases.filter((c) => (!v.loanId || c.loanId === v.loanId) && (!v.customerId || loans.find((l) => l.id === c.loanId)?.customerId === v.customerId)).map((c) => ({ value: c.id, label: c.caseNo })), placeholder: 'Not linked to a case', disabled: !!defaults?.caseId, hidden: (v) => v.category === 'Policy & Circular' },
      { name: 'collateralId', label: 'Collateral (optional)', type: 'select', options: (v) => collaterals.filter((c) => !v.loanId || c.loanId === v.loanId).filter((c) => !v.customerId || loans.find((l) => l.id === c.loanId)?.customerId === v.customerId).map((c) => ({ value: c.id, label: `${c.type} – ${c.location}` })), placeholder: 'Not linked to collateral', hidden: (v) => v.category === 'Policy & Circular' },
      { name: 'referenceNo', label: 'Reference / document no.', type: 'text' },
      { name: 'confidentiality', label: 'Confidentiality', type: 'select', required: true, options: toOptions(CONFIDENTIALITY) },
      { name: 'issueDate', label: 'Issue date', type: 'date', validate: (v) => (v > today ? 'The issue date cannot be in the future' : undefined) },
      { name: 'expiryDate', label: 'Expiry date', type: 'date', hint: 'Leave blank if the document does not expire. Expiry alerts start 60 days before.', validate: (v, all) => (v && all.issueDate && v < all.issueDate ? 'Expiry cannot be before the issue date' : undefined) },
      { name: 'tags', label: 'Tags', type: 'text', placeholder: 'comma separated' },
      ...(isEdit ? [{ name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Draft', 'Active', 'Archived']) } as FieldDef] : []),
      { name: 'description', label: 'Description / notes', type: 'textarea' },
    ],
    [customers, loans, cases, collaterals, fixedCustomer, fixedLoan, defaults?.caseId, isEdit, today],
  );
  const initial = useMemo(
    () => (existing ? { ...existing } : { category: defaults?.category ?? 'Loan Documents', docType: defaults?.docType ?? '', customerId: defaults?.customerId ?? '', loanId: defaults?.loanId ?? '', caseId: defaults?.caseId ?? '', collateralId: defaults?.collateralId ?? '', confidentiality: 'Internal', issueDate: today }),
    [existing, defaults, today],
  );
  if (!open) return null;
  return (
    <Modal
      open
      size="lg"
      title={isEdit ? `Edit document – ${existing!.title}` : 'Add document'}
      subtitle={isEdit ? `Version ${existing!.version}. Use "Upload new version" to replace the file.` : 'Metadata is required; the file is optional and stays in this browser.'}
      onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form={formId} className="btn btn-primary">{isEdit ? 'Save metadata' : 'Add document'}</button></>}
    >
      <div className="space-y-4">
        <DynamicForm
          formId={formId}
          fields={fields}
          defaultValues={initial}
          isEdit={isEdit}
          onSubmit={(v) => {
            const input = {
              title: String(v.title),
              category: String(v.category),
              docType: String(v.docType),
              customerId: String(defaults?.customerId ?? v.customerId ?? '') || undefined,
              loanId: String(defaults?.loanId ?? v.loanId ?? '') || undefined,
              caseId: String(defaults?.caseId ?? v.caseId ?? '') || undefined,
              collateralId: v.collateralId ? String(v.collateralId) : defaults?.collateralId,
              referenceNo: v.referenceNo ? String(v.referenceNo) : undefined,
              issueDate: v.issueDate ? String(v.issueDate) : undefined,
              expiryDate: v.expiryDate ? String(v.expiryDate) : undefined,
              tags: v.tags ? String(v.tags) : undefined,
              description: v.description ? String(v.description) : undefined,
              confidentiality: v.confidentiality as DocumentRecord['confidentiality'],
            };
            const r = act(() => (existing ? updateDocument(existing.id, { ...input, status: v.status as DocumentRecord['status'] }) : addDocument(input, draft ?? undefined)), isEdit ? 'Document updated' : 'Document added', (d) => `${d.dmsRef ?? ''} · DMS state: ${d.dmsStatus ?? 'Pending sync'} (simulated)`);
            if (r) onClose();
          }}
        />
        {!isEdit && (
          <AttachmentPicker kinds={['other', 'image']} drafts={draft ? [draft] : []} onChange={(d) => setDraft(d[d.length - 1] ?? null)} multiple={false} label="File (optional)" hint="PDF, image or text. Files up to 300 KB keep their content for preview; larger files keep details only." />
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Renew / new version                                                 */
/* ------------------------------------------------------------------ */
export function RenewDocumentModal({ doc, onClose }: { doc: DocumentRecord | null; onClose: () => void }) {
  const act = useAct();
  const [draft, setDraft] = useState<AttachmentDraft | null>(null);
  const [expiry, setExpiry] = useState('');
  const [note, setNote] = useState('');
  const [seen, setSeen] = useState<string | null>(null);
  if (doc && seen !== doc.id) {
    setSeen(doc.id);
    setDraft(null);
    setExpiry('');
    setNote('');
  }
  if (!doc) return null;
  const today = todayISO();
  return (
    <Modal
      open
      title="Renew / upload new version"
      subtitle={`${doc.title} · currently v${doc.version}${doc.expiryDate ? ` · expires ${formatDate(doc.expiryDate)}` : ''}`}
      onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => { if (act(() => renewDocument(doc.id, { expiryDate: expiry || undefined, draft: draft ?? undefined, note }), `Renewed to v${doc.version + 1}`, 'Expiry alert cleared')) onClose(); }}>Save new version</button></>}
    >
      <div className="space-y-3">
        <div>
          <label className="label">New expiry date</label>
          <input type="date" className="input" min={today} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          <p className="mt-1 text-[11px] text-slate-500">Leave blank to keep the current expiry (a new file is then required).</p>
        </div>
        <AttachmentPicker kinds={['other', 'image']} drafts={draft ? [draft] : []} onChange={(d) => setDraft(d[d.length - 1] ?? null)} multiple={false} label="Replacement file (optional if a new expiry date is given)" />
        <div>
          <label className="label">Note</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Renewed policy received from the insurer" />
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Table                                                               */
/* ------------------------------------------------------------------ */
type DocRow = DocumentRecord;

export function DocumentTable({ docs, defaults, hideBorrower, exportName = 'documents', initialFilters, searchPlaceholder = 'Search title, reference, tags, file name…', toolbarExtra }: { docs: DocumentRecord[]; defaults?: DocDefaults; hideBorrower?: boolean; exportName?: string; initialFilters?: Record<string, string>; searchPlaceholder?: string; toolbarExtra?: React.ReactNode }) {
  const customers = useCollection('customers');
  const loans = useCollection('loans');
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const [preview, setPreview] = useState<DocRow | null>(null);
  const [editing, setEditing] = useState<DocRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [renewing, setRenewing] = useState<DocRow | null>(null);
  const [expiring, setExpiring] = useState<DocRow | null>(null);
  const today = todayISO();
  const custName = (id?: string) => customers.find((c) => c.id === id)?.name ?? '—';
  const acct = (id?: string) => loans.find((l) => l.id === id)?.accountNo ?? '';

  const columns: Column<DocRow>[] = [
    { key: 'title', header: 'Document', accessor: (d) => `${d.title} ${d.fileName} ${d.referenceNo ?? ''} ${d.tags}`, render: (d) => <button className="flex max-w-[280px] items-start gap-1.5 text-left" onClick={() => setPreview(d)}><FileText size={15} className="mt-0.5 shrink-0 text-navy-600" /><span><span className="block font-medium text-navy-800 hover:underline">{d.title}</span><span className="block truncate text-[11px] text-slate-500">{d.fileName}{d.referenceNo ? ` · ${d.referenceNo}` : ''}</span></span></button> },
    { key: 'category', header: 'Category / type', accessor: (d) => `${d.category} ${d.docType ?? ''}`, render: (d) => <div className="text-xs"><div className="font-medium">{d.category}</div><div className="text-slate-500">{d.docType}</div></div> },
    { key: 'source', header: 'Source', accessor: (d) => d.documentSource ?? (d.scanned ? 'Scanned upload' : 'Document register'), render: (d) => <div className="text-xs"><div>{d.documentSource ?? (d.scanned ? 'Scanned upload' : 'Document register')}</div>{d.edocRef && <div className="text-slate-500">{d.edocRef}</div>}</div> },
    ...(hideBorrower ? [] : [{ key: 'borrower', header: 'Borrower / loan', accessor: (d: DocRow) => `${custName(d.customerId)} ${acct(d.loanId)}`, render: (d: DocRow) => <div className="text-xs"><div className="font-medium">{d.customerId ? custName(d.customerId) : 'Bank-wide'}</div><div className="text-slate-500">{acct(d.loanId)}</div></div> } as Column<DocRow>]),
    { key: 'issue', header: 'Issued', accessor: (d) => d.issueDate ?? '', render: (d) => (d.issueDate ? formatDate(d.issueDate) : '—') },
    { key: 'expiry', header: 'Expiry', accessor: (d) => d.expiryDate ?? '', render: (d) => { const e = expiryState(d.expiryDate, today); return d.expiryDate ? <div className="text-xs"><div>{formatDate(d.expiryDate)}</div><StatusBadge status={e.state} /></div> : <span className="text-slate-400">—</span>; } },
    { key: 'version', header: 'Ver.', align: 'right', accessor: (d) => d.version },
    { key: 'conf', header: 'Confidentiality', accessor: (d) => d.confidentiality ?? 'Internal', render: (d) => <StatusBadge status={d.confidentiality ?? 'Internal'} /> },
    { key: 'dms', header: 'DMS (simulated)', accessor: (d) => d.dmsStatus ?? 'Pending sync', render: (d) => <div className="text-[11px]"><StatusBadge status={d.dmsStatus ?? 'Pending sync'} /><div className="mt-0.5 text-slate-500">{d.dmsRef}</div></div> },
    { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
  ];
  const filters: FilterDef<DocRow>[] = [
    { key: 'category', label: 'Category', options: toOptions(DOC_CATEGORY_LIST), accessor: (d) => d.category },
    { key: 'expiry', label: 'Expiry', options: toOptions(['Expired', 'Expiring soon', 'Valid', 'No expiry']), accessor: (d) => expiryState(d.expiryDate, today).state },
    { key: 'status', label: 'Status', options: toOptions(['Draft', 'Active', 'Archived']), accessor: (d) => d.status },
    { key: 'dms', label: 'DMS', options: toOptions(['Synced', 'Pending sync']), accessor: (d) => d.dmsStatus ?? 'Pending sync' },
    { key: 'conf', label: 'Confidentiality', options: toOptions(CONFIDENTIALITY), accessor: (d) => d.confidentiality ?? 'Internal' },
    assignedRmAnyFilter(refs.rms.values(), (d) => (d.loanId ? [loans.find((l) => l.id === d.loanId)?.rmId] : d.customerId ? loans.filter((l) => l.customerId === d.customerId).map((l) => l.rmId) : [])),
  ];

  const archive = async (d: DocRow) => {
    const ok = await confirm({ title: 'Archive document', message: `Archive "${d.title}"? Archived documents no longer raise expiry alerts.`, confirmLabel: 'Archive' });
    if (ok === null) return;
    act(() => setDocumentStatus(d.id, 'Archived'), 'Document archived');
  };
  const remove = async (d: DocRow) => {
    const ok = await confirm({ title: 'Delete document', message: `Permanently delete "${d.title}" and its stored file?`, danger: true, confirmLabel: 'Delete' });
    if (ok === null) return;
    act(() => deleteDocument(d.id), 'Document deleted');
  };

  return (
    <>
      <DataTable<DocRow>
        data={docs}
        columns={columns}
        filters={filters}
        initialFilters={initialFilters}
        exportName={exportName}
        exportModule="Information Management & Documentation"
        searchPlaceholder={searchPlaceholder}
        defaultSort={{ key: 'issue', dir: 'desc' }}
        dateFilter={{ label: 'Issued', accessor: (d) => d.issueDate }}
        toolbar={<>{toolbarExtra}<button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><CloudUpload size={14} /> Add document</button></>}
        rowClassName={(d) => (d.status === 'Archived' ? 'opacity-60' : expiryState(d.expiryDate, today).state === 'Expired' && d.status === 'Active' ? 'bg-red-50/40' : undefined)}
        actions={(d) => (
          <PopoverMenu
            width={230}
            items={[
              { label: 'Preview', icon: <Eye size={15} />, onClick: () => setPreview(d) },
              { label: 'Edit metadata', icon: <Pencil size={15} />, onClick: () => setEditing(d) },
              { label: 'Set / change expiry date', icon: <Timer size={15} />, onClick: () => setExpiring(d) },
              { label: 'Renew / upload new version', icon: <RefreshCw size={15} />, onClick: () => setRenewing(d), hidden: d.status === 'Archived' },
              { label: 'Sync to DMS (simulated)', icon: <CloudUpload size={15} />, hidden: d.dmsStatus === 'Synced', onClick: () => act(() => simulateDmsSync([d.id]), 'Marked as synced', 'Simulated – no external DMS was contacted') },
              { label: 'Archive', icon: <Archive size={15} />, hidden: d.status === 'Archived', onClick: () => void archive(d), divider: true },
              { label: 'Restore', icon: <RotateCcw size={15} />, hidden: d.status !== 'Archived', onClick: () => act(() => setDocumentStatus(d.id, 'Active'), 'Document restored') },
              { label: 'Delete', icon: <Trash2 size={15} />, danger: true, hidden: d.status !== 'Archived', onClick: () => void remove(d) },
            ]}
            trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label={`Actions for ${d.title}`} onClick={toggle}><MoreHorizontal size={16} /></button>}
          />
        )}
      />
      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
      {adding && <DocumentFormModal open defaults={defaults} onClose={() => setAdding(false)} />}
      {editing && <DocumentFormModal open existing={editing} defaults={defaults} onClose={() => setEditing(null)} />}
      <RenewDocumentModal doc={renewing} onClose={() => setRenewing(null)} />
      {expiring && (
        <FormModal
          open
          title="Set expiry date"
          subtitle={expiring.title}
          fields={[{ name: 'expiryDate', label: 'Expiry date', type: 'date', hint: 'Clear the date to remove the expiry.' }]}
          defaultValues={{ expiryDate: expiring.expiryDate }}
          submitLabel="Save"
          onClose={() => setExpiring(null)}
          onSubmit={(v) => { if (act(() => setDocumentExpiry(expiring.id, v.expiryDate ? String(v.expiryDate) : undefined), 'Expiry updated')) setExpiring(null); }}
        />
      )}
    </>
  );
}

export function DmsBanner() {
  return <Banner tone="info" title="Simulated DMS integration">{DMS_NOTICE}</Banner>;
}
