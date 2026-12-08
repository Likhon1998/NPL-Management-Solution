/**
 * Information Management & Documentation operations: document register, borrower profile, KYC, guarantors, communications.
 * All writes go through the repository layer (LocalStorage + audit trail) and throw readable errors on invalid input.
 *
 * DMS NOTE: the document management system is SIMULATED – "sync" only flips a flag and stamps a time on the local record;
 * nothing is sent to an external system.
 */
import type { CommLog, Customer, DocumentRecord, Guarantor, KycStatus } from '../types';
import { addMonths, formatDate, nowISO, todayISO } from '../utils/format';
import type { AttachmentDraft } from '../utils/files';
import { createAuditLog, createRecord, removeRecord, updateRecord } from './repository';
import { getAll, getItem } from './storage';
import { getActor } from './session';
import { getParamNumber } from './derived';
import { removeAttachment, saveAttachment } from './rmOps';
import { BORROWER_DOC_CATEGORIES, DOC_CATEGORY_LIST, DOC_TYPES, CONFIDENTIALITY, type TimelineData } from './infoEngine';

export const MODULE_DOCS = 'Information Management & Documentation';

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
const need = (v: unknown, msg: string) => {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (typeof v === 'number' && Number.isNaN(v))) throw new Error(msg);
};

export function timelineDataNow(): TimelineData {
  return {
    loans: getAll('loans'),
    recoveries: getAll('recoveries'),
    ptps: getAll('ptps'),
    calls: getAll('calls'),
    visits: getAll('visits'),
    tasks: getAll('rm_tasks'),
    notices: getAll('legal_notices'),
    cases: getAll('legal_cases'),
    diary: getAll('court_diary'),
    auctions: getAll('auctions'),
    settlements: getAll('settlements'),
    restructurings: getAll('restructurings'),
    writeOffs: getAll('write_offs'),
    commLogs: getAll('comm_logs'),
    reminders: getAll('reminders'),
    documents: getAll('documents'),
    escalations: getAll('escalations'),
    allocations: getAll('allocations'),
    rmNames: new Map(getAll('rms').map((r) => [r.id, r.name])),
  };
}

/* ------------------------------ documents ------------------------------ */
export interface DocumentInput {
  title: string;
  category: string;
  docType: string;
  customerId?: string;
  loanId?: string;
  caseId?: string;
  collateralId?: string;
  referenceNo?: string;
  issueDate?: string;
  expiryDate?: string;
  tags?: string;
  description?: string;
  confidentiality?: DocumentRecord['confidentiality'];
}

function validateDoc(i: DocumentInput) {
  need(i.title, 'Enter the document title.');
  if (!DOC_CATEGORY_LIST.includes(i.category)) throw new Error('Select the document category.');
  need(i.docType, 'Select the document type.');
  const isPolicy = i.category === 'Policy & Circular';
  const loan = i.loanId ? getItem('loans', i.loanId) : undefined;
  if (i.loanId && !loan) throw new Error('The selected loan account does not exist.');
  const customerId = i.customerId || loan?.customerId;
  if (customerId && !getItem('customers', customerId)) throw new Error('The selected borrower does not exist.');
  if (loan && i.customerId && loan.customerId !== i.customerId) throw new Error('The selected loan does not belong to the selected borrower.');
  if (!isPolicy && !customerId) throw new Error('Select the borrower (or loan account) this document belongs to.');
  if (i.caseId) {
    const c = getItem('legal_cases', i.caseId);
    if (!c) throw new Error('The selected case does not exist.');
    if (loan && c.loanId !== loan.id) throw new Error('The selected case does not belong to the selected loan.');
  }
  if (i.collateralId) {
    const col = getItem('collaterals', i.collateralId);
    if (!col) throw new Error('The selected collateral does not exist.');
    if (loan && col.loanId !== loan.id) throw new Error('The selected collateral does not belong to the selected loan.');
  }
  if (i.issueDate && (!isDate(i.issueDate) || i.issueDate > todayISO())) throw new Error('The issue date is not valid or is in the future.');
  if (i.expiryDate && !isDate(i.expiryDate)) throw new Error('The expiry date is not valid.');
  if (i.issueDate && i.expiryDate && i.expiryDate < i.issueDate) throw new Error('The expiry date cannot be before the issue date.');
  if (i.confidentiality && !CONFIDENTIALITY.includes(i.confidentiality)) throw new Error('Select the confidentiality level.');
  return { customerId: isPolicy ? undefined : customerId, loanId: loan?.id };
}

export const dmsRefFor = (n: number) => `DMS-NCC-${new Date().getFullYear()}-${String(100000 + n * 17)}`;

/** Add a document (metadata + optional local file). The DMS reference is generated locally – no external DMS is contacted. */
export function addDocument(i: DocumentInput, draft?: AttachmentDraft): DocumentRecord {
  const { customerId, loanId } = validateDoc(i);
  const usedRefs = new Set(getAll('documents').map((d) => d.dmsRef));
  let n = getAll('documents').length + 1;
  while (usedRefs.has(dmsRefFor(n))) n += 1;
  const actor = getActor();
  const rec = createRecord(
    'documents',
    {
      title: i.title.trim(),
      category: i.category,
      docType: i.docType,
      customerId,
      loanId,
      caseId: i.caseId || undefined,
      collateralId: i.collateralId || undefined,
      referenceNo: i.referenceNo?.trim() || undefined,
      issueDate: i.issueDate || undefined,
      expiryDate: i.expiryDate || undefined,
      version: 1,
      fileName: draft?.fileName ?? `${i.title.trim().replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40)}_v1.pdf`,
      fileSizeKb: draft?.sizeKb ?? 0,
      mimeType: draft?.mimeType,
      status: 'Active',
      tags: i.tags?.trim() ?? '',
      description: i.description?.trim() ?? '',
      uploadedBy: actor.name,
      confidentiality: i.confidentiality ?? 'Internal',
      dmsRef: dmsRefFor(n),
      dmsStatus: 'Pending sync',
    },
    { action: 'DOCUMENT_ADDED', description: `Document "${i.title.trim()}" (${i.category}${i.docType ? ` · ${i.docType}` : ''}) added${i.expiryDate ? `, expires ${formatDate(i.expiryDate)}` : ''}${draft ? ` with file ${draft.fileName}` : ' (metadata only)'}` },
  );
  if (draft) {
    const att = saveAttachment('document', rec.id, draft);
    return updateRecord('documents', rec.id, { attachmentId: att.contentStored ? att.id : undefined }, { silent: true, skipHooks: true })!;
  }
  return rec;
}

export function updateDocument(id: string, i: DocumentInput & { status?: DocumentRecord['status'] }): DocumentRecord {
  const d = getItem('documents', id);
  if (!d) throw new Error('Document not found.');
  const { customerId, loanId } = validateDoc(i);
  return updateRecord(
    'documents',
    id,
    { title: i.title.trim(), category: i.category, docType: i.docType, customerId, loanId, caseId: i.caseId || undefined, collateralId: i.collateralId || undefined, referenceNo: i.referenceNo?.trim() || undefined, issueDate: i.issueDate || undefined, expiryDate: i.expiryDate || undefined, tags: i.tags?.trim() ?? '', description: i.description?.trim() ?? '', confidentiality: i.confidentiality ?? d.confidentiality, status: i.status ?? d.status, dmsStatus: d.dmsStatus === 'Synced' ? 'Pending sync' : d.dmsStatus },
    { action: 'DOCUMENT_UPDATED', description: `Metadata of document "${i.title.trim()}" updated` },
  )!;
}

export function setDocumentStatus(id: string, status: DocumentRecord['status']): DocumentRecord {
  const d = getItem('documents', id);
  if (!d) throw new Error('Document not found.');
  if (d.status === status) throw new Error(`The document is already ${status}.`);
  return updateRecord('documents', id, { status }, { action: status === 'Archived' ? 'DOCUMENT_ARCHIVED' : status === 'Active' ? 'DOCUMENT_RESTORED' : 'DOCUMENT_STATUS', description: `Document "${d.title}" → ${status}` })!;
}

/** Replace the file and (optionally) the expiry date: creates the next version. */
export function renewDocument(id: string, o: { expiryDate?: string; draft?: AttachmentDraft; note?: string }): DocumentRecord {
  const d = getItem('documents', id);
  if (!d) throw new Error('Document not found.');
  if (o.expiryDate !== undefined) {
    if (!isDate(o.expiryDate)) throw new Error('Enter the new expiry date.');
    if (o.expiryDate <= todayISO()) throw new Error('The new expiry date must be in the future.');
    if (d.expiryDate && o.expiryDate <= d.expiryDate && !o.draft) throw new Error('The new expiry date must be later than the current one.');
  } else if (!o.draft) throw new Error('Choose a new file or enter a new expiry date.');
  const patch: Partial<DocumentRecord> = { version: d.version + 1, status: 'Active', expiryDate: o.expiryDate ?? d.expiryDate, issueDate: todayISO(), uploadedBy: getActor().name, dmsStatus: 'Pending sync', alertAckAt: undefined, alertAckBy: undefined, alertAckNote: undefined, alertAckFor: undefined };
  if (o.draft) {
    patch.fileName = o.draft.fileName;
    patch.fileSizeKb = o.draft.sizeKb;
    patch.mimeType = o.draft.mimeType;
  }
  const rec = updateRecord('documents', id, patch, { action: 'DOCUMENT_RENEWED', description: `Document "${d.title}" renewed to v${d.version + 1}${o.expiryDate ? `, new expiry ${formatDate(o.expiryDate)}` : ''}${o.note ? ` (${o.note.trim()})` : ''}` })!;
  if (o.draft) {
    if (d.attachmentId) removeAttachment(d.attachmentId);
    const att = saveAttachment('document', id, o.draft);
    return updateRecord('documents', id, { attachmentId: att.contentStored ? att.id : undefined }, { silent: true, skipHooks: true })!;
  }
  return rec;
}

export function setDocumentExpiry(id: string, expiryDate: string | undefined): DocumentRecord {
  const d = getItem('documents', id);
  if (!d) throw new Error('Document not found.');
  if (expiryDate && !isDate(expiryDate)) throw new Error('The expiry date is not valid.');
  if (expiryDate && d.issueDate && expiryDate < d.issueDate) throw new Error('The expiry date cannot be before the issue date.');
  return updateRecord('documents', id, { expiryDate, alertAckAt: undefined, alertAckBy: undefined, alertAckNote: undefined, alertAckFor: undefined }, { action: 'DOCUMENT_EXPIRY_SET', description: `Expiry of "${d.title}" ${expiryDate ? `set to ${formatDate(expiryDate)}` : 'removed'}` })!;
}

export function acknowledgeExpiryAlert(id: string, note: string): DocumentRecord {
  const d = getItem('documents', id);
  if (!d) throw new Error('Document not found.');
  if (!d.expiryDate) throw new Error('This document has no expiry date.');
  need(note, 'Enter a note (e.g. renewal requested on …).');
  const a = getActor();
  return updateRecord('documents', id, { alertAckAt: nowISO(), alertAckBy: a.name, alertAckNote: note.trim(), alertAckFor: d.expiryDate }, { action: 'EXPIRY_ALERT_ACKNOWLEDGED', description: `Expiry alert for "${d.title}" acknowledged: ${note.trim()}` })!;
}

/** SIMULATED DMS synchronisation – flips the local flag only. */
export function simulateDmsSync(ids: string[]): number {
  const list = ids.map((x) => getItem('documents', x)).filter((x): x is DocumentRecord => !!x && x.dmsStatus !== 'Synced');
  if (!list.length) throw new Error('There are no documents waiting for synchronisation.');
  const at = nowISO();
  list.forEach((d) => updateRecord('documents', d.id, { dmsStatus: 'Synced', dmsSyncedAt: at, dmsRef: d.dmsRef ?? dmsRefFor(getAll('documents').length) }, { silent: true, skipHooks: true }));
  createAuditLog({ module: MODULE_DOCS, action: 'DMS_SYNC_SIMULATED', entityType: 'Document', entityId: list.length === 1 ? list[0].id : 'BATCH', description: `Simulated DMS sync: ${list.length} document(s) marked Synced (no external DMS contacted)` });
  return list.length;
}

export function deleteDocument(id: string): void {
  const d = getItem('documents', id);
  if (!d) throw new Error('Document not found.');
  if (d.status === 'Active') throw new Error('Archive the document before deleting it (active documents are retained).');
  if (d.attachmentId) removeAttachment(d.attachmentId);
  removeRecord('documents', id, { action: 'DOCUMENT_DELETED', description: `Document "${d.title}" deleted` });
}

/* ------------------------------ borrower profile ------------------------------ */
export type ProfilePatch = Partial<Pick<Customer, 'phone' | 'email' | 'address' | 'occupation' | 'maritalStatus' | 'fatherName' | 'motherName' | 'tradeLicenseNo' | 'tradeLicenseExpiry' | 'binNo' | 'annualTurnover' | 'employees' | 'sourceOfFunds' | 'kycStatus' | 'kycReviewDue' | 'pep'>>;

export function updateBorrowerProfile(customerId: string, patch: ProfilePatch): Customer {
  const c = getItem('customers', customerId);
  if (!c) throw new Error('Borrower not found.');
  if (patch.phone !== undefined && !/^[0-9+\-\s]{7,20}$/.test(patch.phone)) throw new Error('Enter a valid phone number.');
  if (patch.email !== undefined && patch.email && !/^\S+@\S+\.\S+$/.test(patch.email)) throw new Error('Enter a valid email address.');
  if (patch.tradeLicenseExpiry && !isDate(patch.tradeLicenseExpiry)) throw new Error('The trade license expiry date is not valid.');
  if (patch.kycReviewDue && !isDate(patch.kycReviewDue)) throw new Error('The KYC review date is not valid.');
  if (patch.annualTurnover !== undefined && (!Number.isFinite(patch.annualTurnover) || patch.annualTurnover < 0)) throw new Error('The annual turnover is not valid.');
  if (patch.employees !== undefined && (!Number.isFinite(patch.employees) || patch.employees < 0)) throw new Error('The employee count is not valid.');
  const kinds: KycStatus[] = ['Verified', 'Pending Review', 'Expired', 'Incomplete'];
  if (patch.kycStatus && !kinds.includes(patch.kycStatus)) throw new Error('Select a valid KYC status.');
  return updateRecord('customers', customerId, patch, { action: 'BORROWER_PROFILE_UPDATED', description: `Profile of ${c.name} updated (${Object.keys(patch).join(', ')})` })!;
}

export function verifyKyc(customerId: string, note: string): Customer {
  const c = getItem('customers', customerId);
  if (!c) throw new Error('Borrower not found.');
  need(note, 'Enter a verification note (documents checked, method).');
  const today = todayISO();
  return updateRecord('customers', customerId, { kycStatus: 'Verified', kycVerifiedOn: today, kycReviewDue: addMonths(today, getParamNumber('KYC_REVIEW_MONTHS', 12)) }, { action: 'KYC_VERIFIED', description: `KYC of ${c.name} verified: ${note.trim()}` })!;
}

/* ------------------------------ guarantors ------------------------------ */
export interface GuarantorInput {
  loanId: string;
  name: string;
  relation: string;
  guaranteeType: Guarantor['guaranteeType'];
  nid: string;
  tin?: string;
  phone: string;
  address: string;
  occupation: string;
  netWorth: number;
  guaranteeAmount: number;
  kycStatus: KycStatus;
}

export function addGuarantor(i: GuarantorInput): Guarantor {
  const loan = i.loanId ? getItem('loans', i.loanId) : undefined;
  if (!loan) throw new Error('Select the loan account guaranteed.');
  need(i.name, 'Enter the guarantor name.');
  need(i.relation, 'Enter the relation to the borrower.');
  need(i.nid, 'Enter the NID / registration number.');
  if (!/^[0-9+\-\s]{7,20}$/.test(i.phone)) throw new Error('Enter a valid phone number.');
  need(i.address, 'Enter the address.');
  if (!Number.isFinite(i.guaranteeAmount) || i.guaranteeAmount <= 0) throw new Error('Enter the guarantee amount.');
  if (!Number.isFinite(i.netWorth) || i.netWorth < 0) throw new Error('Enter the declared net worth.');
  if (getAll('guarantors').some((g) => g.loanId === loan.id && g.status === 'Active' && g.nid === i.nid.trim() && g.nid !== 'N/A (company)')) throw new Error('This person is already a guarantor on that loan.');
  return createRecord(
    'guarantors',
    { customerId: loan.customerId, loanId: loan.id, name: i.name.trim(), relation: i.relation.trim(), guaranteeType: i.guaranteeType, nid: i.nid.trim(), tin: i.tin?.trim() || undefined, phone: i.phone.trim(), address: i.address.trim(), occupation: i.occupation.trim() || '—', netWorth: Math.round(i.netWorth), guaranteeAmount: Math.round(i.guaranteeAmount), kycStatus: i.kycStatus, status: 'Active' },
    { action: 'GUARANTOR_ADDED', description: `Guarantor ${i.name.trim()} (${i.guaranteeType}) added to ${loan.accountNo}` },
  );
}

export function releaseGuarantor(id: string, reason: string): Guarantor {
  const g = getItem('guarantors', id);
  if (!g) throw new Error('Guarantor not found.');
  if (g.status === 'Released') throw new Error('The guarantee is already released.');
  need(reason, 'Enter the reason for releasing the guarantee.');
  const loan = getItem('loans', g.loanId);
  if (loan && ['Active', 'Rescheduled', 'In Litigation'].includes(loan.status) && loan.dpd > 0) throw new Error('A guarantee cannot be released while the loan is overdue.');
  return updateRecord('guarantors', id, { status: 'Released' }, { action: 'GUARANTOR_RELEASED', description: `Guarantee of ${g.name} on loan ${loan?.accountNo ?? g.loanId} released: ${reason.trim()}` })!;
}

/* ------------------------------ communications ------------------------------ */
export function logCommunication(i: { loanId: string; channel: CommLog['channel']; direction: CommLog['direction']; subject: string; summary: string; followUpDate?: string }): CommLog {
  const loan = i.loanId ? getItem('loans', i.loanId) : undefined;
  if (!loan) throw new Error('Select the loan account.');
  need(i.subject, 'Enter the subject.');
  need(i.summary, 'Enter a summary of the communication.');
  if (i.followUpDate && (!isDate(i.followUpDate) || i.followUpDate < todayISO())) throw new Error('The follow-up date must be today or later.');
  return createRecord(
    'comm_logs',
    { loanId: loan.id, customerId: loan.customerId, rmId: loan.rmId, date: nowISO(), channel: i.channel, direction: i.direction, subject: i.subject.trim(), summary: i.summary.trim(), followUpDate: i.followUpDate || undefined, loggedBy: getActor().name },
    { action: 'COMMUNICATION_LOGGED', description: `${i.channel} (${i.direction.toLowerCase()}) logged on ${loan.accountNo}: ${i.subject.trim()}` },
  );
}

export { BORROWER_DOC_CATEGORIES, DOC_TYPES };
