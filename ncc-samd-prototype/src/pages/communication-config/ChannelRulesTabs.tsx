import { useMemo, useState } from 'react';
import { Eye, Pencil, Plus, Power, Send, Trash2 } from 'lucide-react';
import type { CommRule } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { useCan } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { removeRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import { isLiveLoan } from '../../services/derived';
import { COMM_TRIGGER_TYPES, toggleCommRuleStatus } from '../../services/commConfigOps';
import { formatDateTime } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { BotRuleModal, EmailRuleModal, SmsRuleModal, TestRuleModal } from './RuleSharedModal';
import { BANKS, getBank } from '../../theme/bankTheme';

const senderFallback = (short = false) => (short ? `${BANKS[getBank()].legal}` : `${BANKS[getBank()].legal} Recovery`);
const replyFallback = () => {
  const id = getBank();
  const host = id === 'nrb' ? 'nrbbank' : id === 'asia' ? 'bankasia' : 'nccbank';
  return `recovery@${host}.test`;
};

/* ============================================================================
 * 1. SMS Rule Configuration Tab
 * ========================================================================== */
export function SmsRulesTab() {
  const allRules = useCollection('comm_rules');
  const gateways = useCollection('gateways');
  const refs = useRefs();
  const can = useCan();
  const confirm = useConfirm();
  const toast = useToast();

  const rules = useMemo(() => allRules.filter((r) => r.channel === 'SMS'), [allRules]);
  const [editing, setEditing] = useState<{ open: boolean; rule?: CommRule }>({ open: false });
  const [testing, setTesting] = useState<CommRule | null>(null);
  const [detail, setDetail] = useState<CommRule | null>(null);

  const canCreate = can('communication-config', 'create');
  const canEdit = can('communication-config', 'edit');
  const canDelete = can('communication-config', 'delete');

  const remove = async (r: CommRule) => {
    const ok = await confirm({ title: 'Delete SMS rule?', message: `"${r.name}" will be permanently removed.`, confirmLabel: 'Delete', danger: true });
    if (ok === null) return;
    removeRecord('comm_rules', r.id);
    toast.success('SMS rule deleted', r.name);
  };

  const columns: Column<CommRule>[] = [
    { key: 'name', header: 'SMS Rule', accessor: (r) => `${r.name} ${r.triggerType ?? ''}`, render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">{r.triggerType ?? 'Overdue Alert'} · {r.frequency}</div></div> },
    { key: 'template', header: 'Template / Content', accessor: (r) => r.smsContent ?? refs.templates.get(r.templateId)?.name ?? '', render: (r) => <div className="max-w-xs"><div className="text-xs font-medium text-navy-800">{refs.templates.get(r.templateId)?.name ?? 'Custom SMS'}</div><div className="line-clamp-1 text-[11px] text-slate-500">{r.smsContent ?? refs.templates.get(r.templateId)?.body}</div></div> },
    { key: 'vars', header: 'Variables', render: (r) => <span className="font-mono text-[10px] text-slate-600">{(r.variablesUsed ?? []).slice(0, 3).join(', ') || '—'}{(r.variablesUsed?.length ?? 0) > 3 ? ` +${r.variablesUsed!.length - 3}` : ''}</span> },
    { key: 'filters', header: 'Recipient Filters', render: (r) => <div className="text-xs"><div>DPD {r.minDpd}–{r.maxDpd >= 9999 ? '∞' : r.maxDpd}</div><div className="text-[10px] text-slate-500">{r.borrowerSegment ?? 'All'} · {r.classificationFilter ?? 'All'}</div></div> },
    { key: 'gateway', header: 'Gateway', accessor: (r) => r.gatewayName ?? '', render: (r) => <span className="text-xs">{r.gatewayName ?? 'BanglaTel SMS'}</span> },
    { key: 'matched', header: 'Matching Loans', align: 'right', accessor: (r) => getAll('loans').filter((l) => isLiveLoan(l) && l.overdue > 0 && l.dpd >= r.minDpd && l.dpd <= r.maxDpd).length },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  const filters: FilterDef<CommRule>[] = [
    { key: 'trigger', label: 'Trigger', options: toOptions(COMM_TRIGGER_TYPES), accessor: (r) => r.triggerType ?? 'Overdue Alert' },
    { key: 'gateway', label: 'Gateway', options: gateways.filter((g) => g.channel === 'SMS').map((g) => ({ value: g.name, label: g.name })), accessor: (r) => r.gatewayName ?? '' },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (r) => r.status },
  ];

  return (
    <>
      <DataTable<CommRule>
        data={rules}
        columns={columns}
        filters={filters}
        exportName="sms_rules"
        exportModule="SMS, Email & BOT Call Configuration"
        searchPlaceholder="Search SMS rules, triggers, templates or gateways…"
        onRowClick={setDetail}
        toolbar={
          canCreate ? (
            <button className="btn btn-primary btn-sm" onClick={() => setEditing({ open: true })}>
              <Plus size={14} /> New SMS Rule
            </button>
          ) : undefined
        }
        actions={(r) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-secondary btn-sm" title="Preview & Test SMS" onClick={() => setTesting(r)}>
              <Send size={13} /> Test
            </button>
            {canEdit && (
              <button
                className="btn-icon"
                title={r.status === 'Active' ? 'Disable rule' : 'Enable rule'}
                onClick={() => {
                  const u = toggleCommRuleStatus(r.id);
                  toast.info(`SMS Rule ${u.status === 'Active' ? 'enabled' : 'disabled'}`, u.name);
                }}
              >
                <Power size={15} className={r.status === 'Active' ? 'text-emerald-600' : 'text-slate-400'} />
              </button>
            )}
            <button className="btn-icon" title="Inspect rule" onClick={() => setDetail(r)}><Eye size={15} /></button>
            {canEdit && <button className="btn-icon" title="Edit rule" onClick={() => setEditing({ open: true, rule: r })}><Pencil size={15} /></button>}
            {canDelete && <button className="btn-icon hover:!text-red-600" title="Delete rule" onClick={() => void remove(r)}><Trash2 size={15} /></button>}
          </div>
        )}
      />

      <SmsRuleModal open={editing.open} existing={editing.rule} onClose={() => setEditing({ open: false })} />
      <TestRuleModal rule={testing} onClose={() => setTesting(null)} />

      <DetailDrawer open={!!detail} title={detail?.name ?? ''} subtitle="SMS Rule Configuration · SIMULATED" onClose={() => setDetail(null)} headerExtra={detail && <StatusBadge status={detail.status} />}>
        {detail && (
          <DetailGrid
            items={[
              { label: 'Trigger Type', value: detail.triggerType ?? 'Overdue Alert' },
              { label: 'Gateway', value: detail.gatewayName ?? 'Default SMS Gateway' },
              { label: 'DPD Window', value: `${detail.minDpd} – ${detail.maxDpd >= 9999 ? '∞' : detail.maxDpd}` },
              { label: 'Segment / Class', value: `${detail.borrowerSegment ?? 'All'} · ${detail.classificationFilter ?? 'All'}` },
              { label: 'Dynamic Variables', value: (detail.variablesUsed ?? []).join(', ') || 'None', wide: true },
              { label: 'SMS Content', value: detail.smsContent ?? refs.templates.get(detail.templateId)?.body, wide: true },
              { label: 'Last Test Status', value: detail.lastDeliveryStatus ? `${detail.lastDeliveryStatus} (${formatDateTime(detail.lastTestedAt)})` : 'Not tested yet', wide: true },
            ]}
          />
        )}
      </DetailDrawer>
    </>
  );
}

/* ============================================================================
 * 2. Email Rule Configuration Tab
 * ========================================================================== */
export function EmailRulesTab() {
  const allRules = useCollection('comm_rules');
  const refs = useRefs();
  const can = useCan();
  const confirm = useConfirm();
  const toast = useToast();

  const rules = useMemo(() => allRules.filter((r) => r.channel === 'Email'), [allRules]);
  const [editing, setEditing] = useState<{ open: boolean; rule?: CommRule }>({ open: false });
  const [testing, setTesting] = useState<CommRule | null>(null);
  const [detail, setDetail] = useState<CommRule | null>(null);

  const canCreate = can('communication-config', 'create');
  const canEdit = can('communication-config', 'edit');
  const canDelete = can('communication-config', 'delete');

  const remove = async (r: CommRule) => {
    const ok = await confirm({ title: 'Delete Email rule?', message: `"${r.name}" will be permanently removed.`, confirmLabel: 'Delete', danger: true });
    if (ok === null) return;
    removeRecord('comm_rules', r.id);
    toast.success('Email rule deleted', r.name);
  };

  const columns: Column<CommRule>[] = [
    { key: 'name', header: 'Email Rule', accessor: (r) => `${r.name} ${r.triggerType ?? ''}`, render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">{r.triggerType ?? 'Overdue Alert'} · {r.frequency}</div></div> },
    { key: 'subject', header: 'Subject & Content', accessor: (r) => r.emailSubject ?? '', render: (r) => <div className="max-w-xs"><div className="truncate text-xs font-medium text-navy-800">{r.emailSubject ?? refs.templates.get(r.templateId)?.subject ?? 'Notice'}</div><div className="text-[10px] text-slate-500">{r.recipientScope ?? 'Borrower Primary Email'}</div></div> },
    { key: 'format', header: 'Format', render: (r) => <StatusBadge status={r.emailFormat ?? 'HTML'} /> },
    { key: 'sender', header: 'Sender / Reply-To', render: (r) => <div className="text-xs"><div>{r.senderName ?? senderFallback(true)}</div><div className="text-[10px] text-slate-500">{r.replyTo ?? replyFallback()}</div></div> },
    { key: 'attachment', header: 'Attachment', render: (r) => <span className="text-xs text-slate-600">{r.attachmentType ?? 'None'}</span> },
    { key: 'delivery', header: 'Delivery Status', render: (r) => (r.lastDeliveryStatus ? <StatusBadge status={r.lastDeliveryStatus} /> : <span className="text-xs text-slate-400">Untested</span>) },
    { key: 'status', header: 'Rule Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  const filters: FilterDef<CommRule>[] = [
    { key: 'trigger', label: 'Trigger', options: toOptions(COMM_TRIGGER_TYPES), accessor: (r) => r.triggerType ?? 'Overdue Alert' },
    { key: 'format', label: 'Format', options: toOptions(['HTML', 'Plain Text']), accessor: (r) => r.emailFormat ?? 'HTML' },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (r) => r.status },
  ];

  return (
    <>
      <DataTable<CommRule>
        data={rules}
        columns={columns}
        filters={filters}
        exportName="email_rules"
        exportModule="SMS, Email & BOT Call Configuration"
        searchPlaceholder="Search email rules, subject, sender or scope…"
        onRowClick={setDetail}
        toolbar={
          canCreate ? (
            <button className="btn btn-primary btn-sm" onClick={() => setEditing({ open: true })}>
              <Plus size={14} /> New Email Rule
            </button>
          ) : undefined
        }
        actions={(r) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-secondary btn-sm" title="Preview & Test Email" onClick={() => setTesting(r)}>
              <Send size={13} /> Test
            </button>
            {canEdit && (
              <button
                className="btn-icon"
                title={r.status === 'Active' ? 'Disable rule' : 'Enable rule'}
                onClick={() => {
                  const u = toggleCommRuleStatus(r.id);
                  toast.info(`Email Rule ${u.status === 'Active' ? 'enabled' : 'disabled'}`, u.name);
                }}
              >
                <Power size={15} className={r.status === 'Active' ? 'text-emerald-600' : 'text-slate-400'} />
              </button>
            )}
            <button className="btn-icon" title="Inspect rule" onClick={() => setDetail(r)}><Eye size={15} /></button>
            {canEdit && <button className="btn-icon" title="Edit rule" onClick={() => setEditing({ open: true, rule: r })}><Pencil size={15} /></button>}
            {canDelete && <button className="btn-icon hover:!text-red-600" title="Delete rule" onClick={() => void remove(r)}><Trash2 size={15} /></button>}
          </div>
        )}
      />

      <EmailRuleModal open={editing.open} existing={editing.rule} onClose={() => setEditing({ open: false })} />
      <TestRuleModal rule={testing} onClose={() => setTesting(null)} />

      <DetailDrawer open={!!detail} title={detail?.name ?? ''} subtitle="Email Rule Configuration · SIMULATED" onClose={() => setDetail(null)} headerExtra={detail && <StatusBadge status={detail.status} />}>
        {detail && (
          <DetailGrid
            items={[
              { label: 'Trigger Type', value: detail.triggerType ?? 'Overdue Alert' },
              { label: 'Format', value: detail.emailFormat ?? 'HTML' },
              { label: 'Recipient Scope', value: detail.recipientScope ?? 'Borrower Primary Email' },
              { label: 'Attachment', value: detail.attachmentType ?? 'None' },
              { label: 'Sender Name', value: detail.senderName ?? senderFallback() },
              { label: 'Reply-To', value: detail.replyTo ?? replyFallback() },
              { label: 'Subject', value: detail.emailSubject ?? '—', wide: true },
              { label: 'Body Content', value: detail.emailContent ?? refs.templates.get(detail.templateId)?.body, wide: true },
              { label: 'Last Delivery Status', value: detail.lastDeliveryStatus ? `${detail.lastDeliveryStatus} (${formatDateTime(detail.lastTestedAt)})` : 'Not tested yet', wide: true },
            ]}
          />
        )}
      </DetailDrawer>
    </>
  );
}

/* ============================================================================
 * 3. AI BOT Call Rule Configuration Tab
 * ========================================================================== */
export function BotRulesTab() {
  const allRules = useCollection('comm_rules');
  const refs = useRefs();
  const can = useCan();
  const confirm = useConfirm();
  const toast = useToast();

  const rules = useMemo(() => allRules.filter((r) => r.channel === 'BOT Call'), [allRules]);
  const [editing, setEditing] = useState<{ open: boolean; rule?: CommRule }>({ open: false });
  const [testing, setTesting] = useState<CommRule | null>(null);
  const [detail, setDetail] = useState<CommRule | null>(null);

  const canCreate = can('communication-config', 'create');
  const canEdit = can('communication-config', 'edit');
  const canDelete = can('communication-config', 'delete');

  const remove = async (r: CommRule) => {
    const ok = await confirm({ title: 'Delete AI BOT rule?', message: `"${r.name}" will be permanently removed.`, confirmLabel: 'Delete', danger: true });
    if (ok === null) return;
    removeRecord('comm_rules', r.id);
    toast.success('BOT rule deleted', r.name);
  };

  const columns: Column<CommRule>[] = [
    { key: 'name', header: 'AI BOT Rule', accessor: (r) => `${r.name} ${r.triggerType ?? ''}`, render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">{r.triggerType ?? 'Overdue Alert'} · DPD {r.minDpd}–{r.maxDpd >= 9999 ? '∞' : r.maxDpd}</div></div> },
    { key: 'language', header: 'Language', render: (r) => <StatusBadge status={r.language ?? 'Bangla'} /> },
    { key: 'caps', header: 'Frequency Cap', render: (r) => <span className="text-xs">{r.dailyFrequencyCap ?? 1}/day · {r.weeklyFrequencyCap ?? 3}/wk</span> },
    { key: 'retry', header: 'Retry Rules', render: (r) => <div className="text-xs"><div>Max {r.maxRetries ?? 2} × {r.retryIntervalMinutes ?? 60}m</div><div className="text-[10px] text-slate-500">{(r.retryOnStatuses ?? ['No Answer']).join(', ')}</div></div> },
    { key: 'blackout', header: 'Blackout Hours', render: (r) => <span className="font-mono text-xs">{r.blackoutStart ?? '20:00'}–{r.blackoutEnd ?? '08:00'}</span> },
    { key: 'outcomes', header: 'Outcome Mapping', align: 'right', accessor: (r) => r.outcomeMapping?.length ?? 0, render: (r) => `${r.outcomeMapping?.length ?? 0} mapped` },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  const filters: FilterDef<CommRule>[] = [
    { key: 'trigger', label: 'Trigger', options: toOptions(COMM_TRIGGER_TYPES), accessor: (r) => r.triggerType ?? 'Overdue Alert' },
    { key: 'language', label: 'Language', options: toOptions(['Bangla', 'English', 'Bilingual']), accessor: (r) => r.language ?? 'Bangla' },
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (r) => r.status },
  ];

  return (
    <>
      <DataTable<CommRule>
        data={rules}
        columns={columns}
        filters={filters}
        exportName="bot_call_rules"
        exportModule="SMS, Email & BOT Call Configuration"
        searchPlaceholder="Search BOT call rules, language or voice template…"
        onRowClick={setDetail}
        toolbar={
          canCreate ? (
            <button className="btn btn-primary btn-sm" onClick={() => setEditing({ open: true })}>
              <Plus size={14} /> New BOT Call Rule
            </button>
          ) : undefined
        }
        actions={(r) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn btn-secondary btn-sm" title="Preview & Simulate BOT Call" onClick={() => setTesting(r)}>
              <Send size={13} /> Test
            </button>
            {canEdit && (
              <button
                className="btn-icon"
                title={r.status === 'Active' ? 'Disable rule' : 'Enable rule'}
                onClick={() => {
                  const u = toggleCommRuleStatus(r.id);
                  toast.info(`BOT Rule ${u.status === 'Active' ? 'enabled' : 'disabled'}`, u.name);
                }}
              >
                <Power size={15} className={r.status === 'Active' ? 'text-emerald-600' : 'text-slate-400'} />
              </button>
            )}
            <button className="btn-icon" title="Inspect rule" onClick={() => setDetail(r)}><Eye size={15} /></button>
            {canEdit && <button className="btn-icon" title="Edit rule" onClick={() => setEditing({ open: true, rule: r })}><Pencil size={15} /></button>}
            {canDelete && <button className="btn-icon hover:!text-red-600" title="Delete rule" onClick={() => void remove(r)}><Trash2 size={15} /></button>}
          </div>
        )}
      />

      <BotRuleModal open={editing.open} existing={editing.rule} onClose={() => setEditing({ open: false })} />
      <TestRuleModal rule={testing} onClose={() => setTesting(null)} />

      <DetailDrawer open={!!detail} title={detail?.name ?? ''} subtitle="AI BOT Call Rule Configuration · SIMULATED" onClose={() => setDetail(null)} headerExtra={detail && <StatusBadge status={detail.status} />}>
        {detail && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Trigger Type', value: detail.triggerType ?? 'Overdue Alert' },
                { label: 'Language', value: detail.language ?? 'Bangla' },
                { label: 'Frequency Cap', value: `${detail.dailyFrequencyCap ?? 1}/day · ${detail.weeklyFrequencyCap ?? 3}/week` },
                { label: 'Retry Rules', value: `Max ${detail.maxRetries ?? 2} every ${detail.retryIntervalMinutes ?? 60}m` },
                { label: 'Blackout Hours', value: `${detail.blackoutStart ?? '20:00'} – ${detail.blackoutEnd ?? '08:00'}` },
                { label: 'Respect Holidays', value: detail.respectHolidays ? 'Yes' : 'No' },
                { label: 'Voice Template Script', value: detail.voiceTemplate ?? refs.templates.get(detail.templateId)?.body, wide: true },
              ]}
            />
            {(detail.outcomeMapping?.length ?? 0) > 0 && (
              <div>
                <h4 className="section-title mb-2">Outcome Mapping</h4>
                <div className="space-y-1.5">
                  {detail.outcomeMapping!.map((m, i) => (
                    <div key={i} className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                      <div className="font-semibold text-navy-900">{m.outcome}</div>
                      <div className="text-slate-600">→ {m.action}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
