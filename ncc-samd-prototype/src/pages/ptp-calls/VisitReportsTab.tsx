import { useMemo, useState } from 'react';
import { ExternalLink, FileText, Trash2, Upload } from 'lucide-react';
import type { Attachment, Ptp } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AttachmentPicker, Banner, KpiGrid, LoanCell, useAct, useConfirm, useRmData } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { removeAttachment, uploadPtpVisitReport } from '../../services/rmOps';
import { formatDateTime } from '../../utils/format';
import { formatSize, isPdfFile, type AttachmentDraft } from '../../utils/files';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

function isVisitReportPdf(a: Attachment): boolean {
  return a.ownerType === 'ptp' && isPdfFile({ fileName: a.fileName, mimeType: a.mimeType });
}

export function VisitReportsTab() {
  const data = useRmData();
  const refs = useRefs();
  const attachments = useCollection('attachments');
  const act = useAct();
  const confirm = useConfirm();
  const toast = useToast();
  const [ptpId, setPtpId] = useState('');
  const [note, setNote] = useState('');
  const [drafts, setDrafts] = useState<AttachmentDraft[]>([]);
  const [busy, setBusy] = useState(false);

  const reports = useMemo(() => attachments.filter(isVisitReportPdf).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [attachments]);
  const ptpById = useMemo(() => new Map(data.ptps.map((p) => [p.id, p])), [data.ptps]);
  const ptpOptions = useMemo(
    () =>
      [...data.ptps]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => ({
          value: p.id,
          label: `${p.id} · ${refs.loanAccount(p.loanId)} · ${refs.loanCustomer(p.loanId)} (${p.status})`,
        })),
    [data.ptps, refs],
  );

  const columns: Column<Attachment>[] = [
    {
      key: 'file',
      header: 'Visit report',
      width: '12rem',
      accessor: (a) => a.fileName,
      render: (a) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-medium text-navy-800">
            <FileText size={13} className="shrink-0 text-navy-600" />
            <span className="truncate" title={a.fileName}>{a.fileName}</span>
          </div>
          <div className="text-[10px] text-slate-500">{formatSize(a.sizeKb)}{a.contentStored ? ' · stored locally' : ' · details only'}</div>
        </div>
      ),
    },
    {
      key: 'ptp',
      header: 'PTP',
      width: '5.5rem',
      accessor: (a) => a.ownerId,
      render: (a) => <span className="truncate text-[11px] text-slate-600">{a.ownerId}</span>,
    },
    {
      key: 'loan',
      header: 'Loan / borrower',
      width: '11rem',
      accessor: (a) => refs.loanLabel(ptpById.get(a.ownerId)?.loanId ?? ''),
      render: (a) => {
        const p = ptpById.get(a.ownerId);
        return p ? <LoanCell loanId={p.loanId} /> : <span className="text-slate-400">—</span>;
      },
    },
    {
      key: 'status',
      header: 'PTP status',
      width: '6.75rem',
      accessor: (a) => ptpById.get(a.ownerId)?.status ?? '',
      render: (a) => {
        const p = ptpById.get(a.ownerId);
        return p ? <StatusBadge status={p.status} /> : '—';
      },
    },
    {
      key: 'note',
      header: 'Note',
      width: '12rem',
      accessor: (a) => a.note ?? '',
      render: (a) => <span className="line-clamp-2 text-[11px] text-slate-600">{a.note || 'Visit report (PDF)'}</span>,
    },
    {
      key: 'uploaded',
      header: 'Uploaded',
      width: '9rem',
      align: 'right',
      accessor: (a) => a.createdAt,
      render: (a) => (
        <div className="text-[11px]">
          <div>{formatDateTime(a.createdAt)}</div>
          <div className="truncate text-slate-500">{a.uploadedByName}</div>
        </div>
      ),
    },
  ];

  const filters: FilterDef<Attachment>[] = [
    { key: 'ptp', label: 'PTP', options: toOptions(data.ptps.map((p) => p.id)), accessor: (a) => a.ownerId },
    {
      key: 'status',
      label: 'PTP status',
      options: toOptions(['Pending', 'Rescheduled', 'Kept', 'Partially Kept', 'Broken']),
      accessor: (a) => ptpById.get(a.ownerId)?.status,
    },
    assignedRmFilter(refs.rms.values(), (a) => {
      const loanId = ptpById.get(a.ownerId)?.loanId;
      return loanId ? refs.loans.get(loanId)?.rmId : undefined;
    }),
  ];

  const upload = async () => {
    if (!ptpId) {
      toast.error('Select a PTP', 'Choose the promise-to-pay this visit report belongs to.');
      return;
    }
    if (!drafts.length) {
      toast.error('Choose a PDF', 'Select at least one PDF visit report to upload.');
      return;
    }
    setBusy(true);
    let ok = 0;
    for (const d of drafts) {
      const saved = act(
        () => uploadPtpVisitReport(ptpId, d, note),
        'Visit report uploaded',
        (a) => `${a.fileName} · ${ptpId}`,
      );
      if (saved) ok += 1;
    }
    setBusy(false);
    if (ok) {
      setDrafts([]);
      setNote('');
    }
  };

  const selected: Ptp | undefined = ptpId ? ptpById.get(ptpId) : undefined;

  return (
    <div className="space-y-3">
      <Banner tone="info" title="Field visit reports (PDF)">
        Upload PDF visit reports against a PTP. Files stay in this browser only (LocalStorage). You can also attach a report from the PTP detail drawer.
      </Banner>

      <KpiGrid>
        <StatCard label="Visit reports" value={reports.length} icon={FileText} accent="sky" hint="PDF files linked to PTPs" />
        <StatCard label="Stored locally" value={reports.filter((r) => r.contentStored).length} icon={Upload} accent="emerald" hint="content kept in browser" />
        <StatCard label="Open PTPs with reports" value={new Set(reports.filter((r) => {
          const s = ptpById.get(r.ownerId)?.status;
          return s === 'Pending' || s === 'Rescheduled' || s === 'Partially Kept';
        }).map((r) => r.ownerId)).size} icon={FileText} accent="amber" />
      </KpiGrid>

      <div className="card p-4">
        <h3 className="section-title mb-3">Upload visit report (PDF)</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <label className="label" htmlFor="visit-report-ptp">Promise-to-pay <span className="text-red-500">*</span></label>
            <SearchableSelect
              id="visit-report-ptp"
              aria-label="Promise-to-pay"
              value={ptpId}
              onChange={setPtpId}
              options={ptpOptions}
              placeholder="Select PTP…"
            />
            {selected && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Loan {refs.loanAccount(selected.loanId)} · {refs.loanCustomer(selected.loanId)} · RM {refs.rmName(selected.rmId)}
              </p>
            )}
          </div>
          <div>
            <label className="label" htmlFor="visit-report-note">Note (optional)</label>
            <input id="visit-report-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Site visit 08 Dec 2026 – borrower met" />
          </div>
          <div className="lg:col-span-2">
            <AttachmentPicker
              kinds={['other']}
              pdfOnly
              multiple
              drafts={drafts}
              onChange={setDrafts}
              label="PDF visit report"
              hint="Accepts .pdf only. Small PDFs are stored in this browser; larger ones keep file details only."
            />
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          <button type="button" className="btn btn-primary" disabled={busy || !ptpId || drafts.length === 0} onClick={() => void upload()}>
            <Upload size={14} /> {busy ? 'Uploading…' : 'Upload visit report'}
          </button>
        </div>
      </div>

      <DataTable
        data={reports}
        columns={columns}
        filters={filters}
        exportName="ptp_visit_reports"
        searchPlaceholder="Search file, PTP, borrower…"
        searchText={(a) => `${a.fileName} ${a.ownerId} ${a.note ?? ''} ${refs.loanLabel(ptpById.get(a.ownerId)?.loanId ?? '')} ${a.uploadedByName}`}
        defaultSort={{ key: 'uploaded', dir: 'desc' }}
        emptyTitle="No visit reports yet"
        emptyMessage="Upload a PDF visit report above, or open a PTP and attach one from the detail drawer."
        actionsWidth="6.5rem"
        actions={(a) => (
          <>
            {a.contentStored && a.dataUrl ? (
              <a
                href={a.dataUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-icon text-navy-800"
                title="Open PDF"
                aria-label={`Open ${a.fileName}`}
                onClick={(e) => e.stopPropagation()}
              >
                <ExternalLink size={14} />
              </a>
            ) : (
              <span className="px-1 text-[10px] text-slate-400" title={a.note}>PDF</span>
            )}
            <button
              type="button"
              className="btn-icon text-red-700"
              title="Remove report"
              aria-label={`Remove ${a.fileName}`}
              onClick={async (e) => {
                e.stopPropagation();
                const ok = await confirm({ title: 'Remove visit report?', message: `Remove "${a.fileName}" from ${a.ownerId}?`, danger: true, confirmLabel: 'Remove' });
                if (ok === null) return;
                removeAttachment(a.id);
                toast.success('Visit report removed');
              }}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      />
    </div>
  );
}
