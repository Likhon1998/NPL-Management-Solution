import { useMemo, useState } from 'react';
import { Eye, FilePlus2, FileText, History, Printer, Send, ScrollText, Undo2 } from 'lucide-react';
import type { LetterTemplate, ReminderLetter } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { Modal } from '../../components/modals/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { useCollection, useRefs } from '../../hooks/useData';
import { useDataScope, useVisibleCustomers, useVisibleLoans } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { isLiveLoan } from '../../services/derived';
import {
  generateLetterBatch,
  LETTER_TEMPLATE_VARS,
  markLettersDispatched,
  markLettersPrinted,
  previewLetterBody,
} from '../../services/reminderLetters';
import { createRecord, updateRecord } from '../../services/repository';
import { useBank } from '../../theme/bankTheme';
import { formatBDT, formatDate, formatDateTime } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';
import { assignedRmFilter, assignedRmOptions, matchesAssignedRm } from '../../utils/rmFilter';

const LETTER_TYPES: LetterTemplate['letterType'][] = ['1st Reminder', '2nd Reminder', 'Final Reminder', 'Guarantor Notice', 'Custom'];
const RECIPIENT_MODES: LetterTemplate['recipientMode'][] = ['Borrower', 'Guarantor', 'Borrower And Guarantor'];
const LANGS: LetterTemplate['language'][] = ['English', 'Bangla'];
const CLASS_FILTER = ['SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'];

export function ReminderLettersPage() {
  const bank = useBank();
  const toast = useToast();
  const stepBack = useStepBack();
  const scope = useDataScope();
  const loansAll = useVisibleLoans();
  const customers = useVisibleCustomers();
  const templates = useCollection('letter_templates');
  const lettersRaw = useCollection('reminder_letters');
  const branches = useCollection('branches');
  const refs = useRefs();

  const letters = useMemo(
    () =>
      scope.locked
        ? lettersRaw.filter((l) => scope.loanIds!.has(l.loanId) || scope.customerIds!.has(l.customerId))
        : lettersRaw,
    [lettersRaw, scope],
  );

  const custById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const [minDpd, setMinDpd] = useState('30');
  const [classification, setClassification] = useState('');
  const [branchId, setBranchId] = useState('');
  const [rmId, setRmId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [printBatch, setPrintBatch] = useState<ReminderLetter[] | null>(null);
  const [previewLoanId, setPreviewLoanId] = useState('');
  const [tplModal, setTplModal] = useState<'add' | LetterTemplate | null>(null);
  const [dispatchIds, setDispatchIds] = useState<string[] | null>(null);
  const [dispatchNote, setDispatchNote] = useState('');

  const candidates = useMemo(() => {
    const min = Number(minDpd) || 0;
    return loansAll
      .filter((l) => isLiveLoan(l) && l.dpd >= min)
      .filter((l) => !classification || l.classification === classification)
      .filter((l) => !branchId || l.branchId === branchId)
      .filter((l) => matchesAssignedRm(l.rmId, rmId))
      .sort((a, b) => b.dpd - a.dpd || b.overdue - a.overdue);
  }, [loansAll, minDpd, classification, branchId, rmId]);

  const activeTemplates = useMemo(() => templates.filter((t) => t.status === 'Active'), [templates]);
  const templateOptions = activeTemplates.map((t) => ({
    value: t.id,
    label: `${t.name} · ${t.letterType} · ${t.language}`,
  }));

  /** History counts only after print (Printed / Dispatched). Generated is awaiting print only. */
  const historyLetters = useMemo(
    () => letters.filter((l) => l.status === 'Printed' || l.status === 'Dispatched'),
    [letters],
  );

  const stats = useMemo(() => {
    const generated = letters.filter((l) => l.status === 'Generated').length;
    const printed = letters.filter((l) => l.status === 'Printed').length;
    const dispatched = letters.filter((l) => l.status === 'Dispatched').length;
    const historyBatches = new Set(historyLetters.map((l) => l.batchId)).size;
    return {
      awaitingPrint: generated,
      printed,
      dispatched,
      historyTotal: historyLetters.length,
      historyBatches,
    };
  }, [letters, historyLetters]);

  const allChecked = candidates.length > 0 && candidates.every((l) => selected.has(l.id));
  const someChecked = candidates.some((l) => selected.has(l.id)) && !allChecked;

  function toggleAll() {
    if (allChecked) setSelected(new Set());
    else setSelected(new Set(candidates.map((l) => l.id)));
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function openLivePreview(loanId: string) {
    if (!templateId) {
      toast.warning('Choose a letter template first');
      return;
    }
    setPreviewLoanId(loanId);
  }

  function handleGenerate() {
    const ids = candidates.filter((l) => selected.has(l.id)).map((l) => l.id);
    if (!templateId) return toast.error('Choose a letter template');
    if (!ids.length) return toast.error('Select at least one loan');
    try {
      const res = generateLetterBatch(ids, templateId);
      setSelected(new Set());
      setPrintBatch(res.created);
      const skipMsg = res.skippedNoGuarantor
        ? ` ${res.skippedNoGuarantor} loan(s) had no active guarantor for guarantor copy.`
        : '';
      toast.success(`Batch ${res.batchId}`, `${res.created.length} letter(s) ready — open preview to review or print.${skipMsg}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not generate letters');
    }
  }

  function handlePrint(batch: ReminderLetter[]) {
    setPrintBatch(batch);
    requestAnimationFrame(() => {
      window.print();
      const n = markLettersPrinted(batch.map((l) => l.id));
      toast.success('Print completed', `${n} letter(s) marked Printed and logged to Comm Log`);
      setPrintBatch((prev) =>
        prev
          ? prev.map((l) => ({ ...l, status: 'Printed' as const, printedAt: new Date().toISOString() }))
          : prev,
      );
    });
  }

  const livePreview = previewLoanId && templateId ? previewLetterBody(previewLoanId, templateId) : null;
  const previewLoan = previewLoanId ? loansAll.find((l) => l.id === previewLoanId) : undefined;
  const previewCust = previewLoan ? custById.get(previewLoan.customerId) : undefined;

  const historyCols: Column<ReminderLetter>[] = [
    { key: 'referenceNo', header: 'Ref No', accessor: (r) => r.referenceNo },
    { key: 'batchId', header: 'Batch', accessor: (r) => r.batchId },
    { key: 'accountNo', header: 'Account', accessor: (r) => r.accountNo ?? r.loanId },
    { key: 'recipientName', header: 'Recipient', accessor: (r) => r.recipientName },
    { key: 'recipientType', header: 'To', accessor: (r) => r.recipientType },
    { key: 'letterType', header: 'Type', accessor: (r) => r.letterType },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.status,
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'printedAt',
      header: 'Printed',
      accessor: (r) => r.printedAt ?? r.createdAt,
      render: (r) => formatDateTime(r.printedAt ?? r.createdAt),
    },
  ];

  const historyFilters: FilterDef<ReminderLetter>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Printed', 'Dispatched']), accessor: (r) => r.status },
    { key: 'letterType', label: 'Type', options: toOptions(LETTER_TYPES), accessor: (r) => r.letterType },
    { key: 'recipientType', label: 'Recipient', options: toOptions(['Borrower', 'Guarantor']), accessor: (r) => r.recipientType },
    assignedRmFilter(refs.rms.values(), (r) => refs.loans.get(r.loanId)?.rmId),
  ];

  const tplCols: Column<LetterTemplate>[] = [
    { key: 'name', header: 'Template', accessor: (t) => t.name },
    { key: 'letterType', header: 'Type', accessor: (t) => t.letterType },
    { key: 'language', header: 'Lang', accessor: (t) => t.language },
    { key: 'recipientMode', header: 'Recipients', accessor: (t) => t.recipientMode },
    {
      key: 'status',
      header: 'Status',
      accessor: (t) => t.status,
      render: (t) => <StatusBadge status={t.status} />,
    },
  ];

  const createPanel = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-5">
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-slate-600">Minimum DPD</span>
          <input className="input" type="number" min={0} value={minDpd} onChange={(e) => setMinDpd(e.target.value)} />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-slate-600">Classification</span>
          <SearchableSelect
            value={classification}
            onChange={setClassification}
            options={[{ value: '', label: 'All classifications' }, ...toOptions(CLASS_FILTER)]}
            placeholder="All"
          />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-slate-600">Branch</span>
          <SearchableSelect
            value={branchId}
            onChange={setBranchId}
            options={[{ value: '', label: 'All branches' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
            placeholder="All branches"
          />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-slate-600">RM</span>
          <SearchableSelect
            aria-label="RM"
            value={rmId}
            onChange={setRmId}
            options={assignedRmOptions(refs.rms.values())}
            placeholder="RM: All"
            allowEmpty
          />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-slate-600">Letter template</span>
          <SearchableSelect value={templateId} onChange={setTemplateId} options={templateOptions} placeholder="Select template…" />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="text-xs text-slate-600">
          <strong className="text-slate-800">{selected.size}</strong> selected of {candidates.length} overdue loans
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" disabled={!selected.size || !templateId} onClick={handleGenerate}>
            <FilePlus2 size={14} /> Generate letters
          </button>
        </div>
      </div>

      <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[40rem] table-fixed text-xs">
          <colgroup>
            <col style={{ width: '2.5rem' }} />
            <col />
            <col style={{ width: '16%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '3rem' }} />
          </colgroup>
          <thead className="sticky top-0 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-1.5">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-slate-300"
                  checked={allChecked}
                  ref={(el) => {
                    if (el) el.indeterminate = someChecked;
                  }}
                  onChange={toggleAll}
                  aria-label="Select all loans"
                />
              </th>
              <th className="px-2 py-1.5">Account / borrower</th>
              <th className="px-2 py-1.5 text-right">Overdue</th>
              <th className="px-2 py-1.5 text-right">DPD</th>
              <th className="px-2 py-1.5">Class</th>
              <th className="px-2 py-1.5">Branch</th>
              <th className="px-2 py-1.5">RM</th>
              <th className="px-2 py-1.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {candidates.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                  No live loans match these filters.
                </td>
              </tr>
            ) : (
              candidates.map((l) => {
                const checked = selected.has(l.id);
                const cust = custById.get(l.customerId);
                return (
                  <tr key={l.id} className={cn('hover:bg-navy-50/40', checked && 'bg-navy-50/30')}>
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-slate-300"
                        checked={checked}
                        onChange={() => toggleOne(l.id)}
                        aria-label={`Select ${l.accountNo}`}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="font-medium text-slate-800">{l.accountNo}</div>
                      <div className="truncate text-[11px] text-slate-500">{cust?.name ?? '—'}</div>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-medium">{formatBDT(l.overdue)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{l.dpd}</td>
                    <td className="px-2 py-1.5">
                      <StatusBadge status={l.classification} />
                    </td>
                    <td className="truncate px-2 py-1.5 text-slate-600">{branchById.get(l.branchId)?.name ?? '—'}</td>
                    <td className="truncate px-2 py-1.5 text-slate-600">{l.rmId ? refs.rmName(l.rmId) : 'Unassigned'}</td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        className="btn btn-ghost px-1.5 py-0.5 text-[11px]"
                        title="Preview letter in popup"
                        onClick={() => openLivePreview(l.id)}
                      >
                        <Eye size={12} className="mr-0.5 inline" /> Preview
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  const historyPanel = (
    <DataTable
      data={historyLetters}
      columns={historyCols}
      filters={historyFilters}
      searchPlaceholder="Search ref, account, recipient…"
      searchText={(r) => `${r.referenceNo} ${r.batchId} ${r.accountNo ?? ''} ${r.recipientName} ${r.subject}`}
      exportName="reminder-letters"
      exportModule="Reminder Letters"
      emptyTitle="No printed letters yet"
      emptyMessage="Generate a batch on Create & Print, then Print / Save PDF — only printed letters appear here."
      defaultSort={{ key: 'printedAt', dir: 'desc' }}
      actions={(r) => (
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={() => setPrintBatch([r])} title="Preview letter">
            <Eye size={13} />
          </button>
          <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={() => handlePrint([r])} title="Re-print">
            <Printer size={13} />
          </button>
          {describeStepBack('reminderLetter', r.id) && (
            <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" title="Step back one stage" onClick={() => void stepBack('reminderLetter', r.id, r.referenceNo)}>
              <Undo2 size={13} />
            </button>
          )}
          {r.status !== 'Dispatched' && (
            <button
              type="button"
              className="btn btn-ghost px-2 py-1 text-[11px]"
              onClick={() => {
                setDispatchIds([r.id]);
                setDispatchNote('');
              }}
              title="Mark dispatched"
            >
              <Send size={13} />
            </button>
          )}
        </div>
      )}
    />
  );

  const templatesPanel = (
    <DataTable
      data={templates}
      columns={tplCols}
      searchPlaceholder="Search templates…"
      exportName="letter-templates"
      exportModule="Reminder Letters"
      emptyTitle="No letter templates"
      toolbar={
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setTplModal('add')}>
          <FilePlus2 size={14} /> New template
        </button>
      }
      actions={(t) => (
        <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" onClick={() => setTplModal(t)}>
          Edit
        </button>
      )}
    />
  );

  return (
    <ModulePage
      moduleKey="reminder-letters"
      actions={
        printBatch && printBatch.length > 0 ? (
          <button type="button" className="btn btn-primary no-print" onClick={() => handlePrint(printBatch)}>
            <Printer size={15} /> Bulk print ({printBatch.length})
          </button>
        ) : undefined
      }
    >
      <Banner tone="info" title="Reminder letters (prototype):" className="mb-3 no-print" dismissKey="reminder-letters-info">
        Generate formal A4 reminder letters for selected loans, bulk-print via the browser dialog (Save as PDF supported), then mark Dispatched after courier/post. Merges borrower, loan and RM fields from templates.
      </Banner>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 no-print">
        <StatCard label="In letter history" value={stats.historyTotal} hint={`${stats.historyBatches} printed batch(es)`} icon={ScrollText} accent="navy" />
        <StatCard label="Awaiting print" value={stats.awaitingPrint} hint="Generated, not yet printed" icon={FileText} accent="amber" />
        <StatCard label="Printed" value={stats.printed} icon={Printer} accent="sky" />
        <StatCard label="Dispatched" value={stats.dispatched} icon={Send} accent="emerald" />
      </div>

      <div className="no-print">
        <TabbedPanels
          tabs={[
            { key: 'create', label: 'Create & Print', icon: FilePlus2 },
            { key: 'history', label: 'Letter History', icon: History, count: historyLetters.length },
            { key: 'templates', label: 'Letter Templates', icon: FileText, count: templates.length },
          ]}
          panels={{
            create: createPanel,
            history: historyPanel,
            templates: templatesPanel,
          }}
        />
      </div>

      <Modal
        open={!!livePreview}
        onClose={() => setPreviewLoanId('')}
        title="Letter preview"
        subtitle={
          livePreview
            ? `${previewLoan?.accountNo ?? 'Loan'} · ${previewCust?.name ?? 'Borrower'} · not saved yet`
            : undefined
        }
        size="lg"
        closeOnBackdrop
        footer={
          <button type="button" className="btn btn-secondary" onClick={() => setPreviewLoanId('')}>
            Close
          </button>
        }
      >
        {livePreview && (
          <LetterPreviewBody
            bankName={bank.legal}
            division={bank.division}
            bankAddress={bank.address}
            referenceNo="PREVIEW"
            dateLabel={formatDate(new Date().toISOString())}
            accountNo={previewLoan?.accountNo}
            recipientName={livePreview.recipientName}
            recipientType="Preview recipient"
            recipientAddress={livePreview.recipientAddress}
            subject={livePreview.subject}
            body={livePreview.body}
            meta="Live merge preview — generate a batch to print or dispatch."
          />
        )}
      </Modal>

      <Modal
        open={!!printBatch?.length}
        onClose={() => setPrintBatch(null)}
        title={printBatch?.length === 1 ? `Letter ${printBatch[0].referenceNo}` : `Letter batch preview`}
        subtitle={
          printBatch?.length
            ? `${printBatch.length} letter(s) · ${printBatch[0].batchId} · review before print`
            : undefined
        }
        size="xl"
        closeOnBackdrop
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setPrintBatch(null)}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                if (!printBatch?.length) return;
                setDispatchIds(printBatch.map((l) => l.id));
                setDispatchNote('');
              }}
            >
              <Send size={14} /> Mark dispatched
            </button>
            <button type="button" className="btn btn-primary" onClick={() => printBatch && handlePrint(printBatch)}>
              <Printer size={14} /> Print / Save PDF
            </button>
          </div>
        }
      >
        {printBatch && (
          <div className="space-y-6">
            {printBatch.map((letter) => (
              <LetterPreviewBody
                key={letter.id}
                bankName={bank.legal}
                division={bank.division}
                bankAddress={bank.address}
                referenceNo={letter.referenceNo}
                dateLabel={formatDate(letter.createdAt)}
                accountNo={letter.accountNo}
                recipientName={letter.recipientName}
                recipientType={letter.recipientType}
                recipientAddress={letter.recipientAddress}
                subject={letter.subject}
                body={letter.body}
                meta={`${letter.letterType} · ${letter.language} · ${letter.status}`}
              />
            ))}
          </div>
        )}
      </Modal>

      {/* Screen-hidden sheets used only by the browser print dialog */}
      {printBatch && printBatch.length > 0 && (
        <div className="letter-print-root print-only" aria-hidden>
          {printBatch.map((letter) => (
            <article key={`print-${letter.id}`} className="letter-sheet bg-white p-8">
              <LetterPreviewBody
                bankName={bank.legal}
                division={bank.division}
                bankAddress={bank.address}
                referenceNo={letter.referenceNo}
                dateLabel={formatDate(letter.createdAt)}
                accountNo={letter.accountNo}
                recipientName={letter.recipientName}
                recipientType={letter.recipientType}
                recipientAddress={letter.recipientAddress}
                subject={letter.subject}
                body={letter.body}
                meta={`${letter.letterType} · ${letter.language}`}
              />
            </article>
          ))}
        </div>
      )}

      <FormModal
        open={!!tplModal}
        title={tplModal === 'add' ? 'New letter template' : 'Edit letter template'}
        subtitle={`Placeholders: ${LETTER_TEMPLATE_VARS.join(' ')}`}
        size="lg"
        submitLabel="Save template"
        fields={[
          { name: 'name', label: 'Name', type: 'text', required: true, span: 2 },
          { name: 'letterType', label: 'Letter type', type: 'select', required: true, options: toOptions(LETTER_TYPES) },
          { name: 'language', label: 'Language', type: 'select', required: true, options: toOptions(LANGS) },
          { name: 'recipientMode', label: 'Recipients', type: 'select', required: true, options: toOptions(RECIPIENT_MODES), span: 2 },
          { name: 'subject', label: 'Subject / heading', type: 'text', required: true, span: 2 },
          { name: 'body', label: 'Body', type: 'textarea', required: true, span: 2 },
          { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']) },
        ]}
        defaultValues={
          tplModal && tplModal !== 'add'
            ? {
                name: tplModal.name,
                letterType: tplModal.letterType,
                language: tplModal.language,
                recipientMode: tplModal.recipientMode,
                subject: tplModal.subject,
                body: tplModal.body,
                status: tplModal.status,
              }
            : { language: 'English', letterType: '1st Reminder', recipientMode: 'Borrower', status: 'Active' }
        }
        onClose={() => setTplModal(null)}
        onSubmit={(v) => {
          const payload = {
            name: String(v.name),
            letterType: v.letterType as LetterTemplate['letterType'],
            language: v.language as LetterTemplate['language'],
            recipientMode: v.recipientMode as LetterTemplate['recipientMode'],
            subject: String(v.subject),
            body: String(v.body),
            status: v.status as LetterTemplate['status'],
          };
          if (tplModal === 'add') {
            createRecord('letter_templates', payload);
            toast.success('Template created');
          } else if (tplModal) {
            updateRecord('letter_templates', tplModal.id, payload);
            toast.success('Template updated');
          }
          setTplModal(null);
        }}
      />

      <Modal
        open={!!dispatchIds?.length}
        onClose={() => setDispatchIds(null)}
        title="Mark letters dispatched"
        size="sm"
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-slate-600">{dispatchIds?.length} letter(s) will be marked Dispatched (courier / registered post simulation).</p>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-slate-600">Dispatch note</span>
            <textarea className="input" rows={2} value={dispatchNote} onChange={(e) => setDispatchNote(e.target.value)} placeholder="e.g. Registered post receipt #…" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setDispatchIds(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const n = markLettersDispatched(dispatchIds ?? [], dispatchNote);
                toast.success('Dispatched', `${n} letter(s) updated`);
                setDispatchIds(null);
                setPrintBatch(null);
              }}
            >
              Confirm dispatch
            </button>
          </div>
        </div>
      </Modal>
    </ModulePage>
  );
}

function LetterPreviewBody({
  bankName,
  division,
  bankAddress,
  referenceNo,
  dateLabel,
  accountNo,
  recipientName,
  recipientType,
  recipientAddress,
  subject,
  body,
  meta,
}: {
  bankName: string;
  division: string;
  bankAddress: string[];
  referenceNo: string;
  dateLabel: string;
  accountNo?: string;
  recipientName: string;
  recipientType: string;
  recipientAddress: string;
  subject: string;
  body: string;
  meta?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="mb-5 border-b-2 border-navy-800 pb-3">
        <div className="text-base font-extrabold uppercase tracking-wide text-navy-900">{bankName}</div>
        <div className="text-xs font-semibold text-slate-600">{division}</div>
        <div className="mt-1 text-[11px] text-slate-500">{bankAddress.join(' · ')}</div>
      </header>
      <div className="mb-4 flex flex-wrap justify-between gap-3 text-xs text-slate-700">
        <div>
          <div>
            <span className="text-slate-500">Ref:</span> {referenceNo}
          </div>
          <div>
            <span className="text-slate-500">Date:</span> {dateLabel}
          </div>
          {accountNo && (
            <div>
              <span className="text-slate-500">Account:</span> {accountNo}
            </div>
          )}
        </div>
        <div className="max-w-xs text-right">
          <div className="font-semibold text-slate-800">{recipientName}</div>
          <div className="text-[11px] text-slate-500">{recipientType}</div>
          <div className="whitespace-pre-wrap text-[11px] text-slate-600">{recipientAddress || '—'}</div>
        </div>
      </div>
      <h2 className="mb-3 text-sm font-bold text-slate-900 underline decoration-slate-300 underline-offset-4">{subject}</h2>
      <div className="whitespace-pre-wrap leading-relaxed text-slate-800">{body}</div>
      <footer className="mt-8 text-xs text-slate-600">
        <div className="mb-6">Yours faithfully,</div>
        <div className="font-semibold text-slate-800">Authorised Officer</div>
        <div>{division}</div>
        {meta && <div className="mt-3 text-[10px] text-slate-400">{meta}</div>}
      </footer>
    </div>
  );
}
