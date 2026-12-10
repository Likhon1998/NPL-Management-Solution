/**
 * RM → Supervisor real-time activity notifications.
 * Writes an inbox item and broadcasts to the current tab + other same-browser tabs
 * so a Supervisor already on the dashboard gets the centered pop-up instantly.
 */
import type { AppNotification, RmActivityKind, RolePersona, User } from '../types';
import { getAll, getItem } from './storage';
import { pushNotification } from './repository';
import { resolveRolePersona } from './auth';
import { getActor } from './session';

export const SUPERVISOR_POPUP_EVENT = 'ncc-supervisor-popup';
export const SUPERVISOR_POPUP_CHANNEL = 'ncc-supervisor-popup-channel';

const SUPERVISOR_PERSONAS: RolePersona[] = ['Supervisor', 'Head Office', 'Administrator'];

let popupChannel: BroadcastChannel | null = null;

function getPopupChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!popupChannel) popupChannel = new BroadcastChannel(SUPERVISOR_POPUP_CHANNEL);
  return popupChannel;
}

export function isSupervisorPersona(persona: RolePersona): boolean {
  return SUPERVISOR_PERSONAS.includes(persona);
}

/** Whether the signed-in user should see this notification in Alerts / pop-ups. */
export function notificationVisibleTo(n: AppNotification, user: User | undefined, persona: RolePersona): boolean {
  const audience = n.audience ?? 'All';
  if (audience === 'All') return true;
  if (audience === 'Supervisor') return isSupervisorPersona(persona);
  if (audience === 'User') return Boolean(user && n.userId === user.id);
  return true;
}

export function supervisorUnread(notifications: AppNotification[], user: User | undefined, persona: RolePersona) {
  return notifications.filter((n) => !n.read && notificationVisibleTo(n, user, persona));
}

export function pendingSupervisorPopups(notifications: AppNotification[], user: User | undefined, persona: RolePersona) {
  if (!isSupervisorPersona(persona)) return [];
  return notifications
    .filter((n) => !n.popupDismissed && (n.popup || n.audience === 'Supervisor' || n.source === 'RM Activity') && notificationVisibleTo(n, user, persona))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function rmName(rmId?: string) {
  if (!rmId) return 'Recovery Manager';
  return getItem('rms', rmId)?.name ?? 'Recovery Manager';
}

function acct(loanId?: string) {
  if (!loanId) return '';
  return getItem('loans', loanId)?.accountNo ?? loanId;
}

export interface RmActivityNotifyInput {
  kind: RmActivityKind;
  title: string;
  message: string;
  type?: AppNotification['type'];
  route?: string;
  rmId?: string;
  loanId?: string;
  skipIfActorIsSupervisor?: boolean;
}

/** Same-tab CustomEvent + other-tab BroadcastChannel (same browser profile). */
export function broadcastPopup(n: AppNotification) {
  try {
    window.dispatchEvent(new CustomEvent(SUPERVISOR_POPUP_EVENT, { detail: n }));
  } catch {
    /* ignore */
  }
  try {
    getPopupChannel()?.postMessage(n);
  } catch {
    /* ignore */
  }
}

/** Subscribe to live supervisor pop-ups (this tab + other tabs). Returns unsubscribe. */
export function subscribeSupervisorPopups(handler: (n: AppNotification) => void): () => void {
  const onWindow = (e: Event) => {
    const n = (e as CustomEvent<AppNotification>).detail;
    if (n?.id) handler(n);
  };
  window.addEventListener(SUPERVISOR_POPUP_EVENT, onWindow);

  const channel = getPopupChannel();
  const onChannel = (e: MessageEvent<AppNotification>) => {
    if (e.data?.id) handler(e.data);
  };
  channel?.addEventListener('message', onChannel);

  return () => {
    window.removeEventListener(SUPERVISOR_POPUP_EVENT, onWindow);
    channel?.removeEventListener('message', onChannel);
  };
}

/**
 * Notify supervisors of an RM activity.
 * Creates a Supervisor-audience inbox item with popup=true and fires live events
 * so an open Supervisor dashboard shows the centered overlay immediately.
 */
export function notifySupervisorsOfRmActivity(input: RmActivityNotifyInput): AppNotification | undefined {
  if (input.skipIfActorIsSupervisor) {
    const actor = getActor();
    const user = getAll('users').find((u) => u.id === actor.id);
    const role = user ? getAll('roles').find((r) => r.id === user.roleId) : undefined;
    if (role && isSupervisorPersona(resolveRolePersona(role))) return undefined;
  }

  const loan = input.loanId ? acct(input.loanId) : '';
  const who = rmName(input.rmId);
  const message = input.message.includes(who) ? input.message : `${who}: ${input.message}${loan ? ` · ${loan}` : ''}`;

  const n = pushNotification({
    title: input.title,
    message,
    type: input.type ?? (input.kind === 'Visit Geofence' || input.kind === 'PTP Broken' || input.kind === 'Escalation' || input.kind === 'PTP' ? 'Warning' : 'Info'),
    route: input.route ?? '/rm-performance?tab=dashboard',
    source: 'RM Activity',
    audience: 'Supervisor',
    popup: true,
    activityKind: input.kind,
    rmId: input.rmId,
    loanId: input.loanId,
  });

  broadcastPopup(n);
  return n;
}
