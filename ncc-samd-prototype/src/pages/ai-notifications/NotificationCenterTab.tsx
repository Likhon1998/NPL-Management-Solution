import { Eye, EyeOff } from 'lucide-react';
import type { AppNotification } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { MODULES } from '../../data/modules';
import { updateRecord } from '../../services/repository';
import { formatDateTime } from '../../utils/format';
import { toOptions } from '../../utils/options';

const TYPES = ['Info', 'Warning', 'Critical', 'Success'];

const fields: FieldDef[] = [
  { name: 'title', label: 'Title', type: 'text', required: true, span: 2 },
  { name: 'message', label: 'Message', type: 'textarea', required: true },
  { name: 'type', label: 'Severity', type: 'select', required: true, options: toOptions(TYPES), format: 'status' },
  { name: 'source', label: 'Source', type: 'text', required: true },
  { name: 'route', label: 'Opens module', type: 'select', required: true, options: [{ value: '/', label: 'Executive Dashboard' }, ...MODULES.map((m) => ({ value: m.path, label: m.shortTitle }))] },
  { name: 'read', label: 'Marked as read', type: 'checkbox', format: 'boolean' },
];

export function NotificationCenterTab() {
  const columns: Column<AppNotification>[] = [
    { key: 'title', header: 'Notification', render: (n) => <div className="max-w-md"><div className={`flex items-center gap-1.5 ${n.read ? 'text-slate-700' : 'font-semibold text-slate-900'}`}>{!n.read && <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />}{n.title}</div><div className="line-clamp-1 text-[11px] text-slate-500">{n.message}</div></div>, accessor: (n) => `${n.title} ${n.message}` },
    { key: 'type', header: 'Severity', render: (n) => <StatusBadge status={n.type} /> },
    { key: 'source', header: 'Source' },
    { key: 'route', header: 'Module', accessor: (n) => MODULES.find((m) => m.path === n.route)?.shortTitle ?? 'Dashboard' },
    { key: 'createdAt', header: 'Raised', accessor: (n) => n.createdAt, render: (n) => formatDateTime(n.createdAt) },
  ];
  const filters: FilterDef<AppNotification>[] = [
    { key: 'type', label: 'Severity', options: toOptions(TYPES), accessor: (n) => n.type },
    { key: 'read', label: 'Read state', options: [{ value: 'Unread', label: 'Unread' }, { value: 'Read', label: 'Read' }], accessor: (n) => (n.read ? 'Read' : 'Unread') },
  ];
  return (
    <CrudView
      collection="notifications"
      entityLabel="Notification"
      columns={columns}
      fields={fields}
      filters={filters}
      exportName="notifications"
      nameOf={(n) => n.title}
      createLabel="Broadcast notification"
      defaultSort={{ key: 'createdAt', dir: 'desc' }}
      defaults={() => ({ type: 'Info', source: 'Manual', route: '/', read: false })}
      prepare={(v) => ({ ...(v as Partial<AppNotification>), read: Boolean(v.read) })}
      rowActions={[
        { label: 'Mark as read', icon: <Eye size={15} />, hidden: (n) => n.read, onClick: (n) => updateRecord('notifications', n.id, { read: true }, { silent: true }) },
        { label: 'Mark as unread', icon: <EyeOff size={15} />, hidden: (n) => !n.read, onClick: (n) => updateRecord('notifications', n.id, { read: false }, { silent: true }) },
      ]}
    />
  );
}
