import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mail, MessageSquare, PhoneCall, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import type { CommRule, UnifiedCommLog } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Modal } from '../../components/modals/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import {
  BORROWER_SEGMENTS,
  BOT_RETRY_STATUSES,
  CLASSIFICATION_FILTERS,
  COMM_TRIGGER_TYPES,
  EMAIL_ATTACHMENTS,
  EMAIL_RECIPIENT_SCOPES,
  extractVariablesUsed,
  isWithinBlackoutWindow,
  renderCommPreviewForLoan,
  simulateRuleTestDispatch,
} from '../../services/commConfigOps';
import { isLiveLoan } from '../../services/derived';
import { createRecord, updateRecord } from '../../services/repository';
import { formatDateTime } from '../../utils/format';
import { TEMPLATE_VARIABLES } from '../../utils/template';
import { BANKS, getBank } from '../../theme/bankTheme';

const senderFallback = () => `${BANKS[getBank()].legal} Recovery`;
const replyFallback = () => {
  const id = getBank();
  const host = id === 'nrb' ? 'nrbbank' : id === 'asia' ? 'bankasia' : 'nccbank';
  return `recovery@${host}.test`;
};

/* ============================================================================
 * 1. Live Preview & Test Dispatch Modal (SIMULATED)
 * ========================================================================== */
export function TestRuleModal({ rule, onClose }: { rule: CommRule | null; onClose: () => void }) {
  const loans = useCollection('loans');
  const templates = useCollection('templates');
  const refs = useRefs();
  const act = useAct();
  const liveLoans = useMemo(() => loans.filter(isLiveLoan), [loans]);

  const [loanId, setLoanId] = useState(liveLoans[0]?.id ?? loans[0]?.id ?? '');
  const [bypassBlackout, setBypassBlackout] = useState(false);
  const [result, setResult] = useState<UnifiedCommLog | null>(null);

  useEffect(() => {
    if (rule) {
      const matching = liveLoans.find((l) => l.dpd >= rule.minDpd && l.dpd <= rule.maxDpd);
      setLoanId(matching?.id ?? liveLoans[0]?.id ?? loans[0]?.id ?? '');
      setBypassBlackout(false);
      setResult(null);
    }
  }, [rule, liveLoans, loans]);

  if (!rule) return null;

  const tpl = templates.find((t) => t.id === rule.templateId);
  const rawBody =
    rule.channel === 'SMS'
      ? rule.smsContent || tpl?.body || ''
      : rule.channel === 'Email'
        ? rule.emailContent || tpl?.body || ''
        : rule.voiceTemplate || tpl?.body || '';
  const renderedBody = renderCommPreviewForLoan(rawBody, loanId);
  const renderedSubject =
    rule.channel === 'Email' ? renderCommPreviewForLoan(rule.emailSubject || tpl?.subject || `${BANKS[getBank()].legal} Recovery Notice`, loanId) : '';
  const blackoutNow = rule.channel === 'BOT Call' && isWithinBlackoutWindow(rule.blackoutStart, rule.blackoutEnd);

  const runTest = () => {
    const res = act(
      () => simulateRuleTestDispatch({ ruleId: rule.id, loanId, bypassBlackout }),
      `Simulated ${rule.channel} dispatched `,
      (l) => `${l.borrowerName} · ${l.status}`,
    );
    if (res) setResult(res);
  };

  return (
    <Modal
      open={!!rule}
      onClose={onClose}
      size="lg"
      title={`Preview & Test ${rule.channel} Rule — ${rule.name}`}
      subtitle="SIMULATION ONLY · Persists to Unified Communication Log & Audit Log; never sends real messages or calls"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" disabled={!loanId} onClick={runTest}>
            <Send size={14} /> Run Simulated Test
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            <b>SIMULATION MODE:</b> All delivery confirmations, gateway responses, and BOT DTMF outcomes are simulated locally in LocalStorage.
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Sample Loan Account for Preview &amp; Test</label>
            <SearchableSelect
              allowEmpty={false}
              value={loanId}
              onChange={(id) => {
                setLoanId(id);
                setResult(null);
              }}
              searchThreshold={0}
              options={liveLoans.map((l) => ({
                value: l.id,
                label: `${l.accountNo} — ${refs.loanCustomer(l.id)} (${l.dpd} DPD)`,
              }))}
              placeholder="Select loan…"
            />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <div className="font-semibold text-navy-900">Rule Summary</div>
            <div className="mt-0.5 text-slate-600">
              Trigger: <b>{rule.triggerType ?? 'DPD Threshold'}</b> · Gateway: <b>{rule.gatewayName ?? 'Default Simulated'}</b>
            </div>
            <div className="text-slate-500">
              Filter: DPD {rule.minDpd}–{rule.maxDpd >= 9999 ? '∞' : rule.maxDpd} · {rule.borrowerSegment ?? 'All Segments'} · {rule.classificationFilter ?? 'All'}
            </div>
          </div>
        </div>

        {blackoutNow && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
            <span>
              Current local time falls within configured BOT blackout hours (<b>{rule.blackoutStart}–{rule.blackoutEnd}</b>).
            </span>
            <label className="flex items-center gap-1.5 font-medium">
              <input type="checkbox" checked={bypassBlackout} onChange={(e) => setBypassBlackout(e.target.checked)} />
              Override blackout for test
            </label>
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Live Rendered {rule.channel} Preview
            </span>
            <StatusBadge status="SIMULATED" />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 space-y-2">
            {rule.channel === 'Email' && (
              <div className="border-b border-slate-200 pb-2 space-y-1">
                <div><span className="text-slate-500">From:</span> <b>{rule.senderName ?? senderFallback()}</b> &lt;{rule.replyTo ?? replyFallback()}&gt;</div>
                <div><span className="text-slate-500">Scope:</span> {rule.recipientScope ?? 'Borrower Primary Email'}</div>
                <div><span className="text-slate-500">Subject:</span> <b>{renderedSubject}</b></div>
                {rule.attachmentType && rule.attachmentType !== 'None' && (
                  <div><span className="text-slate-500">Attachment:</span> <span className="rounded bg-navy-100 px-1.5 py-0.5 text-[10px] font-medium text-navy-800">{rule.attachmentType}</span></div>
                )}
              </div>
            )}
            {rule.channel === 'Email' && rule.emailFormat === 'HTML' ? (
              <div className="rounded border border-slate-200 bg-white p-3" dangerouslySetInnerHTML={{ __html: renderedBody }} />
            ) : (
              <p className="whitespace-pre-line leading-relaxed">{renderedBody}</p>
            )}
            <div className="text-[11px] text-slate-400">
              {renderedBody.length} characters · {rule.channel === 'SMS' ? `${Math.ceil(renderedBody.length / 160)} SMS part(s)` : rule.channel === 'BOT Call' ? `Language: ${rule.language ?? 'Bangla'}` : `Format: ${rule.emailFormat ?? 'HTML'}`}
            </div>
          </div>
        </div>

        {result && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <div className="flex items-center justify-between font-semibold">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 size={15} className="text-emerald-600" /> Simulated Dispatch Logged ({result.id})
              </span>
              <div className="flex items-center gap-1.5">
                <StatusBadge status="SIMULATED" />
                <StatusBadge status={result.status} />
              </div>
            </div>
            <div className="mt-1"><b>Response:</b> {result.response}</div>
            <div className="mt-0.5 text-[11px] text-emerald-700">Timestamp: {formatDateTime(result.sentAt)} · Saved to Unified Communication Log</div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ============================================================================
 * Shared variable chips helper
 * ========================================================================== */
function VariableChips({ onInsert }: { onInsert: (token: string) => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Insert variable:</span>
      {TEMPLATE_VARIABLES.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onInsert(v)}
          className="rounded border border-navy-200 bg-navy-50 px-1.5 py-0.5 font-mono text-[10px] text-navy-800 hover:bg-navy-100"
        >
          {v}
        </button>
      ))}
    </div>
  );
}

/* ============================================================================
 * 2. SMS Rule Form Modal
 * ========================================================================== */
export function SmsRuleModal({
  open,
  existing,
  onClose,
}: {
  open: boolean;
  existing?: CommRule;
  onClose: () => void;
}) {
  const templates = useCollection('templates').filter((t) => t.channel === 'SMS');
  const gateways = useCollection('gateways').filter((g) => g.channel === 'SMS');
  const branches = useCollection('branches');
  const toast = useToast();

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<NonNullable<CommRule['triggerType']>>('DPD Threshold');
  const [templateId, setTemplateId] = useState('');
  const [smsContent, setSmsContent] = useState('');
  const [gatewayId, setGatewayId] = useState('');
  const [minDpd, setMinDpd] = useState(1);
  const [maxDpd, setMaxDpd] = useState(29);
  const [borrowerSegment, setBorrowerSegment] = useState('All Segments');
  const [classificationFilter, setClassificationFilter] = useState('All Classifications');
  const [branchId, setBranchId] = useState('');
  const [frequency, setFrequency] = useState<CommRule['frequency']>('Weekly');
  const [status, setStatus] = useState<CommRule['status']>('Active');

  useEffect(() => {
    if (!open) return;
    const defTpl = existing ? templates.find((t) => t.id === existing.templateId) : templates[0];
    const defGw = existing ? gateways.find((g) => g.id === existing.gatewayId) : gateways[0];
    setName(existing?.name ?? '');
    setTriggerType(existing?.triggerType ?? 'DPD Threshold');
    setTemplateId(existing?.templateId ?? defTpl?.id ?? '');
    setSmsContent(existing?.smsContent ?? defTpl?.body ?? 'Dear {{customerName}}, your loan A/C {{accountNo}} has overdue {{overdueAmount}} ({{dpd}} DPD). Please pay at {{branchName}} or contact {{rmName}} ({{rmPhone}}).');
    setGatewayId(existing?.gatewayId ?? defGw?.id ?? '');
    setMinDpd(existing?.minDpd ?? 1);
    setMaxDpd(existing?.maxDpd ?? 29);
    setBorrowerSegment(existing?.borrowerSegment ?? 'All Segments');
    setClassificationFilter(existing?.classificationFilter ?? 'All Classifications');
    setBranchId(existing?.branchId ?? '');
    setFrequency(existing?.frequency ?? 'Weekly');
    setStatus(existing?.status ?? 'Active');
  }, [open, existing, templates, gateways]);

  const handleTemplatePick = (id: string) => {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) setSmsContent(tpl.body);
  };

  const save = () => {
    if (!name.trim()) return toast.error('Validation error', 'Rule name is required.');
    if (!smsContent.trim()) return toast.error('Validation error', 'SMS template content is required.');
    if (maxDpd < minDpd) return toast.error('Validation error', 'Max DPD must be >= Min DPD.');
    const gw = gateways.find((g) => g.id === gatewayId);
    const payload: Partial<CommRule> = {
      name: name.trim(),
      channel: 'SMS',
      triggerType,
      templateId: templateId || templates[0]?.id || '',
      smsContent: smsContent.trim(),
      variablesUsed: extractVariablesUsed(smsContent),
      gatewayId: gw?.id,
      gatewayName: gw?.name ?? 'BanglaTel SMS Gateway ',
      minDpd,
      maxDpd,
      borrowerSegment,
      classificationFilter,
      branchId: branchId || undefined,
      frequency,
      status,
    };
    if (existing) {
      updateRecord('comm_rules', existing.id, payload, { action: 'UPDATE_SMS_RULE', description: `Updated SMS rule "${payload.name}"` });
      toast.success('SMS rule updated', payload.name);
    } else {
      createRecord('comm_rules', payload, { action: 'CREATE_SMS_RULE', description: `Created SMS rule "${payload.name}"` });
      toast.success('SMS rule created', payload.name);
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={existing ? `Edit SMS Rule — ${existing.name}` : 'New SMS Rule Configuration'}
      subtitle="Configure automated SMS trigger, dynamic variables, recipient filters, gateway and live preview (simulated)"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save}>
            <MessageSquare size={14} /> {existing ? 'Save SMS Rule' : 'Create SMS Rule'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className="label">Rule Name *</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Early SMA Reminder SMS" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Trigger Type *</label>
              <SearchableSelect
                allowEmpty={false}
                value={triggerType}
                onChange={(v) => setTriggerType(v as NonNullable<CommRule['triggerType']>)}
                options={COMM_TRIGGER_TYPES.map((t) => ({ value: t, label: t }))}
                placeholder="Trigger type"
              />
            </div>
            <div>
              <label className="label">SMS Gateway *</label>
              <SearchableSelect
                allowEmpty={false}
                value={gatewayId}
                onChange={setGatewayId}
                options={gateways.map((g) => ({ value: g.id, label: `${g.name} (${g.status})` }))}
                placeholder="Gateway"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Base Template</label>
              <SearchableSelect
                value={templateId}
                onChange={handleTemplatePick}
                placeholder="Custom SMS template"
                options={templates.map((t) => ({ value: t.id, label: `${t.name} (${t.language})` }))}
              />
            </div>
            <div>
              <label className="label">Frequency &amp; Status</label>
              <div className="grid grid-cols-2 gap-2">
                <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as CommRule['frequency'])}>
                  <option value="Once">Once</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                </select>
                <select className="input" value={status} onChange={(e) => setStatus(e.target.value as CommRule['status'])}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-600">Recipient Filters</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">Min DPD</label>
                <input type="number" className="input" min={0} value={minDpd} onChange={(e) => setMinDpd(Number(e.target.value) || 0)} />
              </div>
              <div>
                <label className="label">Max DPD</label>
                <input type="number" className="input" min={0} value={maxDpd} onChange={(e) => setMaxDpd(Number(e.target.value) || 0)} />
              </div>
              <div>
                <label className="label">Borrower Segment</label>
                <SearchableSelect
                  allowEmpty={false}
                  value={borrowerSegment}
                  onChange={setBorrowerSegment}
                  options={BORROWER_SEGMENTS.map((s) => ({ value: s, label: s }))}
                  placeholder="Borrower segment"
                />
              </div>
              <div>
                <label className="label">Classification</label>
                <SearchableSelect
                  allowEmpty={false}
                  value={classificationFilter}
                  onChange={setClassificationFilter}
                  options={CLASSIFICATION_FILTERS.map((c) => ({ value: c, label: c }))}
                  placeholder="Classification"
                />
              </div>
              <div className="col-span-2">
                <label className="label">Branch Scope (Optional)</label>
                <SearchableSelect
                  value={branchId}
                  onChange={setBranchId}
                  placeholder="All Branches"
                  options={branches.map((b) => ({ value: b.id, label: `${b.name} (${b.code})` }))}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="label">SMS Message Template Content *</label>
            <textarea rows={5} className="input text-xs" value={smsContent} onChange={(e) => setSmsContent(e.target.value)} />
            <VariableChips onInsert={(tok) => setSmsContent((s) => `${s}${s.endsWith(' ') || !s ? '' : ' '}${tok}`)} />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="mb-1 flex items-center justify-between font-semibold text-navy-900">
              <span>Live Sample Preview</span>
              <StatusBadge status="SIMULATED" />
            </div>
            <p className="whitespace-pre-line text-slate-700">{renderCommPreviewForLoan(smsContent)}</p>
            <div className="mt-2 text-[11px] text-slate-400">
              Detected variables: {extractVariablesUsed(smsContent).join(', ') || 'None'} · {renderCommPreviewForLoan(smsContent).length} chars
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
 * 3. Email Rule Form Modal
 * ========================================================================== */
export function EmailRuleModal({
  open,
  existing,
  onClose,
}: {
  open: boolean;
  existing?: CommRule;
  onClose: () => void;
}) {
  const templates = useCollection('templates').filter((t) => t.channel === 'Email');
  const gateways = useCollection('gateways').filter((g) => g.channel === 'Email');
  const toast = useToast();

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<NonNullable<CommRule['triggerType']>>('DPD Threshold');
  const [templateId, setTemplateId] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailFormat, setEmailFormat] = useState<'HTML' | 'Plain Text'>('HTML');
  const [emailContent, setEmailContent] = useState('');
  const [recipientScope, setRecipientScope] = useState<NonNullable<CommRule['recipientScope']>>('Borrower Primary Email');
  const [senderName, setSenderName] = useState(senderFallback());
  const [replyTo, setReplyTo] = useState(replyFallback());
  const [attachmentType, setAttachmentType] = useState<NonNullable<CommRule['attachmentType']>>('Statement of Account (Simulated PDF)');
  const [gatewayId, setGatewayId] = useState('');
  const [minDpd, setMinDpd] = useState(30);
  const [maxDpd, setMaxDpd] = useState(179);
  const [frequency, setFrequency] = useState<CommRule['frequency']>('Weekly');
  const [status, setStatus] = useState<CommRule['status']>('Active');

  useEffect(() => {
    if (!open) return;
    const defTpl = existing ? templates.find((t) => t.id === existing.templateId) : templates[0];
    const defGw = existing ? gateways.find((g) => g.id === existing.gatewayId) : gateways[0];
    setName(existing?.name ?? '');
    setTriggerType(existing?.triggerType ?? 'DPD Threshold');
    setTemplateId(existing?.templateId ?? defTpl?.id ?? '');
    setEmailSubject(existing?.emailSubject ?? defTpl?.subject ?? 'Overdue Loan Notice — A/C {{accountNo}} ({{dpd}} DPD)');
    setEmailFormat(existing?.emailFormat ?? 'HTML');
    setEmailContent(
      existing?.emailContent ??
        defTpl?.body ??
        '<p>Dear <strong>{{customerName}}</strong>,</p><p>Your loan account <strong>{{accountNo}}</strong> at {{branchName}} has an overdue amount of <strong>{{overdueAmount}}</strong> ({{dpd}} DPD). Please regularise by {{dueDate}} or contact {{rmName}} ({{rmPhone}}).</p>',
    );
    setRecipientScope(existing?.recipientScope ?? 'Borrower Primary Email');
    setSenderName(existing?.senderName ?? senderFallback());
    setReplyTo(existing?.replyTo ?? replyFallback());
    setAttachmentType(existing?.attachmentType ?? 'Statement of Account (Simulated PDF)');
    setGatewayId(existing?.gatewayId ?? defGw?.id ?? '');
    setMinDpd(existing?.minDpd ?? 30);
    setMaxDpd(existing?.maxDpd ?? 179);
    setFrequency(existing?.frequency ?? 'Weekly');
    setStatus(existing?.status ?? 'Active');
  }, [open, existing, templates, gateways]);

  const handleTemplatePick = (id: string) => {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) {
      if (tpl.subject) setEmailSubject(tpl.subject);
      setEmailContent(tpl.body);
    }
  };

  const save = () => {
    if (!name.trim()) return toast.error('Validation error', 'Rule name is required.');
    if (!emailSubject.trim()) return toast.error('Validation error', 'Email subject is required.');
    if (!emailContent.trim()) return toast.error('Validation error', 'Email content is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo.trim())) return toast.error('Validation error', 'Enter a valid Reply-To email address.');
    const gw = gateways.find((g) => g.id === gatewayId);
    const payload: Partial<CommRule> = {
      name: name.trim(),
      channel: 'Email',
      triggerType,
      templateId: templateId || templates[0]?.id || '',
      emailSubject: emailSubject.trim(),
      emailFormat,
      emailContent: emailContent.trim(),
      recipientScope,
      senderName: senderName.trim() || senderFallback(),
      replyTo: replyTo.trim(),
      attachmentType,
      variablesUsed: extractVariablesUsed(`${emailSubject} ${emailContent}`),
      gatewayId: gw?.id,
      gatewayName: gw?.name ?? 'Corporate SMTP Relay ',
      minDpd,
      maxDpd,
      borrowerSegment: 'All Segments',
      classificationFilter: 'All Classifications',
      frequency,
      status,
    };
    if (existing) {
      updateRecord('comm_rules', existing.id, payload, { action: 'UPDATE_EMAIL_RULE', description: `Updated Email rule "${payload.name}"` });
      toast.success('Email rule updated', payload.name);
    } else {
      createRecord('comm_rules', payload, { action: 'CREATE_EMAIL_RULE', description: `Created Email rule "${payload.name}"` });
      toast.success('Email rule created', payload.name);
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={existing ? `Edit Email Rule — ${existing.name}` : 'New Email Rule Configuration'}
      subtitle="Configure trigger, subject, HTML/plain-text body, recipient scope, sender/reply-to and attachment settings "
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save}>
            <Mail size={14} /> {existing ? 'Save Email Rule' : 'Create Email Rule'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className="label">Rule Name *</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Formal Demand Notice Email" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Trigger Type *</label>
              <SearchableSelect
                allowEmpty={false}
                value={triggerType}
                onChange={(v) => setTriggerType(v as NonNullable<CommRule['triggerType']>)}
                options={COMM_TRIGGER_TYPES.map((t) => ({ value: t, label: t }))}
                placeholder="Trigger type"
              />
            </div>
            <div>
              <label className="label">Email Gateway *</label>
              <SearchableSelect
                allowEmpty={false}
                value={gatewayId}
                onChange={setGatewayId}
                options={gateways.map((g) => ({ value: g.id, label: `${g.name} (${g.status})` }))}
                placeholder="Gateway"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Recipient Scope *</label>
              <select className="input" value={recipientScope} onChange={(e) => setRecipientScope(e.target.value as NonNullable<CommRule['recipientScope']>)}>
                {EMAIL_RECIPIENT_SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Attachment Configuration</label>
              <select className="input" value={attachmentType} onChange={(e) => setAttachmentType(e.target.value as NonNullable<CommRule['attachmentType']>)}>
                {EMAIL_ATTACHMENTS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Sender Name *</label>
              <input className="input" value={senderName} onChange={(e) => setSenderName(e.target.value)} />
            </div>
            <div>
              <label className="label">Reply-To Address *</label>
              <input type="email" className="input" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="label">Min DPD</label>
              <input type="number" className="input" min={0} value={minDpd} onChange={(e) => setMinDpd(Number(e.target.value) || 0)} />
            </div>
            <div>
              <label className="label">Max DPD</label>
              <input type="number" className="input" min={0} value={maxDpd} onChange={(e) => setMaxDpd(Number(e.target.value) || 0)} />
            </div>
            <div>
              <label className="label">Frequency</label>
              <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as CommRule['frequency'])}>
                <option value="Once">Once</option>
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
              </select>
            </div>
            <div>
              <label className="label">Status</label>
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as CommRule['status'])}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Base Email Template</label>
              <SearchableSelect
                value={templateId}
                onChange={handleTemplatePick}
                placeholder="Custom content"
                options={templates.map((t) => ({ value: t.id, label: t.name }))}
              />
            </div>
            <div>
              <label className="label">Format</label>
              <select className="input" value={emailFormat} onChange={(e) => setEmailFormat(e.target.value as 'HTML' | 'Plain Text')}>
                <option value="HTML">HTML</option>
                <option value="Plain Text">Plain Text</option>
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="label">Email Subject *</label>
            <input className="input" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} />
          </div>
          <div>
            <label className="label">{emailFormat} Content *</label>
            <textarea rows={5} className="input font-mono text-xs" value={emailContent} onChange={(e) => setEmailContent(e.target.value)} />
            <VariableChips onInsert={(tok) => setEmailContent((s) => `${s} ${tok}`)} />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="mb-1 flex items-center justify-between font-semibold text-navy-900">
              <span>Live Sample Preview ({emailFormat})</span>
              <StatusBadge status="SIMULATED" />
            </div>
            <div className="mb-1 font-semibold text-slate-800">{renderCommPreviewForLoan(emailSubject)}</div>
            {emailFormat === 'HTML' ? (
              <div className="rounded border border-slate-200 bg-white p-2.5 text-slate-700" dangerouslySetInnerHTML={{ __html: renderCommPreviewForLoan(emailContent) }} />
            ) : (
              <p className="whitespace-pre-line text-slate-700">{renderCommPreviewForLoan(emailContent)}</p>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
 * 4. AI BOT Call Rule Form Modal
 * ========================================================================== */
export function BotRuleModal({
  open,
  existing,
  onClose,
}: {
  open: boolean;
  existing?: CommRule;
  onClose: () => void;
}) {
  const templates = useCollection('templates').filter((t) => t.channel === 'BOT Call');
  const gateways = useCollection('gateways').filter((g) => g.channel === 'BOT Call');
  const toast = useToast();

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<NonNullable<CommRule['triggerType']>>('DPD Threshold');
  const [language, setLanguage] = useState<'Bangla' | 'English' | 'Bilingual'>('Bangla');
  const [templateId, setTemplateId] = useState('');
  const [voiceTemplate, setVoiceTemplate] = useState('');
  const [gatewayId, setGatewayId] = useState('');
  const [dailyFrequencyCap, setDailyFrequencyCap] = useState(1);
  const [weeklyFrequencyCap, setWeeklyFrequencyCap] = useState(3);
  const [maxRetries, setMaxRetries] = useState(2);
  const [retryIntervalMinutes, setRetryIntervalMinutes] = useState(60);
  const [retryOnStatuses, setRetryOnStatuses] = useState<string[]>(['No Answer', 'Busy']);
  const [blackoutStart, setBlackoutStart] = useState('20:00');
  const [blackoutEnd, setBlackoutEnd] = useState('08:00');
  const [respectHolidays, setRespectHolidays] = useState(true);
  const [outcomeMapping, setOutcomeMapping] = useState<{ outcome: string; action: string }[]>([
    { outcome: 'Commitment (PTP) · DTMF 1', action: 'Create Pending PTP & send SMS confirmation' },
    { outcome: 'Callback Requested · DTMF 2', action: 'Schedule RM follow-up call within 4 hours' },
    { outcome: 'Dispute / Hardship · DTMF 3', action: 'Route to Supervisor Escalation queue' },
  ]);
  const [minDpd, setMinDpd] = useState(15);
  const [maxDpd, setMaxDpd] = useState(120);
  const [status, setStatus] = useState<CommRule['status']>('Active');

  useEffect(() => {
    if (!open) return;
    const defTpl = existing ? templates.find((t) => t.id === existing.templateId) : templates[0];
    const defGw = existing ? gateways.find((g) => g.id === existing.gatewayId) : gateways[0];
    setName(existing?.name ?? '');
    setTriggerType(existing?.triggerType ?? 'DPD Threshold');
    setLanguage(existing?.language ?? 'Bangla');
    setTemplateId(existing?.templateId ?? defTpl?.id ?? '');
    setVoiceTemplate(
      existing?.voiceTemplate ??
        defTpl?.body ??
        `Assalamu Alaikum {{customerName}}, this is ${BANKS[getBank()].legal} automated assistant calling regarding loan account {{accountNo}} with overdue {{overdueAmount}}. Press 1 to confirm payment, press 2 to request RM callback.`,
    );
    setGatewayId(existing?.gatewayId ?? defGw?.id ?? '');
    setDailyFrequencyCap(existing?.dailyFrequencyCap ?? 1);
    setWeeklyFrequencyCap(existing?.weeklyFrequencyCap ?? 3);
    setMaxRetries(existing?.maxRetries ?? 2);
    setRetryIntervalMinutes(existing?.retryIntervalMinutes ?? 60);
    setRetryOnStatuses(existing?.retryOnStatuses?.length ? existing.retryOnStatuses : ['No Answer', 'Busy']);
    setBlackoutStart(existing?.blackoutStart ?? '20:00');
    setBlackoutEnd(existing?.blackoutEnd ?? '08:00');
    setRespectHolidays(existing?.respectHolidays ?? true);
    setOutcomeMapping(
      existing?.outcomeMapping?.length
        ? existing.outcomeMapping
        : [
            { outcome: 'Commitment (PTP) · DTMF 1', action: 'Create Pending PTP & send SMS confirmation' },
            { outcome: 'Callback Requested · DTMF 2', action: 'Schedule RM follow-up call within 4 hours' },
            { outcome: 'Dispute / Hardship · DTMF 3', action: 'Route to Supervisor Escalation queue' },
          ],
    );
    setMinDpd(existing?.minDpd ?? 15);
    setMaxDpd(existing?.maxDpd ?? 120);
    setStatus(existing?.status ?? 'Active');
  }, [open, existing, templates, gateways]);

  const toggleRetryStatus = (st: string) => {
    setRetryOnStatuses((cur) => (cur.includes(st) ? cur.filter((x) => x !== st) : [...cur, st]));
  };

  const save = () => {
    if (!name.trim()) return toast.error('Validation error', 'Rule name is required.');
    if (!voiceTemplate.trim()) return toast.error('Validation error', 'Voice template script is required.');
    if (dailyFrequencyCap < 1 || weeklyFrequencyCap < dailyFrequencyCap) {
      return toast.error('Validation error', 'Weekly frequency cap must be >= daily frequency cap.');
    }
    const gw = gateways.find((g) => g.id === gatewayId);
    const payload: Partial<CommRule> = {
      name: name.trim(),
      channel: 'BOT Call',
      triggerType,
      language,
      templateId: templateId || templates[0]?.id || '',
      voiceTemplate: voiceTemplate.trim(),
      variablesUsed: extractVariablesUsed(voiceTemplate),
      gatewayId: gw?.id,
      gatewayName: gw?.name ?? 'DhakaVoice AI IVR ',
      dailyFrequencyCap,
      weeklyFrequencyCap,
      maxRetries,
      retryIntervalMinutes,
      retryOnStatuses,
      blackoutStart,
      blackoutEnd,
      respectHolidays,
      outcomeMapping: outcomeMapping.filter((m) => m.outcome.trim() && m.action.trim()),
      minDpd,
      maxDpd,
      frequency: 'Weekly',
      status,
    };
    if (existing) {
      updateRecord('comm_rules', existing.id, payload, { action: 'UPDATE_BOT_RULE', description: `Updated AI BOT Call rule "${payload.name}"` });
      toast.success('AI BOT rule updated', payload.name);
    } else {
      createRecord('comm_rules', payload, { action: 'CREATE_BOT_RULE', description: `Created AI BOT Call rule "${payload.name}"` });
      toast.success('AI BOT rule created', payload.name);
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={existing ? `Edit AI BOT Call Rule — ${existing.name}` : 'New AI BOT Call Rule Configuration'}
      subtitle="Configure trigger, voice language, frequency caps, retry rules, blackout hours and IVR outcome mapping "
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save}>
            <PhoneCall size={14} /> {existing ? 'Save BOT Rule' : 'Create BOT Rule'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className="label">Rule Name *</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bangla AI Payment Reminder Call" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label">Trigger Type *</label>
              <SearchableSelect
                allowEmpty={false}
                value={triggerType}
                onChange={(v) => setTriggerType(v as NonNullable<CommRule['triggerType']>)}
                options={COMM_TRIGGER_TYPES.map((t) => ({ value: t, label: t }))}
                placeholder="Trigger type"
              />
            </div>
            <div>
              <label className="label">Voice Language *</label>
              <select className="input" value={language} onChange={(e) => setLanguage(e.target.value as 'Bangla' | 'English' | 'Bilingual')}>
                <option value="Bangla">Bangla</option>
                <option value="English">English</option>
                <option value="Bilingual">Bilingual</option>
              </select>
            </div>
            <div>
              <label className="label">Status</label>
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as CommRule['status'])}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label">Min DPD</label>
              <input type="number" className="input" min={0} value={minDpd} onChange={(e) => setMinDpd(Number(e.target.value) || 0)} />
            </div>
            <div>
              <label className="label">Max DPD</label>
              <input type="number" className="input" min={0} value={maxDpd} onChange={(e) => setMaxDpd(Number(e.target.value) || 0)} />
            </div>
            <div>
              <label className="label">BOT Gateway</label>
              <SearchableSelect
                allowEmpty={false}
                value={gatewayId}
                onChange={setGatewayId}
                options={gateways.map((g) => ({ value: g.id, label: g.name }))}
                placeholder="BOT Gateway"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-600">Frequency Caps, Retries &amp; Blackout Hours</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">Daily Cap / Borrower</label>
                <input type="number" className="input" min={1} max={10} value={dailyFrequencyCap} onChange={(e) => setDailyFrequencyCap(Number(e.target.value) || 1)} />
              </div>
              <div>
                <label className="label">Weekly Cap / Borrower</label>
                <input type="number" className="input" min={1} max={20} value={weeklyFrequencyCap} onChange={(e) => setWeeklyFrequencyCap(Number(e.target.value) || 1)} />
              </div>
              <div>
                <label className="label">Max Retries</label>
                <input type="number" className="input" min={0} max={5} value={maxRetries} onChange={(e) => setMaxRetries(Number(e.target.value) || 0)} />
              </div>
              <div>
                <label className="label">Retry Interval (Minutes)</label>
                <input type="number" className="input" min={15} step={15} value={retryIntervalMinutes} onChange={(e) => setRetryIntervalMinutes(Number(e.target.value) || 30)} />
              </div>
              <div>
                <label className="label">Blackout Start (HH:MM)</label>
                <input type="time" className="input" value={blackoutStart} onChange={(e) => setBlackoutStart(e.target.value)} />
              </div>
              <div>
                <label className="label">Blackout End (HH:MM)</label>
                <input type="time" className="input" value={blackoutEnd} onChange={(e) => setBlackoutEnd(e.target.value)} />
              </div>
            </div>
            <div className="pt-1">
              <div className="mb-1 text-[11px] font-medium text-slate-600">Retry on Call Outcomes:</div>
              <div className="flex flex-wrap gap-3 text-xs">
                {BOT_RETRY_STATUSES.map((st) => (
                  <label key={st} className="flex items-center gap-1">
                    <input type="checkbox" checked={retryOnStatuses.includes(st)} onChange={() => toggleRetryStatus(st)} />
                    {st}
                  </label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-1.5 pt-1 text-xs font-medium text-slate-700">
              <input type="checkbox" checked={respectHolidays} onChange={(e) => setRespectHolidays(e.target.checked)} />
              Suppress automated BOT calls on Bangladesh Bank / Public Holidays
            </label>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="label">AI Voice Script Template *</label>
            <textarea rows={4} className="input text-xs" value={voiceTemplate} onChange={(e) => setVoiceTemplate(e.target.value)} />
            <VariableChips onInsert={(tok) => setVoiceTemplate((s) => `${s} ${tok}`)} />
          </div>

          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-navy-800">
                <Sparkles size={12} className="mr-1 inline" /> Outcome Mapping (IVR / Speech → Action)
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setOutcomeMapping([...outcomeMapping, { outcome: '', action: '' }])}
              >
                <Plus size={12} /> Add row
              </button>
            </div>
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {outcomeMapping.map((m, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1.3fr_auto] items-center gap-1.5">
                  <input
                    className="input py-1 text-xs"
                    placeholder="Outcome (e.g. DTMF 1)"
                    value={m.outcome}
                    onChange={(e) => {
                      const next = [...outcomeMapping];
                      next[idx] = { ...m, outcome: e.target.value };
                      setOutcomeMapping(next);
                    }}
                  />
                  <input
                    className="input py-1 text-xs"
                    placeholder="Automated workflow action"
                    value={m.action}
                    onChange={(e) => {
                      const next = [...outcomeMapping];
                      next[idx] = { ...m, action: e.target.value };
                      setOutcomeMapping(next);
                    }}
                  />
                  <button
                    type="button"
                    className="btn-icon hover:!text-red-600"
                    onClick={() => setOutcomeMapping(outcomeMapping.filter((_, j) => j !== idx))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="mb-1 flex items-center justify-between font-semibold text-navy-900">
              <span>Sample Voice Script Preview ({language})</span>
              <StatusBadge status="SIMULATED" />
            </div>
            <p className="whitespace-pre-line text-slate-700">{renderCommPreviewForLoan(voiceTemplate)}</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
