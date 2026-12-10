import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Eye, MoreVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import type { CollectionMap, CollectionName } from '../../types';
import { DataTable, type Column, type FilterDef } from './DataTable';
import { FormModal } from '../modals/FormModal';
import { DetailDrawer, DetailGrid } from '../modals/DetailDrawer';
import { PopoverMenu } from '../common/PopoverMenu';
import { AuditHistoryTimeline } from '../common/AuditHistoryTimeline';
import { StatusBadge } from '../common/StatusBadge';
import { Tabs } from '../common/Tabs';
import type { FieldDef } from '../forms/types';
import { useCollection } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { useConfirm } from '../../hooks/useConfirm';
import { createRecord, removeRecord, updateRecord } from '../../services/repository';
import { displayEID, employeeIdNumber, formatBDT, formatDate, formatDateTime, formatNumber, formatPercent } from '../../utils/format';
import { COLLECTION_META } from '../../data/collections';
import { MODULES } from '../../data/modules';
import { getBank } from '../../theme/bankTheme';
import type { Option } from '../../types';

export interface RowAction<T> {
  label: string;
  icon?: ReactNode;
  onClick: (row: T) => void;
  danger?: boolean;
  hidden?: (row: T) => boolean;
  /** Return a reason string to disable the action with a tooltip */
  disabledReason?: (row: T) => string | undefined;
  divider?: boolean;
}

export interface CrudViewProps<K extends CollectionName> {
  collection: K;
  entityLabel: string;
  columns: Column<CollectionMap[K]>[];
  fields: FieldDef[];
  nameOf: (row: CollectionMap[K]) => string;
  exportName: string;
  defaults?: () => Record<string, unknown>;
  filters?: FilterDef<CollectionMap[K]>[];
  dateFilter?: { label: string; accessor: (row: CollectionMap[K]) => string | undefined };
  monthFilter?: { label?: string; accessor: (row: CollectionMap[K]) => string | undefined };
  /** Optional pre-filtered dataset (e.g. a tab showing only one status) */
  data?: CollectionMap[K][];
  allowCreate?: boolean;
  allowEdit?: boolean;
  allowDelete?: boolean;
  editGuard?: (row: CollectionMap[K]) => string | undefined;
  deleteGuard?: (row: CollectionMap[K]) => string | undefined;
  rowActions?: RowAction<CollectionMap[K]>[];
  toolbarExtra?: ReactNode;
  renderDetail?: (row: CollectionMap[K]) => ReactNode;
  detailTitle?: (row: CollectionMap[K]) => string;
  detailSubtitle?: (row: CollectionMap[K]) => string;
  detailBadge?: (row: CollectionMap[K]) => string | undefined;
  /** Transform form values before saving. Throw an Error to block saving and show its message. */
  prepare?: (values: Record<string, unknown>, existing?: CollectionMap[K]) => Partial<CollectionMap[K]>;
  onCreated?: (row: CollectionMap[K]) => void;
  onUpdated?: (row: CollectionMap[K], before: CollectionMap[K]) => void;
  onDeleted?: (row: CollectionMap[K]) => void;
  searchPlaceholder?: string;
  modalSize?: 'sm' | 'md' | 'lg' | 'xl';
  createLabel?: string;
  pageSize?: number;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  emptyMessage?: string;
  hideHistoryTab?: boolean;
  dense?: boolean;
  rowClassName?: (row: CollectionMap[K]) => string | undefined;
}

function formatFieldValue(f: FieldDef, value: unknown, row: Record<string, unknown>): ReactNode {
  if (value === undefined || value === null || value === '') return '—';
  if (f.type === 'select' && f.options) {
    const opts: Option[] = typeof f.options === 'function' ? (f.options as (v: Record<string, unknown>) => Option[])(row) : f.options;
    const hit = opts.find((o) => o.value === value);
    if (hit && f.format !== 'status') return hit.label;
  }
  switch (f.format) {
    case 'currency':
      return formatBDT(Number(value));
    case 'percent':
      return formatPercent(Number(value), 2);
    case 'number':
      return formatNumber(Number(value));
    case 'date':
      return formatDate(String(value));
    case 'datetime':
      return formatDateTime(String(value));
    case 'status':
      return <StatusBadge status={String(value)} />;
    case 'boolean':
      return <StatusBadge status={Boolean(value)} />;
    default:
      break;
  }
  if (f.type === 'date') return formatDate(String(value));
  if (f.type === 'datetime') return formatDateTime(String(value));
  if (f.type === 'checkbox') return <StatusBadge status={Boolean(value)} />;
  if (f.type === 'number') return formatNumber(Number(value));
  return String(value);
}

export function CrudView<K extends CollectionName>(props: CrudViewProps<K>) {
  type T = CollectionMap[K];
  const {
    collection,
    entityLabel,
    columns,
    fields,
    nameOf,
    exportName,
    defaults,
    filters,
    dateFilter,
    monthFilter,
    data,
    allowCreate: allowCreateProp = true,
    allowEdit: allowEditProp = true,
    allowDelete: allowDeleteProp = true,
    editGuard,
    deleteGuard,
    rowActions = [],
    toolbarExtra,
    renderDetail,
    detailTitle,
    detailSubtitle,
    detailBadge,
    prepare,
    onCreated,
    onUpdated,
    onDeleted,
    searchPlaceholder,
    modalSize = 'md',
    createLabel,
    pageSize,
    defaultSort,
    emptyMessage,
    hideHistoryTab,
    rowClassName,
  } = props;

  const { pathname } = useLocation();
  const { can } = useAuth();
  const currentModuleKey = MODULES.find((m) => pathname === m.path || pathname.startsWith(`${m.path}/`))?.key;
  const allowCreate = allowCreateProp && (!currentModuleKey || can(currentModuleKey, 'create'));
  const allowEdit = allowEditProp && (!currentModuleKey || can(currentModuleKey, 'edit'));
  const allowDelete = allowDeleteProp && (!currentModuleKey || can(currentModuleKey, 'delete'));

  const all = useCollection(collection) as T[];
  const rows = data ?? all;
  const toast = useToast();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();

  const [formState, setFormState] = useState<{ mode: 'create' | 'edit'; record?: T } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'details' | 'history'>('details');

  const detailRow = detailId ? (all.find((r) => r.id === detailId) as T | undefined) : undefined;

  // Deep-link support from global search: ?open=<recordId>
  const openParam = params.get('open');
  useEffect(() => {
    if (openParam && all.some((r) => r.id === openParam)) {
      setDetailId(openParam);
      setDetailTab('details');
      const next = new URLSearchParams(params);
      next.delete('open');
      setParams(next, { replace: true });
    }
  }, [openParam, all, params, setParams]);

  const formDefaults = useMemo<Record<string, unknown>>(() => {
    if (!formState) return {};
    if (formState.mode === 'edit' && formState.record) {
      const record = formState.record as unknown as Record<string, unknown>;
      if (typeof record.employeeId === 'string') return { ...record, employeeId: employeeIdNumber(record.employeeId) };
      return record;
    }
    return defaults ? defaults() : {};
  }, [formState, defaults]);

  const save = (values: Record<string, unknown>) => {
    if (!formState) return;
    try {
      if (formState.mode === 'create') {
        const payload = prepare ? prepare(values) : (values as Partial<T>);
        const rec = createRecord(collection, payload);
        toast.success(`${entityLabel} created`, nameOf(rec));
        onCreated?.(rec);
      } else if (formState.record) {
        const before = formState.record;
        const payload = prepare ? prepare(values, before) : (values as Partial<T>);
        const rec = updateRecord(collection, before.id, payload);
        if (rec) {
          toast.success(`${entityLabel} updated`, nameOf(rec));
          onUpdated?.(rec, before);
        }
      }
      setFormState(null);
    } catch (e) {
      toast.error('Could not save', e instanceof Error ? e.message : 'Unexpected error');
    }
  };

  const doDelete = async (row: T) => {
    const reason = deleteGuard?.(row);
    if (reason) {
      toast.warning('Cannot delete', reason);
      return;
    }
    const ok = await confirm({
      title: `Delete ${entityLabel.toLowerCase()}?`,
      message: `"${nameOf(row)}" will be permanently removed from LocalStorage. This action is recorded in the audit log and cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok === null) return;
    removeRecord(collection, row.id);
    toast.success(`${entityLabel} deleted`, nameOf(row));
    if (detailId === row.id) setDetailId(null);
    onDeleted?.(row);
  };

  const openDetail = (row: T) => {
    setDetailId(row.id);
    setDetailTab('details');
  };

  const actions = (row: T) => {
    const editReason = editGuard?.(row);
    const delReason = deleteGuard?.(row);
    const menuActions = rowActions.filter((a) => !a.hidden?.(row));
    return (
      <div className="flex items-center justify-end gap-0.5">
        <button className="btn-icon" title="View details" aria-label={`View ${nameOf(row)}`} onClick={() => openDetail(row)}>
          <Eye size={16} />
        </button>
        {allowEdit && (
          <button className="btn-icon disabled:opacity-30" title={editReason ?? 'Edit'} aria-label={`Edit ${nameOf(row)}`} disabled={!!editReason} onClick={() => setFormState({ mode: 'edit', record: row })}>
            <Pencil size={15} />
          </button>
        )}
        {menuActions.length > 0 && (
          <PopoverMenu
            width={240}
            items={menuActions.map((a) => {
              const reason = a.disabledReason?.(row);
              return { label: a.label, icon: a.icon, danger: a.danger, divider: a.divider, disabled: !!reason, onClick: () => a.onClick(row) };
            })}
            trigger={({ toggle, ref }) => (
              <button ref={ref} className="btn-icon" onClick={toggle} aria-label="More actions" title="More actions">
                <MoreVertical size={16} />
              </button>
            )}
          />
        )}
        {allowDelete && (
          <button className="btn-icon hover:!bg-red-50 hover:!text-red-600 disabled:opacity-30" title={delReason ?? 'Delete'} aria-label={`Delete ${nameOf(row)}`} disabled={!!delReason} onClick={() => doDelete(row)}>
            <Trash2 size={15} />
          </button>
        )}
      </div>
    );
  };

  const detailFields = fields.filter((f) => !f.hideInDetail && f.type !== 'password');

  return (
    <>
      <DataTable<T & { id: string }>
        data={rows as (T & { id: string })[]}
        columns={columns as Column<T & { id: string }>[]}
        filters={filters as FilterDef<T & { id: string }>[] | undefined}
        dateFilter={dateFilter as { label: string; accessor: (row: T & { id: string }) => string | undefined } | undefined}
        monthFilter={monthFilter as { label?: string; accessor: (row: T & { id: string }) => string | undefined } | undefined}
        searchPlaceholder={searchPlaceholder ?? `Search ${entityLabel.toLowerCase()}s…`}
        pageSize={pageSize}
        defaultSort={defaultSort ?? { key: 'createdAt', dir: 'desc' }}
        onRowClick={(r) => openDetail(r as T)}
        actionsWidth="7.25rem"
        actions={(r) => actions(r as T)}
        exportName={exportName}
        exportModule={COLLECTION_META[collection].module}
        emptyTitle={`No ${entityLabel.toLowerCase()} records`}
        emptyMessage={emptyMessage}
        rowClassName={rowClassName as ((row: T & { id: string }) => string | undefined) | undefined}
        emptyAction={allowCreate ? <button className="btn btn-primary btn-sm" onClick={() => setFormState({ mode: 'create' })}>{createLabel ?? `Add ${entityLabel}`}</button> : undefined}
        toolbar={
          <>
            {toolbarExtra}
            {allowCreate && (
              <button className="btn btn-primary btn-sm" onClick={() => setFormState({ mode: 'create' })}>
                <Plus size={14} /> {createLabel ?? `Add ${entityLabel}`}
              </button>
            )}
          </>
        }
      />

      <FormModal
        open={!!formState}
        title={formState?.mode === 'edit' ? `Edit ${entityLabel}` : createLabel ?? `Add ${entityLabel}`}
        subtitle={formState?.mode === 'edit' && formState.record ? `${nameOf(formState.record)} · ${formState.record.id}` : undefined}
        fields={fields}
        defaultValues={formDefaults}
        isEdit={formState?.mode === 'edit'}
        size={modalSize}
        onSubmit={save}
        onClose={() => setFormState(null)}
      />

      <DetailDrawer
        open={!!detailRow}
        title={detailRow ? (detailTitle ? detailTitle(detailRow) : nameOf(detailRow)) : ''}
        subtitle={detailRow ? (detailSubtitle ? detailSubtitle(detailRow) : `${entityLabel} · ${detailRow.id}`) : undefined}
        headerExtra={detailRow && detailBadge?.(detailRow) ? <StatusBadge status={detailBadge(detailRow)} /> : undefined}
        onClose={() => setDetailId(null)}
        width="lg"
        footer={
          detailRow && (allowEdit || allowDelete) ? (
            <>
              {allowDelete && (
                <button className="btn btn-secondary text-red-600 hover:!bg-red-50" disabled={!!deleteGuard?.(detailRow)} title={deleteGuard?.(detailRow)} onClick={() => doDelete(detailRow)}>
                  <Trash2 size={15} /> Delete
                </button>
              )}
              {allowEdit && (
                <button className="btn btn-primary" disabled={!!editGuard?.(detailRow)} title={editGuard?.(detailRow)} onClick={() => setFormState({ mode: 'edit', record: detailRow })}>
                  <Pencil size={15} /> Edit
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {detailRow && (
          <>
            {!hideHistoryTab && (
              <Tabs
                headerSlot={false}
                tabs={[
                  { key: 'details', label: 'Details' },
                  { key: 'history', label: 'Modification History' },
                ]}
                active={detailTab}
                onChange={(k) => setDetailTab(k as 'details' | 'history')}
              />
            )}
            {detailTab === 'details' ? (
              <div className="space-y-5">
                <DetailGrid
                  items={detailFields.map((f) => {
                    const raw = (detailRow as unknown as Record<string, unknown>)[f.name];
                    const shown = f.name === 'employeeId' && typeof raw === 'string' ? displayEID(raw, getBank()) : raw;
                    return {
                      label: f.label,
                      value: formatFieldValue(f, shown, detailRow as unknown as Record<string, unknown>),
                      wide: f.type === 'textarea' || f.span === 2,
                    };
                  })}
                />
                {renderDetail?.(detailRow)}
                <div className="border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                  Created {formatDateTime(detailRow.createdAt)} · Last updated {formatDateTime(detailRow.updatedAt)}
                </div>
              </div>
            ) : (
              <AuditHistoryTimeline collection={collection} recordId={detailRow.id} />
            )}
          </>
        )}
      </DetailDrawer>
    </>
  );
}
