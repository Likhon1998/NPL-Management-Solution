/**
 * Seed data for Module 5 (Legal Management), Module 6 (Analytics – director list, groups) and
 * Module 7 (Information Management & Documentation).
 * Runs after the core / operations / RM seeds: it ENRICHES the existing customers and legal cases in place and builds the new
 * collections (court diary, legal costs, auctions, work orders, section 33 records, referrals, guarantors) plus a complete
 * document register. It uses its own rng so earlier seed sequences are not disturbed. All data is fictional.
 */
import type {
  Auction,
  Collateral,
  CourtDiaryEntry,
  Customer,
  DocumentRecord,
  Guarantor,
  KycStatus,
  LegalCase,
  LegalCost,
  LegalNotice,
  LegalReferral,
  Loan,
  PanelLawyer,
  Section33Record,
  User,
  WorkOrder,
} from '../../types';
import { addDays, addMonths } from '../../utils/format';
import { seedId } from '../../utils/id';
import { base, baseOn, isoAt, rel, TODAY } from './base';
import { createRng } from './rng';
import type { AuditEvent } from './operations';

export interface LegalInfoInput {
  loans: Loan[];
  customers: Customer[];
  users: User[];
  lawyers: PanelLawyer[];
  collaterals: Collateral[];
  legal_cases: LegalCase[];
  legal_notices: LegalNotice[];
  uploaders: string[];
}

export interface LegalInfoOutput {
  court_diary: CourtDiaryEntry[];
  legal_costs: LegalCost[];
  auctions: Auction[];
  work_orders: WorkOrder[];
  section33: Section33Record[];
  legal_referrals: LegalReferral[];
  guarantors: Guarantor[];
  documents: DocumentRecord[];
  auditEvents: AuditEvent[];
}

const uid = (n: number) => seedId('users', n);
const FEMALE = new Set(['Rokeya', 'Shirin', 'Nasrin', 'Taslima', 'Parveen', 'Sabina', 'Morjina', 'Halima', 'Rahima', 'Jesmin', 'Shahana', 'Ferdousi', 'Nazma', 'Salma', 'Mahmuda', 'Lipi']);
const GUARANTOR_FIRST = ['Abul', 'Kamrul', 'Rafiq', 'Jamal', 'Mostafa', 'Shahidul', 'Nurul', 'Tarek', 'Mahbub', 'Siraj', 'Alauddin', 'Fazlul', 'Monir', 'Selim', 'Zahirul', 'Kabir', 'Shamim', 'Raihan'];
const GUARANTOR_FIRST_F = ['Rehana', 'Nilufar', 'Shamsun', 'Dilara', 'Rubina', 'Hasina', 'Anwara', 'Maksuda'];
const LAST = ['Hossain', 'Ahmed', 'Rahman', 'Chowdhury', 'Sarker', 'Mia', 'Khan', 'Talukdar', 'Bhuiyan', 'Siddique', 'Sikder', 'Majumder', 'Dewan', 'Islam', 'Pramanik', 'Howlader', 'Munshi', 'Gazi', 'Patwary', 'Ali', 'Uddin', 'Karim'];
const DIRECTORS: [string, string][] = [
  ['Mr. Shafiul Alam ', 'Director'],
  ['Mrs. Rehana Kabir ', 'Spouse of Director'],
  ['Mr. Zahidul Haque ', 'Director'],
  ['Mr. Nasir Uddin Ahmed ', 'Sponsor shareholder'],
  ['Mrs. Farida Yesmin ', 'Director'],
  ['Mr. Anwarul Karim ', 'Son of Director'],
  ['Mr. Mizanur Rahman Bhuiyan ', 'Director'],
];
const GROUPS = ['Meghna Combine ', 'Padma Consortium ', 'Karnaphuli Holdings ', 'Jamuna Industrial Group ', 'Surma Enterprises Group ', 'Madhumati Associates ', 'Bengal Capital Group ', 'Brahmaputra Traders Group ', 'Teesta Ventures Group '];
const SOURCES = ['Business income', 'Salary income', 'Rental income', 'Export proceeds', 'Remittance', 'Agricultural income', 'Trading profit'];

export const DOC_CATEGORIES = ['Loan Documents', 'Security Documents', 'Valuation Documents', 'Insurance Documents', 'Legal Documents', 'KYC Documents'] as const;
export const POLICY_CATEGORY = 'Policy & Circular';

export function buildLegalInfo(inp: LegalInfoInput): LegalInfoOutput {
  const { loans, customers, lawyers, collaterals, legal_cases, legal_notices } = inp;
  const rng = createRng(6161);
  const auditEvents: AuditEvent[] = [];
  const ev = (date: string, hh: number, userId: string, module: string, action: string, entityType: string, entityId: string, description: string) =>
    auditEvents.push({ at: isoAt(date, hh, rng.int(0, 59)), userId, module, action, entityType, entityId, description });
  const loanById = new Map(loans.map((l) => [l.id, l]));
  const custById = new Map(customers.map((c) => [c.id, c]));
  const collByLoan = new Map<string, Collateral[]>();
  collaterals.forEach((c) => collByLoan.set(c.loanId, [...(collByLoan.get(c.loanId) ?? []), c]));
  const loansByCust = new Map<string, Loan[]>();
  loans.forEach((l) => loansByCust.set(l.customerId, [...(loansByCust.get(l.customerId) ?? []), l]));
  const legalUsers = [uid(8), uid(9), uid(10)];
  const pastDate = (d: string) => d <= TODAY;

  /* ------------------------------ customers: profile, KYC, groups, directors ------------------------------ */
  customers.forEach((c, i) => {
    const biz = c.borrowerType === 'Corporate' || c.borrowerType === 'SME';
    const person = (c.contactPerson ?? c.name).split(' ');
    const first = person[0];
    const family = person[person.length - 1];
    c.gender = FEMALE.has(first) ? 'Female' : 'Male';
    c.dateOfBirth = `${rng.int(1958, 1992)}-${String(rng.int(1, 12)).padStart(2, '0')}-${String(rng.int(1, 28)).padStart(2, '0')}`;
    c.fatherName = `Late ${rng.pick(GUARANTOR_FIRST)} ${family}`;
    c.motherName = `Mrs. ${rng.pick(GUARANTOR_FIRST_F)} ${family}`;
    c.maritalStatus = c.gender === 'Female' && rng.chance(0.2) ? 'Widowed' : rng.chance(0.85) ? 'Married' : 'Single';
    c.occupation = biz ? (c.borrowerType === 'Corporate' ? 'Managing Director' : 'Proprietor') : c.businessName.replace(/ \(Sample\)$/, '').replace(/^Card holder · /, '');
    if (biz) {
      const code = ['DHK', 'CTG', 'KHL', 'RAJ', 'SYL'][i % 5];
      c.tradeLicenseNo = `TL-${code}-${rng.int(2008, 2023)}-${rng.int(10000, 99999)}`;
      const roll = rng.next();
      c.tradeLicenseExpiry = roll < 0.12 ? rel(-rng.int(8, 160)) : roll < 0.32 ? rel(rng.int(3, 88)) : rel(rng.int(95, 520));
      c.binNo = `BIN-${rng.int(100000000, 999999999)}`;
      c.incorporationDate = addDays(TODAY, -rng.int(900, 6500));
      const sanction = (loansByCust.get(c.id) ?? []).reduce((s, l) => s + l.sanctionAmount, 0);
      c.annualTurnover = Math.round((sanction * rng.float(0.8, 3.2)) / 100000) * 100000;
      c.employees = c.borrowerType === 'Corporate' ? rng.int(120, 1400) : rng.int(8, 120);
    }
    const kroll = rng.next();
    const status: KycStatus = kroll < 0.72 ? 'Verified' : kroll < 0.84 ? 'Pending Review' : kroll < 0.94 ? 'Expired' : 'Incomplete';
    c.kycStatus = status;
    c.kycVerifiedOn = status === 'Incomplete' ? undefined : status === 'Expired' ? addDays(TODAY, -rng.int(400, 700)) : addDays(TODAY, -rng.int(20, 300));
    c.kycReviewDue = status === 'Incomplete' ? addDays(TODAY, -rng.int(10, 60)) : status === 'Expired' ? addDays(TODAY, -rng.int(5, 90)) : status === 'Pending Review' ? addDays(TODAY, rng.int(-10, 25)) : addDays(c.kycVerifiedOn!, 365);
    c.pep = i === 6 || i === 41 || i === 77;
    c.sourceOfFunds = rng.pick(SOURCES);
  });
  // borrower groups: pairs / triples of corporate and SME borrowers
  const corp = customers.filter((c) => c.borrowerType === 'Corporate');
  const sme = customers.filter((c) => c.borrowerType === 'SME');
  const groupPlan: [Customer[], string][] = [
    [corp.slice(0, 3), GROUPS[0]],
    [corp.slice(3, 5), GROUPS[1]],
    [corp.slice(6, 9), GROUPS[2]],
    [corp.slice(10, 12), GROUPS[3]],
    [sme.slice(0, 3), GROUPS[4]],
    [sme.slice(5, 7), GROUPS[5]],
    [sme.slice(10, 13), GROUPS[6]],
    [[corp[14], sme[16], sme[17]].filter(Boolean), GROUPS[7]],
    [sme.slice(22, 24), GROUPS[8]],
  ];
  groupPlan.forEach(([members, name], gi) => {
    members.forEach((m) => {
      m.groupId = `GRP-${String(gi + 1).padStart(3, '0')}`;
      m.groupName = name;
    });
  });
  // director-related borrowers
  const directorPool = [...corp.filter((c) => (loansByCust.get(c.id) ?? []).length), ...sme.filter((c) => (loansByCust.get(c.id) ?? []).length)];
  DIRECTORS.forEach((d, i) => {
    const c = directorPool[(i * 5 + 2) % directorPool.length];
    c.isDirectorRelated = true;
    c.directorName = d[0];
    c.directorRelation = d[1];
  });

  /* ------------------------------ guarantors ------------------------------ */
  const guarantors: Guarantor[] = [];
  const guaranteeTypes: Guarantor['guaranteeType'][] = ['Personal', 'Personal', 'Corporate', 'Third-party mortgagor'];
  loans.forEach((l, idx) => {
    const c = custById.get(l.customerId)!;
    if (l.status === 'Closed') return;
    let n = 0;
    if (c.borrowerType === 'Corporate') n = idx % 3 === 0 ? 2 : 1;
    else if (c.borrowerType === 'SME') n = idx % 4 === 3 ? 0 : idx % 3 === 0 ? 2 : 1;
    else if (c.retailType === 'Home' || c.retailType === 'Car') n = idx % 2 ? 1 : 0;
    else n = idx % 7 === 0 ? 1 : 0;
    for (let k = 0; k < n; k++) {
      const female = rng.chance(0.25);
      const fam = c.name.split(' ').slice(-1)[0];
      const own = k === 0 && rng.chance(0.45);
      const type = k === 1 ? 'Corporate' : guaranteeTypes[(idx + k) % guaranteeTypes.length];
      const name = type === 'Corporate' ? `${rng.pick(['Padma', 'Meghna', 'Jamuna', 'Surma', 'Karnaphuli'])} ${rng.pick(['Traders', 'Enterprise', 'Holdings', 'Trading Co.'])} Ltd. ` : `${female ? rng.pick(GUARANTOR_FIRST_F) : rng.pick(GUARANTOR_FIRST)} ${own ? fam : rng.pick(LAST)}`;
      const ksel = rng.next();
      guarantors.push({
        ...baseOn('guarantors', guarantors.length + 1, addDays(l.sanctionDate, 0) > TODAY ? TODAY : l.sanctionDate, 'SYSTEM', 11),
        customerId: c.id,
        loanId: l.id,
        name,
        relation: type === 'Corporate' ? 'Associate company' : own ? rng.pick(['Spouse', 'Brother', 'Father', 'Son']) : rng.pick(['Business partner', 'Friend', 'Relative', 'Associate director']),
        guaranteeType: type,
        nid: type === 'Corporate' ? 'N/A (company)' : `NID-${rng.int(1000, 9999)}${rng.int(1000, 9999)}`,
        tin: rng.chance(0.7) ? `TIN-${rng.int(100000, 999999)}` : undefined,
        phone: `0181${rng.int(1000000, 9999999)}`,
        address: `${rng.int(1, 90)} ${rng.pick(['Mill Road', 'Bazar Road', 'Park Road', 'College Gate'])}, ${c.district}`,
        occupation: type === 'Corporate' ? 'Company' : rng.pick(['Businessman', 'Service holder', 'Landlord', 'Retired official', 'Contractor']),
        netWorth: Math.round(l.sanctionAmount * rng.float(0.4, 1.6) / 100000) * 100000,
        guaranteeAmount: Math.round(l.sanctionAmount * rng.float(0.3, 1) / 100000) * 100000,
        kycStatus: ksel < 0.8 ? 'Verified' : ksel < 0.92 ? 'Pending Review' : 'Expired',
        status: l.status === 'Settled' ? 'Released' : 'Active',
      });
    }
  });

  /* ------------------------------ legal cases: district + court diary ------------------------------ */
  const court_diary: CourtDiaryEntry[] = [];
  const HEARING_OUTCOMES = ['Defendant sought time; adjourned', 'Summons served; written statement due', 'Evidence of PW-1 recorded', 'Arguments heard; judgment reserved', 'Decree passed in favour of the bank', 'Execution petition admitted', 'Attachment order issued for mortgaged property', 'Compromise talks recorded; next date fixed', 'Defendant absent; ex-parte hearing ordered'];
  const stageHearings: Record<LegalCase['stage'], number> = { 'Notice Issued': 0, Filed: 1, Summons: 2, Hearing: 3, Judgment: 4, Execution: 5, Disposed: 5 };
  const addDiary = (c: LegalCase, v: Omit<CourtDiaryEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy' | 'caseId' | 'loanId' | 'enteredByName'>) => {
    const entered = c.legalOfficerId ? (inp.users.find((u) => u.id === c.legalOfficerId)?.name ?? 'Legal Officer') : 'Legal Officer';
    court_diary.push({
      ...baseOn('court_diary', court_diary.length + 1, v.status === 'Scheduled' ? addDays(TODAY, -rng.int(1, 20)) : v.date <= TODAY ? v.date : TODAY, c.legalOfficerId ?? legalUsers[0], 12),
      caseId: c.id,
      loanId: c.loanId,
      enteredByName: entered,
      ...v,
    });
  };
  legal_cases.forEach((c, i) => {
    const cust = custById.get(loanById.get(c.loanId)!.customerId)!;
    c.district = /Chattogram/.test(c.court) ? 'Chattogram' : /Khulna|Arbitration/.test(c.court) ? 'Khulna' : /Dhaka/.test(c.court) ? 'Dhaka' : cust.district;
    const hearings = stageHearings[c.stage];
    if (c.stage !== 'Notice Issued') addDiary(c, { entryType: 'Filing deadline', date: c.filingDate, title: 'Plaint filed / case registered', notes: `${c.caseType} registered at ${c.court}.`, status: 'Completed', outcome: 'Case number allotted', lawyerId: c.lawyerId });
    let last = c.filingDate;
    for (let h = 0; h < hearings; h++) {
      const span = Math.max(20, Math.floor((new Date(`${TODAY}T00:00:00`).getTime() - new Date(`${c.filingDate}T00:00:00`).getTime()) / 86400000 / (hearings + 1)));
      let d = addDays(last, Math.max(12, span - rng.int(0, 8)));
      if (d >= TODAY) d = addDays(TODAY, -rng.int(3, 15) - (hearings - h));
      if (d <= last) d = addDays(last, 7);
      last = d;
      const adj = h % 3 === 0 && rng.chance(0.6);
      const outcome = HEARING_OUTCOMES[(i + h * 2) % HEARING_OUTCOMES.length];
      addDiary(c, { entryType: h === hearings - 1 && (c.stage === 'Judgment' || c.stage === 'Execution') ? 'Order / Judgment' : 'Hearing', date: d, time: ['10:30', '11:00', '11:30', '14:00'][(i + h) % 4], title: `Hearing #${h + 1}`, notes: 'Appearance by panel lawyer on behalf of the bank.', status: adj ? 'Adjourned' : 'Completed', outcome, nextDate: h < hearings - 1 ? undefined : c.nextHearingDate, lawyerId: c.lawyerId });
    }
    c.lastHearingDate = hearings ? last : undefined;
    if (c.status !== 'Closed' && c.nextHearingDate) {
      addDiary(c, { entryType: 'Hearing', date: c.nextHearingDate, time: ['10:30', '11:00', '14:30'][i % 3], title: `Hearing #${hearings + 1}`, notes: c.remarks, status: 'Scheduled', lawyerId: c.lawyerId });
    }
    if (c.status !== 'Closed' && i % 4 === 1) {
      addDiary(c, { entryType: 'Document submission', date: rel(rng.int(2, 20)), title: 'Submit certified copies / additional documents', notes: 'Documents to be filed before the next date.', status: 'Scheduled', lawyerId: c.lawyerId });
    }
    if (i % 5 === 2) addDiary(c, { entryType: 'Client meeting', date: addDays(TODAY, -rng.int(5, 40)), title: 'Case conference with panel lawyer', notes: 'Strategy and settlement options reviewed.', status: 'Completed', outcome: 'Lawyer to prepare comparative statement', lawyerId: c.lawyerId });
  });

  /* ------------------------------ legal costs ------------------------------ */
  const legal_costs: LegalCost[] = [];
  const addCost = (c: LegalCase, costType: LegalCost['costType'], amount: number, date: string, description: string, payee: string, status: LegalCost['status'], auctionId?: string, recoverable = true) => {
    const n = legal_costs.length + 1;
    legal_costs.push({
      ...baseOn('legal_costs', n, date <= TODAY ? date : TODAY, c.legalOfficerId ?? legalUsers[0], 11),
      caseId: c.id,
      loanId: c.loanId,
      costType,
      amount,
      date,
      description,
      payee,
      voucherNo: status === 'Paid' ? `VCH-LEG-${String(2600 + n)}` : undefined,
      status,
      auctionId,
      recoverable,
      paidOn: status === 'Paid' ? addDays(date, rng.int(1, 6)) > TODAY ? date : addDays(date, rng.int(1, 6)) : undefined,
    });
  };
  const roundTo = (n: number, to: number) => Math.round(n / to) * to;
  legal_cases.forEach((c, i) => {
    const lawyer = lawyers.find((l) => l.id === c.lawyerId);
    const fee = Math.min(1_500_000, Math.max(15_000, roundTo(c.claimAmount * 0.005, 500)));
    addCost(c, 'Court Fee', fee, addDays(c.filingDate, 1), `Court fee on claim of ৳ ${c.claimAmount.toLocaleString('en-IN')} (sample scale)`, c.court, 'Paid');
    addCost(c, 'Professional Fee', roundTo(Math.min(900_000, 40_000 + c.claimAmount * 0.003), 1000), addDays(c.filingDate, 3), 'Retainer / filing fee – panel lawyer', lawyer?.name ?? c.lawyer, 'Paid', undefined, false);
    if (c.stage !== 'Filed' && c.stage !== 'Notice Issued') addCost(c, 'Professional Fee', roundTo(Math.min(600_000, 25_000 + c.claimAmount * 0.002), 1000), addDays(c.filingDate, 90 + (i % 5) * 20), 'Appearance fee – hearing stage', lawyer?.name ?? c.lawyer, i % 4 === 0 ? 'Approved' : 'Paid', undefined, false);
    if (i % 2 === 0) addCost(c, 'Miscellaneous', rng.int(8, 60) * 500, addDays(c.filingDate, rng.int(10, 120)), rng.pick(['Certified copies & stamps', 'Process fee for summons', 'Photocopy and courier', 'Translation & notarisation']), 'Court / vendor', rng.chance(0.7) ? 'Paid' : 'Approved');
    if (i % 7 === 3) addCost(c, 'Miscellaneous', rng.int(10, 40) * 500, rel(rng.int(1, 12)), 'Estimated expense – commissioner visit', 'Court commissioner', 'Estimated');
  });

  /* ------------------------------ auctions ------------------------------ */
  const auctions: Auction[] = [];
  const NEWSPAPERS: [string, 'Bangla' | 'English'][] = [['Daily Sangbad Pratidin ', 'Bangla'], ['The Daily Bangla Star ', 'English'], ['Dainik Janatar Kantha ', 'Bangla'], ['The Eastern Observer ', 'English']];
  const auctionCases = legal_cases.filter((c) => (c.stage === 'Judgment' || c.stage === 'Execution' || c.stage === 'Hearing') && (collByLoan.get(c.loanId) ?? []).length).slice(0, 9);
  const auctionStatus: Auction['status'][] = ['Notice Published', 'Planned', 'Unsold', 'Postponed', 'Notice Published', 'Sold', 'Cancelled', 'Unsold', 'Planned'];
  auctionCases.forEach((c, i) => {
    const coll = (collByLoan.get(c.loanId) ?? [])[0];
    const status = auctionStatus[i % auctionStatus.length];
    const n = auctions.length + 1;
    const future = status === 'Planned' || status === 'Notice Published' || status === 'Postponed';
    const aDate = future ? rel(rng.int(6, 50)) : rel(-rng.int(10, 120));
    const reserve = roundTo(coll.forcedSaleValue * (i % 3 === 0 ? 1 : 0.9), 10000);
    const pubs = status === 'Planned' ? 0 : status === 'Cancelled' ? 1 : 2;
    const auctionId = seedId('auctions', n);
    const publications = Array.from({ length: pubs }, (_, k) => {
      const np = NEWSPAPERS[(i + k) % NEWSPAPERS.length];
      const publishedOn = future ? addDays(aDate, -rng.int(16, 30) + k * 2) : addDays(aDate, -rng.int(18, 32) + k * 2);
      return { id: `${auctionId}-P${k + 1}`, newspaper: np[0], language: np[1], publishedOn: publishedOn > TODAY ? addDays(TODAY, -k - 1) : publishedOn, adRef: `AD-${rng.int(1000, 9999)}/${2026}`, cost: rng.int(14, 52) * 1000 };
    });
    const sold = status === 'Sold';
    auctions.push({
      ...baseOn('auctions', n, publications[0]?.publishedOn ?? addDays(aDate, -40), c.legalOfficerId ?? legalUsers[0], 12),
      auctionNo: `AUC-${2026}-${String(n).padStart(3, '0')}`,
      caseId: c.id,
      loanId: c.loanId,
      collateralId: coll.id,
      auctionType: c.stage === 'Execution' ? 'Execution sale (court auction)' : 'Mortgage property auction (Artha Rin)',
      attempt: status === 'Unsold' ? 1 + (i % 2) : 1,
      reservePrice: reserve,
      auctionDate: aDate,
      venue: `${c.court.split(',')[0]} – notice board & compound`,
      status,
      publications,
      bidder: sold ? 'M/s Delta Property Developers ' : status === 'Unsold' ? undefined : undefined,
      bidAmount: sold ? roundTo(reserve * 1.04, 10000) : undefined,
      soldAmount: sold ? roundTo(reserve * 1.04, 10000) : undefined,
      saleDate: sold ? aDate : undefined,
      proceedsPosted: sold ? 0 : undefined,
      remarks: status === 'Unsold' ? 'No bid received at or above the reserve price.' : status === 'Postponed' ? 'Postponed by court order – new date to be notified.' : status === 'Cancelled' ? 'Cancelled after the borrower filed a stay application.' : sold ? 'Highest bid accepted – sale proceeds to be deposited and posted to the loan account.' : 'Notice published as per the court order.',
    });
    if (sold) coll.status = 'Sold';
    else if (future || status === 'Unsold') if (coll.status === 'Held') coll.status = 'Under Auction';
    publications.forEach((p) => addCost(c, 'Auction-related', p.cost, p.publishedOn, `Newspaper publication – ${p.newspaper}`, p.newspaper, 'Paid', auctionId));
    if (status !== 'Planned' && status !== 'Cancelled') addCost(c, 'Auction-related', rng.int(10, 40) * 1000, addDays(aDate, -10), 'Auction notice affixing, drum beating and sale-day expenses', 'Court bailiff', future ? 'Approved' : 'Paid', auctionId);
  });

  /* ------------------------------ third-party work orders ------------------------------ */
  const work_orders: WorkOrder[] = [];
  const VENDORS: [string, string][] = [['Karim Land Services ', 'Title search agency'], ['Prime Survey & Mapping ', 'Land surveyor'], ['Hasan & Co. Registrars ', 'Registration agent'], ['Legal Aid Associates ', 'Law firm'], ['Apex Valuers & Surveyors ', 'Valuer']];
  const WORK: [string, number][] = [['Title search & ownership verification', 85_000], ['Registered mortgage documentation', 150_000], ['Mutation (khatian) update', 60_000], ['Re-valuation & physical verification', 120_000], ['Power of attorney registration', 45_000], ['Mouza map & CS/RS record collection', 70_000]];
  const woLoans = [...legal_cases.map((c) => c.loanId), ...loans.filter((l) => l.dpd >= 90 && (collByLoan.get(l.id) ?? []).length).map((l) => l.id)].filter((id, i, a) => a.indexOf(id) === i && (collByLoan.get(id) ?? []).length).slice(0, 14);
  woLoans.forEach((loanId, i) => {
    const w = WORK[i % WORK.length];
    const v = VENDORS[(i * 2) % VENDORS.length];
    const orderDate = rel(-rng.int(8, 140));
    const total = roundTo(w[1] * rng.float(0.8, 1.7), 1000);
    const advance = roundTo(total * (i % 3 === 0 ? 0.3 : 0.5), 1000);
    const caseId = legal_cases.find((c) => c.loanId === loanId)?.id;
    const state = i % 5;
    const status: WorkOrder['status'] = state === 0 ? 'Completed' : state === 3 ? 'Issued' : 'In Progress';
    const n = work_orders.length + 1;
    const payments: WorkOrder['payments'] = [{ id: `${seedId('work_orders', n)}-P1`, kind: 'Advance' as const, amount: advance, date: addDays(orderDate, 2), reference: `ADV-${rng.int(1000, 9999)}` }];
    if (status === 'Completed') payments.push({ id: `${seedId('work_orders', n)}-P2`, kind: 'Remaining' as const, amount: total - advance, date: addDays(orderDate, rng.int(20, 60)) > TODAY ? TODAY : addDays(orderDate, rng.int(20, 60)), reference: `FIN-${rng.int(1000, 9999)}` });
    else if (state === 2) payments.push({ id: `${seedId('work_orders', n)}-P2`, kind: 'Part', amount: roundTo((total - advance) * 0.4, 1000), date: addDays(orderDate, 25) > TODAY ? TODAY : addDays(orderDate, 25), reference: `PRT-${rng.int(1000, 9999)}` });
    work_orders.push({
      ...baseOn('work_orders', n, orderDate, legalUsers[i % 3], 11),
      workOrderNo: `WO-COL-${2026}-${String(n).padStart(3, '0')}`,
      loanId,
      caseId,
      collateralId: (collByLoan.get(loanId) ?? [])[0]?.id,
      vendorName: v[0],
      vendorType: v[1],
      workType: w[0],
      orderDate,
      dueDate: status === 'Completed' ? addDays(orderDate, 45) : i % 4 === 1 ? rel(-rng.int(3, 25)) : rel(rng.int(4, 45)),
      totalFee: total,
      payments,
      status,
      completedOn: status === 'Completed' ? payments[payments.length - 1].date : undefined,
      remarks: status === 'Completed' ? 'Report and documents received and filed.' : 'Vendor to deliver certified documents; final fee on delivery.',
    });
  });

  /* ------------------------------ certificate 33(5) / ownership 33(7) ------------------------------ */
  const section33: Section33Record[] = [];
  const DOCS_5 = ['Certified copy of decree', 'Auction sale proceedings record', 'Purchaser deposit receipt', 'Bank no-demand certificate', 'Mortgage deed & schedule of property', 'Application fee receipt'];
  const DOCS_7 = ['Unsold auction report (two attempts)', 'Court order vesting ownership', 'Property valuation report', 'Registration deed / possession certificate', 'Mutation (khatian) application', 'Land development tax receipt'];
  const STAGES_5 = ['Not Started', 'Application Filed', 'Under Court Review', 'Certificate Issued'];
  const STAGES_7 = ['Not Started', 'Application Filed', 'Court Order Passed', 'Mutation Pending', 'Ownership Vested'];
  const s33Cases = legal_cases.filter((c) => (c.stage === 'Judgment' || c.stage === 'Execution' || c.stage === 'Disposed') && (collByLoan.get(c.loanId) ?? []).length);
  const addS33 = (kind: '33(5)' | '33(7)', c: LegalCase, stageNo: number, k: number) => {
    const coll = (collByLoan.get(c.loanId) ?? [])[0];
    const stages = kind === '33(5)' ? STAGES_5 : STAGES_7;
    const docs = kind === '33(5)' ? DOCS_5 : DOCS_7;
    const stage = stages[Math.min(stageNo, stages.length - 1)];
    const received = Math.min(docs.length, stageNo === 0 ? 1 : stageNo + 2 + (k % 2));
    const n = section33.length + 1;
    const applicationDate = stageNo >= 1 ? rel(-rng.int(30, 220)) : undefined;
    const done = stageNo >= stages.length - 1;
    section33.push({
      ...baseOn('section33', n, applicationDate ?? rel(-rng.int(5, 60)), c.legalOfficerId ?? legalUsers[0], 12),
      kind,
      caseId: c.id,
      loanId: c.loanId,
      collateralId: coll.id,
      stage,
      applicationDate,
      orderDate: stageNo >= (kind === '33(5)' ? 2 : 2) && applicationDate ? addDays(applicationDate, rng.int(20, 70)) : undefined,
      referenceNo: done ? (kind === '33(5)' ? `CERT-33(5)/${rng.int(100, 999)}/${2026}` : `OWN-33(7)/${rng.int(100, 999)}/${2026}`) : undefined,
      issuedDate: done && applicationDate ? addDays(applicationDate, rng.int(60, 120)) > TODAY ? TODAY : addDays(applicationDate, rng.int(60, 120)) : undefined,
      propertyDescription: coll.description,
      propertyValue: coll.forcedSaleValue,
      pendingDocs: docs.map((name, j) => ({ name, received: done ? true : j < received, receivedOn: done || j < received ? rel(-rng.int(3, 140)) : undefined })),
      remarks: done ? 'Completed – property documents filed in the title register.' : stageNo === 0 ? 'Awaiting court order / documents to start the application.' : 'Follow-up with the court and panel lawyer in progress.',
    });
  };
  s33Cases.slice(0, 8).forEach((c, k) => addS33('33(5)', c, [0, 1, 2, 3, 1, 2, 3, 0][k % 8], k));
  s33Cases.slice(2, 9).forEach((c, k) => addS33('33(7)', c, [0, 1, 2, 3, 4, 1, 0][k % 7], k));

  /* ------------------------------ legal referral decisions ------------------------------ */
  const legal_referrals: LegalReferral[] = [];
  const caseLoans = new Set(legal_cases.map((c) => c.loanId));
  const candidates = [...loans].filter((l) => !caseLoans.has(l.id) && l.dpd >= 150 && l.status !== 'Written Off' && l.status !== 'Settled' && l.status !== 'Closed').sort((a, b) => b.outstanding - a.outstanding);
  const decisions: [LegalReferral['decision'], string][] = [
    ['Defer', 'Restructuring proposal under review – revisit after the committee decision.'],
    ['Not required', 'Borrower is cooperating; PTP backed by a post-dated cheque.'],
    ['Defer', 'Awaiting updated valuation before filing the suit.'],
    ['Not required', 'Account to be settled under the one-time exit policy.'],
    ['Defer', 'Borrower disputes the interest; reconciliation under way.'],
  ];
  decisions.forEach((d, i) => {
    const l = candidates[i * 2 + 1];
    if (!l) return;
    const n = legal_referrals.length + 1;
    const date = rel(-rng.int(4, 40));
    legal_referrals.push({
      ...baseOn('legal_referrals', n, date, legalUsers[i % 3], 15),
      loanId: l.id,
      decision: d[0],
      reason: d[1],
      decidedOn: date,
      deferUntil: d[0] === 'Defer' ? rel(i === 0 ? -3 : rng.int(10, 60)) : undefined,
      decidedByName: inp.users.find((u) => u.id === legalUsers[i % 3])?.name ?? 'Legal Officer',
    });
  });
  legal_cases.slice(0, 3).forEach((c, i) => {
    const n = legal_referrals.length + 1;
    legal_referrals.push({
      ...baseOn('legal_referrals', n, addDays(c.filingDate, -6), legalUsers[i % 3], 15),
      loanId: c.loanId,
      decision: 'Refer for legal action',
      reason: 'Referred after notice period lapsed without payment.',
      decidedOn: addDays(c.filingDate, -6),
      decidedByName: inp.users.find((u) => u.id === legalUsers[i % 3])?.name ?? 'Legal Officer',
      caseId: c.id,
    });
  });

  /* ------------------------------ documents ------------------------------ */
  const documents: DocumentRecord[] = [];
  const nextDoc = () => documents.length + 1;
  const UPLOADERS = inp.uploaders;
  const dms = (n: number) => `DMS-NCC-2026-${String(100000 + n * 17)}`;
  const mk = (daysAgo: number, v: Omit<DocumentRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy' | 'fileName' | 'fileSizeKb' | 'dmsRef' | 'dmsStatus' | 'dmsSyncedAt' | 'uploadedBy' | 'mimeType' | 'version' | 'status'> & { version?: number; status?: DocumentRecord['status'] }) => {
    const n = nextDoc();
    const ts = new Date(`${addDays(TODAY, -daysAgo)}T10:00:00`).toISOString();
    const pending = n % 11 === 0;
    documents.push({
      id: seedId('documents', n),
      createdAt: ts,
      updatedAt: ts,
      createdBy: 'SYSTEM',
      updatedBy: 'SYSTEM',
      version: v.version ?? 1,
      status: v.status ?? 'Active',
      fileName: `${v.title.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40)}_v${v.version ?? 1}.pdf`,
      fileSizeKb: rng.int(120, 3800),
      dmsRef: dms(n),
      dmsStatus: pending ? 'Pending sync' : 'Synced',
      dmsSyncedAt: pending ? undefined : ts,
      uploadedBy: UPLOADERS[n % UPLOADERS.length],
      mimeType: 'application/pdf',
      ...v,
    });
  };
  // bank-level policy documents
  const policy: [string, string, DocumentRecord['status'], number, string][] = [
    ['Recovery Policy 2026 ', 'Policy', 'Active', 3, 'recovery,policy'],
    ['Loan Classification & Provisioning Guideline', 'Policy', 'Active', 2, 'classification,provisioning'],
    ['Circular: Special Waiver for One-time Exit', 'Circular', 'Active', 1, 'circular,settlement'],
    ['Circular: Rescheduling Eligibility Criteria', 'Circular', 'Active', 2, 'circular,rescheduling'],
    ['Legal Proceedings Standard Operating Procedure', 'SOP', 'Active', 4, 'legal,sop'],
    ['Field Visit & GPS Check-in SOP', 'SOP', 'Draft', 1, 'gps,field'],
    ['Write-off Approval Matrix', 'Policy', 'Active', 2, 'write-off,delegation'],
    ['Borrower Correspondence Template Pack', 'Circular', 'Active', 1, 'letters,templates'],
    ['Board Minutes – NPL Review (Q3)', 'Policy', 'Archived', 1, 'board,npl'],
    ['Audit Observation Response', 'Circular', 'Draft', 1, 'audit'],
  ];
  policy.forEach((p, i) => mk(100 - i * 4, { title: p[0], category: POLICY_CATEGORY, docType: p[1], version: p[3], status: p[2], tags: p[4], description: 'Fictional bank-level document for prototype simulation. No real file is stored.', confidentiality: 'Internal', expiryDate: p[1] === 'Policy' && p[2] === 'Active' && i === 0 ? rel(rng.int(40, 80)) : undefined }));
  // borrower documents
  const expiry = (kind: number) => {
    const r = rng.next();
    if (kind === 0) return r < 0.1 ? rel(-rng.int(5, 140)) : r < 0.3 ? rel(rng.int(2, 85)) : rel(rng.int(100, 700));
    return r < 0.06 ? rel(-rng.int(5, 60)) : r < 0.2 ? rel(rng.int(3, 80)) : rel(rng.int(100, 900));
  };
  const docLoans = [...loans]
    .filter((l) => l.status !== 'Closed' && (l.dpd > 0 || (collByLoan.get(l.id) ?? []).length))
    .sort((a, b) => b.dpd - a.dpd)
    .slice(0, 50);
  const doneCust = new Set<string>();
  docLoans.forEach((l, i) => {
    const c = custById.get(l.customerId)!;
    const ago = 20 + (i % 70);
    mk(ago, { title: `Sanction Letter & Terms – ${l.accountNo}`, category: 'Loan Documents', docType: 'Sanction Letter', customerId: c.id, loanId: l.id, referenceNo: `SAN-${l.accountNo.slice(-5)}`, issueDate: l.sanctionDate, tags: 'sanction', description: 'Fictional sanction advice for simulation.', confidentiality: 'Confidential' });
    mk(ago + 1, { title: `Loan Agreement – ${l.accountNo}`, category: 'Loan Documents', docType: 'Loan Agreement', customerId: c.id, loanId: l.id, referenceNo: `AGR-${l.accountNo.slice(-5)}`, issueDate: l.sanctionDate, expiryDate: i % 6 === 0 ? l.maturityDate : undefined, tags: 'agreement', description: 'Fictional loan agreement.', confidentiality: 'Confidential' });
    (collByLoan.get(l.id) ?? []).slice(0, 2).forEach((col, k) => {
      const mortgage = /Mortgage/.test(col.mortgageType);
      mk(ago + 2 + k, { title: `${mortgage ? 'Mortgage Deed' : col.mortgageType === 'Lien' ? 'Letter of Lien' : 'Hypothecation Deed'} – ${l.accountNo}`, category: 'Security Documents', docType: mortgage ? 'Mortgage Deed' : col.mortgageType === 'Lien' ? 'Lien Letter' : 'Hypothecation Deed', customerId: c.id, loanId: l.id, collateralId: col.id, referenceNo: `SEC-${rng.int(10000, 99999)}`, issueDate: l.sanctionDate, tags: 'security,collateral', description: `${col.type} – ${col.description}`, confidentiality: 'Restricted' });
      const validity = addMonths(col.valuationDate, 36);
      mk(ago + 3 + k, { title: `Valuation Report – ${col.type} (${l.accountNo})`, category: 'Valuation Documents', docType: 'Valuation Report', customerId: c.id, loanId: l.id, collateralId: col.id, referenceNo: `VAL-${rng.int(10000, 99999)}`, issueDate: col.valuationDate, expiryDate: validity, tags: 'valuation', description: `Valued by ${col.valuer}. Valid for 36 months.`, confidentiality: 'Confidential' });
      if (col.insuranceExpiry) mk(ago + 4 + k, { title: `Insurance Policy – ${col.insurancePolicyNo}`, category: 'Insurance Documents', docType: 'Insurance Policy', customerId: c.id, loanId: l.id, collateralId: col.id, referenceNo: col.insurancePolicyNo, issueDate: addMonths(col.insuranceExpiry, -12), expiryDate: col.insuranceExpiry, tags: 'insurance', description: `${col.insuranceCompany}, insured value ৳ ${(col.insuredValue ?? 0).toLocaleString('en-IN')}.`, confidentiality: 'Internal' });
    });
    const lc = legal_cases.find((x) => x.loanId === l.id);
    const nt = legal_notices.find((x) => x.loanId === l.id);
    if (nt) mk(Math.max(2, Math.round((new Date(`${TODAY}T00:00:00`).getTime() - new Date(`${nt.issuedDate}T00:00:00`).getTime()) / 86400000)), { title: `${nt.noticeType} copy – ${l.accountNo}`, category: 'Legal Documents', docType: 'Legal Notice', customerId: c.id, loanId: l.id, referenceNo: nt.id, issueDate: nt.issuedDate, tags: 'notice,legal', description: `Notice dispatched on ${nt.issuedDate}.`, confidentiality: 'Confidential' });
    if (lc) {
      mk(Math.max(2, Math.round((new Date(`${TODAY}T00:00:00`).getTime() - new Date(`${lc.filingDate}T00:00:00`).getTime()) / 86400000)), { title: `Plaint / Case file – ${lc.caseNo}`, category: 'Legal Documents', docType: 'Plaint', customerId: c.id, loanId: l.id, caseId: lc.id, referenceNo: lc.caseNo, issueDate: lc.filingDate, tags: 'case,plaint', description: `${lc.caseType} at ${lc.court}.`, confidentiality: 'Restricted' });
      if (['Judgment', 'Execution', 'Disposed'].includes(lc.stage)) mk(20 + (i % 30), { title: `Judgment & Decree copy – ${lc.caseNo}`, category: 'Legal Documents', docType: 'Decree', customerId: c.id, loanId: l.id, caseId: lc.id, referenceNo: `DEC-${rng.int(100, 999)}`, issueDate: rel(-rng.int(20, 200)), tags: 'decree,judgment', description: 'Certified copy of the decree.', confidentiality: 'Restricted' });
    }
    if (!doneCust.has(c.id)) {
      doneCust.add(c.id);
      mk(ago + 5, { title: `NID / Passport Copy – ${c.contactPerson ?? c.name}`, category: 'KYC Documents', docType: 'National ID', customerId: c.id, referenceNo: c.nid, tags: 'kyc,nid', description: 'Fictional identity document.', confidentiality: 'Restricted' });
      mk(ago + 6, { title: `KYC Profile Form – ${c.name}`, category: 'KYC Documents', docType: 'KYC Form', customerId: c.id, referenceNo: `KYC-${c.cif.slice(-6)}`, issueDate: c.kycVerifiedOn, expiryDate: c.kycReviewDue, tags: 'kyc', description: `KYC status: ${c.kycStatus}.`, confidentiality: 'Confidential' });
      if (c.tradeLicenseNo) mk(ago + 7, { title: `Trade License – ${c.name}`, category: 'KYC Documents', docType: 'Trade License', customerId: c.id, referenceNo: c.tradeLicenseNo, issueDate: addDays(c.tradeLicenseExpiry!, -365), expiryDate: c.tradeLicenseExpiry, tags: 'kyc,license', description: 'Trade license of the borrower.', confidentiality: 'Internal' });
      mk(ago + 8, { title: `TIN Certificate – ${c.name}`, category: 'KYC Documents', docType: 'TIN Certificate', customerId: c.id, referenceNo: c.tin, tags: 'kyc,tin', description: 'Tax identification certificate.', confidentiality: 'Internal', expiryDate: expiry(1) });
    }
  });
  // a few pre-expired / near-expiry examples are produced by the random spread above; keep audit evidence for the first uploads
  documents.slice(0, 30).forEach((d, i) => ev(d.createdAt.slice(0, 10), 10 + (i % 6), legalUsers[i % 3], 'Information Management & Documentation', 'CREATE', 'Document', d.id, `Document uploaded: ${d.title}`));

  /* ------------------------------ audit trail for the new legal records ------------------------------ */
  legal_costs.filter((c) => c.status === 'Paid').slice(0, 40).forEach((c, i) => ev(c.paidOn ?? c.date, 14, legalUsers[i % 3], 'Legal Management', 'COST_RECORDED', 'Legal Cost', c.id, `${c.costType} of ৳ ${c.amount.toLocaleString('en-IN')} paid to ${c.payee}`));
  auctions.forEach((a, i) => ev(a.publications[0]?.publishedOn ?? addDays(a.auctionDate, -30), 11, legalUsers[i % 3], 'Legal Management', 'AUCTION_CREATED', 'Auction', a.id, `Auction ${a.auctionNo} planned for ${a.auctionDate} (${a.status})`));
  work_orders.forEach((w, i) => ev(w.orderDate, 12, legalUsers[i % 3], 'Legal Management', 'WORK_ORDER_ISSUED', 'Collateral Work Order', w.id, `Work order ${w.workOrderNo} issued to ${w.vendorName} (${w.workType})`));
  section33.forEach((s, i) => ev(s.applicationDate ?? s.createdAt.slice(0, 10), 15, legalUsers[i % 3], 'Legal Management', 'S33_UPDATED', 'Section 33 Record', s.id, `Section ${s.kind} tracking at stage "${s.stage}"`));
  court_diary.filter((d) => d.status === 'Completed' && d.entryType === 'Hearing').slice(0, 40).forEach((d, i) => ev(d.date, 16, legalUsers[i % 3], 'Legal Management', 'HEARING_RECORDED', 'Court Diary Entry', d.id, `Hearing recorded: ${d.outcome ?? d.title}`));

  // keep the lint happy: pastDate helper is part of the module API for tests
  void pastDate;
  // re-use the base() import so seeds that rely on it stay consistent
  void base;

  return { court_diary, legal_costs, auctions, work_orders, section33, legal_referrals, guarantors, documents, auditEvents };
}
