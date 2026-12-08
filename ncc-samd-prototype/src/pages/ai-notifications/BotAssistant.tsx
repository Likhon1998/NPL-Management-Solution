import { useEffect, useRef, useState } from 'react';
import { Bot, Send, User } from 'lucide-react';
import { getAll } from '../../services/storage';
import { isLiveLoan } from '../../services/derived';
import { portfolioSummary, rmStats } from '../../services/analytics';
import { formatBDT, formatDate, monthKey, todayISO } from '../../utils/format';
import { cn } from '../../utils/cn';

interface Msg {
  from: 'bot' | 'user';
  text: string;
}

const SUGGESTIONS = ['What is the NPL ratio?', 'Top 5 overdue loans', 'PTPs due today', 'Upcoming hearings', 'Best performing RM', 'How much was recovered?'];

/** Keyword-driven simulated assistant – answers from local sample data only. */
function answer(q: string): string {
  const s = q.toLowerCase();
  const loans = getAll('loans');
  const refs = (id: string) => getAll('customers').find((c) => c.id === id)?.name ?? id;
  if (/npl|non.?perform|classified/.test(s)) {
    const sum = portfolioSummary(loans);
    return `The NPL ratio is ${sum.nplRatio.toFixed(2)}% (${sum.classifiedCount} classified live loans, ${formatBDT(sum.nplOutstanding)} outstanding of ${formatBDT(sum.outstanding)} total).`;
  }
  if (/overdue|top|worst|highest/.test(s)) {
    const top = loans.filter(isLiveLoan).sort((a, b) => b.overdue - a.overdue).slice(0, 5);
    return 'Top 5 overdue loans:\n' + top.map((l, i) => `${i + 1}. ${l.accountNo} – ${refs(l.customerId)}: ${formatBDT(l.overdue)} (${l.dpd} DPD)`).join('\n');
  }
  if (/ptp|promise/.test(s)) {
    const t = todayISO();
    const due = getAll('ptps').filter((p) => p.status === 'Pending' && p.promisedDate <= t);
    if (!due.length) return 'No pending PTPs are due today or overdue.';
    return `${due.length} pending PTP(s) are due or overdue:\n` + due.slice(0, 5).map((p) => `• ${getAll('loans').find((l) => l.id === p.loanId)?.accountNo} – ${formatBDT(p.promisedAmount)} on ${formatDate(p.promisedDate)}`).join('\n');
  }
  if (/hearing|court|legal|case/.test(s)) {
    const t = todayISO();
    const up = getAll('legal_cases').filter((c) => c.status === 'Open' && c.nextHearingDate && c.nextHearingDate >= t).sort((a, b) => (a.nextHearingDate! < b.nextHearingDate! ? -1 : 1)).slice(0, 5);
    if (!up.length) return 'There are no upcoming hearings scheduled.';
    return 'Upcoming hearings:\n' + up.map((c) => `• ${c.caseNo} – ${c.court}, ${formatDate(c.nextHearingDate)}`).join('\n');
  }
  if (/rm|best|performer|manager|officer/.test(s)) {
    const stats = rmStats(getAll('rms'), loans, getAll('recoveries'), getAll('ptps'), getAll('visits'), monthKey(todayISO())).sort((a, b) => b.achievementPct - a.achievementPct);
    const b = stats[0];
    return b ? `${b.rm.name} leads with ${b.achievementPct.toFixed(0)}% target achievement (${formatBDT(b.achieved)} collected this month).` : 'No RM data available.';
  }
  if (/recover|collect|collection/.test(s)) {
    const recs = getAll('recoveries');
    const mk = monthKey(todayISO());
    const total = recs.reduce((a, r) => a + r.amount, 0);
    const month = recs.filter((r) => monthKey(r.date) === mk).reduce((a, r) => a + r.amount, 0);
    return `Total recovered to date: ${formatBDT(total)}. This month: ${formatBDT(month)}.`;
  }
  if (/hello|hi\b|help/.test(s)) return 'Hello! I can answer questions about NPL, overdue loans, PTPs, hearings, RM performance and recoveries using the sample data. Try a suggestion below.';
  return "I'm a simulated assistant and only understand a few topics: NPL ratio, overdue loans, PTPs, hearings, best RM and recoveries.";
}

export function BotAssistant() {
  const [msgs, setMsgs] = useState<Msg[]>([{ from: 'bot', text: 'Hi, I am the Recovery Assistant (simulated). Ask about the portfolio – answers come from the sample data in your browser.' }]);
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs]);

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    setMsgs((m) => [...m, { from: 'user', text }, { from: 'bot', text: answer(text) }]);
    setInput('');
  };

  return (
    <div className="card flex h-full min-h-[420px] flex-col">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-800 text-white"><Bot size={16} /></div>
        <div>
          <div className="text-sm font-semibold text-navy-900">Recovery Assistant</div>
          <div className="text-[11px] text-slate-500">Simulated · local data only</div>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" style={{ maxHeight: 380 }}>
        {msgs.map((m, i) => (
          <div key={i} className={cn('flex gap-2', m.from === 'user' && 'flex-row-reverse')}>
            <div className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full', m.from === 'bot' ? 'bg-navy-100 text-navy-700' : 'bg-sky-100 text-sky-700')}>
              {m.from === 'bot' ? <Bot size={13} /> : <User size={13} />}
            </div>
            <div className={cn('max-w-[85%] whitespace-pre-line rounded-lg px-3 py-2 text-xs', m.from === 'bot' ? 'bg-slate-100 text-slate-800' : 'bg-navy-800 text-white')}>{m.text}</div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="border-t border-slate-100 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:border-navy-300 hover:bg-navy-50" onClick={() => ask(s)}>{s}</button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
          <input className="input" placeholder="Ask about the portfolio…" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Ask the assistant" />
          <button className="btn btn-primary" type="submit" aria-label="Send"><Send size={14} /></button>
        </form>
      </div>
    </div>
  );
}
