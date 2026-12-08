import { useMemo } from 'react';
import { Bell, Bot, CheckCircle2, MessageSquare, PhoneCall, Play, Radio, ShieldAlert, Square } from 'lucide-react';
import { BarChartCard, DonutChartCard } from '../../components/charts/Charts';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, MiniTable, Section, useAct, useConfirm } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { summarizeBotDashboard } from '../../services/botEngine';
import { startSimulatedCampaign, stopSimulatedCampaign } from '../../services/botOps';
import { formatDateTime } from '../../utils/format';
import { BotAssistant } from './BotAssistant';

export function BotDashboardTab({ onOpenTab }: { onOpenTab: (tab: string) => void }) {
  const campaigns = useCollection('bot_campaigns');
  const callLogs = useCollection('bot_call_logs');
  const reminders = useCollection('reminders');
  const scores = useCollection('repayment_scores');
  const notifications = useCollection('notifications');
  const act = useAct();
  const confirm = useConfirm();

  const summary = useMemo(
    () => summarizeBotDashboard(campaigns, callLogs, reminders, scores),
    [campaigns, callLogs, reminders, scores],
  );

  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const recentCampaigns = useMemo(
    () => [...campaigns].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 6),
    [campaigns],
  );

  const handleStop = async (id: string, name: string) => {
    const r = await confirm({
      title: 'Stop simulated campaign?',
      message: `Campaign "${name}" will be stopped. No real phone calls or SMS messages are affected.`,
      confirmLabel: 'Stop campaign',
      danger: true,
      remarks: { label: 'Reason (optional)' },
    });
    if (r === null) return;
    act(() => stopSimulatedCampaign(id, r), 'Simulated campaign stopped');
  };

  return (
    <div className="space-y-4">
      <Banner
        tone="info"
        title="Simulated AI BOT & Notification Engine — No Real Call or SMS Is Ever Sent"
        action={
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('voice')}>
              <PhoneCall size={14} /> Voice campaigns
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('sms')}>
              <MessageSquare size={14} /> SMS campaigns
            </button>
          </div>
        }
      >
        All voice BOT calls, Bangla/English scripts, call outcomes, SMS dispatches, repayment probability scores, and AI SMS suggestions in this module are locally simulated in your browser for simulation and audited in LocalStorage.
      </Banner>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Simulated campaigns"
          value={summary.totalCampaigns}
          hint={`${summary.voiceCampaigns} Voice · ${summary.smsCampaigns} SMS · ${summary.runningCampaigns} Running`}
          icon={Bot}
          accent="navy"
          onClick={() => onOpenTab('voice')}
        />
        <StatCard
          label="Simulated BOT answer rate"
          value={`${summary.answerRatePct}%`}
          hint={`${summary.answeredCalls} answered / ${summary.totalSimulatedCalls} simulated calls`}
          icon={PhoneCall}
          accent="emerald"
          onClick={() => onOpenTab('outcomes')}
        />
        <StatCard
          label="Commitment (PTP) rate"
          value={`${summary.commitmentRatePct}%`}
          hint={`${summary.commitmentCalls} commitment(s) on answered calls`}
          icon={CheckCircle2}
          accent="sky"
          onClick={() => onOpenTab('outcomes')}
        />
        <StatCard
          label="Simulated SMS delivery"
          value={`${summary.smsDeliveryRatePct}%`}
          hint={`${summary.smsDelivered} / ${summary.totalSimulatedSms} simulated SMS`}
          icon={MessageSquare}
          accent="violet"
          onClick={() => onOpenTab('sms')}
        />
        <StatCard
          label="Unread alerts"
          value={unreadNotifs}
          hint={`${scores.length} loans scored`}
          icon={Bell}
          accent={unreadNotifs > 0 ? 'amber' : 'emerald'}
          onClick={() => onOpenTab('notifications')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <DonutChartCard
          title="Simulated voice call outcome distribution"
          subtitle="Across all voice BOT attempts"
          data={summary.outcomeDistribution}
        />
        <BarChartCard
          title="Bangla vs English BOT performance"
          subtitle="Simulated calls, answered & commitments"
          data={summary.languageBreakdown}
          xKey="language"
          series={[
            { key: 'total', label: 'Simulated calls', color: '#64748b' },
            { key: 'answered', label: 'Answered', color: '#0ea5e9' },
            { key: 'commitments', label: 'Commitments', color: '#10b981' },
          ]}
        />
        <DonutChartCard
          title="Repayment probability distribution"
          subtitle="Live overdue portfolio (simulated)"
          data={summary.probabilityBands}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-3">
        <div className="2xl:col-span-2">
          <Section
            title="Recent simulated campaigns"
            subtitle="Start, monitor or stop simulated voice & SMS campaigns"
            action={
              <button className="text-xs font-medium text-navy-600 hover:underline" onClick={() => onOpenTab('outcomes')}>
                View call outcome history
              </button>
            }
          >
            <MiniTable
              rows={recentCampaigns}
              empty="No campaigns created yet."
              cols={[
                {
                  header: 'Campaign',
                  cell: (c) => (
                    <div>
                      <div className="font-medium text-slate-800">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.channel} · {c.language ?? 'English'} · DPD {c.minDpd}–{c.maxDpd >= 9999 ? '∞' : c.maxDpd}
                      </div>
                    </div>
                  ),
                },
                { header: 'Targets', right: true, cell: (c) => `${c.sent}/${c.totalTargets}` },
                { header: 'Delivered / Ans.', right: true, cell: (c) => `${c.delivered} (${c.failed} failed)` },
                { header: 'Scheduled', cell: (c) => formatDateTime(c.scheduledAt) },
                { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
                {
                  header: 'Action',
                  right: true,
                  cell: (c) => (
                    <div className="flex justify-end gap-1">
                      {c.status === 'Running' ? (
                        <>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => act(() => startSimulatedCampaign(c.id, true), 'Simulation wave completed (simulated)')}
                          >
                            <Radio size={13} /> Complete
                          </button>
                          <button
                            className="btn btn-secondary btn-sm text-red-600"
                            onClick={() => handleStop(c.id, c.name)}
                          >
                            <Square size={13} /> Stop
                          </button>
                        </>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => act(() => startSimulatedCampaign(c.id, false), 'Simulated campaign started')}
                        >
                          <Play size={13} /> Start
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </Section>
        </div>

        <div className="space-y-4">
          <BotAssistant />
          <div className="card p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-navy-900">
              <ShieldAlert size={15} className="text-amber-600" /> Simulation Compliance Notice
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              Gateway credentials, IVR scripts, and repayment scores operate in an isolated LocalStorage sandbox. Never treat simulated campaign counts as actual telecom delivery.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
