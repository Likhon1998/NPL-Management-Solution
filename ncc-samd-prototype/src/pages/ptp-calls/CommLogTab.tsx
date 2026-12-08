import type { CommLog } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useRefs } from '../../hooks/useData';
import { getItem } from '../../services/storage';
import { getActor } from '../../services/session';
import { formatDate, formatDateTime } from '../../utils/format';
import { loanOptions, rmOptions, toOptions } from '../../utils/options';

const CHANNELS = ['Email', 'Letter', 'In-person Meeting', 'SMS Reply', 'WhatsApp (Simulated)'];

const fields: FieldDef[] = [
  { name: 'loanId', label: 'Loan account', type: 'select', required: true, options: () => loanOptions(), span: 2 },
  { name: 'date', label: 'Date & time', type: 'datetime', required: true, validate: (v) => (new Date(v).getTime() > Date.now() + 60000 ? 'Cannot be in the future' : undefined) },
  { name: 'channel', label: 'Channel', type: 'select', required: true, options: toOptions(CHANNELS) },
  { name: 'direction', label: 'Direction', type: 'select', required: true, options: toOptions(['Outbound', 'Inbound']), format: 'status' },
  { name: 'rmId', label: 'Recovery Manager', type: 'select', options: rmOptions, hint: "Defaults to the loan's assigned RM." },
  { name: 'subject', label: 'Subject', type: 'text', required: true, span: 2 },
  { name: 'summary', label: 'Summary', type: 'textarea', required: true, span: 2 },
  { name: 'followUpDate', label: 'Follow-up date', type: 'date' },
];

/** Non-voice communication history with borrowers (letters, e-mail, meetings, replies). Scheduled reminders live in Reminder History. */
export function CommLogTab() {
  const refs = useRefs();
  const columns: Column<CommLog>[] = [
    { key: 'date', header: 'Date & time', accessor: (c) => c.date, render: (c) => formatDateTime(c.date) },
    { key: 'loan', header: 'Loan / borrower', accessor: (c) => refs.loanLabel(c.loanId), render: (c) => <div><div className="font-medium text-navy-800">{refs.loanAccount(c.loanId)}</div><div className="text-[11px] text-slate-500">{refs.customerName(c.customerId)}</div></div> },
    { key: 'channel', header: 'Channel' },
    { key: 'direction', header: 'Direction', render: (c) => <StatusBadge status={c.direction} /> },
    { key: 'subject', header: 'Subject', render: (c) => <span className="line-clamp-1 max-w-xs text-slate-700">{c.subject}</span> },
    { key: 'rm', header: 'RM', accessor: (c) => refs.rmName(c.rmId) },
    { key: 'followUpDate', header: 'Follow-up', accessor: (c) => c.followUpDate ?? '', render: (c) => (c.followUpDate ? formatDate(c.followUpDate) : '—') },
  ];
  const filters: FilterDef<CommLog>[] = [
    { key: 'channel', label: 'Channel', options: toOptions(CHANNELS), accessor: (c) => c.channel },
    { key: 'direction', label: 'Direction', options: toOptions(['Outbound', 'Inbound']), accessor: (c) => c.direction },
    { key: 'rm', label: 'RM', options: [...refs.rms.values()].map((r) => ({ value: r.id, label: r.name })), accessor: (c) => c.rmId },
  ];
  return (
    <CrudView
      collection="comm_logs"
      entityLabel="Communication"
      columns={columns}
      fields={fields}
      filters={filters}
      dateFilter={{ label: 'Date', accessor: (c) => c.date }}
      exportName="communication_log"
      nameOf={(c) => `${c.id} – ${refs.loanAccount(c.loanId)}`}
      createLabel="Log communication"
      modalSize="lg"
      defaultSort={{ key: 'date', dir: 'desc' }}
      defaults={() => ({ date: new Date().toISOString(), direction: 'Outbound', channel: 'Email' })}
      prepare={(v) => {
        const loan = getItem('loans', String(v.loanId));
        if (!loan) throw new Error('Select a valid loan.');
        return { ...(v as Partial<CommLog>), customerId: loan.customerId, rmId: (v.rmId as string) || loan.rmId, loggedBy: getActor().name };
      }}
    />
  );
}
