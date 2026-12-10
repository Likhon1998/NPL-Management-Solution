import { useNavigate } from 'react-router-dom';
import { Play } from 'lucide-react';
import type { SavedReport } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { useRefs } from '../../hooks/useData';
import { REPORT_TYPES } from '../../services/reportEngine';
import { formatDate } from '../../utils/format';
import { branchOptions, toOptions } from '../../utils/options';
import { CLASSIFICATIONS } from '../../utils/classification';

const fields: FieldDef[] = [
  { name: 'name', label: 'Report name', type: 'text', required: true, span: 2 },
  { name: 'reportType', label: 'Report type', type: 'select', required: true, options: toOptions(REPORT_TYPES) },
  { name: 'branchId', label: 'Branch filter', type: 'select', options: branchOptions },
  { name: 'classification', label: 'Classification filter', type: 'select', options: toOptions(CLASSIFICATIONS) },
  { name: 'from', label: 'From date', type: 'date' },
  { name: 'to', label: 'To date', type: 'date', validate: (v, all) => (all.from && v && v < all.from ? 'To date must be after From date' : undefined) },
  { name: 'description', label: 'Description', type: 'textarea' },
];

/** Saved report definitions – run them in the Report Center. Region / product / segment / size / RM / DPD filters are set from the Report Center when saving. */
export function SavedReportsTab() {
  const navigate = useNavigate();
  const refs = useRefs();
  const filterText = (r: SavedReport) =>
    [r.regionId && 'Region', r.product && r.product, r.borrowerType, r.loanSize, r.rmId && 'RM', r.dpdBucket && `DPD ${r.dpdBucket}`, r.groupBy && r.groupBy !== 'None (detail list)' && `by ${r.groupBy}`].filter(Boolean).join(' · ') || '—';
  const columns: Column<SavedReport>[] = [
    { key: 'name', header: 'Report', render: (r) => <div><div className="font-medium text-slate-800">{r.name}</div><div className="text-[11px] text-slate-500">{r.description}</div></div>, accessor: (r) => r.name },
    { key: 'reportType', header: 'Type' },
    { key: 'templateCode', header: 'Bank template', accessor: (r) => r.templateCode || '—', render: (r) => (r.templateCode ? <span className="font-mono text-[11px]">{r.templateCode}</span> : '—') },
    { key: 'branch', header: 'Branch', accessor: (r) => (r.branchId ? refs.branchName(r.branchId) : 'All') },
    { key: 'classification', header: 'Class', accessor: (r) => r.classification || 'All' },
    { key: 'other', header: 'Other filters', accessor: filterText },
    { key: 'range', header: 'Period', accessor: (r) => (r.from || r.to ? `${formatDate(r.from)} – ${formatDate(r.to)}` : 'Default') },
    { key: 'createdAt', header: 'Saved', accessor: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
  ];
  return (
    <CrudView
      collection="saved_reports"
      entityLabel="Saved report"
      columns={columns}
      fields={fields}
      exportName="saved_reports"
      nameOf={(r) => r.name}
      createLabel="New report definition"
      defaults={() => ({ reportType: REPORT_TYPES[0] })}
      prepare={(v) => ({ ...(v as Partial<SavedReport>), description: String(v.description ?? '') })}
      rowActions={[{ label: 'Run in Report Center', icon: <Play size={15} />, onClick: (r) => navigate(`/analytics?tab=reports&saved=${r.id}`) }]}
    />
  );
}
