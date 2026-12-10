/**
 * Bank-provided report templates and formats for the Report Module.
 * Supports uploading the bank's real .xlsx file, then filling and downloading it.
 */
import * as XLSX from 'xlsx';
import type { BankReportTemplate } from '../types';
import { getAll } from './storage';
import { formatReportCell, runReport, type ReportParams, type ReportResult } from './reportEngine';
import { downloadBlob, toCsv, type ExportColumn } from '../utils/export';
import { updateRecord, writeAudit } from './repository';
import { todayISO } from '../utils/format';

const MAX_EXCEL_BYTES = 4 * 1024 * 1024; // 4 MB – LocalStorage-friendly

export function listBankReportTemplates(activeOnly = false): BankReportTemplate[] {
  const all = getAll('bank_report_templates');
  const filtered = activeOnly ? all.filter((t) => t.status === 'Active') : all;
  return [...filtered].sort((a, b) => a.code.localeCompare(b.code));
}

export function findBankTemplate(codeOrId: string): BankReportTemplate | undefined {
  const all = getAll('bank_report_templates');
  return all.find((t) => t.code === codeOrId || t.id === codeOrId);
}

export function findBankTemplateByEngineType(engineReportType: string): BankReportTemplate | undefined {
  return listBankReportTemplates(true).find((t) => t.engineReportType === engineReportType);
}

export function hasBankExcelFile(tpl: BankReportTemplate): boolean {
  return Boolean(tpl.excelBase64 && tpl.excelFileName);
}

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

function bankMetaLines(tpl: BankReportTemplate, result: ReportResult, mode: 'blank' | 'filled'): string[] {
  return [
    tpl.headerLine1,
    tpl.headerLine2,
    `Template: ${tpl.code}  |  Version ${tpl.version}  |  Circular: ${tpl.circularRef}`,
    `Report: ${tpl.name}`,
    result.subtitle ? `Scope: ${result.subtitle}` : '',
    mode === 'blank' ? 'BLANK BANK FORMAT – column headers only (fill / generate from Report Center)' : `Generated: ${new Date().toLocaleString('en-GB')}  |  Rows: ${result.rows.length}`,
    `Issued by: ${tpl.issuedBy}`,
    '',
  ].filter((l, i, arr) => l !== '' || arr[i - 1] !== '');
}

function dataColumns(result: ReportResult): ExportColumn<ReportResult['rows'][number]>[] {
  return result.columns.map((c) => ({
    header: c.header,
    value: (row) => {
      const v = row[c.key];
      if (typeof v === 'number') return v;
      return formatReportCell(c, v);
    },
  }));
}

function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

function normHeader(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const i = dataUrl.indexOf(',');
      resolve(i >= 0 ? dataUrl.slice(i + 1) : dataUrl);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function workbookFromTemplate(tpl: BankReportTemplate): XLSX.WorkBook {
  if (!tpl.excelBase64) throw new Error('No bank Excel file uploaded for this template.');
  return XLSX.read(base64ToUint8Array(tpl.excelBase64), { type: 'array' });
}

function pickSheet(wb: XLSX.WorkBook, tpl: BankReportTemplate): XLSX.WorkSheet {
  const name = tpl.excelSheetName && wb.SheetNames.includes(tpl.excelSheetName) ? tpl.excelSheetName : wb.SheetNames[0];
  const sheet = wb.Sheets[name];
  if (!sheet) throw new Error('Bank Excel has no usable sheet.');
  return sheet;
}

/** Find the header row that best matches report column headers; returns 0-based row index. */
function detectHeaderRow(sheet: XLSX.WorkSheet, headers: string[], preferred1Based?: number): number {
  if (preferred1Based && preferred1Based > 0) return preferred1Based - 1;
  const ref = sheet['!ref'];
  if (!ref) return 0;
  const range = XLSX.utils.decode_range(ref);
  const wanted = headers.map(normHeader).filter(Boolean);
  let bestRow = 0;
  let bestScore = -1;
  const maxScan = Math.min(range.e.r, 40);
  for (let r = range.s.r; r <= maxScan; r++) {
    const rowVals: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      rowVals.push(normHeader(cellText(cell?.v)));
    }
    let score = 0;
    for (const h of wanted) if (h && rowVals.includes(h)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestRow = r;
    }
  }
  return bestScore > 0 ? bestRow : 0;
}

function mapColumnsToSheet(sheet: XLSX.WorkSheet, headerRow: number, reportHeaders: string[]): { colIndex: number; header: string }[] {
  const ref = sheet['!ref'] ?? 'A1';
  const range = XLSX.utils.decode_range(ref);
  const sheetHeaders: { c: number; text: string; norm: string }[] = [];
  for (let c = range.s.c; c <= Math.max(range.e.c, reportHeaders.length + 5); c++) {
    const cell = sheet[XLSX.utils.encode_cell({ r: headerRow, c })];
    const text = cellText(cell?.v);
    if (text) sheetHeaders.push({ c, text, norm: normHeader(text) });
  }

  const used = new Set<number>();
  const mapped: { colIndex: number; header: string }[] = [];
  reportHeaders.forEach((header, i) => {
    const n = normHeader(header);
    const hit = sheetHeaders.find((h) => !used.has(h.c) && h.norm === n);
    if (hit) {
      used.add(hit.c);
      mapped.push({ colIndex: hit.c, header });
    } else if (sheetHeaders[i] && !used.has(sheetHeaders[i].c)) {
      // Fall back to positional match when bank headers differ slightly
      used.add(sheetHeaders[i].c);
      mapped.push({ colIndex: sheetHeaders[i].c, header });
    } else {
      mapped.push({ colIndex: range.s.c + i, header });
    }
  });
  return mapped;
}

function clearDataRows(sheet: XLSX.WorkSheet, startRow: number, colIndexes: number[]) {
  const ref = sheet['!ref'];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  for (let r = startRow; r <= range.e.r; r++) {
    for (const c of colIndexes) {
      delete sheet[XLSX.utils.encode_cell({ r, c })];
    }
  }
}

function writeDataRows(
  sheet: XLSX.WorkSheet,
  startRow: number,
  mapping: { colIndex: number; header: string }[],
  result: ReportResult,
  mode: 'blank' | 'filled',
) {
  const rows = mode === 'blank' ? [] : result.rows;
  rows.forEach((row, i) => {
    const r = startRow + i;
    mapping.forEach((m, ci) => {
      const col = result.columns[ci];
      const raw = col ? row[col.key] : '';
      const value = typeof raw === 'number' ? raw : formatReportCell(col ?? { key: '', header: m.header }, raw as string | number | undefined);
      const addr = XLSX.utils.encode_cell({ r, c: m.colIndex });
      sheet[addr] = { t: typeof value === 'number' ? 'n' : 's', v: value === '—' ? '' : value };
    });
  });
  const lastCol = Math.max(...mapping.map((m) => m.colIndex), 0);
  const lastRow = Math.max(startRow + Math.max(rows.length, 1) - 1, startRow);
  const existing = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
  existing.e.r = Math.max(existing.e.r, lastRow);
  existing.e.c = Math.max(existing.e.c, lastCol);
  sheet['!ref'] = XLSX.utils.encode_range(existing);
}

/** Build a new workbook in bank letterhead style when no bank file is uploaded yet. */
function buildGeneratedWorkbook(tpl: BankReportTemplate, result: ReportResult, mode: 'blank' | 'filled'): XLSX.WorkBook {
  const aoa: (string | number)[][] = bankMetaLines(tpl, result, mode).map((l) => [l]);
  aoa.push(result.columns.map((c) => c.header));
  if (mode === 'filled') {
    for (const row of result.rows) {
      aoa.push(
        result.columns.map((c) => {
          const v = row[c.key];
          if (typeof v === 'number') return v;
          const formatted = formatReportCell(c, v);
          return formatted === '—' ? '' : formatted;
        }),
      );
    }
  }
  aoa.push([]);
  aoa.push([tpl.footerNote]);
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Report');
  return wb;
}

function downloadWorkbook(wb: XLSX.WorkBook, filename: string) {
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  downloadBlob(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`,
  );
}

function fillUploadedWorkbook(tpl: BankReportTemplate, result: ReportResult, mode: 'blank' | 'filled'): XLSX.WorkBook {
  const wb = workbookFromTemplate(tpl);
  const sheet = pickSheet(wb, tpl);
  const headers = result.columns.map((c) => c.header);
  const headerRow = detectHeaderRow(sheet, headers, tpl.excelHeaderRow);
  const mapping = mapColumnsToSheet(sheet, headerRow, headers);
  // Ensure header cells exist / match report headers when bank file is mostly blank
  mapping.forEach((m) => {
    const addr = XLSX.utils.encode_cell({ r: headerRow, c: m.colIndex });
    if (!sheet[addr] || !cellText(sheet[addr].v)) {
      sheet[addr] = { t: 's', v: m.header };
    }
  });
  const dataStart = headerRow + 1;
  clearDataRows(
    sheet,
    dataStart,
    mapping.map((m) => m.colIndex),
  );
  writeDataRows(sheet, dataStart, mapping, result, mode);
  return wb;
}

/* ------------------------------------------------------------------ */
/* Upload / clear bank Excel                                           */
/* ------------------------------------------------------------------ */

export async function uploadBankExcelTemplate(templateId: string, file: File): Promise<BankReportTemplate> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
    throw new Error('Please upload a bank Excel file (.xlsx or .xls).');
  }
  if (file.size > MAX_EXCEL_BYTES) {
    throw new Error(`File is too large (max ${MAX_EXCEL_BYTES / (1024 * 1024)} MB for this prototype).`);
  }
  // Validate it opens as a workbook
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
  if (!wb.SheetNames.length) throw new Error('This Excel file has no sheets.');

  const excelBase64 = await fileToBase64(file);
  const updated = updateRecord('bank_report_templates', templateId, {
    excelFileName: file.name,
    excelMime: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    excelBase64,
    excelUploadedAt: new Date().toISOString(),
    excelSheetName: wb.SheetNames[0],
    format: 'Bank Excel (.xlsx)',
  });
  if (!updated) throw new Error('Bank template not found.');
  writeAudit({
    module: 'Analytics & Reporting',
    action: 'UPDATE',
    entityType: 'Bank Report Template',
    entityId: updated.code,
    description: `Uploaded bank Excel template file "${file.name}" for ${updated.code}`,
    after: { excelFileName: file.name, sheet: wb.SheetNames[0] },
  });
  return updated;
}

export function clearBankExcelTemplate(templateId: string): BankReportTemplate | undefined {
  return updateRecord('bank_report_templates', templateId, {
    excelFileName: undefined,
    excelMime: undefined,
    excelBase64: undefined,
    excelUploadedAt: undefined,
    excelHeaderRow: undefined,
    excelSheetName: undefined,
    format: 'CSV + Print Layout',
  });
}

/* ------------------------------------------------------------------ */
/* Downloads                                                           */
/* ------------------------------------------------------------------ */

/** Download the original bank-uploaded Excel (unchanged), or a generated blank .xlsx. */
export function downloadBlankBankTemplate(tpl: BankReportTemplate, params?: Partial<ReportParams>) {
  const result = runReport({
    reportType: tpl.engineReportType,
    groupBy: params?.groupBy,
    topN: params?.topN,
    ...params,
  });

  if (hasBankExcelFile(tpl)) {
    const name = tpl.excelFileName?.replace(/\.(xlsx|xls)$/i, '') + `_BLANK_${stamp()}.xlsx`;
    const wb = fillUploadedWorkbook(tpl, result, 'blank');
    downloadWorkbook(wb, name);
    writeAudit({
      module: 'Analytics & Reporting',
      action: 'EXPORT',
      entityType: 'Bank Report Template',
      entityId: tpl.code,
      description: `Downloaded blank bank Excel ${tpl.code} from uploaded file ${tpl.excelFileName}`,
    });
    return name;
  }

  const name = `${tpl.fileName}_BLANK_${stamp()}.xlsx`;
  downloadWorkbook(buildGeneratedWorkbook(tpl, result, 'blank'), name);
  writeAudit({
    module: 'Analytics & Reporting',
    action: 'EXPORT',
    entityType: 'Bank Report Template',
    entityId: tpl.code,
    description: `Downloaded generated blank Excel for ${tpl.code} (no bank file uploaded yet)`,
  });
  return name;
}

/** Download the original uploaded bank file without filling (archive copy). */
export function downloadOriginalBankExcel(tpl: BankReportTemplate) {
  if (!hasBankExcelFile(tpl) || !tpl.excelBase64 || !tpl.excelFileName) {
    throw new Error('No bank Excel file is uploaded for this template.');
  }
  const bytes = base64ToUint8Array(tpl.excelBase64);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  downloadBlob(
    new Blob([copy.buffer], { type: tpl.excelMime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    tpl.excelFileName,
  );
  writeAudit({
    module: 'Analytics & Reporting',
    action: 'EXPORT',
    entityType: 'Bank Report Template',
    entityId: tpl.code,
    description: `Downloaded original bank Excel file ${tpl.excelFileName}`,
  });
  return tpl.excelFileName;
}

/** Fill bank Excel (uploaded file preferred) and download .xlsx. Falls back to CSV only if forced. */
export function downloadFilledBankReport(tpl: BankReportTemplate, result: ReportResult) {
  if (hasBankExcelFile(tpl)) {
    const stem = (tpl.excelFileName || tpl.fileName).replace(/\.(xlsx|xls)$/i, '');
    const name = `${stem}_FILLED_${stamp()}.xlsx`;
    downloadWorkbook(fillUploadedWorkbook(tpl, result, 'filled'), name);
    writeAudit({
      module: 'Analytics & Reporting',
      action: 'EXPORT',
      entityType: 'Bank Report Template',
      entityId: tpl.code,
      description: `Exported filled bank Excel ${tpl.code} (${result.rows.length} rows) using ${tpl.excelFileName}`,
    });
    return name;
  }

  const name = `${tpl.fileName}_${stamp()}.xlsx`;
  downloadWorkbook(buildGeneratedWorkbook(tpl, result, 'filled'), name);
  writeAudit({
    module: 'Analytics & Reporting',
    action: 'EXPORT',
    entityType: 'Bank Report Template',
    entityId: tpl.code,
    description: `Exported generated Excel for ${tpl.code} (${result.rows.length} rows; no bank file uploaded)`,
  });
  return name;
}

/** Legacy CSV export kept for optional use. */
export function downloadFilledBankReportCsv(tpl: BankReportTemplate, result: ReportResult) {
  const meta = bankMetaLines(tpl, result, 'filled').map((l) => `# ${l}`).join('\r\n');
  const cols = dataColumns(result);
  const table = toCsv(result.rows, cols);
  const name = `${tpl.fileName}_${stamp()}.csv`;
  downloadBlob(`${meta}\r\n${table}\r\n# ${tpl.footerNote}`, name, 'text/csv;charset=utf-8');
  return name;
}

/** Browser print window styled to the bank template letterhead / paper settings. */
export function printBankReport(tpl: BankReportTemplate, result: ReportResult) {
  const cols = result.columns;
  const head = cols.map((c) => `<th>${escapeHtml(c.header)}</th>`).join('');
  const body = result.rows
    .map((row) => `<tr>${cols.map((c) => `<td class="${c.numeric ? 'num' : ''}">${escapeHtml(formatReportCell(c, row[c.key]))}</td>`).join('')}</tr>`)
    .join('');
  const summary = (result.summary ?? [])
    .map((s) => `<div class="sum"><span>${escapeHtml(s.label)}</span><b>${escapeHtml(s.value)}</b></div>`)
    .join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(tpl.code)} – ${escapeHtml(tpl.name)}</title>
<style>
  @page { size: ${tpl.paperSize} ${tpl.orientation.toLowerCase()}; margin: 12mm; }
  body { font-family: "Segoe UI", Tahoma, sans-serif; color: #0f172a; font-size: 11px; }
  .letterhead { border-bottom: 2px solid #0b3a6e; padding-bottom: 8px; margin-bottom: 12px; }
  .bank { font-size: 16px; font-weight: 700; color: #0b3a6e; }
  .div { font-size: 12px; color: #334155; }
  .meta { margin-top: 6px; color: #64748b; font-size: 10px; }
  h1 { font-size: 14px; margin: 10px 0 4px; }
  .sub { color: #64748b; margin-bottom: 10px; }
  .sums { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .sum { border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px; }
  .sum span { display: block; font-size: 9px; text-transform: uppercase; color: #64748b; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #e8eef5; font-size: 10px; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .footer { margin-top: 14px; font-size: 9px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 6px; }
</style></head><body>
  <div class="letterhead">
    <div class="bank">${escapeHtml(tpl.headerLine1)}</div>
    <div class="div">${escapeHtml(tpl.headerLine2)}</div>
    <div class="meta">Template ${escapeHtml(tpl.code)} · v${escapeHtml(tpl.version)} · ${escapeHtml(tpl.circularRef)} · ${escapeHtml(tpl.issuedBy)}</div>
  </div>
  <h1>${escapeHtml(result.title)}</h1>
  ${result.subtitle ? `<div class="sub">${escapeHtml(result.subtitle)}</div>` : ''}
  ${summary ? `<div class="sums">${summary}</div>` : ''}
  <table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}">No rows</td></tr>`}</tbody></table>
  <div class="footer">${escapeHtml(tpl.footerNote)} · Printed ${new Date().toLocaleString('en-GB')} · As of ${todayISO()}</div>
  <script>window.onload=()=>{window.print();}</script>
</body></html>`;
  const w = window.open('', '_blank', 'noopener,noreferrer,width=1100,height=800');
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  writeAudit({
    module: 'Analytics & Reporting',
    action: 'EXPORT',
    entityType: 'Bank Report Template',
    entityId: tpl.code,
    description: `Printed bank report ${tpl.code} (${result.rows.length} rows)`,
  });
  return true;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
