import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Clock,
  FileCheck2,
  FilePlus2,
  ListChecks,
  Play,
  RotateCcw,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import type { ComplianceItem, ComplianceRegisterGroup } from '../../types';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard } from '../../components/charts/Charts';
import { CrudView } from '../../components/tables/CrudView';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { FormModal } from '../../components/modals/FormModal';
import { useConfirm } from '../../hooks/useConfirm';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { useToast } from '../../hooks/useToast';
import { useAuth } from '../../hooks/useAuth';
import { updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { daysBetween, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { BANKS, getBank } from '../../theme/bankTheme';

export const COMP_STATUSES: ComplianceItem['status'][] = ['Pending', 'In Progress', 'Compliant', 'Overdue'];
export const COMP_FREQ = ['Monthly', 'Quarterly', 'Half-yearly', 'Annual', 'One-time'];
export const COMP_AUTHORITIES = ['Bangladesh Bank', 'Internal Audit', 'CBS Governance', 'IT Infrastructure', 'Board', 'Other'];
export const COMP_GROUPS: ComplianceRegisterGroup[] = [
  'Bangladesh Bank NPL Circulars',
  'Internal SAM Protocols',
  'CBS Controls (Apr 2024 v2.0)',
  'DC/DR Infrastructure',
];

const exampleTag = () => `example requiring ${BANKS[getBank()].legal} validation — not certified.`;

export const complianceFields: FieldDef[] = [
  { name: 'reference', label: 'Reference Code', type: 'text', required: true },
  { name: 'registerGroup', label: 'Register Group', type: 'select', required: true, options: toOptions(COMP_GROUPS) },
  { name: 'title', label: 'Requirement / Control Description', type: 'text', required: true, span: 2 },
  { name: 'circularOrPolicyRef', label: 'Circular / Policy / Standard Ref ', type: 'text', placeholder: 'e.g. CBS Features & Controls Apr 2024 v2.0', span: 2 },
  { name: 'authority', label: 'Authority / Source', type: 'select', required: true, options: toOptions(COMP_AUTHORITIES) },
  { name: 'category', label: 'Category', type: 'text', required: true },
  { name: 'owner', label: 'Responsible Person', type: 'text', required: true },
  { name: 'frequency', label: 'Review Frequency', type: 'select', required: true, options: toOptions(COMP_FREQ) },
  { name: 'dueDate', label: 'Due Date', type: 'date', required: true },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(COMP_STATUSES), format: 'status' },
  { name: 'evidenceRef', label: 'Evidence Ref #', type: 'text', placeholder: 'e.g. EVD-202619' },
  { name: 'evidenceFileName', label: 'Evidence File Name (Metadata)', type: 'text', placeholder: 'e.g. signoff_letter.pdf' },
  { name: 'evidence', label: 'Evidence Summary / Notes', type: 'textarea' },
  { name: 'remarks', label: 'Remarks', type: 'textarea' },
];

export function dueLabel(c: ComplianceItem) {
  if (c.status === 'Compliant') return <span className="text-emerald-700">Completed</span>;
  const d = daysBetween(todayISO(), c.dueDate);
  if (d < 0) return <span className="font-semibold text-red-600">{-d}d overdue</span>;
  if (d === 0) return <span className="font-semibold text-amber-600">Due today</span>;
  return <span className={d <= 7 ? 'font-medium text-amber-600' : 'text-slate-500'}>in {d} days</span>;
}

export function ComplianceDashboardPanel({ items }: { items: ComplianceItem[] }) {
  const completed = items.filter((i) => i.status === 'Compliant').length;
  const pending = items.filter((i) => i.status === 'Pending' || i.status === 'In Progress').length;
  const overdue = items.filter((i) => i.status === 'Overdue').length;
  const score = items.length ? Math.round((completed / items.length) * 100) : 0;

  const byGroup = COMP_GROUPS.map((g) => {
    const sub = items.filter((i) => (i.registerGroup ?? 'Internal SAM Protocols') === g);
    const done = sub.filter((i) => i.status === 'Compliant').length;
    return {
      group: g.replace('Bangladesh Bank ', 'BB ').replace(' (Apr 2024 v2.0)', ' v2.0'),
      Completed: done,
      PendingOpen: sub.length - done,
    };
  });

  const completionSplit = [
    { name: 'Completed (Compliant)', value: completed },
    { name: 'In Progress', value: items.filter((i) => i.status === 'In Progress').length },
    { name: 'Pending', value: items.filter((i) => i.status === 'Pending').length },
    { name: 'Overdue', value: overdue },
  ].filter((x) => x.value > 0);

  const urgent = useMemo(
    () => items.filter((i) => i.status !== 'Compliant').sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)).slice(0, 7),
    [items],
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Completion Rate" value={`${score}%`} hint={`${completed} of ${items.length} items completed`} icon={ShieldCheck} accent={score >= 70 ? 'emerald' : score >= 40 ? 'amber' : 'red'} />
        <StatCard label="Pending / In Progress" value={pending} hint="Open checklist items" icon={Clock} accent="sky" />
        <StatCard label="Overdue Items" value={overdue} icon={AlertOctagon} accent={overdue ? 'red' : 'emerald'} />
        <StatCard label="Evidence Attached" value={items.filter((i) => !!i.evidenceFileName || !!i.evidenceRef).length} hint="Metadata records logged" icon={FileCheck2} accent="navy" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard
            title="Completed vs Pending by Reference Register"
            subtitle="compliance checklist progress across regulatory, SAM policy, CBS & DC/DR registers"
            data={byGroup}
            xKey="group"
            stacked
            height={225}
            series={[
              { key: 'Completed', label: 'Completed', color: '#10b981' },
              { key: 'PendingOpen', label: 'Pending / Overdue', color: '#f59e0b' },
            ]}
          />
        </div>
        <DonutChartCard title="Pending vs Completed Split" data={completionSplit} height={225} />
      </div>

      <div className="card p-4">
        <h3 className="section-title mb-2 flex items-center gap-1.5">
          <ListChecks size={15} /> Upcoming & Overdue Obligations (Sample Examples)
        </h3>
        <ul className="divide-y divide-slate-100 text-xs">
          {urgent.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate font-medium text-navy-900">
                  {c.title} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">Example – Requires Bank Validation</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  <span className="font-mono">{c.reference}</span> · {c.registerGroup ?? c.category} · Owner: <strong>{c.owner}</strong> · Due {formatDate(c.dueDate)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                {dueLabel(c)}
                <StatusBadge status={c.status} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function ComplianceChecklistSection({
  items,
  defaultGroup,
  defaultAuthority,
  exportName,
  subHeader,
}: {
  items: ComplianceItem[];
  defaultGroup: ComplianceRegisterGroup;
  defaultAuthority?: string;
  exportName: string;
  subHeader?: React.ReactNode;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const { user } = useAuth();
  const [evidencing, setEvidencing] = useState<ComplianceItem | null>(null);
  const stepBack = useStepBack();

  const columns: Column<ComplianceItem>[] = [
    { key: 'reference', header: 'Ref.', render: (c) => <span className="font-mono text-xs font-semibold text-navy-800">{c.reference}</span> },
    {
      key: 'title',
      header: 'Requirement & Reference',
      accessor: (c) => `${c.title} ${c.circularOrPolicyRef ?? ''} ${c.registerGroup ?? ''}`,
      render: (c) => (
        <div>
          <div className="max-w-md font-medium text-slate-800">{c.title}</div>
          <div className="text-[11px] text-slate-500">
            {c.circularOrPolicyRef ?? c.authority} · <span className="text-amber-700">Example (Requires Bank Validation)</span>
          </div>
        </div>
      ),
    },
    {
      key: 'registerGroup',
      header: 'Register',
      accessor: (c) => c.registerGroup ?? c.category,
      render: (c) => <StatusBadge status={c.registerGroup ?? c.category} />,
    },
    { key: 'owner', header: 'Responsible Person' },
    {
      key: 'dueDate',
      header: 'Due Date',
      accessor: (c) => c.dueDate,
      render: (c) => (
        <div>
          <div>{formatDate(c.dueDate)}</div>
          <div className="text-[11px]">{dueLabel(c)}</div>
        </div>
      ),
    },
    {
      key: 'evidenceFileName',
      header: 'Evidence',
      accessor: (c) => c.evidenceFileName ?? c.evidenceRef ?? '',
      render: (c) =>
        c.evidenceFileName || c.evidenceRef ? (
          <div className="text-[11px]">
            <div className="font-mono text-navy-700">{c.evidenceRef ?? 'LOGGED'}</div>
            <div className="max-w-[140px] truncate text-slate-500">{c.evidenceFileName ?? c.evidence}</div>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">None</span>
        ),
    },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
  ];

  const filters: FilterDef<ComplianceItem>[] = [
    { key: 'status', label: 'Status', options: toOptions(COMP_STATUSES), accessor: (c) => c.status },
    { key: 'registerGroup', label: 'Register', options: toOptions(COMP_GROUPS), accessor: (c) => c.registerGroup ?? 'Internal SAM Protocols' },
    { key: 'owner', label: 'Owner', options: toOptions([...new Set(getAll('compliance_items').map((c) => c.owner))].sort()), accessor: (c) => c.owner },
  ];

  return (
    <div className="space-y-3">
      {subHeader}
      <CrudView
        collection="compliance_items"
        entityLabel="Compliance Item"
        columns={columns}
        fields={complianceFields}
        data={items}
        filters={filters}
        dateFilter={{ label: 'Due Date', accessor: (c) => c.dueDate }}
        exportName={exportName}
        nameOf={(c) => `${c.reference} – ${c.title}`}
        createLabel="Add Compliance Item"
        modalSize="lg"
        defaultSort={{ key: 'dueDate', dir: 'asc' }}
        defaults={() => ({
          status: 'Pending',
          frequency: 'Quarterly',
          registerGroup: defaultGroup,
          authority: defaultAuthority ?? COMP_AUTHORITIES[0],
          dueDate: todayISO(),
          owner: user?.name ?? 'Nusrat Jahan',
        })}
        prepare={(v, existing) => {
          const reference = String(v.reference);
          if (getAll('compliance_items').some((c) => c.id !== existing?.id && c.reference === reference)) {
            throw new Error(`Reference ${reference} already exists.`);
          }
          let status = v.status as ComplianceItem['status'];
          const dueDate = String(v.dueDate);
          if (status !== 'Compliant' && dueDate < todayISO()) status = 'Overdue';
          else if (status === 'Overdue' && dueDate >= todayISO()) status = 'Pending';

          const evidenceFileName = String(v.evidenceFileName ?? '').trim() || undefined;
          const evidenceRef = String(v.evidenceRef ?? '').trim() || (evidenceFileName ? `EVD-${Date.now().toString().slice(-6)}` : undefined);

          return {
            ...(v as Partial<ComplianceItem>),
            status,
            evidence: String(v.evidence ?? ''),
            remarks: String(v.remarks ?? ''),
            evidenceFileName,
            evidenceRef,
            evidenceUploadedBy: evidenceFileName ? user?.name ?? 'User' : existing?.evidenceUploadedBy,
            evidenceUploadedAt: evidenceFileName ? todayISO() : existing?.evidenceUploadedAt,
            lastReviewed: status === 'Compliant' ? existing?.lastReviewed ?? todayISO() : existing?.lastReviewed,
            validationNote: exampleTag(),
          };
        }}
        rowActions={[
          {
            label: 'Start Work (In Progress)',
            icon: <Play size={15} />,
            hidden: (c) => c.status !== 'Pending' && c.status !== 'Overdue',
            onClick: (c) => {
              updateRecord('compliance_items', c.id, { status: c.dueDate < todayISO() ? 'Overdue' : 'In Progress' }, { action: 'START', description: `Compliance ${c.reference} started` });
              toast.info('Marked In Progress', c.reference);
            },
          },
          {
            label: 'Attach Evidence / Complete…',
            icon: <FilePlus2 size={15} className="text-emerald-600" />,
            onClick: setEvidencing,
          },
          {
            label: 'Step back one stage',
            icon: <Undo2 size={15} />,
            hidden: (c) => !describeStepBack('compliance', c.id),
            onClick: (c) => void stepBack('compliance', c.id, c.reference),
          },
          {
            label: 'Re-open Item',
            icon: <RotateCcw size={15} />,
            hidden: (c) => c.status !== 'Compliant',
            onClick: async (c) => {
              if ((await confirm({ title: 'Re-open compliance item?', message: `${c.reference} will return to Pending/Overdue based on due date.` })) === null) return;
              updateRecord('compliance_items', c.id, { status: c.dueDate < todayISO() ? 'Overdue' : 'Pending' }, { action: 'REOPEN', description: `Compliance ${c.reference} re-opened` });
              toast.info('Item re-opened', c.reference);
            },
          },
        ]}
        renderDetail={(c) => (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-amber-900">
              <strong>Example Notice:</strong> {c.validationNote ?? exampleTag()}
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-3">
              <div><span className="text-slate-400">Reference Standard:</span> <div className="font-medium text-slate-800">{c.circularOrPolicyRef ?? c.authority}</div></div>
              <div><span className="text-slate-400">Deadline:</span> <div>{formatDate(c.dueDate)} · {dueLabel(c)}</div></div>
              <div><span className="text-slate-400">Evidence Ref:</span> <div className="font-mono text-navy-700">{c.evidenceRef ?? '—'}</div></div>
              <div><span className="text-slate-400">Evidence File:</span> <div>{c.evidenceFileName ?? '—'} {c.evidenceFileSizeKb ? `(${c.evidenceFileSizeKb} KB)` : ''}</div></div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="text-[11px] font-semibold uppercase text-slate-400">Remarks & Notes</div>
              <p className="mt-1 text-slate-700">{c.remarks || c.evidence || 'No remarks recorded.'}</p>
            </div>
          </div>
        )}
      />

      <FormModal
        open={!!evidencing}
        title="Attach Evidence Metadata & Update Status"
        subtitle={evidencing ? `${evidencing.reference} · ${evidencing.title}` : undefined}
        size="md"
        submitLabel="Save Evidence Metadata"
        fields={[
          { name: 'evidenceRef', label: 'Evidence Reference ID', type: 'text', required: true, placeholder: 'e.g. EVD-202699' },
          { name: 'evidenceFileName', label: 'Document / Artifact File Name', type: 'text', required: true, placeholder: 'e.g. BB_CL_Report_Signed.pdf' },
          { name: 'evidenceFileSizeKb', label: 'Simulated File Size (KB)', type: 'number', required: true },
          { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(COMP_STATUSES) },
          { name: 'evidence', label: 'Evidence Description', type: 'textarea', required: true },
          { name: 'remarks', label: 'Reviewer Remarks', type: 'textarea' },
        ]}
        defaultValues={
          evidencing
            ? {
                evidenceRef: evidencing.evidenceRef ?? `EVD-${Date.now().toString().slice(-5)}`,
                evidenceFileName: evidencing.evidenceFileName ?? `${evidencing.reference.replace(/[^A-Za-z0-9]/g, '_')}_evidence.pdf`,
                evidenceFileSizeKb: evidencing.evidenceFileSizeKb ?? 320,
                status: 'Compliant',
                evidence: evidencing.evidence || 'Evidence metadata logged for bank compliance review.',
                remarks: evidencing.remarks,
              }
            : {}
        }
        onClose={() => setEvidencing(null)}
        onSubmit={(v) => {
          if (!evidencing) return;
          const nextStatus = v.status as ComplianceItem['status'];
          updateRecord(
            'compliance_items',
            evidencing.id,
            {
              evidenceRef: String(v.evidenceRef),
              evidenceFileName: String(v.evidenceFileName),
              evidenceFileSizeKb: Math.max(1, Number(v.evidenceFileSizeKb) || 120),
              evidenceUploadedBy: user?.name ?? 'User',
              evidenceUploadedAt: todayISO(),
              evidence: String(v.evidence),
              remarks: String(v.remarks ?? ''),
              status: nextStatus,
              lastReviewed: nextStatus === 'Compliant' ? todayISO() : evidencing.lastReviewed,
            },
            { action: 'EVIDENCE_ATTACHED', description: `Attached evidence metadata ${String(v.evidenceRef)} to ${evidencing.reference} (${nextStatus})` },
          );
          toast.success('Evidence metadata saved', `${evidencing.reference} · ${String(v.evidenceFileName)}`);
          setEvidencing(null);
        }}
      />
    </div>
  );
}

export function ComplianceEvidencePanel({ items }: { items: ComplianceItem[] }) {
  const toast = useToast();
  const { user } = useAuth();
  const [editing, setEditing] = useState<ComplianceItem | null>(null);

  const cols: Column<ComplianceItem>[] = [
    { key: 'reference', header: 'Checklist Ref', render: (c) => <span className="font-mono text-xs font-semibold text-navy-800">{c.reference}</span> },
    { key: 'title', header: 'Requirement', render: (c) => <span className="line-clamp-1 max-w-xs text-xs text-slate-800">{c.title}</span> },
    { key: 'evidenceRef', header: 'Evidence Ref #', accessor: (c) => c.evidenceRef ?? '', render: (c) => <span className="font-mono text-xs text-sky-700">{c.evidenceRef || '—'}</span> },
    {
      key: 'evidenceFileName',
      header: 'File Metadata',
      accessor: (c) => c.evidenceFileName ?? '',
      render: (c) =>
        c.evidenceFileName ? (
          <div className="text-xs">
            <div className="font-medium text-slate-800">{c.evidenceFileName}</div>
            <div className="text-[11px] text-slate-400">{c.evidenceFileSizeKb ?? 250} KB · by {c.evidenceUploadedBy ?? c.owner}</div>
          </div>
        ) : (
          <span className="text-xs text-slate-400">No file attached</span>
        ),
    },
    { key: 'evidenceUploadedAt', header: 'Logged Date', accessor: (c) => c.evidenceUploadedAt ?? c.lastReviewed ?? '', render: (c) => formatDate(c.evidenceUploadedAt ?? c.lastReviewed) },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
  ];

  return (
    <div className="space-y-4">
      <DataTable
        data={items}
        columns={cols}
        filters={[
          { key: 'hasEvidence', label: 'Evidence State', options: [{ value: 'Yes', label: 'Attached' }, { value: 'No', label: 'Missing' }], accessor: (c) => (c.evidenceFileName || c.evidenceRef ? 'Yes' : 'No') },
          { key: 'status', label: 'Item Status', options: toOptions(COMP_STATUSES), accessor: (c) => c.status },
        ]}
        exportName="compliance_evidence_register"
        exportModule="Compliance Requirement"
        onRowClick={setEditing}
        actions={(c) => (
          <button
            className="btn btn-ghost px-2 py-1 text-[11px] text-navy-700"
            onClick={(e) => {
              e.stopPropagation();
              setEditing(c);
            }}
          >
            <FilePlus2 size={13} /> {c.evidenceFileName ? 'Update Evidence' : 'Attach Evidence'}
          </button>
        )}
      />

      <FormModal
        open={!!editing}
        title="Attach / Update Compliance Evidence Metadata"
        subtitle={editing ? `${editing.reference} · ${editing.title}` : undefined}
        size="md"
        submitLabel="Save Metadata"
        fields={[
          { name: 'evidenceRef', label: 'Evidence Reference #', type: 'text', required: true },
          { name: 'evidenceFileName', label: 'File Name (Metadata Only)', type: 'text', required: true },
          { name: 'evidenceFileSizeKb', label: 'File Size (KB)', type: 'number', required: true },
          { name: 'evidence', label: 'Evidence Description', type: 'textarea', required: true },
          { name: 'remarks', label: 'Remarks', type: 'textarea' },
        ]}
        defaultValues={
          editing
            ? {
                evidenceRef: editing.evidenceRef ?? `EVD-${Date.now().toString().slice(-5)}`,
                evidenceFileName: editing.evidenceFileName ?? `${editing.reference.replace(/[^A-Za-z0-9]/g, '_')}.pdf`,
                evidenceFileSizeKb: editing.evidenceFileSizeKb ?? 280,
                evidence: editing.evidence || 'Submitted evidence metadata.',
                remarks: editing.remarks,
              }
            : {}
        }
        onClose={() => setEditing(null)}
        onSubmit={(v) => {
          if (!editing) return;
          updateRecord(
            'compliance_items',
            editing.id,
            {
              evidenceRef: String(v.evidenceRef),
              evidenceFileName: String(v.evidenceFileName),
              evidenceFileSizeKb: Math.max(1, Number(v.evidenceFileSizeKb) || 120),
              evidenceUploadedBy: user?.name ?? 'User',
              evidenceUploadedAt: todayISO(),
              evidence: String(v.evidence),
              remarks: String(v.remarks ?? ''),
            },
            { action: 'EVIDENCE_ATTACHED', description: `Updated evidence metadata on ${editing.reference}` },
          );
          toast.success('Evidence metadata saved', editing.reference);
          setEditing(null);
        }}
      />
    </div>
  );
}
