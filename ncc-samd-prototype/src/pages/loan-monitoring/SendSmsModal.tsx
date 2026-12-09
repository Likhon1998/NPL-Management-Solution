import { useMemo, useState } from 'react';
import { AlertTriangle, MessageSquare, Send } from 'lucide-react';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { Banner, KV, LoanPicker } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { renderCommPreviewForLoan, simulateAdhocCommunication } from '../../services/commConfigOps';
import { formatBDT } from '../../utils/format';

const DEFAULT_SMS =
  'Dear {{customerName}}, your loan A/C {{accountNo}} has overdue {{overdueAmount}} ({{dpd}} DPD). Please pay at {{branchName}} or contact {{rmName}} ({{rmPhone}}).';

/** Simulated outbound SMS for a loan — mirrors Log call UX on Loan Details. */
export function SendSmsModal({ open, presetLoanId, onClose }: { open: boolean; presetLoanId?: string; onClose: () => void }) {
  const refs = useRefs();
  const toast = useToast();
  const templates = useCollection('templates').filter((t) => t.channel === 'SMS' && t.status === 'Active');
  const rules = useCollection('comm_rules').filter((r) => r.channel === 'SMS' && r.status === 'Active');
  const gateways = useCollection('gateways').filter((g) => g.channel === 'SMS');

  const [loanId, setLoanId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [gatewayId, setGatewayId] = useState('');
  const [message, setMessage] = useState(DEFAULT_SMS);
  const [error, setError] = useState('');
  const [seen, setSeen] = useState<string | null>(null);

  const templateOptions = useMemo(
    () => [
      { value: '', label: 'Custom message' },
      ...templates.map((t) => ({ value: t.id, label: t.name })),
      ...rules
        .filter((r) => r.smsContent?.trim())
        .map((r) => ({ value: `rule:${r.id}`, label: `Rule · ${r.name}` })),
    ],
    [templates, rules],
  );

  const key = open ? `sms:${presetLoanId ?? ''}` : null;
  if (open && seen !== key) {
    setSeen(key);
    const seed =
      templates[0]?.body?.trim() ||
      rules.find((r) => r.smsContent?.trim())?.smsContent?.trim() ||
      DEFAULT_SMS;
    setLoanId(presetLoanId ?? '');
    setTemplateId(templates[0]?.id ?? '');
    setGatewayId(gateways.find((g) => g.status === 'Active')?.id ?? gateways[0]?.id ?? '');
    setMessage(seed);
    setError('');
  }
  if (!open) return null;

  const loan = loanId ? refs.loans.get(loanId) : undefined;
  const cust = loan ? refs.customers.get(loan.customerId) : undefined;
  const preview = loanId ? renderCommPreviewForLoan(message, loanId) : message;
  const parts = Math.max(1, Math.ceil(preview.length / 160));

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    if (!id) return;
    if (id.startsWith('rule:')) {
      const rule = rules.find((r) => r.id === id.slice(5));
      if (rule?.smsContent) setMessage(rule.smsContent);
      return;
    }
    const tpl = templates.find((t) => t.id === id);
    if (tpl?.body) setMessage(tpl.body);
  };

  const submit = () => {
    setError('');
    if (!loanId) return setError('Select the loan account.');
    if (!message.trim()) return setError('SMS message is required.');
    try {
      const log = simulateAdhocCommunication({
        channel: 'SMS',
        loanId,
        message: message.trim(),
        gatewayId: gatewayId || undefined,
      });
      toast.success('SMS sent (simulated)', `${log.borrowerName} · ${log.status} · ${refs.loanAccount(loanId)}`);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Modal
      open
      size="lg"
      title="Send SMS"
      subtitle="Simulated borrower SMS — logged in Unified Communication Log (no real gateway send)"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={submit}>
            <Send size={14} /> Send SMS
          </button>
        </>
      }
    >
      <div className="space-y-3.5">
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span><b>SIMULATION:</b> No real SMS is delivered. The dispatch is stored locally for demo / audit trail.</span>
        </div>

        {presetLoanId ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
            <div className="font-medium text-navy-800">{loan?.accountNo} · {refs.loanCustomer(loanId)}</div>
            {loan && (
              <div className="mt-1 grid gap-x-6 sm:grid-cols-4">
                <KV label="Mobile">{cust?.phone || '—'}</KV>
                <KV label="Outstanding">{formatBDT(loan.outstanding)}</KV>
                <KV label="Overdue">{formatBDT(loan.overdue)}</KV>
                <KV label="DPD">{loan.dpd}</KV>
              </div>
            )}
          </div>
        ) : (
          <LoanPicker value={loanId} onChange={setLoanId} required />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">SMS template</label>
            <SearchableSelect
              value={templateId}
              onChange={applyTemplate}
              options={templateOptions}
              placeholder="Custom message"
              allowEmpty={false}
              searchThreshold={0}
            />
          </div>
          <div>
            <label className="label">SMS gateway</label>
            <SearchableSelect
              value={gatewayId}
              onChange={setGatewayId}
              options={gateways.map((g) => ({ value: g.id, label: `${g.name}${g.status !== 'Active' ? ` (${g.status})` : ''}` }))}
              placeholder="Default active gateway"
              searchThreshold={0}
            />
          </div>
        </div>

        <div>
          <label className="label">
            Message template <span className="text-red-500">*</span>
          </label>
          <p className="mb-1.5 text-[11px] leading-snug text-slate-500">
            Tags like <code className="rounded bg-slate-100 px-1">{'{{customerName}}'}</code> are placeholders — they are replaced automatically before send (see preview below).
          </p>
          <textarea
            rows={4}
            className="input font-mono text-xs"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setTemplateId('');
            }}
            placeholder="Type SMS content… Use {{customerName}}, {{accountNo}}, {{overdueAmount}}, etc."
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Template {message.length} chars · Final SMS ~{preview.length} chars · ~{parts} part{parts === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between font-semibold text-navy-900">
            <span className="inline-flex items-center gap-1.5"><MessageSquare size={13} /> Final SMS (what the borrower sees)</span>
            <StatusBadge status="SIMULATED" />
          </div>
          <p className="whitespace-pre-line text-[13px] leading-relaxed text-slate-800">{preview || '—'}</p>
        </div>

        {error && <Banner tone="danger">{error}</Banner>}
      </div>
    </Modal>
  );
}
