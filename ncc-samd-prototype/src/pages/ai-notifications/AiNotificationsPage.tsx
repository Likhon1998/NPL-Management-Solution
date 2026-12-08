import { useSearchParams } from 'react-router-dom';
import { Bell, Bot, Brain, History, LayoutDashboard, MessageSquare, PhoneCall, Sparkles } from 'lucide-react';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { useCollection } from '../../hooks/useData';
import { updateRecord } from '../../services/repository';
import { useToast } from '../../hooks/useToast';
import { BotDashboardTab } from './BotDashboardTab';
import { BotCampaignsManager } from './BotCampaignsManager';
import { RepaymentProbabilityTab } from './RepaymentProbabilityTab';
import { CallOutcomeHistoryTab } from './CallOutcomeHistoryTab';
import { NotificationCenterTab } from './NotificationCenterTab';
import { InsightsTab } from './InsightsTab';

export function AiNotificationsPage() {
  const notifications = useCollection('notifications');
  const campaigns = useCollection('bot_campaigns');
  const callLogs = useCollection('bot_call_logs');
  const scores = useCollection('repayment_scores');
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const unread = notifications.filter((n) => !n.read);
  const voiceCount = campaigns.filter((c) => c.channel === 'BOT Call').length;
  const smsCount = campaigns.filter((c) => c.channel === 'SMS').length;

  // Preserve compatibility with legacy ?tab=center or ?tab=campaigns links
  const rawTab = params.get('tab');
  const openTab = (tab: string) => setParams({ tab });

  return (
    <ModulePage
      moduleKey="ai-notifications"
      actions={
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-secondary btn-sm" onClick={() => openTab('voice')}>
            <Bot size={14} /> Voice BOT ({voiceCount})
          </button>
          <button
            className="btn btn-secondary btn-sm"
            disabled={unread.length === 0}
            onClick={() => {
              unread.forEach((n) => updateRecord('notifications', n.id, { read: true }, { silent: true }));
              toast.success('All notifications marked as read', `${unread.length} updated`);
            }}
          >
            Mark all as read ({unread.length})
          </button>
        </div>
      }
    >
      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'AI BOT Dashboard', icon: LayoutDashboard },
          { key: 'voice', label: 'Voice Call Campaigns', icon: PhoneCall, count: voiceCount },
          { key: 'sms', label: 'SMS Campaigns', icon: MessageSquare, count: smsCount },
          { key: 'probability', label: 'Repayment Probability', icon: Brain, count: scores.length },
          { key: 'outcomes', label: 'Call Outcome History', icon: History, count: callLogs.length },
          { key: 'notifications', label: 'Notification Centre', icon: Bell, count: unread.length },
          { key: 'insights', label: 'AI Risk & Assistant', icon: Sparkles },
        ]}
        fallback={rawTab === 'center' ? 'notifications' : rawTab === 'campaigns' ? 'voice' : 'dashboard'}
        panels={{
          dashboard: <BotDashboardTab onOpenTab={openTab} />,
          voice: <BotCampaignsManager channel="BOT Call" />,
          sms: <BotCampaignsManager channel="SMS" />,
          probability: <RepaymentProbabilityTab />,
          outcomes: <CallOutcomeHistoryTab />,
          notifications: <NotificationCenterTab />,
          insights: <InsightsTab />,
        }}
      />
    </ModulePage>
  );
}
