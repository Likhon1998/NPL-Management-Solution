import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertOctagon, AlertTriangle, CheckCheck, CheckCircle2, Info, Trash2 } from 'lucide-react';
import { DetailDrawer } from '../modals/DetailDrawer';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { removeRecord, updateRecord } from '../../services/repository';
import { notificationVisibleTo } from '../../services/supervisorNotify';
import { timeAgo } from '../../utils/format';
import { EmptyState } from '../common/States';
import { cn } from '../../utils/cn';
import type { AppNotification } from '../../types';

const ICONS: Record<AppNotification['type'], { icon: typeof Info; cls: string }> = {
  Info: { icon: Info, cls: 'bg-sky-100 text-sky-700' },
  Warning: { icon: AlertTriangle, cls: 'bg-amber-100 text-amber-700' },
  Critical: { icon: AlertOctagon, cls: 'bg-red-100 text-red-700' },
  Success: { icon: CheckCircle2, cls: 'bg-emerald-100 text-emerald-700' },
};

export function NotificationDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, persona } = useAuth();
  const notifications = useCollection('notifications');
  const navigate = useNavigate();
  const visible = useMemo(
    () => notifications.filter((n) => notificationVisibleTo(n, user, persona)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [notifications, user, persona],
  );
  const sorted = visible;
  const unread = visible.filter((n) => !n.read).length;

  const markAll = () => visible.filter((n) => !n.read).forEach((n) => updateRecord('notifications', n.id, { read: true }, { silent: true }));

  return (
    <DetailDrawer
      open={open}
      onClose={onClose}
      width="md"
      title="Notifications"
      subtitle={`${unread} unread · ${notifications.length} total`}
      footer={
        <>
          <button className="btn btn-secondary btn-sm" onClick={() => { onClose(); navigate('/ai-notifications?tab=notifications'); }}>
            Open notification centre
          </button>
          <button className="btn btn-primary btn-sm" disabled={unread === 0} onClick={markAll}>
            <CheckCheck size={14} /> Mark all read
          </button>
        </>
      }
    >
      {sorted.length === 0 ? (
        <EmptyState title="You're all caught up" message="New alerts from the scheduler and workflows will appear here." />
      ) : (
        <ul className="-mx-2 space-y-1">
          {sorted.map((n) => {
            const I = ICONS[n.type];
            const Icon = I.icon;
            return (
              <li key={n.id} className={cn('group flex items-start gap-3 rounded-lg px-2 py-2.5', !n.read && 'bg-navy-50/70')}>
                <button
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  onClick={() => {
                    if (!n.read) updateRecord('notifications', n.id, { read: true }, { silent: true });
                    onClose();
                    navigate(n.route);
                  }}
                >
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', I.cls)}>
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                      {n.title}
                      {!n.read && <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-600">{n.message}</span>
                    <span className="mt-1 block text-[11px] text-slate-400">
                      {n.source} · {timeAgo(n.createdAt)}
                    </span>
                  </span>
                </button>
                <button className="btn-icon h-7 w-7 opacity-0 transition group-hover:opacity-100" aria-label="Dismiss notification" onClick={() => removeRecord('notifications', n.id, { silent: true })}>
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </DetailDrawer>
  );
}
