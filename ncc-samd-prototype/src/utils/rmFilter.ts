import type { FilterDef } from '../components/tables/DataTable';
import type { Option } from '../types';

export const UNASSIGNED_RM = '__unassigned__';

type RmLike = { id: string; name: string };

function rmOptions(rms: Iterable<RmLike>): Option[] {
  return [...rms]
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => ({ value: r.id, label: r.name }));
}

function rmKey(id?: string) {
  return id || UNASSIGNED_RM;
}

/** Dropdown options for assigned-RM filters, including loans with no RM. */
export function assignedRmOptions(rms: Iterable<RmLike>): Option[] {
  return [...rmOptions(rms), { value: UNASSIGNED_RM, label: 'Unassigned' }];
}

/** Filter rows by the loan's currently assigned Relationship Manager. */
export function assignedRmFilter<T>(rms: Iterable<RmLike>, rmIdOf: (row: T) => string | undefined, label = 'RM'): FilterDef<T> {
  return {
    key: 'assignedRm',
    label,
    options: assignedRmOptions(rms),
    accessor: (row) => rmKey(rmIdOf(row)),
  };
}

/** Keep a borrower when any of their loans is assigned to the selected RM. */
export function assignedRmAnyFilter<T>(rms: Iterable<RmLike>, rmIdsOf: (row: T) => Array<string | undefined>, label = 'RM'): FilterDef<T> {
  return {
    key: 'assignedRm',
    label,
    options: assignedRmOptions(rms),
    accessor: (row) => rmKey(rmIdsOf(row).find((id) => id)),
    match: (row, value) => {
      const ids = rmIdsOf(row);
      if (value === UNASSIGNED_RM) return ids.length === 0 || ids.some((id) => !id);
      return ids.some((id) => id === value);
    },
  };
}

export function matchesAssignedRm(rmId: string | undefined, selected: string) {
  if (!selected) return true;
  if (selected === UNASSIGNED_RM) return !rmId;
  return rmId === selected;
}

export function matchesAnyAssignedRm(rmIds: Array<string | undefined>, selected: string) {
  if (!selected) return true;
  if (selected === UNASSIGNED_RM) return rmIds.length === 0 || rmIds.some((id) => !id);
  return rmIds.some((id) => id === selected);
}
