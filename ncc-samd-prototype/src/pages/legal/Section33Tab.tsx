import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, CheckSquare, ClipboardList, MoreHorizontal, Pencil, Plus, Square, Stamp, Undo2 } from 'lucide-react';
import type { Section33Kind, Section33Record } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KpiGrid, Meter, useAct } from '../../components/rm/ui';
import { useLegalData } from '../../hooks/useModuleData';
import { section33Progress, stagesOf, type Section33Progress } from '../../services/legalEngine';
import { addSection33Doc, createSection33, setSection33Doc, updateSection33 } from '../../services/legalOps';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useRefs } from '../../hooks/useData';

type Row = Section33Progress & { id: string };

const TITLE: Record<Section33Kind, { name: string; refLabel: string; blurb: string }> = {
  '33(5)': { name: 'Certificate 33(5)', refLabel: 'Certificate reference no.', blurb: 'Tracks the court certificate (prototype interpretation of the Artha Rin Adalat Ain Section 33(5) process): application, court review, certificate issue and the supporting documents still pending.' },
  '33(7)': { name: 'Ownership 33(7)', refLabel: 'Order / ownership reference no.', blurb: 'Tracks the bank taking ownership of unsold mortgaged property (prototype interpretation of Section 33(7)): application, court order, mutation and the supporting documents still pending.' },
};

/** Certificate 33(5) / Ownership 33(7) dashboard (the two differ only by kind). */
export function Section33Manager({ kind, caseId }: { kind: Section33Kind; caseId?: string }) {
  const d = useLegalData();
  const refs = useRefs();
  const nav = useNavigate();
  const act = useAct();
  const stepBack = useStepBack();
  const today = todayISO();
  const [updating, setUpdating] = useState<Section33Record | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newDoc, setNewDoc] = useState(false);
  const meta = TITLE[kind];
  const stages = stagesOf(kind);
  const rows: Row[] = useMemo(() => d.section33.filter((r) => r.kind === kind && (!caseId || r.caseId === caseId)).map((r) => ({ ...section33Progress(r, today), id: r.id })), [d.section33, kind, caseId, today]);
  const caseOf = (id: string) => d.cases.find((c) => c.id === id);
  const loanOf = (id: string) => d.loans.find((l) => l.id === id);
  const borrower = (loanId: string) => d.customers.find((c) => c.id === loanOf(loanId)?.customerId)?.name ?? '—';
  const viewed = viewing ? rows.find((r) => r.id === viewing) : undefined;
  const pendingDocs = rows.filter((r) => !r.complete).reduce((s, r) => s + r.pending.length, 0);
  const totalValue = rows.reduce((s, r) => s + r.r.propertyValue, 0);

  const columns: Column<Row>[] = [
    { key: 'case', header: 'Case', accessor: (r) => caseOf(r.r.caseId)?.caseNo ?? '', render: (r) => <button className="font-semibold text-navy-700 hover:underline" onClick={() => setViewing(r.id)}>{caseOf(r.r.caseId)?.caseNo}</button> },
    { key: 'borrower', header: 'Borrower / loan', accessor: (r) => `${borrower(r.r.loanId)} ${loanOf(r.r.loanId)?.accountNo}`, render: (r) => <div className="text-xs"><div className="font-medium">{borrower(r.r.loanId)}</div><div className="text-slate-500">{loanOf(r.r.loanId)?.accountNo}</div></div> },
    { key: 'property', header: 'Property', accessor: (r) => r.r.propertyDescription, render: (r) => <div className="max-w-[240px] text-xs"><div className="line-clamp-2">{r.r.propertyDescription}</div><div className="text-slate-500">Forced-sale value {formatBDT(r.r.propertyValue)}</div></div> },
    { key: 'stage', header: 'Stage', accessor: (r) => r.r.stage, render: (r) => <div className="w-36"><StatusBadge status={r.r.stage} /><div className="mt-1"><Meter pct={r.pct} tone={r.complete ? 'green' : 'navy'} /></div><div className="mt-0.5 text-[10px] text-slate-500">{r.pct}% complete</div></div> },
    { key: 'app', header: 'Application', accessor: (r) => r.r.applicationDate ?? '', render: (r) => (r.r.applicationDate ? formatDate(r.r.applicationDate) : '—') },
    { key: 'order', header: 'Court order', accessor: (r) => r.r.orderDate ?? '', render: (r) => (r.r.orderDate ? formatDate(r.r.orderDate) : '—') },
    { key: 'ref', header: kind === '33(5)' ? 'Certificate ref.' : 'Order ref.', accessor: (r) => r.r.referenceNo ?? '' },
    { key: 'issued', header: kind === '33(5)' ? 'Issued' : 'Ownership vested', accessor: (r) => r.r.issuedDate ?? '', render: (r) => (r.r.issuedDate ? formatDate(r.r.issuedDate) : '—') },
    { key: 'docs', header: 'Documents', align: 'right', accessor: (r) => r.docsReceived, render: (r) => `${r.docsReceived} / ${r.docsTotal}` },
    { key: 'pending', header: 'Pending documents', accessor: (r) => r.pending.join('; '), render: (r) => (r.complete ? <span className="text-xs text-slate-400">Complete</span> : <div className="flex max-w-[260px] flex-wrap gap-1">{r.pending.slice(0, 2).map((p) => <span key={p} className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">{p}</span>)}{r.pending.length > 2 && <span className="text-[10px] text-slate-500">+{r.pending.length - 2} more</span>}</div>) },
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'stage', label: 'Stage', options: toOptions(stages), accessor: (r) => r.r.stage },
    { key: 'state', label: 'State', options: toOptions(['In progress', 'Complete']), accessor: (r) => (r.complete ? 'Complete' : 'In progress') },
    assignedRmFilter(refs.rms.values(), (r) => loanOf(r.r.loanId)?.rmId),
  ];

  const updateFields: FieldDef[] = [
    { name: 'stage', label: 'Stage', type: 'select', required: true, options: toOptions(stages), span: 2, hint: 'Stages move forward here. Use Step back one stage to return to the previous stage. The final stage needs a reference no., issue date and every document received.' },
    { name: 'applicationDate', label: 'Application date', type: 'date' },
    { name: 'orderDate', label: 'Court order date', type: 'date' },
    { name: 'referenceNo', label: meta.refLabel, type: 'text', hidden: (v) => v.stage !== stages[stages.length - 1] },
    { name: 'issuedDate', label: kind === '33(5)' ? 'Certificate issue date' : 'Ownership vesting date', type: 'date', hidden: (v) => v.stage !== stages[stages.length - 1] },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];

  const startable = d.cases.filter((c) => !d.section33.some((s) => s.kind === kind && s.caseId === c.id));
  const startFields: FieldDef[] = [
    { name: 'caseId', label: 'Case', type: 'select', required: true, span: 2, options: startable.map((c) => ({ value: c.id, label: `${c.caseNo} – ${borrower(c.loanId)}` })), disabled: !!caseId },
    { name: 'collateralId', label: 'Property', type: 'select', required: true, span: 2, options: (v) => { const c = d.cases.find((x) => x.id === (caseId ?? v.caseId)); return d.collaterals.filter((col) => col.loanId === c?.loanId && col.status !== 'Released').map((col) => ({ value: col.id, label: `${col.type} – ${col.location}` })); } },
  ];

  const actions = (r: Row) => (
    <PopoverMenu
      width={220}
      items={[
        { label: 'Open checklist & details', icon: <ClipboardList size={15} />, onClick: () => setViewing(r.id) },
        { label: 'Update stage / dates', icon: <Pencil size={15} />, onClick: () => setUpdating(r.r), hidden: r.complete },
        { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('section33', r.r.id), onClick: () => void stepBack('section33', r.r.id, `${r.r.kind} ${caseOf(r.r.caseId)?.caseNo ?? r.r.id}`) },
        { label: 'Open case', icon: <Stamp size={15} />, onClick: () => nav(`/legal/cases/${r.r.caseId}`), divider: true },
      ]}
      trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Actions" onClick={toggle}><MoreHorizontal size={16} /></button>}
    />
  );

  return (
    <div className="space-y-4">
      <KpiGrid cols={4}>
        <StatCard label={`${meta.name} files`} value={rows.length} hint={`${rows.filter((r) => r.complete).length} complete`} icon={Stamp} accent="navy" />
        <StatCard label="In progress" value={rows.filter((r) => !r.complete).length} icon={ClipboardList} accent="amber" />
        <StatCard label="Pending documents" value={pendingDocs} hint="Across files in progress" icon={Square} accent={pendingDocs ? 'red' : 'emerald'} />
        <StatCard label="Property value covered" value={formatBDT(totalValue)} hint="Forced-sale value" icon={Check} accent="emerald" />
      </KpiGrid>
      <Banner tone="info" title={`${meta.name} – prototype tracker`}>{meta.blurb} Stage names and document checklists are prototype interpretations and should be confirmed with the bank's Legal Division.</Banner>
      <DataTable<Row>
        data={rows}
        columns={columns}
        filters={filters}
        actions={actions}
        exportName={kind === '33(5)' ? 'certificate_33_5' : 'ownership_33_7'}
        exportModule="Legal Management"
        defaultSort={{ key: 'stage', dir: 'asc' }}
        searchPlaceholder="Search case, borrower, property…"
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setCreating(true)} disabled={!caseId && startable.length === 0}><Plus size={14} /> Start {meta.name}</button>}
      />

      <FormModal
        open={creating}
        title={`Start ${meta.name} tracking`}
        fields={startFields}
        defaultValues={{ caseId: caseId ?? '' }}
        submitLabel="Start tracking"
        onClose={() => setCreating(false)}
        onSubmit={(v) => { const r = act(() => createSection33(kind, String(caseId ?? v.caseId), String(v.collateralId)), `${meta.name} tracking started`); if (r) { setCreating(false); setViewing(r.id); } }}
      />
      {updating && (
        <FormModal
          open
          title={`Update ${meta.name}`}
          subtitle={`${caseOf(updating.caseId)?.caseNo} · current stage: ${updating.stage}`}
          fields={updateFields}
          defaultValues={{ stage: updating.stage, applicationDate: updating.applicationDate, orderDate: updating.orderDate, referenceNo: updating.referenceNo, issuedDate: updating.issuedDate }}
          submitLabel="Save"
          onClose={() => setUpdating(null)}
          onSubmit={(v) => { if (act(() => updateSection33(updating.id, { stage: String(v.stage), applicationDate: v.applicationDate ? String(v.applicationDate) : undefined, orderDate: v.orderDate ? String(v.orderDate) : undefined, referenceNo: v.referenceNo ? String(v.referenceNo) : undefined, issuedDate: v.issuedDate ? String(v.issuedDate) : undefined, remarks: v.remarks ? String(v.remarks) : undefined }), 'Updated')) setUpdating(null); }}
        />
      )}
      <FormModal
        open={newDoc}
        title="Add required document"
        fields={[{ name: 'name', label: 'Document name', type: 'text', required: true }]}
        defaultValues={{}}
        submitLabel="Add to checklist"
        onClose={() => setNewDoc(false)}
        onSubmit={(v) => { if (viewed && act(() => addSection33Doc(viewed.id, String(v.name)), 'Document added to checklist')) setNewDoc(false); }}
      />

      <DetailDrawer open={!!viewed} title={viewed ? `${meta.name} – ${caseOf(viewed.r.caseId)?.caseNo}` : ''} subtitle={viewed ? `${borrower(viewed.r.loanId)} · ${loanOf(viewed.r.loanId)?.accountNo}` : undefined} onClose={() => setViewing(null)} width="lg" headerExtra={viewed && <StatusBadge status={viewed.r.stage} />}
        footer={viewed && !viewed.complete ? <button className="btn btn-primary btn-sm" onClick={() => { setUpdating(viewed.r); }}><Pencil size={14} /> Update stage</button> : undefined}>
        {viewed && (
          <div className="space-y-4">
            <ol className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {stages.map((s, i) => (
                <li key={s} className={cn('flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold', i < viewed.stageIndex ? 'bg-emerald-50 text-emerald-700' : i === viewed.stageIndex ? 'bg-navy-700 text-white' : 'bg-slate-100 text-slate-500')}>
                  {i < viewed.stageIndex && <Check size={11} />}{s}
                </li>
              ))}
            </ol>
            <DetailGrid
              items={[
                { label: 'Property', value: viewed.r.propertyDescription, wide: true },
                { label: 'Forced-sale value', value: formatBDT(viewed.r.propertyValue) },
                { label: 'Application date', value: viewed.r.applicationDate ? formatDate(viewed.r.applicationDate) : undefined },
                { label: 'Court order date', value: viewed.r.orderDate ? formatDate(viewed.r.orderDate) : undefined },
                { label: meta.refLabel, value: viewed.r.referenceNo },
                { label: kind === '33(5)' ? 'Certificate issued' : 'Ownership vested', value: viewed.r.issuedDate ? formatDate(viewed.r.issuedDate) : undefined },
                { label: 'Elapsed (days)', value: viewed.ageDays },
                { label: 'Remarks', value: viewed.r.remarks, wide: true },
              ]}
            />
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Document checklist ({viewed.docsReceived}/{viewed.docsTotal})</h4>
                {!viewed.complete && <button className="btn btn-ghost btn-sm" onClick={() => setNewDoc(true)}><Plus size={13} /> Add</button>}
              </div>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {viewed.r.pendingDocs.map((doc) => (
                  <li key={doc.name} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
                    <button disabled={viewed.complete} className="text-navy-700 disabled:opacity-50" aria-label={`${doc.received ? 'Mark pending' : 'Mark received'}: ${doc.name}`} onClick={() => act(() => setSection33Doc(viewed.id, doc.name, !doc.received), doc.received ? 'Marked pending' : 'Marked received')}>
                      {doc.received ? <CheckSquare size={18} className="text-emerald-600" /> : <Square size={18} />}
                    </button>
                    <span className={doc.received ? 'text-slate-500 line-through' : 'font-medium text-slate-800'}>{doc.name}</span>
                    {doc.received && doc.receivedOn && <span className="ml-auto text-[11px] text-slate-400">received {formatDate(doc.receivedOn)}</span>}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">History</h4>
              <AuditHistoryTimeline collection="section33" recordId={viewed.id} />
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}

export const Section335Tab = () => <Section33Manager kind="33(5)" />;
export const Section337Tab = () => <Section33Manager kind="33(7)" />;
