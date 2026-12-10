/**
 * Scanned document upload against a loan, and the alternative bank eDOC API path for document management.
 *
 * The eDOC API is simulated locally: this prototype has no live bank endpoint.
 * Retrieved and registered documents are stored against the loan in the documents collection.
 */
import type { DocumentRecord, Loan } from '../types';
import type { AttachmentDraft } from '../utils/files';
import { readFileAsDraft } from '../utils/files';
import { todayISO } from '../utils/format';
import { hasModulePermission } from './auth';
import { isLoanInScope } from './dataScope';
import { DOC_CATEGORY_LIST, DOC_TYPES, CONFIDENTIALITY } from './infoEngine';
import { dmsRefFor } from './infoOps';
import { createAuditLog, createRecord, updateRecord } from './repository';
import { saveAttachment } from './rmOps';
import { getActor, getCurrentRole } from './session';
import { getAll, getItem } from './storage';

export const MODULE_SCANNED_DOCS = 'Information Management & Documentation';

export const SCANNED_ACCEPT = '.pdf,.jpg,.jpeg,.png,.tif,.tiff,.webp,.bmp,application/pdf,image/jpeg,image/png,image/tiff,image/webp,image/bmp';

const SCAN_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp', '.bmp'];
const SCAN_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/tiff',
  'image/tif',
  'image/webp',
  'image/bmp',
  'image/x-ms-bmp',
]);

export interface ScannedDocumentInput {
  title: string;
  category: string;
  docType: string;
  referenceNo?: string;
  description?: string;
  confidentiality?: DocumentRecord['confidentiality'];
}

export interface EdocDocumentPayload {
  edocRef: string;
  title: string;
  category: string;
  docType: string;
  fileName: string;
  referenceNo: string;
  issueDate?: string;
  confidentiality: NonNullable<DocumentRecord['confidentiality']>;
  content: string;
}

export interface EdocApiResponse {
  ok: boolean;
  message: string;
  accountNo: string;
  documents: EdocDocumentPayload[];
}

export interface EdocFetchResult {
  created: number;
  existing: number;
  message: string;
}

export function isScannedDocumentFile(name: string, mime = ''): boolean {
  const lower = name.trim().toLowerCase();
  if (SCAN_EXT.some((ext) => lower.endsWith(ext))) return true;
  return SCAN_MIME.has(mime.trim().toLowerCase());
}

export function canManageLoanDocuments(): boolean {
  const role = getCurrentRole();
  return hasModulePermission(role, 'documentation', 'create') || hasModulePermission(role, 'documentation', 'edit');
}

function assertCanManage(action: string) {
  if (!canManageLoanDocuments()) {
    throw new Error(`Not allowed: ${action} requires document create or edit permission.`);
  }
}

function requireLoan(loanId: string | undefined): Loan {
  if (!loanId?.trim()) throw new Error('Select the loan account this scanned document belongs to.');
  const loan = getItem('loans', loanId);
  if (!loan) throw new Error('The selected loan account does not exist.');
  if (!isLoanInScope(loan.id)) throw new Error('This account is not assigned to your portfolio.');
  return loan;
}

function nextDmsRef(): string {
  const used = new Set(getAll('documents').map((d) => d.dmsRef));
  let n = getAll('documents').length + 1;
  while (used.has(dmsRefFor(n))) n += 1;
  return dmsRefFor(n);
}

function textDraft(fileName: string, body: string): AttachmentDraft {
  const dataUrl = `data:text/plain;charset=utf-8,${encodeURIComponent(body)}`;
  return {
    fileName,
    mimeType: 'text/plain',
    sizeKb: Math.max(1, Math.round(body.length / 1024)),
    kind: 'other',
    dataUrl,
    contentStored: true,
    note: 'Retrieved from the simulated bank eDOC API.',
  };
}

function attachFile(documentId: string, draft: AttachmentDraft): string | undefined {
  const att = saveAttachment('document', documentId, draft);
  return att.contentStored ? att.id : undefined;
}

function validateMeta(input: ScannedDocumentInput) {
  const title = input.title?.trim() ?? '';
  if (!title) throw new Error('Enter the document title.');
  if (!DOC_CATEGORY_LIST.includes(input.category) || input.category === 'Policy & Circular') {
    throw new Error('Select the document category.');
  }
  if (!input.docType || !(DOC_TYPES[input.category] ?? []).includes(input.docType)) {
    throw new Error('Select the document type.');
  }
  const confidentiality = input.confidentiality ?? 'Internal';
  if (!CONFIDENTIALITY.includes(confidentiality)) throw new Error('Select the confidentiality level.');
  return { title, confidentiality };
}

/** Upload a scanned file and store it against one loan account. */
export async function uploadScannedDocument(loanId: string, file: File | null | undefined, input: ScannedDocumentInput): Promise<DocumentRecord> {
  assertCanManage('Uploading a scanned document against a loan');
  const loan = requireLoan(loanId);
  if (!file) throw new Error('Choose the scanned document file to upload.');
  if (!isScannedDocumentFile(file.name, file.type)) {
    throw new Error(`"${file.name}" is not a scanned document. Upload a PDF or an image scan (JPG, PNG, TIFF, WEBP or BMP).`);
  }
  const { title, confidentiality } = validateMeta(input);
  const draft = await readFileAsDraft(file, ['image', 'other']);
  const actor = getActor();
  const rec = createRecord(
    'documents',
    {
      title,
      category: input.category,
      docType: input.docType,
      customerId: loan.customerId,
      loanId: loan.id,
      referenceNo: input.referenceNo?.trim() || undefined,
      issueDate: todayISO(),
      version: 1,
      fileName: draft.fileName,
      fileSizeKb: draft.sizeKb,
      mimeType: draft.mimeType,
      status: 'Active',
      tags: 'scanned',
      description: input.description?.trim() || `Scanned document uploaded against loan ${loan.accountNo}.`,
      uploadedBy: actor.name,
      confidentiality,
      dmsRef: nextDmsRef(),
      dmsStatus: 'Pending sync',
      scanned: true,
      documentSource: 'Scanned upload',
    },
    {
      action: 'SCANNED_DOCUMENT_UPLOAD',
      description: `Scanned document "${title}" (${draft.fileName}) uploaded against loan ${loan.accountNo}`,
    },
  );
  const attachmentId = attachFile(rec.id, draft);
  const saved = updateRecord('documents', rec.id, { attachmentId }, { silent: true, skipHooks: true }) ?? rec;
  createAuditLog({
    module: MODULE_SCANNED_DOCS,
    action: 'SCANNED_DOCUMENT_UPLOAD',
    entityType: 'Document',
    entityId: saved.id,
    fieldChanged: 'loanId',
    oldValue: '',
    newValue: loan.accountNo,
    description: `Scanned document "${title}" stored against loan ${loan.accountNo}${draft.contentStored ? '' : ' (file details only)'}`,
  });
  return saved;
}

function catalogFor(loan: Loan): EdocDocumentPayload[] {
  const customer = getItem('customers', loan.customerId);
  const hasSecurity = getAll('collaterals').some((c) => c.loanId === loan.id);
  const acct = loan.accountNo;
  const who = customer?.name ?? loan.customerId;
  const cif = customer?.cif ?? '';
  const base = (code: string, title: string, category: string, docType: string, confidentiality: EdocDocumentPayload['confidentiality'], extra: string): EdocDocumentPayload => ({
    edocRef: `EDOC-${acct}-${code}`,
    title,
    category,
    docType,
    fileName: `EDOC_${acct.replace(/[^A-Za-z0-9]+/g, '_')}_${code}.txt`,
    referenceNo: `EDOC-${acct}-${code}`,
    issueDate: loan.disbursementDate || loan.sanctionDate,
    confidentiality,
    content: [
      'NCC Bank eDOC',
      `Account: ${acct}`,
      `Borrower: ${who}`,
      cif ? `CIF: ${cif}` : '',
      `Document: ${title}`,
      `Type: ${docType}`,
      extra,
      'This copy was retrieved from the bank eDOC document store.',
    ].filter(Boolean).join('\n'),
  });
  const docs: EdocDocumentPayload[] = [
    base('SANCTION', `Sanction letter – ${acct}`, 'Loan Documents', 'Sanction Letter', 'Internal', `Product: ${loan.product}`),
    base('AGREEMENT', `Loan agreement – ${acct}`, 'Loan Documents', 'Loan Agreement', 'Confidential', `Sanctioned amount on the account agreement.`),
    base('DPN', `Demand promissory note – ${acct}`, 'Loan Documents', 'Demand Promissory Note', 'Confidential', 'Executed demand promissory note held against the facility.'),
    base('NID', `National ID – ${who}`, 'KYC Documents', 'National ID', 'Restricted', 'Borrower identity scan held with the loan file.'),
  ];
  if (hasSecurity) {
    docs.push(base('MORTGAGE', `Mortgage deed – ${acct}`, 'Security Documents', 'Mortgage Deed', 'Confidential', 'Security document held against this loan.'));
  }
  return docs;
}

/**
 * Simulated bank eDOC API.
 * Returns the documents the bank holds for one loan account number.
 */
export function requestEdocDocuments(accountNo: string): EdocApiResponse {
  const key = accountNo.trim().toUpperCase();
  if (!key) return { ok: false, message: 'Enter the loan account number for the eDOC request.', accountNo, documents: [] };
  const loan = getAll('loans').find((l) => l.accountNo.toUpperCase() === key);
  if (!loan) return { ok: false, message: `eDOC API has no document file for account ${accountNo.trim()}.`, accountNo: accountNo.trim(), documents: [] };
  const documents = catalogFor(loan);
  return {
    ok: true,
    message: `eDOC API returned ${documents.length} document(s) for account ${loan.accountNo}.`,
    accountNo: loan.accountNo,
    documents,
  };
}

/** Fetch documents from the bank eDOC API and store any that are not already against this loan. */
export function fetchEdocDocumentsForLoan(loanId: string): EdocFetchResult {
  assertCanManage('Fetching loan documents from the eDOC API');
  const loan = requireLoan(loanId);
  const response = requestEdocDocuments(loan.accountNo);
  if (!response.ok) throw new Error(response.message);
  const existingRefs = new Set(
    getAll('documents')
      .filter((d) => d.loanId === loan.id && d.edocRef)
      .map((d) => d.edocRef),
  );
  const actor = getActor();
  let created = 0;
  let existing = 0;
  for (const item of response.documents) {
    if (existingRefs.has(item.edocRef)) {
      existing += 1;
      continue;
    }
    const draft = textDraft(item.fileName, item.content);
    const rec = createRecord(
      'documents',
      {
        title: item.title,
        category: item.category,
        docType: item.docType,
        customerId: loan.customerId,
        loanId: loan.id,
        referenceNo: item.referenceNo,
        issueDate: item.issueDate,
        version: 1,
        fileName: draft.fileName,
        fileSizeKb: draft.sizeKb,
        mimeType: draft.mimeType,
        status: 'Active',
        tags: 'edoc',
        description: `Retrieved from the bank eDOC API for loan ${loan.accountNo}.`,
        uploadedBy: actor.name,
        confidentiality: item.confidentiality,
        dmsRef: nextDmsRef(),
        dmsStatus: 'Synced',
        scanned: true,
        documentSource: 'eDOC API',
        edocRef: item.edocRef,
        edocStatus: 'Retrieved',
        edocSyncedAt: new Date().toISOString(),
      },
      {
        action: 'EDOC_DOCUMENT_RETRIEVED',
        description: `eDOC document "${item.title}" (${item.edocRef}) retrieved for loan ${loan.accountNo}`,
      },
    );
    const attachmentId = attachFile(rec.id, draft);
    updateRecord('documents', rec.id, { attachmentId }, { silent: true, skipHooks: true });
    created += 1;
  }
  const message = created
    ? `${created} document(s) retrieved from the eDOC API and stored against loan ${loan.accountNo}${existing ? `. ${existing} already held` : ''}.`
    : `All ${existing} eDOC document(s) for loan ${loan.accountNo} are already stored against this account.`;
  createAuditLog({
    module: MODULE_SCANNED_DOCS,
    action: 'EDOC_FETCH',
    entityType: 'Loan',
    entityId: loan.id,
    fieldChanged: 'edocDocuments',
    oldValue: String(existing),
    newValue: String(created + existing),
    description: message,
  });
  return { created, existing, message };
}

/** Register a loan document with the bank eDOC API and keep the returned reference on the document. */
export function registerDocumentWithEdoc(documentId: string): DocumentRecord {
  assertCanManage('Registering a document with the eDOC API');
  const doc = getItem('documents', documentId);
  if (!doc) throw new Error('Document not found.');
  const loan = requireLoan(doc.loanId);
  if (doc.edocRef && doc.edocStatus) {
    throw new Error(`"${doc.title}" is already held in eDOC as ${doc.edocRef}.`);
  }
  const edocRef = `EDOC-${loan.accountNo}-REG-${doc.id}`;
  const saved = updateRecord(
    'documents',
    doc.id,
    {
      edocRef,
      edocStatus: 'Registered',
      edocSyncedAt: new Date().toISOString(),
      documentSource: doc.documentSource ?? (doc.scanned ? 'Scanned upload' : doc.documentSource),
      loanId: loan.id,
      customerId: doc.customerId ?? loan.customerId,
    },
    {
      action: 'EDOC_DOCUMENT_REGISTERED',
      description: `Document "${doc.title}" registered with the eDOC API as ${edocRef} against loan ${loan.accountNo}`,
    },
  );
  if (!saved) throw new Error('The document could not be registered with the eDOC API.');
  return saved;
}

export function documentSourceLabel(doc: DocumentRecord): string {
  if (doc.documentSource) return doc.documentSource;
  if (doc.scanned) return 'Scanned upload';
  return 'Document register';
}
