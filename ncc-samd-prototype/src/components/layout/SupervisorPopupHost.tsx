import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AppNotification } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { updateRecord } from '../../services/repository';
import { getAll } from '../../services/storage';
import {
  isSupervisorPersona,
  notificationVisibleTo,
  pendingSupervisorPopups,
  subscribeSupervisorPopups,
} from '../../services/supervisorNotify';
import { SupervisorPopupModal } from './SupervisorPopupModal';

const REOPEN_WINDOW_MS = 30 * 60 * 1000;

/** When an RM just recorded activity, switching into Supervisor should still surface that alert. */
function reopenLatestSupervisorAlert() {
  const cutoff = Date.now() - REOPEN_WINDOW_MS;
  const latest = getAll('notifications')
    .filter(
      (n) =>
        (n.audience === 'Supervisor' || n.source === 'RM Activity' || n.popup) &&
        n.createdAt &&
        new Date(n.createdAt).getTime() >= cutoff,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest || !latest.popupDismissed) return;
  updateRecord('notifications', latest.id, { popupDismissed: false }, { silent: true });
}

/**
 * Centered modal for supervisor RM-activity alerts.
 * Listens same-tab + other same-browser tabs so a parked Supervisor dashboard
 * opens the overlay the moment an RM records a PTP.
 */
export function SupervisorPopupHost() {
  const { user, persona, isAuthenticated } = useAuth();
  const notifications = useCollection('notifications');
  const navigate = useNavigate();
  const [live, setLive] = useState<AppNotification[]>([]);
  const wasSupervisor = useRef(false);

  const canShow = isAuthenticated && isSupervisorPersona(persona);

  useEffect(() => {
    return subscribeSupervisorPopups((n) => {
      setLive((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
    });
  }, []);

  useEffect(() => {
    if (canShow && !wasSupervisor.current) reopenLatestSupervisorAlert();
    wasSupervisor.current = canShow;
  }, [canShow]);

  useEffect(() => {
    setLive((prev) =>
      prev.filter((n) => {
        const stored = notifications.find((x) => x.id === n.id);
        return !stored || !stored.popupDismissed;
      }),
    );
  }, [notifications]);

  const fromStore = useMemo(() => {
    if (!canShow) return [] as AppNotification[];
    return pendingSupervisorPopups(notifications, user, persona);
  }, [notifications, canShow, user, persona]);

  const queue = useMemo(() => {
    if (!canShow) return [] as AppNotification[];
    const map = new Map<string, AppNotification>();
    for (const n of [...live, ...fromStore]) {
      if (!notificationVisibleTo(n, user, persona)) continue;
      if (n.popupDismissed) continue;
      map.set(n.id, n);
    }
    return [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [live, fromStore, canShow, user, persona]);

  const current = queue[0];
  if (!canShow || !current) return null;

  const dismiss = (markRead: boolean) => {
    setLive((prev) => prev.filter((n) => n.id !== current.id));
    updateRecord(
      'notifications',
      current.id,
      { popupDismissed: true, ...(markRead ? { read: true } : {}) },
      { silent: true },
    );
  };

  return (
    <SupervisorPopupModal
      current={current}
      remaining={Math.max(0, queue.length - 1)}
      onDismiss={() => dismiss(false)}
      onView={() => {
        dismiss(true);
        navigate(current.route || '/rm-performance?tab=dashboard');
      }}
    />
  );
}
