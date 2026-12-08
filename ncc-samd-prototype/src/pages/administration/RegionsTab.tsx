import type { Region } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { getAll } from '../../services/storage';
import { toOptions } from '../../utils/options';

const fields: FieldDef[] = [
  { name: 'code', label: 'Region code', type: 'text', required: true, validate: (v) => (/^[A-Z0-9-]{2,10}$/.test(String(v)) ? undefined : 'Use 2–10 upper-case letters / digits') },
  { name: 'name', label: 'Region name', type: 'text', required: true },
  { name: 'head', label: 'Regional head', type: 'text', required: true },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']), format: 'status' },
];

export function RegionsTab() {
  const columns: Column<Region>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs font-semibold text-navy-800">{r.code}</span> },
    { key: 'name', header: 'Region' },
    { key: 'head', header: 'Regional head' },
    { key: 'branches', header: 'Branches', align: 'right', accessor: (r) => getAll('branches').filter((b) => b.regionId === r.id).length },
    { key: 'rms', header: 'Recovery Managers', align: 'right', accessor: (r) => getAll('rms').filter((m) => m.regionId === r.id).length },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <CrudView
      collection="regions"
      entityLabel="Region"
      columns={columns}
      fields={fields}
      exportName="regions"
      nameOf={(r) => `${r.name} (${r.code})`}
      createLabel="Add region"
      defaults={() => ({ status: 'Active' })}
      deleteGuard={(r) => {
        const n = getAll('branches').filter((b) => b.regionId === r.id).length + getAll('rms').filter((m) => m.regionId === r.id).length;
        return n ? `${n} branch(es) / RM(s) belong to this region. Reassign them first.` : undefined;
      }}
    />
  );
}
