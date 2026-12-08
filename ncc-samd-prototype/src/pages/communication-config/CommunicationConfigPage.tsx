import { useMemo, useState } from 'react';
import { FileText, Mail, MessageSquare, PhoneCall, Radio, ScrollText } from 'lucide-react';
import type { MessageTemplate } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { Tabs, useTabParam } from '../../components/common/Tabs';
import { CrudView } from '../../components/tables/CrudView';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { Modal } from '../../components/modals/Modal';
import { useCollection } from '../../hooks/useData';
import { TEMPLATE_VARIABLES, renderTemplate } from '../../utils/template';
import { toOptions } from '../../utils/options';
import { BotRulesTab, EmailRulesTab, SmsRulesTab } from './ChannelRulesTabs';
import { UnifiedCommLogTab } from './UnifiedCommLogTab';

function TemplatesTab() {
  const templates = useCollection('templates');
  const [preview, setPreview] = useState<MessageTemplate | null>(null);

  return (
    <>
      <CrudView<'templates'>
        collection="templates"
        entityLabel="Template"
        nameOf={(r) => r.name}
        exportName="message_templates"
        searchPlaceholder="Search templates…"
        columns={[
          { key: 'name', header: 'Template Name', accessor: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'channel', header: 'Channel', render: (r) => <StatusBadge status={r.channel} /> },
          { key: 'language', header: 'Language', render: (r) => <StatusBadge status={r.language} /> },
          { key: 'subject', header: 'Subject', render: (r) => r.subject ?? '—' },
          { key: 'body', header: 'Message Preview', render: (r) => <span className="line-clamp-2 max-w-md text-xs text-slate-600">{r.body}</span> },
          { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
        ]}
        filters={[
          { key: 'channel', label: 'Channel', options: toOptions(['SMS', 'Email', 'BOT Call']), accessor: (r) => r.channel },
          { key: 'lang', label: 'Language', options: toOptions(['Bangla', 'English']), accessor: (r) => r.language },
        ]}
        fields={[
          { name: 'name', label: 'Template Name', type: 'text', required: true },
          { name: 'channel', label: 'Channel', type: 'select', required: true, options: toOptions(['SMS', 'Email', 'BOT Call']) },
          { name: 'language', label: 'Language', type: 'select', required: true, options: toOptions(['Bangla', 'English']) },
          { name: 'subject', label: 'Email Subject (optional)', type: 'text' },
          {
            name: 'body',
            label: 'Message Body',
            type: 'textarea',
            span: 2,
            required: true,
            hint: `Available dynamic variables: ${TEMPLATE_VARIABLES.join(', ')}`,
          },
          { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
        ]}
        defaults={() => ({ channel: 'SMS', language: 'Bangla', status: 'Active' })}
        rowActions={[
          {
            label: 'Preview with sample data',
            icon: <FileText size={15} />,
            onClick: (r) => setPreview(r),
          },
        ]}
      />

      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title={`Template Preview — ${preview?.name ?? ''}`}
        subtitle={`${preview?.channel ?? ''} · ${preview?.language ?? ''} · SIMULATED`}
      >
        {preview && (
          <div className="space-y-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-400">
                <span>Rendered Sample Output</span>
                <StatusBadge status="SIMULATED" />
              </div>
              {preview.subject && (
                <div className="mb-2 text-xs font-semibold text-navy-900">
                  Subject:{' '}
                  {renderTemplate(preview.subject, {
                    customerName: 'Delta Knitwear Ltd.',
                    accountNo: '1001-802-14116',
                    dpd: 94,
                  })}
                </div>
              )}
              <p className="whitespace-pre-line text-slate-800">
                {renderTemplate(preview.body, {
                  customerName: 'Delta Knitwear Ltd.',
                  accountNo: '1001-802-14116',
                  overdueAmount: 'BDT 18,45,000',
                  dpd: 94,
                  dueDate: '2026-12-10',
                  branchName: 'Motijheel Principal',
                  rmName: 'Tanvir Ahmed',
                  rmPhone: '+8801711-000105',
                })}
              </p>
            </div>
            <p className="text-xs text-slate-400">
              Sample preview only ({templates.length} templates). No real messages or calls are dispatched.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}

function GatewaysTab() {
  return (
    <CrudView<'gateways'>
      collection="gateways"
      entityLabel="Gateway"
      nameOf={(r) => r.name}
      exportName="comm_gateways"
      searchPlaceholder="Search gateways…"
      columns={[
        { key: 'name', header: 'Gateway', accessor: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
        { key: 'channel', header: 'Channel', render: (r) => <StatusBadge status={r.channel} /> },
        { key: 'provider', header: 'Provider', accessor: (r) => r.provider },
        { key: 'endpoint', header: 'Simulated Endpoint', render: (r) => <span className="font-mono text-xs">{r.endpoint}</span> },
        { key: 'senderId', header: 'Sender ID', render: (r) => r.senderId || '—' },
        { key: 'dailyLimit', header: 'Daily Limit', align: 'right', accessor: (r) => r.dailyLimit, render: (r) => r.dailyLimit.toLocaleString() },
        { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
      ]}
      fields={[
        { name: 'name', label: 'Gateway Name', type: 'text', required: true },
        { name: 'channel', label: 'Channel', type: 'select', required: true, options: toOptions(['SMS', 'Email', 'BOT Call']) },
        { name: 'provider', label: 'Provider', type: 'text', required: true },
        { name: 'endpoint', label: 'Simulated Endpoint URL / Host', type: 'text', required: true },
        { name: 'senderId', label: 'Sender ID / Masking', type: 'text', required: true },
        { name: 'dailyLimit', label: 'Daily Limit', type: 'number', required: true, min: 100 },
        { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
      ]}
      defaults={() => ({ channel: 'SMS', dailyLimit: 5000, status: 'Active' })}
    />
  );
}

export function CommunicationConfigPage() {
  const rules = useCollection('comm_rules');
  const logs = useCollection('unified_comm_logs');
  const templates = useCollection('templates');
  const gateways = useCollection('gateways');

  const summary = useMemo(
    () => ({
      smsAll: rules.filter((r) => r.channel === 'SMS').length,
      smsActive: rules.filter((r) => r.channel === 'SMS' && r.status === 'Active').length,
      emailAll: rules.filter((r) => r.channel === 'Email').length,
      emailActive: rules.filter((r) => r.channel === 'Email' && r.status === 'Active').length,
      botAll: rules.filter((r) => r.channel === 'BOT Call').length,
      botActive: rules.filter((r) => r.channel === 'BOT Call' && r.status === 'Active').length,
      logCount: logs.length,
    }),
    [rules, logs],
  );

  const tabs = [
    { key: 'sms-rules', label: 'SMS Rule Configuration', icon: MessageSquare, count: summary.smsAll },
    { key: 'email-rules', label: 'Email Rule Configuration', icon: Mail, count: summary.emailAll },
    { key: 'bot-rules', label: 'AI BOT Call Rule Configuration', icon: PhoneCall, count: summary.botAll },
    { key: 'unified-log', label: 'Unified Communication Log', icon: ScrollText, count: summary.logCount },
    { key: 'templates', label: 'Message Templates', icon: FileText, count: templates.length },
    { key: 'gateways', label: 'Gateways', icon: Radio, count: gateways.length },
  ];
  const [tab, setTab] = useTabParam(tabs, 'sms-rules');

  return (
    <ModulePage moduleKey="communication-config">
      <div className="mb-4 space-y-3">
        <Banner tone="warning" title="SIMULATION MODE:" dismissKey="comm-simulation-mode" action={<StatusBadge status="SIMULATED" />}>
          All SMS, Email, and AI BOT Call dispatches, test runs, and delivery statuses are simulated and persisted locally in LocalStorage. Real messages or phone calls are never sent.
        </Banner>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Active SMS Rules" value={summary.smsActive} hint="Dynamic variables & gateway" icon={MessageSquare} accent="sky" />
          <StatCard label="Active Email Rules" value={summary.emailActive} hint="HTML / Plain-Text & attachments" icon={Mail} accent="navy" />
          <StatCard label="Active AI BOT Rules" value={summary.botActive} hint="Blackout & outcome mapping" icon={PhoneCall} accent="amber" />
          <StatCard label="Unified Log Entries" value={summary.logCount} hint="All simulated channels" icon={ScrollText} accent="emerald" />
        </div>
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'sms-rules' && <SmsRulesTab />}
      {tab === 'email-rules' && <EmailRulesTab />}
      {tab === 'bot-rules' && <BotRulesTab />}
      {tab === 'unified-log' && <UnifiedCommLogTab />}
      {tab === 'templates' && <TemplatesTab />}
      {tab === 'gateways' && <GatewaysTab />}
    </ModulePage>
  );
}
