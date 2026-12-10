/**
 * Repository layer: all application writes go through here so that
 * IDs, timestamps, audit logs and field-level history are applied consistently.
 */
import type { AuditLog, BaseEntity, CollectionMap, CollectionName, FieldHistory } from '../types';
import { COLLECTION_META, describeRecord } from '../data/collections';
import { generateId } from '../utils/id';
import { appendMany, deleteItem, getAll, getItem, setAll, setItem } from './storage';
import { getActor, SYSTEM_ACTOR, type Actor } from './session';
import { noteWorkflowChange } from './workflowTrail';

export interface WriteOptions {
  /** Attribute the change to the system scheduler instead of the logged-in user */
  system?: boolean;
  /** Override the audit action label (e.g. APPROVE, REJECT) */
  action?: string;
  /** Override the audit description */
  description?: string;
  /** Skip audit entries entirely */
  silent?: boolean;
  /** Do not run post-write hooks (used internally to avoid refresh loops) */
  skipHooks?: boolean;
}

const IGNORED_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy']);
const SECRET_FIELDS = new Set(['loginPassword', 'password', 'dataUrl']);

function redactSecret(field: string, value: unknown): unknown {
  if (!SECRET_FIELDS.has(field)) return value;
  return value === undefined || value === null || value === '' ? value : '[redacted]';
}

function redactRecord(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redactRecord);
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_FIELDS.has(key) ? redactSecret(key, item) : redactRecord(item);
  }
  return out;
}

/** Strip secret values from audit snapshots written before redaction was applied. */
export function sanitizeAuditSecrets(): void {
  const logs = getAll('audit_logs');
  let changed = false;
  const next = logs.map((log) => {
    const before = log.before === undefined ? undefined : redactRecord(log.before);
    const after = log.after === undefined ? undefined : redactRecord(log.after);
    const secretField = (log.fieldChanged ?? '').split(',').map((s) => s.trim()).some((f) => SECRET_FIELDS.has(f));
    const oldValue = secretField && log.oldValue && log.oldValue !== '[redacted]' ? '[redacted]' : log.oldValue;
    const newValue = secretField && log.newValue && log.newValue !== '[redacted]' ? '[redacted]' : log.newValue;
    if (JSON.stringify(before) !== JSON.stringify(log.before) || JSON.stringify(after) !== JSON.stringify(log.after) || oldValue !== log.oldValue || newValue !== log.newValue) {
      changed = true;
      return { ...log, before, after, oldValue, newValue };
    }
    return log;
  });
  // Direct write keeps the cleanup out of the audit trail and avoids recursion.
  if (changed) setAll('audit_logs', next);
}

function actorFor(opts?: WriteOptions): Actor {
  return opts?.system ? SYSTEM_ACTOR : getActor();
}

function stringify(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function fakeIp(userId: string): string {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) % 250;
  return `10.20.${(h % 40) + 1}.${(h % 200) + 20}`;
}

export interface AuditInput {
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  fieldChanged?: string;
  oldValue?: string;
  newValue?: string;
  description: string;
  before?: unknown;
  after?: unknown;
  actor?: Actor;
}

function summarizeSnapshot(v: unknown): { field?: string; val: string } {
  if (v === undefined || v === null) return { val: '' };
  if (typeof v !== 'object') return { val: String(v) };
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.length) return { val: '' };
  if (entries.length === 1) return { field: entries[0][0], val: stringify(entries[0][1]) };
  return {
    field: entries.slice(0, 2).map(([k]) => k).join(', '),
    val: entries.slice(0, 3).map(([k, val]) => `${k}: ${stringify(val)}`).join(' | '),
  };
}

/** Centralized audit-log writer – every module records audit entries through this function. */
export function createAuditLog(input: AuditInput): void {
  const actor = input.actor ?? getActor();
  const existing = getAll('audit_logs');
  const now = new Date().toISOString();
  const b = summarizeSnapshot(input.before);
  const a = summarizeSnapshot(input.after);
  const fieldChanged = input.fieldChanged ?? (a.field || b.field || (input.action === 'CREATE' || input.action === 'DELETE' ? 'record' : 'status'));
  const oldValue = input.oldValue ?? (b.val || (input.action === 'CREATE' ? '' : '—'));
  const newValue = input.newValue ?? (a.val || (input.action === 'DELETE' ? '(deleted)' : input.action));

  const entry: AuditLog = {
    id: generateId('audit_logs', existing),
    createdAt: now,
    updatedAt: now,
    timestamp: now,
    userId: actor.id,
    userName: actor.name,
    role: actor.role,
    module: input.module,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    fieldChanged,
    oldValue,
    newValue,
    description: input.description,
    before: input.before === undefined ? undefined : redactRecord(input.before),
    after: input.after === undefined ? undefined : redactRecord(input.after),
    ip: fakeIp(actor.id),
  };
  appendMany('audit_logs', [entry]);
}

/** Record an explicit read/inspection/export audit entry for sensitive records (append-only simulation). */
export function recordReadAudit(module: string, entityType: string, entityId: string, description: string, fieldChanged = 'recordView'): void {
  createAuditLog({
    module,
    action: 'READ',
    entityType,
    entityId,
    fieldChanged,
    oldValue: '',
    newValue: 'Viewed / Accessed',
    description,
  });
}

/** @deprecated alias kept for existing call sites – prefer createAuditLog. */
export const writeAudit = createAuditLog;

/* Post-write hooks (used by loanService to keep loan-derived fields in sync with related records). */
type AfterWrite = (collection: CollectionName, record: { id: string }, kind: 'create' | 'update' | 'delete') => void;
const afterWriteHooks: AfterWrite[] = [];
export function registerAfterWriteHook(h: AfterWrite): void {
  if (!afterWriteHooks.includes(h)) afterWriteHooks.push(h);
}
function runHooks(collection: CollectionName, record: { id: string }, kind: 'create' | 'update' | 'delete', opts?: WriteOptions) {
  if (opts?.skipHooks) return;
  afterWriteHooks.forEach((h) => h(collection, record, kind));
}

export function createRecord<K extends CollectionName>(
  collection: K,
  data: Partial<CollectionMap[K]>,
  opts?: WriteOptions,
): CollectionMap[K] {
  const actor = actorFor(opts);
  const now = new Date().toISOString();
  const record = {
    ...data,
    id: generateId(collection, getAll(collection)),
    createdAt: now,
    updatedAt: now,
    createdBy: actor.id,
    updatedBy: actor.id,
  } as CollectionMap[K];
  setItem(collection, record);
  const meta = COLLECTION_META[collection];
  if (!meta.noAudit) {
    writeAudit({
      module: meta.module,
      action: opts?.action ?? 'CREATE',
      entityType: meta.label,
      entityId: record.id,
      fieldChanged: 'record',
      oldValue: '',
      newValue: describeRecord(collection, record),
      description: opts?.description ?? `${meta.label} created: ${describeRecord(collection, record)}`,
      after: record,
      actor,
    });
  }
  runHooks(collection, record, 'create', opts);
  return record;
}

export function updateRecord<K extends CollectionName>(
  collection: K,
  id: string,
  patch: Partial<CollectionMap[K]>,
  opts?: WriteOptions,
): CollectionMap[K] | undefined {
  const before = getItem(collection, id);
  if (!before) return undefined;
  const actor = actorFor(opts);
  const now = new Date().toISOString();

  const changed: { field: string; oldValue: unknown; newValue: unknown }[] = [];
  for (const [field, newValue] of Object.entries(patch)) {
    if (IGNORED_FIELDS.has(field)) continue;
    const oldValue = (before as unknown as Record<string, unknown>)[field];
    if (stringify(oldValue) !== stringify(newValue)) {
      changed.push({ field, oldValue: redactSecret(field, oldValue), newValue: redactSecret(field, newValue) });
    }
  }

  const after = { ...before, ...patch, id: before.id, updatedAt: now, updatedBy: actor.id } as CollectionMap[K];
  setItem(collection, after);
  changed.forEach((c) => noteWorkflowChange(collection, id, c.field, c.oldValue, opts?.action));

  const meta = COLLECTION_META[collection];
  if (!meta.noAudit && changed.length) {
    const histExisting = getAll('field_history');
    let seq = histExisting.length ? Math.max(...histExisting.map((h) => parseInt(h.id.split('-')[1] ?? '0', 10))) : 0;
    const rows: FieldHistory[] = changed.map((c) => {
      seq += 1;
      return {
        id: `FLD-${String(seq).padStart(5, '0')}`,
        createdAt: now,
        updatedAt: now,
        collection,
        recordId: id,
        field: c.field,
        oldValue: stringify(c.oldValue),
        newValue: stringify(c.newValue),
        changedBy: actor.id,
        changedByName: actor.name,
        changedAt: now,
      };
    });
    appendMany('field_history', rows);
    const first = changed[0];
    writeAudit({
      module: meta.module,
      action: opts?.action ?? 'UPDATE',
      entityType: meta.label,
      entityId: id,
      fieldChanged: changed.length === 1 ? first.field : changed.map((c) => c.field).join(', '),
      oldValue: changed.length === 1 ? stringify(first.oldValue) : changed.map((c) => `${c.field}: ${stringify(c.oldValue)}`).join(' | '),
      newValue: changed.length === 1 ? stringify(first.newValue) : changed.map((c) => `${c.field}: ${stringify(c.newValue)}`).join(' | '),
      description:
        opts?.description ?? `${meta.label} ${describeRecord(collection, after)} updated (${changed.map((c) => c.field).join(', ')})`,
      before,
      after,
      actor,
    });
  }
  runHooks(collection, after, 'update', opts);
  return after;
}

export function removeRecord<K extends CollectionName>(collection: K, id: string, opts?: WriteOptions): boolean {
  const before = getItem(collection, id);
  if (!before) return false;
  const actor = actorFor(opts);
  const ok = deleteItem(collection, id);
  const meta = COLLECTION_META[collection];
  if (ok && !meta.noAudit) {
    writeAudit({
      module: meta.module,
      action: opts?.action ?? 'DELETE',
      entityType: meta.label,
      entityId: id,
      fieldChanged: 'record',
      oldValue: describeRecord(collection, before),
      newValue: '(deleted)',
      description: opts?.description ?? `${meta.label} deleted: ${describeRecord(collection, before)}`,
      before,
      actor,
    });
  }
  if (ok) runHooks(collection, before, 'delete', opts);
  return ok;
}

/** Create a user-facing notification (shown in the notification drawer / supervisor pop-ups). */
export function pushNotification(n: {
  title: string;
  message: string;
  type?: 'Info' | 'Warning' | 'Critical' | 'Success';
  route?: string;
  source?: string;
  audience?: import('../types').NotificationAudience;
  userId?: string;
  popup?: boolean;
  activityKind?: import('../types').RmActivityKind;
  rmId?: string;
  loanId?: string;
}) {
  return createRecord(
    'notifications',
    {
      title: n.title,
      message: n.message,
      type: n.type ?? 'Info',
      route: n.route ?? '/',
      source: n.source ?? 'System',
      read: false,
      audience: n.audience ?? 'All',
      userId: n.userId,
      popup: n.popup ?? false,
      popupDismissed: false,
      activityKind: n.activityKind,
      rmId: n.rmId,
      loanId: n.loanId,
    },
    { silent: true, system: true },
  );
}

export type { BaseEntity };
