import { useMemo } from 'react';
import { ArrowRight, History, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useCollection } from '../../hooks/useData';
import type { CollectionName } from '../../types';
import { COLLECTION_META } from '../../data/collections';
import { formatDateTime } from '../../utils/format';
import { EmptyState } from './States';

interface Props {
  collection: CollectionName;
  recordId: string;
}

interface Entry {
  key: string;
  at: string;
  kind: 'field' | 'event';
  who: string;
  title: string;
  detail?: { field: string; from: string; to: string };
  action?: string;
}

/** Shows field-level modification history + audit events for a single record. */
export function AuditHistoryTimeline({ collection, recordId }: Props) {
  const history = useCollection('field_history');
  const audits = useCollection('audit_logs');

  const entries = useMemo<Entry[]>(() => {
    const label = COLLECTION_META[collection].label;
    const fields: Entry[] = history
      .filter((h) => h.collection === collection && h.recordId === recordId)
      .map((h) => ({ key: h.id, at: h.changedAt, kind: 'field' as const, who: h.changedByName, title: `Field changed: ${h.field}`, detail: { field: h.field, from: h.oldValue, to: h.newValue } }));
    const events: Entry[] = audits
      .filter((a) => a.entityId === recordId && a.entityType === label && a.action !== 'UPDATE')
      .map((a) => ({ key: a.id, at: a.timestamp, kind: 'event' as const, who: a.userName, title: a.description, action: a.action }));
    return [...fields, ...events].sort((a, b) => b.at.localeCompare(a.at));
  }, [history, audits, collection, recordId]);

  if (!entries.length) {
    return <EmptyState title="No modification history yet" message="Manual edits to this record are tracked here field by field." />;
  }

  return (
    <ol className="relative ml-2 space-y-4 border-l border-slate-200 pl-5">
      {entries.map((e) => {
        const Icon = e.kind === 'field' ? Pencil : e.action === 'CREATE' ? Plus : e.action === 'DELETE' ? Trash2 : e.action === 'APPROVE' || e.action === 'REJECT' ? ShieldCheck : History;
        return (
          <li key={e.key} className="relative">
            <span className="absolute -left-[31px] flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white text-navy-600">
              <Icon size={11} />
            </span>
            <div className="text-[13px] font-medium text-slate-800">{e.title}</div>
            {e.detail && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700 line-through decoration-red-300">{e.detail.from || '(empty)'}</span>
                <ArrowRight size={12} className="text-slate-400" />
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">{e.detail.to || '(empty)'}</span>
              </div>
            )}
            <div className="mt-0.5 text-[11px] text-slate-400">
              {e.who} · {formatDateTime(e.at)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
