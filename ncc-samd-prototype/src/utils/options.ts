import type { Option } from '../types';
import { filterCustomers, filterLoans, filterRms, resolveDataScope } from '../services/dataScope';
import { getAll } from '../services/storage';
import { formatEID } from './format';

/* Live option builders for relational selects. Called at render time so they always reflect current LocalStorage data. */

export const toOptions = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, label: v }));

export function loanOptions(filter?: (l: ReturnType<typeof getAll<'loans'>>[number]) => boolean): Option[] {
  const scope = resolveDataScope();
  const customers = new Map(getAll('customers').map((c) => [c.id, c]));
  return filterLoans(getAll('loans'), scope)
    .filter((l) => (filter ? filter(l) : true))
    .map((l) => ({ value: l.id, label: `${l.accountNo} – ${customers.get(l.customerId)?.name ?? 'Unknown'}` }));
}

export const customerOptions = (): Option[] => {
  const scope = resolveDataScope();
  return filterCustomers(getAll('customers'), scope).map((c) => ({ value: c.id, label: `${c.name} (${c.businessName})` }));
};
export const branchOptions = (): Option[] => getAll('branches').map((b) => ({ value: b.id, label: `${b.name} (${b.code})` }));
export const rmOptions = (): Option[] => {
  const scope = resolveDataScope();
  return filterRms(getAll('rms'), scope).map((r) => ({ value: r.id, label: `${r.name} (${formatEID(r.employeeId)})` }));
};
export const regionOptions = (): Option[] => getAll('regions').map((r) => ({ value: r.id, label: r.name }));
export const lawyerOptions = (): Option[] => getAll('panel_lawyers').map((l) => ({ value: l.id, label: `${l.name} – ${l.chamber}` }));
/** Users holding one of the given role names (e.g. supervisors, legal officers). */
export function usersWithRole(...roleNames: string[]): Option[] {
  const roleIds = new Set(getAll('roles').filter((r) => roleNames.includes(r.name)).map((r) => r.id));
  return getAll('users').filter((u) => roleIds.has(u.roleId)).map((u) => ({ value: u.id, label: u.name }));
}
export const supervisorOptions = (): Option[] => usersWithRole('Recovery Supervisor');
export const monitoringOfficerOptions = (): Option[] => usersWithRole('Recovery Supervisor', 'Recovery Head', 'Head Office Officer');
export const legalOfficerOptions = (): Option[] => usersWithRole('Legal Officer');
export const roleOptions = (): Option[] => getAll('roles').map((r) => ({ value: r.id, label: r.name }));
export const userOptions = (): Option[] => getAll('users').map((u) => ({ value: u.id, label: u.name }));
export const templateOptions = (channel?: string): Option[] =>
  getAll('templates')
    .filter((t) => !channel || t.channel === channel)
    .map((t) => ({ value: t.id, label: `${t.name} [${t.channel}]` }));

export function lookupOptions(type: string): Option[] {
  const items = getAll('lookups').filter((l) => l.type === type && l.status === 'Active');
  return items.map((l) => ({ value: l.label, label: l.label }));
}

export const departmentOptions = (): Option[] =>
  getAll('departments')
    .filter((d) => d.status === 'Active')
    .map((d) => ({ value: d.id, label: `${d.name} (${d.tier})` }));

export const unitOptions = (departmentId?: string): Option[] =>
  getAll('org_units')
    .filter((u) => u.status === 'Active' && (!departmentId || u.departmentId === departmentId))
    .map((u) => ({ value: u.id, label: `${u.name} (${u.code})` }));

export const lawChamberOptions = (): Option[] =>
  getAll('law_chambers')
    .filter((c) => c.status === 'Active')
    .map((c) => ({ value: c.name, label: `${c.name} (${c.district})` }));

export const newspaperOptions = (): Option[] =>
  getAll('newspapers')
    .filter((n) => n.status === 'Active')
    .map((n) => ({ value: n.name, label: `${n.name} – ${n.language}` }));

export const valuationVendorOptions = (): Option[] =>
  getAll('valuation_vendors')
    .filter((v) => v.status === 'Active')
    .map((v) => ({ value: v.name, label: `${v.name}${v.bbCompliant ? ' (BB Enlisted)' : ''}` }));

export const securityTypeOptions = (): Option[] => {
  const fromRegistry = getAll('security_types')
    .filter((s) => s.status === 'Active')
    .map((s) => ({ value: s.name, label: s.name }));
  return fromRegistry.length ? fromRegistry : lookupOptions('Collateral Type');
};

export const insuranceCompanyOptions = (): Option[] =>
  getAll('insurance_companies')
    .filter((i) => i.status === 'Active')
    .map((i) => ({ value: i.name, label: i.name }));

export const rescheduleTemplateOptions = (proposalType?: string): Option[] =>
  getAll('reschedule_templates')
    .filter((t) => t.status === 'Active' && (!proposalType || t.proposalType === proposalType))
    .map((t) => ({ value: t.id, label: `${t.name} [${t.proposalType}]` }));

export const gatewayOptions = (channel?: string): Option[] =>
  getAll('gateways')
    .filter((g) => g.status === 'Active' && (!channel || g.channel === channel))
    .map((g) => ({ value: g.id, label: `${g.name} (${g.senderId})` }));
