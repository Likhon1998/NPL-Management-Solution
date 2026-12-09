import { useState } from 'react';
import { PhoneCall } from 'lucide-react';
import type { BorrowerSentiment, CallLog, CallOutcome, CallSchedule, PtpConfidence } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Modal } from '../../components/modals/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AttachmentPicker, Banner, KV, LoanPicker } from '../../components/rm/ui';
import type { AttachmentDraft } from '../../utils/files';
import { useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { recordCall } from '../../services/rmOps';
import { CALL_OUTCOMES, PAYMENT_MODES, PTP_CONFIDENCE, SENTIMENTS } from '../../services/rmEngine';
import { addDays, formatBDT, formatDateTime, todayISO } from '../../utils/format';
import { NO_BALANCE_NOTE } from './PtpModals';

/** Date → value for <input type="datetime-local"> in local time. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const OUTCOME_HELP: Record<CallOutcome, string> = {
  Commitment: 'The borrower agreed to pay. You can record a promise-to-pay from this call.',
  'Callback Requested': 'The borrower asked to be called again. A follow-up call is scheduled automatically.',
  'No Response': 'Nobody answered. Duration is recorded as zero.',
  Refused: 'The borrower refused to pay or to discuss.',
  'Wrong Number': 'The number does not belong to the borrower. A task to verify contact details is created.',
  Other: 'Any other result – explain in the notes.',
};

/** Record a call – either the outcome of a scheduled call or an ad-hoc call. */
export function RecordCallModal({ open, schedule, presetLoanId, onClose }: { open: boolean; schedule?: CallSchedule | null; presetLoanId?: string; onClose: () => void }) {
  const refs = useRefs();
  const toast = useToast();
  const today = todayISO();
  const [loanId, setLoanId] = useState('');
  const [when, setWhen] = useState('');
  const [direction, setDirection] = useState<CallLog['direction']>('Outbound');
  const [outcome, setOutcome] = useState<CallOutcome | ''>('');
  const [duration, setDuration] = useState('');
  const [sentiment, setSentiment] = useState<BorrowerSentiment | ''>('');
  const [notes, setNotes] = useState('');
  const [callback, setCallback] = useState('');
  const [makePtp, setMakePtp] = useState(false);
  const [pAmount, setPAmount] = useState('');
  const [pDate, setPDate] = useState('');
  const [pMode, setPMode] = useState('Cash');
  const [pConf, setPConf] = useState<PtpConfidence>('Medium');
  const [recording, setRecording] = useState<AttachmentDraft[]>([]);
  const [error, setError] = useState('');
  const [seen, setSeen] = useState<string | null>(null);

  const key = open ? `${schedule?.id ?? 'adhoc'}:${presetLoanId ?? ''}` : null;
  if (open && seen !== key) {
    setSeen(key);
    setLoanId(schedule?.loanId ?? presetLoanId ?? '');
    setWhen(toLocalInput(new Date(Date.now() - 60_000)));
    setDirection('Outbound'); setOutcome(''); setDuration(''); setSentiment(''); setNotes('');
    setCallback(toLocalInput(new Date(new Date(`${addDays(today, 1)}T10:00:00`))));
    setMakePtp(false); setPAmount(''); setPDate(addDays(today, 3)); setPMode('Cash'); setPConf('Medium'); setRecording([]); setError('');
  }
  if (!open) return null;
  const loan = loanId ? refs.loans.get(loanId) : undefined;
  const noTalk = outcome === 'No Response' || outcome === 'Wrong Number';

  const submit = () => {
    setError('');
    if (!loanId) return setError('Select the loan account.');
    if (!outcome) return setError('Select the call outcome.');
    try {
      const r = recordCall({
        scheduleId: schedule?.id,
        loanId,
        callDate: new Date(when).toISOString(),
        direction,
        outcome,
        durationSec: noTalk ? 0 : Number(duration),
        notes,
        sentiment: sentiment || undefined,
        callbackAt: outcome === 'Callback Requested' ? new Date(callback).toISOString() : undefined,
        ptp: outcome === 'Commitment' && makePtp ? { promisedAmount: Number(pAmount), promisedDate: pDate, mode: pMode, confidence: pConf } : undefined,
        recording: recording[0] ?? null,
      });
      const extra = [r.ptp ? `PTP ${r.ptp.id} recorded (${formatBDT(r.ptp.promisedAmount)} – balance unchanged)` : '', r.followUp ? `follow-up call scheduled ${formatDateTime(r.followUp.scheduledFor)}` : '', outcome === 'Wrong Number' ? 'verification task created' : ''].filter(Boolean).join(' · ');
      toast.success('Call recorded', extra || `${outcome} – ${refs.loanAccount(loanId)}`);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Modal
      open
      size="lg"
      title={schedule ? 'Record call outcome' : 'Log a call'}
      subtitle={schedule ? `Scheduled ${formatDateTime(schedule.scheduledFor)} · ${schedule.purpose}` : 'Record a call that has already taken place'}
      onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit}><PhoneCall size={14} /> Save call</button></>}
    >
      <div className="grid gap-3.5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {schedule || presetLoanId ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
              <div className="font-medium text-navy-800">{loan?.accountNo} · {refs.loanCustomer(loanId)}</div>
              {loan && <div className="mt-1 grid gap-x-6 sm:grid-cols-3"><KV label="Outstanding">{formatBDT(loan.outstanding)}</KV><KV label="Overdue">{formatBDT(loan.overdue)}</KV><KV label="DPD">{loan.dpd}</KV></div>}
            </div>
          ) : (
            <LoanPicker value={loanId} onChange={setLoanId} required />
          )}
        </div>
        <div><label className="label">Call date & time <span className="text-red-500">*</span></label><input type="datetime-local" className="input" value={when} max={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} /></div>
        <div><label className="label">Direction</label><select className="input" value={direction} onChange={(e) => setDirection(e.target.value as CallLog['direction'])}><option>Outbound</option><option>Inbound</option></select></div>
        <div className="sm:col-span-2">
          <label className="label">Call outcome <span className="text-red-500">*</span></label>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Call outcome">
            {CALL_OUTCOMES.map((o) => (
              <button key={o} type="button" role="radio" aria-checked={outcome === o} onClick={() => setOutcome(o)} className={`rounded-full border px-3 py-1 text-xs font-medium transition ${outcome === o ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400'}`}>{o}</button>
            ))}
          </div>
          {outcome && <p className="mt-1.5 text-[11px] text-slate-500">{OUTCOME_HELP[outcome]}</p>}
        </div>
        {!noTalk && <div><label className="label">Duration (seconds) <span className="text-red-500">*</span></label><input type="number" className="input" min={1} value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="e.g. 180" /></div>}
        <div>
          <label className="label">Borrower sentiment</label>
          <SearchableSelect
            value={sentiment}
            onChange={(v) => setSentiment(v as BorrowerSentiment | '')}
            placeholder="Not assessed"
            options={SENTIMENTS.map((s) => ({ value: s, label: s }))}
          />
        </div>
        <div className="sm:col-span-2"><label className="label">Call notes <span className="text-red-500">*</span></label><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was discussed and agreed?" /></div>

        {outcome === 'Callback Requested' && (
          <div className="sm:col-span-2 rounded-lg border border-sky-200 bg-sky-50 p-3">
            <label className="label">Call back on <span className="text-red-500">*</span></label>
            <input type="datetime-local" className="input max-w-xs" value={callback} min={when} onChange={(e) => setCallback(e.target.value)} />
            <p className="mt-1 text-[11px] text-sky-800">A follow-up call will be added to the Call Schedule.</p>
          </div>
        )}
        {outcome === 'Commitment' && (
          <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-800"><input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={makePtp} onChange={(e) => setMakePtp(e.target.checked)} /> Record a promise-to-pay from this call</label>
            {makePtp && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div><label className="label">Promised amount (৳) <span className="text-red-500">*</span></label><input type="number" className="input" min={1} value={pAmount} onChange={(e) => setPAmount(e.target.value)} /></div>
                <div><label className="label">Expected payment date <span className="text-red-500">*</span></label><input type="date" className="input" min={today} value={pDate} onChange={(e) => setPDate(e.target.value)} /></div>
                <div><label className="label">Payment mode</label><select className="input" value={pMode} onChange={(e) => setPMode(e.target.value)}>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</select></div>
                <div><label className="label">Confidence</label><select className="input" value={pConf} onChange={(e) => setPConf(e.target.value as PtpConfidence)}>{PTP_CONFIDENCE.map((c) => <option key={c}>{c}</option>)}</select></div>
                <p className="text-[11px] text-emerald-900 sm:col-span-2">{NO_BALANCE_NOTE}</p>
              </div>
            )}
          </div>
        )}
        <div className="sm:col-span-2"><AttachmentPicker kinds={['audio', 'video']} drafts={recording} onChange={setRecording} multiple={false} label="Call recording (optional file)" hint="Attach an audio file as a recording sample. It stays in this browser only; large files keep file details only." /></div>
        {error && <div className="sm:col-span-2"><Banner tone="danger">{error}</Banner></div>}
        {outcome && <div className="sm:col-span-2 flex items-center gap-2 text-[11px] text-slate-500">Outcome: <StatusBadge status={outcome} /></div>}
      </div>
    </Modal>
  );
}
