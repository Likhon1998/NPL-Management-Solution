import type { Branch, BorrowerType, Customer, InstallmentFrequency, Loan, PanelLawyer, RecoveryManager, Region, RetailType, Role, User } from '../../types';
import { MODULES, PERMISSION_ACTIONS } from '../modules';
import { addDays, addMonths, daysBetween } from '../../utils/format';
import { classifyDpd } from '../../utils/classification';
import { seedId } from '../../utils/id';
import { calculateInstallment, calculateOverdueInstallments, deriveLoanFinancials, worstClassification } from '../../services/business';
import { assignSubProduct } from '../../utils/subProduct';
import { base, TODAY } from './base';
import { createRng, type Rng } from './rng';

/* ------------------------------ Regions ------------------------------ */
export function buildRegions(): Region[] {
  const defs: [string, string, string][] = [
    ['R01', 'Dhaka Region', 'Mr. Abdul Karim Sarker'],
    ['R02', 'Chattogram Region', 'Mr. Nurul Amin Chowdhury'],
    ['R03', 'Khulna–Rajshahi Region', 'Ms. Farida Yeasmin'],
  ];
  return defs.map((d, i) => ({ ...base('regions', i + 1, 400), code: d[0], name: d[1], head: d[2], status: 'Active' as const }));
}

/* ------------------------------ Branches ------------------------------ */
// [code, name, district, division, manager, lat, lng, regionNo]
const BRANCH_DATA: [string, string, string, string, string, number, number, number][] = [
  ['001', 'Motijheel Corporate', 'Dhaka', 'Dhaka', 'Mr. Anwar Hossain', 23.733, 90.4172, 1],
  ['002', 'Gulshan', 'Dhaka', 'Dhaka', 'Ms. Shahnaz Parvin', 23.7925, 90.4078, 1],
  ['003', 'Dhanmondi', 'Dhaka', 'Dhaka', 'Mr. Shahidul Alam', 23.7461, 90.3742, 1],
  ['004', 'Agrabad', 'Chattogram', 'Chattogram', 'Mr. Mahbubur Rahman', 22.325, 91.812, 2],
  ['005', 'Khulna Main', 'Khulna', 'Khulna', 'Mr. Jahangir Kabir', 22.8456, 89.5403, 3],
  ['006', 'Rajshahi', 'Rajshahi', 'Rajshahi', 'Ms. Rezwana Karim', 24.3745, 88.6042, 3],
  ['007', 'Sylhet Zindabazar', 'Sylhet', 'Sylhet', 'Mr. Abdul Mannan', 24.8949, 91.8687, 2],
  ['008', 'Bogura', 'Bogura', 'Rajshahi', 'Mr. Delwar Hossain', 24.8465, 89.3773, 3],
  ['009', 'Barishal', 'Barishal', 'Barishal', 'Mr. Kamrul Hasan', 22.701, 90.3535, 3],
  ['010', 'Cumilla', 'Cumilla', 'Chattogram', 'Ms. Salma Khatun', 23.4607, 91.1809, 2],
];

export function buildBranches(): Branch[] {
  return BRANCH_DATA.map((b, i) => ({
    ...base('branches', i + 1, 400),
    regionId: seedId('regions', b[7]),
    code: b[0],
    name: b[1],
    district: b[2],
    division: b[3],
    manager: b[4],
    phone: `02-55${b[0]}0${i}00`,
    lat: b[5],
    lng: b[6],
    status: 'Active' as const,
  }));
}

/* -------------------------------- Roles -------------------------------- */
function perms(actionsByModule: Record<string, string[]> | 'all', defaultActions: string[] = []): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of MODULES) {
    if (actionsByModule === 'all') out[m.key] = [...PERMISSION_ACTIONS];
    else out[m.key] = actionsByModule[m.key] ?? defaultActions;
  }
  return out;
}

export function buildRoles(): Role[] {
  const adminModules = { authentication: ['view'], administration: ['view'], 'global-parameters': ['view'] };
  const defs: [string, Role['persona'], string, Record<string, string[]>][] = [
    ['Super Administrator', 'Administrator', 'Full access to every module and configuration.', perms('all')],
    ['Recovery Head', 'Head Office', 'Head of Special Asset Management Division – approvals and portfolio oversight.', perms({}, ['view', 'create', 'edit', 'approve', 'export'])],
    [
      'Recovery Manager',
      'RM',
      'Field recovery officer – manages assigned loans, PTPs, calls and visits.',
      perms(
        {
          'loan-monitoring': ['view', 'edit', 'export'],
          'rm-performance': ['view', 'create', 'export'],
          'ptp-calls': ['view', 'create', 'edit', 'delete', 'export'],
          'gps-tracking': ['view', 'create'],
          settlement: ['view', 'create'],
          restructuring: ['view', 'create'],
          collateral: ['view', 'create'],
          documentation: ['view', 'create'],
          'reminder-history': ['view'],
          'reminder-letters': ['view', 'create', 'edit', 'export'],
          'rm-parking': ['view', 'create', 'edit', 'export'],
          'ai-notifications': ['view', 'create'],
          'write-off': ['view', 'create'],
        },
        [],
      ),
    ],
    [
      'Legal Officer',
      'Legal Officer',
      'Manages litigation, notices and legal documentation.',
      perms({ legal: ['view', 'create', 'edit', 'delete', 'export'], documentation: ['view', 'create', 'edit'], 'loan-monitoring': ['view'], collateral: ['view', 'create', 'edit'], 'write-off': ['view', 'create'], settlement: ['view'] }, []),
    ],
    [
      'Branch Manager',
      'Supervisor',
      'Branch-level visibility on defaulted accounts and PTP follow-up.',
      perms({ 'loan-monitoring': ['view'], 'ptp-calls': ['view', 'create'], 'rm-performance': ['view'], settlement: ['view', 'create'], restructuring: ['view', 'create'], collateral: ['view', 'create', 'edit'], 'write-off': ['view', 'create'], 'reminder-letters': ['view', 'create', 'export'], 'rm-parking': ['view', 'create', 'export'] }, []),
    ],
    [
      'Compliance & Audit Officer',
      'Auditor',
      'Read-only audit visibility across modules with compliance and audit log governance.',
      perms({ 'audit-log': ['view', 'export'], compliance: ['view', 'create', 'edit', 'delete', 'approve', 'export'], analytics: ['view', 'export'] }, ['view']),
    ],
    [
      'Recovery Supervisor',
      'Supervisor',
      'Supervises a team of Recovery Managers – reviews PTPs, visits, settlement and restructuring proposals.',
      perms({ ...adminModules, 'loan-monitoring': ['view', 'edit', 'export'], 'rm-performance': ['view', 'create', 'edit', 'approve', 'export'], 'ptp-calls': ['view', 'create', 'edit', 'delete', 'export'], 'gps-tracking': ['view', 'create', 'export'], settlement: ['view', 'create', 'edit', 'approve'], restructuring: ['view', 'create', 'edit', 'approve', 'export'], 'write-off': ['view', 'create', 'edit', 'export'], collateral: ['view', 'create', 'edit', 'export'], 'ai-notifications': ['view', 'create', 'edit'], 'reminder-letters': ['view', 'create', 'edit', 'export'], 'rm-parking': ['view', 'create', 'edit', 'approve', 'export'], legal: ['view', 'create'], analytics: ['view', 'export'] }, ['view']),
    ],
    [
      'Head Office Officer',
      'Head Office',
      'Head-office recovery officer – portfolio analytics, approvals support and reporting.',
      perms({ ...adminModules, analytics: ['view', 'create', 'export'], 'write-off': ['view', 'create', 'edit', 'approve', 'export'], settlement: ['view', 'create', 'edit', 'approve', 'export'], restructuring: ['view', 'create', 'edit', 'approve', 'export'], collateral: ['view', 'create', 'edit', 'export'], 'ai-notifications': ['view', 'create', 'edit'], compliance: ['view', 'edit'], documentation: ['view', 'create', 'edit'] }, ['view', 'export']),
    ],
  ];
  return defs.map((d, i) => ({ ...base('roles', i + 1, 400), name: d[0], persona: d[1], description: d[2], permissions: d[3], status: 'Active' as const }));
}

/* -------------------------------- Users -------------------------------- */
// RM table: [name, branchNo, designation, username, supervisorUserNo]
const RM_DATA: [string, number, string, string, number][] = [
  ['Kamal Uddin', 1, 'Senior Recovery Manager', 'rm.kamal', 4],
  ['Sumaiya Rahman', 2, 'Recovery Manager', 'rm.sumaiya', 5],
  ['Imran Chowdhury', 4, 'Senior Recovery Manager', 'rm.imran', 6],
  ['Nazmul Haque', 3, 'Recovery Manager', 'rm.nazmul', 5],
  ['Farzana Yasmin', 5, 'Recovery Manager', 'rm.farzana', 7],
  ['Mizanur Rahman', 6, 'Recovery Manager', 'rm.mizan', 7],
  ['Abu Sayeed Khan', 7, 'Recovery Manager', 'rm.sayeed', 6],
  ['Rubina Akhter', 8, 'Assistant Recovery Manager', 'rm.rubina', 7],
  ['Tariqul Islam', 9, 'Assistant Recovery Manager', 'rm.tariq', 7],
  ['Habibur Rahman', 10, 'Recovery Manager', 'rm.habib', 6],
  ['Shirin Sultana', 1, 'Recovery Manager', 'rm.shirin', 4],
  ['Redwan Karim', 4, 'Recovery Manager', 'rm.redwan', 6],
];

/** User numbering: 1 admin, 2-3 head office, 4-7 supervisors, 8-10 legal, 11-12 auditors, 13-24 RMs. */
export const USER_NO = { admin: 1, head: 2, headOffice2: 3, supervisors: [4, 5, 6, 7], legal: [8, 9, 10], auditors: [11, 12], rmFirst: 13 } as const;

/** Map seed users onto the 12 organizational units defined in buildOrgUnits(). */
function unitNoForUser(userIndex: number, _roleNo: number, deptNo: number): number {
  const userNo = userIndex + 1;
  // Prefer the unit whose headUserId points at this user (see buildOrgUnits).
  const byHead: Record<number, number> = {
    1: 12,
    2: 1,
    3: 2,
    4: 4,
    5: 5,
    7: 6,
    8: 7,
    9: 8,
    11: 11,
    13: 3,
  };
  if (byHead[userNo]) return byHead[userNo];
  // Fallback: first unit under the user's department.
  const byDept: Record<number, number> = { 1: 1, 2: 3, 3: 5, 4: 7, 5: 9, 6: 10, 7: 11, 8: 12 };
  return byDept[deptNo] ?? 12;
}

export function buildUsers(): User[] {
  // [name, username, designation, roleNo, branchNo, status, employeeId, deptNo]
  const defs: [string, string, string, number, number, User['status'], string, number][] = [
    ['Md. Rafiqul Islam', 'admin', 'System Administrator', 1, 1, 'Active', 'NCC-1001', 8],
    ['Dr. Farhana Akter', 'recovery.head', 'EVP & Head of Special Asset Management', 2, 1, 'Active', 'NCC-1002', 1],
    ['Mr. Anwar Kabir', 'ho.deputy', 'SVP & Deputy Head, Special Asset Management (Head Office)', 8, 1, 'Active', 'NCC-1003', 1],
    ['Md. Anisur Rahman', 'sup.dhaka1', 'Recovery Supervisor – Dhaka Central', 7, 1, 'Active', 'NCC-1101', 2],
    ['Rehana Parvin', 'sup.dhaka2', 'Recovery Supervisor – Dhaka North & South', 7, 2, 'Active', 'NCC-1102', 3],
    ['Mahfuzur Rahman Chowdhury', 'sup.ctg', 'Recovery Supervisor – Chattogram Region', 7, 4, 'Active', 'NCC-1103', 2],
    ['Selim Reza', 'sup.khulna', 'Recovery Supervisor – Khulna–Rajshahi Region', 7, 5, 'Active', 'NCC-1104', 3],
    ['Barrister Tanvir Hossain', 'legal.officer', 'Senior Legal Officer', 4, 1, 'Active', 'NCC-1201', 4],
    ['Nadia Afrin Khan', 'legal.nadia', 'Legal Officer (Litigation)', 4, 1, 'Active', 'NCC-1202', 4],
    ['Sohel Rana', 'legal.sohel', 'Legal Officer (Chattogram)', 4, 4, 'Active', 'NCC-1203', 4],
    ['Nusrat Jahan', 'compliance', 'Compliance & Internal Auditor', 6, 1, 'Active', 'NCC-1301', 7],
    ['Tahmina Sultana', 'audit.tahmina', 'Internal Auditor', 6, 1, 'Locked', 'NCC-1302', 7],
    ...RM_DATA.map((r, idx): [string, string, string, number, number, User['status'], string, number] => [
      r[0],
      r[3],
      r[2],
      3,
      r[1],
      'Active',
      `NCC-${2100 + idx * 7}`,
      idx % 2 === 0 ? 2 : 3,
    ]),
  ];
  return defs.map((d, i) => ({
    ...base('users', i + 1, 380),
    employeeId: d[6],
    name: d[0],
    username: d[1],
    email: `${d[0].toLowerCase().replace(/^(dr\.|mr\.|md\.|barrister)\s+/, '').replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.')}@ncc.test`,
    phone: `01700-0000${String(i + 10)}`,
    designation: d[2],
    roleId: seedId('roles', d[3]),
    branchId: seedId('branches', d[4]),
    regionId: seedId('regions', BRANCH_DATA[d[4] - 1][7]),
    departmentId: seedId('departments', d[7]),
    unitId: seedId('org_units', unitNoForUser(i, d[3], d[7])),
    status: d[5],
    loginPassword: 'pass123',
    failedAttempts: d[5] === 'Locked' ? 5 : 0,
    lastLoginAt: d[5] === 'Active' ? new Date(Date.now() - (i + 1) * 3600_000 * 7).toISOString() : undefined,
  }));
}

/* --------------------------------- RMs --------------------------------- */
export function buildRms(): RecoveryManager[] {
  const rng = createRng(7);
  return RM_DATA.map((d, i) => {
    const b = BRANCH_DATA[d[1] - 1];
    const fieldStatus: RecoveryManager['fieldStatus'] = i === 10 || i === 11 ? 'Out of Office' : i === 8 ? 'Inactive' : 'Active';
    return {
      ...base('rms', i + 1, 360),
      employeeId: `NCC-${2100 + i * 7}`,
      name: d[0],
      phone: `01800-1000${String(i + 10)}`,
      email: `${d[0].split(' ')[0].toLowerCase()}.${d[0].split(' ').slice(-1)[0].toLowerCase()}@ncc.test`,
      designation: d[2],
      branchId: seedId('branches', d[1]),
      regionId: seedId('regions', b[7]),
      zone: `${b[2]} ${i === 0 ? 'Central' : i === 10 ? 'Motijheel' : i === 11 ? 'Port Area' : 'Territory'}`.trim(),
      userId: seedId('users', USER_NO.rmFirst + i),
      supervisorId: seedId('users', d[4]),
      joinDate: addDays(TODAY, -rng.int(500, 2600)),
      monthlyTarget: rng.int(60, 160) * 100_000,
      status: 'Active' as const,
      fieldStatus,
      lastFieldActivityAt: new Date(Date.now() - (i + 1) * 1800_000).toISOString(),
      lat: b[5] + rng.float(-0.02, 0.02),
      lng: b[6] + rng.float(-0.02, 0.02),
    };
  });
}

/* ---------------------------- Panel lawyers ---------------------------- */
export function buildPanelLawyers(): PanelLawyer[] {
  const defs: [string, string, string, string, string, string][] = [
    ['Barrister Rezaul Karim', 'Karim & Associates ', 'BAR-1182', 'Artha Rin Adalat, Banking recovery', 'Artha Rin Adalat Dhaka, High Court Division', 'Dhaka'],
    ['Adv. Shamima Nasrin', 'Nasrin Law Chamber ', 'BC-20491', 'Execution & mortgage enforcement', 'Artha Rin Adalat Dhaka, Execution courts', 'Dhaka'],
    ['Adv. Abdul Khaleque', 'Khaleque & Partners ', 'BC-17325', 'Cheque dishonour (Section 138), Criminal', 'CMM Court Dhaka, Magistrate courts', 'Dhaka'],
    ['Adv. Mahmudul Hasan', 'Hasan Legal Consultants ', 'BC-30876', 'Artha Rin Adalat, Certificate cases', 'Artha Rin Adalat Chattogram, Cumilla, Sylhet', 'Chattogram'],
    ['Barrister Farhad Anwar', 'Anwar Chambers ', 'BAR-0957', 'Arbitration & commercial disputes', 'Arbitration Tribunal, Khulna & Rajshahi courts', 'Khulna'],
  ];
  return defs.map((d, i) => ({
    ...base('panel_lawyers', i + 1, 380),
    name: d[0],
    chamber: d[1],
    barEnrolmentNo: d[2],
    specialization: d[3],
    courts: d[4],
    phone: `01911-5500${i}0`,
    email: `${d[0].toLowerCase().replace(/^(barrister|adv\.)\s+/, '').replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.')}@chamber.test`,
    empanelledOn: addDays(TODAY, -(900 + i * 140)),
    status: 'Active' as const,
  }));
}

/* ------------------------------ Customers ------------------------------ */
const FIRST_M = ['Abdul', 'Md. Alamgir', 'Rashed', 'Harun', 'Jahid', 'Shafiqul', 'Monirul', 'Anisur', 'Golam', 'Faruk', 'Salim', 'Khaled', 'Nurul', 'Sajjad', 'Zakir', 'Babul', 'Ershad', 'Mofazzal', 'Ataur', 'Liton', 'Mahmud', 'Iqbal', 'Delwar', 'Habib', 'Sohrab', 'Jashim', 'Tofazzal', 'Wahid', 'Zahid', 'Rezaul', 'Shamsul', 'Masud'];
const FIRST_F = ['Rokeya', 'Shirin', 'Nasrin', 'Taslima', 'Parveen', 'Sabina', 'Morjina', 'Halima', 'Rahima', 'Jesmin', 'Shahana', 'Ferdousi', 'Nazma', 'Salma', 'Mahmuda', 'Lipi'];
const LAST = ['Hossain', 'Ahmed', 'Rahman', 'Chowdhury', 'Sarker', 'Mia', 'Khan', 'Talukdar', 'Biswas', 'Bhuiyan', 'Siddique', 'Mollah', 'Sikder', 'Majumder', 'Dewan', 'Islam', 'Akand', 'Pramanik', 'Howlader', 'Munshi', 'Fakir', 'Gazi', 'Hawlader', 'Matubbar', 'Patwary', 'Roy', 'Das', 'Ali', 'Uddin', 'Karim'];
const BUSINESS: [string, string][] = [
  ['Textiles Ltd.', 'Textile & Garments'],
  ['Steel & Re-rolling Mills', 'Steel & Metal'],
  ['Agro Processing Ltd.', 'Agro Processing'],
  ['Poultry & Dairy Farm', 'Poultry & Dairy'],
  ['Pharmaceuticals', 'Pharmaceuticals'],
  ['Ceramics Industries', 'Ceramics'],
  ['Construction & Builders', 'Construction'],
  ['Trading Corporation', 'Wholesale Trading'],
  ['Jute Mills Ltd.', 'Jute'],
  ['Leather Works', 'Leather'],
  ['Shrimp Export Ltd.', 'Fisheries'],
  ['Transport & Logistics', 'Transport'],
  ['Properties & Developers', 'Real Estate'],
  ['Packaging & Printing', 'Printing & Packaging'],
  ['Rice Mills', 'Food Grain'],
];
const EMPLOYERS = ['Service holder – private bank ', 'Garments executive ', 'Government service ', 'University teacher ', 'Doctor – private practice ', 'Small trader ', 'Pharma sales manager ', 'Engineer – telecom ', 'NGO programme officer ', 'Shop owner ', 'Freelance consultant ', 'Remittance earner – abroad '];

export const BORROWER_PLAN: { type: BorrowerType; retail?: RetailType; count: number }[] = [
  { type: 'Corporate', count: 20 },
  { type: 'SME', count: 30 },
  { type: 'Retail', retail: 'Home', count: 12 },
  { type: 'Retail', retail: 'Car', count: 10 },
  { type: 'Retail', retail: 'Personal', count: 13 },
  { type: 'Cards', count: 15 },
];

export function buildCustomers(): Customer[] {
  const rng = createRng(101);
  const out: Customer[] = [];
  const used = new Set<string>();
  const person = (female: boolean): string => {
    for (let t = 0; t < 200; t++) {
      const first = female ? rng.pick(FIRST_F) : rng.pick(FIRST_M);
      const name = `${first} ${rng.pick(LAST)}`;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
    return `${rng.pick(FIRST_M)} ${rng.pick(LAST)} ${out.length}`;
  };
  let n = 0;
  for (const plan of BORROWER_PLAN) {
    for (let k = 0; k < plan.count; k++) {
      const i = n++;
      const branchNo = (i % 10) + 1;
      const b = BRANCH_DATA[branchNo - 1];
      const female = plan.type !== 'Corporate' && plan.type !== 'SME' ? i % 5 === 3 : i % 9 === 4;
      const contact = person(female);
      let name = contact;
      let businessName: string;
      let businessType: string;
      if (plan.type === 'Corporate' || plan.type === 'SME') {
        const biz = BUSINESS[(i * 4 + (plan.type === 'SME' ? 3 : 0)) % BUSINESS.length];
        const family = contact.split(' ').slice(-1)[0];
        let company = `${family} ${biz[0]}`;
        let tries = 0;
        while (used.has(company)) {
          tries += 1;
          company = `${family} ${rng.pick(['Bengal', 'Padma', 'Meghna', 'Karnaphuli', 'Jamuna', 'Surma', 'Madhumati'])} ${biz[0]}${tries > 20 ? ` ${tries}` : ''}`;
        }
        used.add(company);
        name = company;
        businessName = plan.type === 'Corporate' ? `${family} Group ` : `Proprietor: ${contact}`;
        businessType = biz[1];
      } else {
        businessName = plan.type === 'Cards' ? `Card holder · ${rng.pick(EMPLOYERS)}` : rng.pick(EMPLOYERS);
        businessType = plan.type === 'Cards' ? 'Credit Cards' : `Retail – ${plan.retail} loan`;
      }
      out.push({
        ...base('customers', i + 1, 350),
        cif: `CIF-${String(100100 + i * 13)}`,
        borrowerType: plan.type,
        retailType: plan.retail,
        name,
        contactPerson: name === contact ? undefined : contact,
        businessName,
        businessType,
        nid: `NID-${String(rng.int(1000, 9999))}${String(rng.int(1000, 9999))}`,
        tin: `TIN-${String(rng.int(100000, 999999))}`,
        phone: `0171${rng.int(1000000, 9999999)}`,
        email: `${contact.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.')}@mail.test`,
        address: `${rng.int(1, 150)}/${rng.int(1, 9)} ${rng.pick(['Station Road', 'Bazar Road', 'College Road', 'Industrial Area', 'Highway Link Road', 'Mill Gate', 'Lake Road', 'Residential Area'])}, ${b[2]}`,
        district: b[2],
        division: b[3],
        branchId: seedId('branches', branchNo),
        riskGrade: plan.type === 'Corporate' ? rng.pick(['High', 'Critical', 'Medium'] as const) : rng.pick(['Medium', 'High', 'High', 'Critical', 'Low'] as const),
      });
    }
  }
  return out;
}

/* -------------------------------- Loans -------------------------------- */
const RELATIONSHIP_OFFICERS = ['Mr. Tanvir Ahmed', 'Ms. Sharmin Sultana', 'Mr. Masud Rana', 'Ms. Dilruba Yasmin', 'Mr. Kazi Shahadat', 'Mr. Habibur Sarker', 'Ms. Rumana Afroz', 'Mr. Aminul Haque', 'Ms. Lutfun Nahar', 'Mr. Sayed Jamal', 'Mr. Moinul Hasan', 'Ms. Tahera Khanam'];

interface LoanSpec {
  product: string;
  retailType?: RetailType;
  freq: InstallmentFrequency;
  tenure: number[];
  rate: number[];
  amounts: number[];
  secured: boolean;
}

const SPECS: Record<string, LoanSpec> = {
  'Term Loan': { product: 'Term Loan', freq: 'Quarterly', tenure: [48, 60, 84, 96], rate: [11, 11.5, 12, 13], amounts: [30e6, 60e6, 100e6, 180e6, 300e6, 500e6], secured: true },
  'Project Loan': { product: 'Project Loan', freq: 'Half-Yearly', tenure: [84, 96, 120], rate: [11, 12, 12.5], amounts: [100e6, 200e6, 350e6, 600e6, 800e6], secured: true },
  'Working Capital': { product: 'Working Capital', freq: 'Bullet', tenure: [12, 12, 24], rate: [12, 13, 14], amounts: [20e6, 40e6, 80e6, 150e6, 250e6], secured: true },
  'Trade Finance (LTR)': { product: 'Trade Finance (LTR)', freq: 'Bullet', tenure: [6, 9, 12], rate: [12.5, 13, 14], amounts: [15e6, 30e6, 60e6, 120e6], secured: true },
  'Demand Loan': { product: 'Demand Loan', freq: 'Bullet', tenure: [12, 18], rate: [12, 13], amounts: [10e6, 25e6, 50e6, 90e6], secured: true },
  'SME Term Loan': { product: 'SME Term Loan', freq: 'Monthly', tenure: [36, 48, 60, 84], rate: [12, 13, 14, 15], amounts: [3e6, 5e6, 8e6, 14e6, 25e6, 40e6], secured: true },
  'SME Working Capital': { product: 'SME Working Capital', freq: 'Bullet', tenure: [12, 12, 18], rate: [13, 14, 15], amounts: [2e6, 4e6, 7e6, 12e6, 20e6], secured: true },
  'Agri Loan': { product: 'Agri Loan', freq: 'Half-Yearly', tenure: [24, 36, 48], rate: [9, 10, 11], amounts: [1.5e6, 3e6, 5e6, 9e6], secured: true },
  'Cash Credit (Hypo)': { product: 'Cash Credit (Hypo)', freq: 'Bullet', tenure: [12], rate: [13.5, 14, 15], amounts: [3e6, 6e6, 10e6, 18e6, 30e6], secured: true },
  'Home Loan': { product: 'Home Loan', retailType: 'Home', freq: 'Monthly', tenure: [120, 180, 240], rate: [9, 9.5, 10.5], amounts: [4e6, 6e6, 9e6, 13e6, 20e6, 28e6], secured: true },
  'Car Loan': { product: 'Car Loan', retailType: 'Car', freq: 'Monthly', tenure: [48, 60, 84], rate: [11, 12, 13], amounts: [1.5e6, 2.2e6, 3.5e6, 5e6, 8e6], secured: true },
  'Personal Loan': { product: 'Personal Loan', retailType: 'Personal', freq: 'Monthly', tenure: [24, 36, 48, 60], rate: [14, 15, 16, 17], amounts: [3e5, 5e5, 8e5, 12e5, 2e6, 3e6], secured: false },
  'Credit Card – Classic': { product: 'Credit Card – Classic', freq: 'Monthly', tenure: [36], rate: [22, 24], amounts: [1e5, 1.5e5, 2.5e5], secured: false },
  'Credit Card – Gold': { product: 'Credit Card – Gold', freq: 'Monthly', tenure: [36], rate: [22, 24], amounts: [3e5, 4e5, 6e5], secured: false },
  'Credit Card – Platinum': { product: 'Credit Card – Platinum', freq: 'Monthly', tenure: [36], rate: [20, 22], amounts: [8e5, 1e6, 1.5e6], secured: false },
};

export const PRODUCT_NAMES = Object.keys(SPECS);

const CORP_PRODUCTS = ['Term Loan', 'Working Capital', 'Project Loan', 'Trade Finance (LTR)', 'Demand Loan'];
const SME_PRODUCTS = ['SME Term Loan', 'SME Working Capital', 'Agri Loan', 'Cash Credit (Hypo)'];
const CARD_PRODUCTS = ['Credit Card – Classic', 'Credit Card – Gold', 'Credit Card – Platinum'];

/** Loans per customer inside each borrower group (totals 40 + 42 + 48 + 20 = 150). */
function loanCountFor(type: BorrowerType, indexInGroup: number): number {
  if (type === 'Corporate') return indexInGroup < 6 ? 3 : indexInGroup < 14 ? 2 : 1;
  if (type === 'SME') return indexInGroup < 12 ? 2 : 1;
  if (type === 'Retail') return indexInGroup < 13 ? 2 : 1;
  return indexInGroup < 5 ? 2 : 1;
}

function productFor(c: Customer, idxInCustomer: number, custIdx: number): string {
  if (c.borrowerType === 'Corporate') return CORP_PRODUCTS[(custIdx + idxInCustomer * 2) % CORP_PRODUCTS.length];
  if (c.borrowerType === 'SME') return SME_PRODUCTS[(custIdx + idxInCustomer) % SME_PRODUCTS.length];
  if (c.borrowerType === 'Cards') return CARD_PRODUCTS[(custIdx + idxInCustomer) % CARD_PRODUCTS.length];
  if (idxInCustomer === 0) return c.retailType === 'Home' ? 'Home Loan' : c.retailType === 'Car' ? 'Car Loan' : 'Personal Loan';
  return c.retailType === 'Personal' ? 'Car Loan' : 'Personal Loan';
}

/** Target DPD pool for the 150 loans (shuffled): 10 current, 14 early, 26 SMA, 32 SS, 28 DF, 40 BL. */
function dpdPool(rng: Rng): number[] {
  const bands: [number, number, number][] = [
    [0, 0, 10],
    [1, 29, 14],
    [30, 89, 26],
    [90, 179, 32],
    [180, 269, 28],
    [270, 540, 40],
  ];
  const pool: number[] = [];
  bands.forEach(([lo, hi, n]) => {
    for (let k = 0; k < n; k++) pool.push(lo === hi ? lo : lo + Math.floor(((k + rng.next() * 0.9) / n) * (hi - lo + 1)));
  });
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

const round = (n: number, to: number) => Math.round(n / to) * to;

export function buildLoans(customers: Customer[], rms: RecoveryManager[]): Loan[] {
  const rng = createRng(2026);
  const pool = dpdPool(rng);
  const out: Loan[] = [];
  const usedAcc = new Set<string>();
  const groupIdx: Record<string, number> = {};
  const rmUse: Record<string, number> = {};
  let k = 0;

  customers.forEach((cust, custIdx) => {
    // index inside the whole borrower type group (Retail sub-groups share one counter)
    const typeKey = cust.borrowerType;
    groupIdx[typeKey] = (groupIdx[typeKey] ?? -1) + 1;
    const count = loanCountFor(cust.borrowerType, groupIdx[typeKey]);
    const branchNo = parseInt(cust.branchId.split('-')[1], 10);
    const branchRms = rms.filter((r) => r.branchId === cust.branchId);

    for (let li = 0; li < count; li++) {
      const idx = out.length;
      const spec = SPECS[productFor(cust, li, custIdx)];
      const dpd = pool[k++];
      const freq = spec.freq;
      const freqDays = freq === 'Monthly' ? 30 : freq === 'Quarterly' ? 91 : freq === 'Half-Yearly' ? 182 : 365;
      const rm = branchRms[(rmUse[cust.branchId] = (rmUse[cust.branchId] ?? -1) + 1) % branchRms.length];
      const rate = rng.pick(spec.rate);
      let tenure = rng.pick(spec.tenure);
      const disbAmt = round(rng.pick(spec.amounts) * rng.pick([1, 1, 1.25, 1.5]), spec.amounts[0] >= 1e6 ? 50_000 : 5_000);
      const oldest = dpd > 0 ? addDays(TODAY, -dpd) : undefined;

      let disbDate: string;
      if (freq === 'Bullet' && oldest) {
        disbDate = addMonths(oldest, -tenure);
      } else if (oldest) {
        disbDate = addDays(oldest, -rng.int(freqDays + 30, 800));
        tenure = Math.max(tenure, Math.ceil(daysBetween(disbDate, oldest) / 30) + 1);
      } else {
        // performing facility: expiry must still be in the future
        disbDate = addDays(TODAY, -(freq === 'Bullet' ? rng.int(30, 250) : rng.int(300, 1400)));
        tenure = Math.max(tenure, Math.ceil(daysBetween(disbDate, TODAY) / 30) + 4);
      }
      const expiry = freq === 'Bullet' && oldest ? oldest : addMonths(disbDate, tenure);
      const sanctionDate = addDays(disbDate, -rng.int(3, 25));
      const emi = calculateInstallment(disbAmt, rate, tenure, freq);

      const isCard = cust.borrowerType === 'Cards';
      const fraction = isCard ? rng.float(0.55, 1) : dpd >= 90 ? rng.float(0.6, 1) : rng.float(0.4, 0.98);
      const principal = round(disbAmt * fraction, 100);
      const accrualDays = Math.min(dpd, 900);
      const interest = dpd > 0 ? round((principal * rate * accrualDays * 0.9) / 36500, 100) : round(((principal * rate) / 1200) * rng.float(0.2, 1), 100);
      const n = calculateOverdueInstallments(dpd, freq);
      const penal = dpd > 0 ? round(Math.min(principal, n * emi) * 0.02 * (dpd / 365), 100) : 0;
      const charges = dpd > 0 ? round(Math.max(1500, principal * rng.float(0.0004, 0.0025)), 100) : 0;
      const cls = classifyDpd(dpd);
      const classified = cls === 'Sub-Standard' || cls === 'Doubtful' || cls === 'Bad/Loss';
      const suspense = classified ? Math.round((interest + penal) * rng.float(0.85, 1)) : 0;
      const unapplied = cls === 'Doubtful' || cls === 'Bad/Loss' ? round(principal * (rate / 100) * (Math.min(Math.max(dpd - 180, 0), 540) / 365) * 0.5, 100) : 0;

      let account: string;
      do {
        account = isCard ? `CC-${rng.int(1000, 9999)}-${rng.int(1000, 9999)}-${rng.int(1000, 9999)}` : `1${String(branchNo).padStart(3, '0')}-${rng.int(100, 999)}-${String(rng.int(10000, 99999))}`;
      } while (usedAcc.has(account));
      usedAcc.add(account);

      const peak = dpd > 0 ? dpd + (rng.chance(0.3) ? rng.int(5, 60) : 0) : rng.chance(0.5) ? rng.int(10, 55) : 0;
      const draft = {
        principalOutstanding: principal,
        interest,
        penalInterest: penal,
        charges,
        unappliedInterest: unapplied,
        interestSuspense: suspense,
        emi,
        installmentFrequency: freq,
        oldestUnpaidDueDate: oldest,
        installmentCredit: 0,
        maturityDate: expiry,
        status: 'Active' as const,
        classification: cls,
        peakDpd: peak,
        historicalClassification: worstClassification(classifyDpd(peak), cls),
      };
      const derived = deriveLoanFinancials(draft, TODAY);

      out.push({
        ...base('loans', idx + 1, 300),
        accountNo: account,
        customerId: cust.id,
        branchId: cust.branchId,
        rmId: rm.id,
        product: spec.product,
        subProduct: assignSubProduct(spec.product, account),
        subProductSource: 'CBS',
        retailType: spec.retailType,
        sanctionDate,
        maturityDate: expiry,
        sanctionAmount: disbAmt,
        disbursementAmount: disbAmt,
        disbursementDate: disbDate,
        principalOutstanding: principal,
        interest,
        penalInterest: penal,
        charges,
        interestSuspense: suspense,
        unappliedInterest: unapplied,
        ...derived,
        interestRate: rate,
        tenureMonths: tenure,
        emi,
        installmentFrequency: freq,
        oldestUnpaidDueDate: oldest,
        installmentCredit: 0,
        status: 'Active',
        recoveryStatus: 'Regular Follow-up',
        collateralSummary: '',
        relationshipOfficer: RELATIONSHIP_OFFICERS[(branchNo + li * 3 + custIdx) % RELATIONSHIP_OFFICERS.length],
        monitoringOfficerId: rm.supervisorId ?? seedId('users', USER_NO.supervisors[0]),
        lastPaymentDate: dpd > 0 ? addDays(TODAY, -(dpd + rng.int(0, 20))) : addDays(TODAY, -rng.int(2, 28)),
      });
    }
  });
  return out;
}

export const secured = (product: string) => SPECS[product]?.secured ?? false;
