import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarPlus, Flame, Bell, ShieldAlert, Sparkles, Eye } from 'lucide-react';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection, useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { createRecord, pushNotification } from '../../services/repository';
import { isLiveLoan, riskScore } from '../../services/derived';
import { addDays, formatBDT, todayISO } from '../../utils/format';
import { BotAssistant } from './BotAssistant';
import { MoreVertical } from 'lucide-react';
import { assignedRmFilter } from '../../utils/rmFilter';

interface Insight {
  id: string;
  loanId: string;
  account: string;
  customer: string;
  dpd: number;
  overdue: number;
  brokenPtps: number;
  cover: number;
  hasCase: boolean;
  score: number;
  band: 'Critical' | 'High' | 'Medium' | 'Low';
  suggestion: string;
  rmId: string;
}

export function InsightsTab() {
  const loans = useCollection('loans');
  const ptps = useCollection('ptps');
  const collaterals = useCollection('collaterals');
  const cases = useCollection('legal_cases');
  const refs = useRefs();
  const toast = useToast();
  const navigate = useNavigate();

  const insights = useMemo<Insight[]>(() => {
    return loans
      .filter((l) => isLiveLoan(l) && l.dpd > 0)
      .map((l) => {
        const broken = ptps.filter((p) => p.loanId === l.id && p.status === 'Broken').length;
        const sec = collaterals.filter((c) => c.loanId === l.id && c.status === 'Held').reduce((s, c) => s + c.forcedSaleValue, 0);
        const cover = l.outstanding > 0 ? sec / l.outstanding : 9;
        const hasCase = cases.some((c) => c.loanId === l.id && c.status !== 'Closed');
        const score = riskScore(l, broken, cover);
        const band: Insight['band'] = score >= 75 ? 'Critical' : score >= 55 ? 'High' : score >= 35 ? 'Medium' : 'Low';
        let suggestion = 'Monitor – continue routine reminders';
        if (score >= 75 && !hasCase) suggestion = 'Escalate: issue legal notice and prepare suit filing';
        else if (broken >= 2) suggestion = 'Repeated broken PTPs – escalate to Head of Special Asset Management, stop accepting new PTPs';
        else if (cover < 1) suggestion = 'Security shortfall – request re-valuation / additional collateral';
        else if (l.dpd >= 60) suggestion = 'Schedule field visit within 3 days and negotiate settlement options';
        else if (l.dpd >= 30) suggestion = 'Trigger BOT call + SMS reminder, obtain fresh PTP';
        return { id: l.id, loanId: l.id, account: l.accountNo, customer: refs.loanCustomer(l.id), dpd: l.dpd, overdue: l.overdue, brokenPtps: broken, cover, hasCase, score, band, suggestion, rmId: l.rmId };
      })
      .sort((a, b) => b.score - a.score);
  }, [loans, ptps, collaterals, cases, refs]);

  const critical = insights.filter((i) => i.band === 'Critical').length;
  const high = insights.filter((i) => i.band === 'High').length;
  const atRisk = insights.filter((i) => i.band === 'Critical' || i.band === 'High').reduce((s, i) => s + i.overdue, 0);

  const columns: Column<Insight>[] = [
    { key: 'score', header: 'Risk', align: 'center', accessor: (i) => i.score, render: (i) => (
      <div className="flex items-center justify-center gap-2">
        <span className="w-6 text-right font-semibold tabular-nums">{i.score}</span>
        <StatusBadge status={i.band} />
      </div>
    ) },
    { key: 'account', header: 'Loan', accessor: (i) => `${i.account} ${i.customer}`, render: (i) => <div><div className="font-medium text-navy-800">{i.account}</div><div className="text-[11px] text-slate-500">{i.customer}</div></div> },
    { key: 'dpd', header: 'DPD', align: 'right' },
    { key: 'overdue', header: 'Overdue', align: 'right', accessor: (i) => i.overdue, render: (i) => formatBDT(i.overdue) },
    { key: 'brokenPtps', header: 'Broken PTPs', align: 'right' },
    { key: 'cover', header: 'Security cover', align: 'right', accessor: (i) => i.cover, render: (i) => (i.cover >= 9 ? 'Unsecured' : `${i.cover.toFixed(2)}x`) },
    { key: 'suggestion', header: 'Suggested action', render: (i) => <span className="text-xs text-slate-700">{i.suggestion}</span>, accessor: (i) => i.suggestion },
  ];
  const filters: FilterDef<Insight>[] = [
    { key: 'band', label: 'Risk band', options: ['Critical', 'High', 'Medium', 'Low'].map((v) => ({ value: v, label: v })), accessor: (i) => i.band },
    assignedRmFilter(refs.rms.values(), (i) => i.rmId),
  ];

  const scheduleVisit = (i: Insight) => {
    createRecord('visits', { loanId: i.loanId, rmId: i.rmId, visitDate: addDays(todayISO(), 2), purpose: 'AI-suggested recovery visit', outcome: '', notes: i.suggestion, gpsVerified: false, status: 'Planned' });
    toast.success('Visit planned', `Field visit scheduled for ${i.customer} in 2 days.`);
  };
  const raiseAlert = (i: Insight) => {
    pushNotification({ title: `Follow-up required: ${i.account}`, message: `${i.customer} – risk ${i.score} (${i.band}). ${i.suggestion}`, type: i.band === 'Critical' ? 'Critical' : 'Warning', route: '/loan-monitoring?tab=accounts', source: 'AI Insights' });
    toast.success('Alert raised', 'A notification was added to the notification centre.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
        <Sparkles size={14} className="mt-0.5 shrink-0" />
        <span><strong>Simulated AI.</strong> Risk scores and recommendations come from a transparent rule-based formula (DPD, broken PTPs, security cover, overdue ratio). No machine-learning model or external AI service is used.</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Loans monitored" value={insights.length} icon={ShieldAlert} accent="navy" hint="Live loans with DPD > 0" />
        <StatCard label="Critical risk" value={critical} icon={Flame} accent="red" />
        <StatCard label="High risk" value={high} icon={AlertTriangle} accent="amber" />
        <StatCard label="Overdue at high risk" value={formatBDT(atRisk)} icon={Bell} accent="violet" />
      </div>
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-3">
        <div className="2xl:col-span-2">
          <DataTable<Insight>
            data={insights}
            columns={columns}
            filters={filters}
            pageSize={8}
            exportName="ai_risk_insights"
            exportModule="AI BOT & Notifications"
            searchPlaceholder="Search loans, customers…"
            emptyTitle="No at-risk loans"
            onRowClick={(i) => navigate(`/loan-monitoring/loans/${i.loanId}`)}
            actions={(i) => (
              <div className="flex justify-end gap-0.5">
                <button className="btn-icon" title="Open loan" onClick={() => navigate(`/loan-monitoring/loans/${i.loanId}`)}><Eye size={16} /></button>
                <PopoverMenu
                  width={220}
                  items={[
                    { label: 'Plan field visit', icon: <CalendarPlus size={15} />, onClick: () => scheduleVisit(i) },
                    { label: 'Raise alert', icon: <Bell size={15} />, onClick: () => raiseAlert(i) },
                  ]}
                  trigger={({ toggle, ref }) => (
                    <button ref={ref} className="btn-icon" onClick={toggle} aria-label="More actions"><MoreVertical size={16} /></button>
                  )}
                />
              </div>
            )}
          />
        </div>
        <BotAssistant />
      </div>
    </div>
  );
}

