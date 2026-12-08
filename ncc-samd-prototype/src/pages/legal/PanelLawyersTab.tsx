import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase } from 'lucide-react';
import type { PanelLawyer } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useLegalData } from '../../hooks/useModuleData';
import { lawyerStats } from '../../services/legalEngine';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { lawChamberOptions, toOptions } from '../../utils/options';

const fields: FieldDef[] = [
  { name: 'name', label: 'Lawyer name', type: 'text', required: true },
  { name: 'chamber', label: 'Chamber / law firm', type: 'select', required: true, options: lawChamberOptions, hint: 'Populated from Module 12 → Law Chamber Registry' },
  { name: 'barEnrolmentNo', label: 'Bar enrolment no. (fictional)', type: 'text', required: true },
  { name: 'specialization', label: 'Specialisation', type: 'text', required: true },
  { name: 'courts', label: 'Courts practised', type: 'text', required: true, span: 2 },
  { name: 'phone', label: 'Mobile', type: 'tel', required: true },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'empanelledOn', label: 'Empanelled on', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Cannot be in the future' : undefined) },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

/** Panel lawyer management: empanelment records plus live workload from cases, hearings and fees. */
export function PanelLawyersTab() {
  const d = useLegalData();
  const nav = useNavigate();
  const stats = useMemo(() => new Map(lawyerStats(d, todayISO()).map((s) => [s.lawyer.id, s])), [d]);
  const st = (id: string) => stats.get(id);

  const columns: Column<PanelLawyer>[] = [
    { key: 'name', header: 'Panel lawyer', accessor: (l) => `${l.name} ${l.chamber}`, render: (l) => <div><div className="font-medium text-slate-800">{l.name}</div><div className="text-[11px] text-slate-500">{l.chamber}</div></div> },
    { key: 'specialization', header: 'Specialisation' },
    { key: 'courts', header: 'Courts', render: (l) => <span className="line-clamp-1 max-w-[220px] text-xs">{l.courts}</span> },
    { key: 'empanelledOn', header: 'Empanelled', accessor: (l) => l.empanelledOn, render: (l) => formatDate(l.empanelledOn) },
    { key: 'open', header: 'Open cases', align: 'right', accessor: (l) => st(l.id)?.openCases ?? 0 },
    { key: 'closed', header: 'Closed', align: 'right', accessor: (l) => st(l.id)?.closedCases ?? 0 },
    { key: 'claim', header: 'Claim handled (open)', align: 'right', accessor: (l) => st(l.id)?.claim ?? 0, render: (l) => formatBDT(st(l.id)?.claim ?? 0) },
    { key: 'hearings', header: 'Hearings (30 d)', align: 'right', accessor: (l) => st(l.id)?.upcomingHearings ?? 0 },
    { key: 'overdue', header: 'Outcome overdue', align: 'right', accessor: (l) => st(l.id)?.overdueHearings ?? 0, render: (l) => ((st(l.id)?.overdueHearings ?? 0) > 0 ? <b className="text-red-600">{st(l.id)!.overdueHearings}</b> : 0) },
    { key: 'fees', header: 'Professional fees paid', align: 'right', accessor: (l) => st(l.id)?.costsPaid ?? 0, render: (l) => formatBDT(st(l.id)?.costsPaid ?? 0) },
    { key: 'age', header: 'Avg. case age (d)', align: 'right', accessor: (l) => st(l.id)?.avgCaseAge ?? 0 },
    { key: 'work', header: 'Workload', accessor: (l) => st(l.id)?.workload ?? '', render: (l) => <StatusBadge status={st(l.id)?.workload} /> },
    { key: 'status', header: 'Status', render: (l) => <StatusBadge status={l.status} /> },
  ];
  const filters: FilterDef<PanelLawyer>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Active', 'Inactive']), accessor: (l) => l.status },
    { key: 'work', label: 'Workload', options: toOptions(['Light', 'Balanced', 'Heavy']), accessor: (l) => st(l.id)?.workload },
  ];

  return (
    <CrudView
      collection="panel_lawyers"
      entityLabel="Panel lawyer"
      columns={columns}
      fields={fields}
      filters={filters}
      exportName="panel_lawyers"
      nameOf={(l) => l.name}
      modalSize="lg"
      createLabel="Empanel lawyer"
      defaults={() => ({ status: 'Active', empanelledOn: todayISO() })}
      rowActions={[{ label: 'View assigned cases', icon: <Briefcase size={15} />, onClick: (l) => nav(`/legal?tab=cases&lawyer=${encodeURIComponent(l.name)}`) }]}
      deleteGuard={(l) => {
        const n = d.cases.filter((c) => c.lawyerId === l.id).length + d.notices.filter((x) => x.lawyerId === l.id).length;
        return n ? `${n} case(s)/notice(s) reference this lawyer. Mark the lawyer Inactive instead.` : undefined;
      }}
    />
  );
}
