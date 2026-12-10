import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Handshake } from 'lucide-react';
import type { BorrowerSentiment, Ptp, PtpConfidence } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, KV, LoanPicker, Section, useRmData } from '../../components/rm/ui';
import { useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { createPtp } from '../../services/rmOps';
import { PAYMENT_MODES, PTP_CONFIDENCE, SENTIMENTS, isOpenPtp } from '../../services/rmEngine';
import { addDays, formatBDT, formatDate, formatDateTime, todayISO } from '../../utils/format';
import { NO_BALANCE_NOTE } from './PtpModals';

export function NewPtpTab() {
  const data = useRmData();
  const refs = useRefs();
  const toast = useToast();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = todayISO();
  const [loanId, setLoanId] = useState(params.get('loan') ?? '');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(addDays(today, 3));
  const [mode, setMode] = useState('Cash');
  const [confidence, setConfidence] = useState<PtpConfidence>('Medium');
  const [sentiment, setSentiment] = useState<BorrowerSentiment>('Cooperative');
  const [rmId, setRmId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Ptp | null>(null);

  const loan = loanId ? refs.loans.get(loanId) : undefined;
  const openPtps = data.ptps.filter((p) => p.loanId === loanId && isOpenPtp(p));
  const history = data.ptps.filter((p) => p.loanId === loanId);
  const kept = history.filter((p) => p.status === 'Kept' || p.status === 'Partially Kept').length;
  const broken = history.filter((p) => p.status === 'Broken').length;
  const calls = data.calls.filter((c) => c.loanId === loanId).sort((a, b) => (a.callDate < b.callDate ? 1 : -1)).slice(0, 3);
  const suggested = loan ? Math.max(1000, Math.round(Math.min(loan.overdue || loan.outstanding * 0.1, loan.outstanding) / 1000) * 1000) : 0;

  const reset = () => { setAmount(''); setDate(addDays(today, 3)); setRemarks(''); setError(''); setSaved(null); setLoanId(''); if (params.get('loan')) { const n = new URLSearchParams(params); n.delete('loan'); setParams(n, { replace: true }); } };
  const pick = (id: string) => { setLoanId(id); setError(''); setRmId(''); };

  const submit = () => {
    setError('');
    try {
      const p = createPtp({ loanId, rmId: rmId || undefined, promisedAmount: Number(amount), promisedDate: date, mode, confidence, sentiment, remarks });
      toast.success('Promise recorded', `${formatBDT(p.promisedAmount)} expected ${formatDate(p.promisedDate)}. Supervisor notified.`);
      setSaved(p);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (saved) {
    return (
      <div className="card mx-auto max-w-xl p-6 text-center">
        <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
        <h3 className="mt-2 text-lg font-semibold text-navy-900">Promise-to-pay recorded</h3>
        <p className="mt-1 text-sm text-slate-600">{saved.id} · {refs.loanAccount(saved.loanId)} · {refs.loanCustomer(saved.loanId)}</p>
        <p className="text-sm text-slate-600">{formatBDT(saved.promisedAmount)} expected by {formatDate(saved.promisedDate)} via {saved.mode}</p>
        <p className="mt-2 text-xs text-slate-500">{NO_BALANCE_NOTE}</p>
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          A <b>supervisor pop-up</b> was sent. Open / switch to a <b>Supervisor</b> login (e.g. Md. Anisur Rahman) to see the centered overlay — RMs do not see that pop-up.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button className="btn btn-secondary" onClick={reset}>Record another</button>
          <button className="btn btn-primary" onClick={() => nav('/ptp-calls?tab=list')}>View PTP list</button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="card p-5 lg:col-span-3">
        <div className="mb-3 flex items-center gap-2"><Handshake size={18} className="text-navy-700" /><h3 className="section-title">Record new promise-to-pay</h3></div>
        <Banner className="mb-4" title="A promise is not a payment">{NO_BALANCE_NOTE}</Banner>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2"><LoanPicker value={loanId} onChange={pick} required label="Loan account / borrower" /></div>
          <div>
            <label className="label">Promised amount (৳) <span className="text-red-500">*</span></label>
            <input type="number" className="input" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={suggested ? `e.g. ${suggested}` : ''} />
            {loan && <p className="mt-1 text-[11px] text-slate-500">Outstanding {formatBDT(loan.outstanding)} · overdue {formatBDT(loan.overdue)}</p>}
          </div>
          <div><label className="label">Expected payment date <span className="text-red-500">*</span></label><input type="date" className="input" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><label className="label">Payment mode <span className="text-red-500">*</span></label><select className="input" value={mode} onChange={(e) => setMode(e.target.value)}>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</select></div>
          <div>
            <label className="label">Recovery Manager</label>
            <SearchableSelect
              value={rmId}
              onChange={setRmId}
              placeholder={loan ? `Loan’s RM – ${refs.rmName(loan.rmId)}` : 'Loan’s assigned RM'}
              options={data.rms.filter((r) => r.status === 'Active').map((r) => ({ value: r.id, label: r.name }))}
            />
          </div>
          <div><label className="label">Confidence level <span className="text-red-500">*</span></label><select className="input" value={confidence} onChange={(e) => setConfidence(e.target.value as PtpConfidence)}>{PTP_CONFIDENCE.map((c) => <option key={c}>{c}</option>)}</select><p className="mt-1 text-[11px] text-slate-500">How sure is the RM that the borrower will pay?</p></div>
          <div>
            <label className="label">Borrower sentiment <span className="text-red-500">*</span></label>
            <SearchableSelect
              allowEmpty={false}
              value={sentiment}
              onChange={(v) => setSentiment(v as BorrowerSentiment)}
              options={SENTIMENTS.map((c) => ({ value: c, label: c }))}
              placeholder="Sentiment"
            />
          </div>
          <div className="sm:col-span-2"><label className="label">RM notes</label><textarea className="input" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="What did the borrower say? Source of funds, conditions, who will pay…" /></div>
        </div>
        {error && <Banner tone="danger" className="mt-3">{error}</Banner>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn btn-secondary" onClick={reset}>Clear</button>
          <button className="btn btn-primary" onClick={submit}>Record promise</button>
        </div>
      </div>

      <div className="space-y-4 lg:col-span-2">
        <Section title="Selected loan" subtitle={loan ? undefined : 'Pick a loan to see its position'}>
          {loan ? (
            <div>
              <div className="mb-1 font-medium text-navy-800">{loan.accountNo}</div>
              <div className="mb-2 text-xs text-slate-500">{refs.loanCustomer(loan.id)} · {refs.branchName(loan.branchId)}</div>
              <KV label="Outstanding">{formatBDT(loan.outstanding)}</KV>
              <KV label="Overdue">{formatBDT(loan.overdue)}</KV>
              <KV label="DPD · class">{loan.dpd} · <StatusBadge status={loan.classification} /></KV>
              <KV label="Assigned RM">{refs.rmName(loan.rmId)}</KV>
              <KV label="Promise history">{kept} kept · {broken} broken · {openPtps.length} open</KV>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No loan selected.</p>
          )}
        </Section>
        {openPtps.length > 0 && (
          <Banner tone="warning" title={`${openPtps.length} open promise(s) already exist on this loan`}>
            {openPtps.map((p) => <div key={p.id}>{p.id}: {formatBDT(p.promisedAmount)} on {formatDate(p.promisedDate)} ({p.status})</div>)}
          </Banner>
        )}
        {calls.length > 0 && (
          <Section title="Recent calls">
            <ul className="space-y-2 text-xs">
              {calls.map((c) => <li key={c.id} className="rounded-md border border-slate-200 p-2"><div className="flex items-center justify-between"><span className="text-slate-500">{formatDateTime(c.callDate)}</span><StatusBadge status={c.outcome} /></div><div className="mt-1 text-slate-700">{c.notes}</div></li>)}
            </ul>
          </Section>
        )}
      </div>
    </div>
  );
}
