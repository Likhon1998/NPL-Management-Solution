import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, Play, Trash2, Upload } from 'lucide-react';
import type { BankReportTemplate } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { CrudView } from '../../components/tables/CrudView';
import type { Column } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { Banner } from '../../components/rm/ui';
import { useToast } from '../../hooks/useToast';
import {
  clearBankExcelTemplate,
  downloadBlankBankTemplate,
  downloadOriginalBankExcel,
  hasBankExcelFile,
  uploadBankExcelTemplate,
} from '../../services/bankReportTemplates';
import { REPORT_TYPES } from '../../services/reportEngine';
import { formatDate } from '../../utils/format';
import { toOptions } from '../../utils/options';

const CATEGORIES = [
  'Recovery & collection',
  'Field & call activity',
  'Legal',
  'Classified loans',
  'Portfolio',
  'Performance',
];

const fields: FieldDef[] = [
  { name: 'code', label: 'Bank template code', type: 'text', required: true, span: 1, placeholder: 'SAM-RPT-024' },
  { name: 'name', label: 'Template name', type: 'text', required: true, span: 1 },
  { name: 'engineReportType', label: 'Engine report type', type: 'select', required: true, options: toOptions(REPORT_TYPES), span: 2 },
  { name: 'category', label: 'Category', type: 'select', required: true, options: toOptions(CATEGORIES) },
  { name: 'version', label: 'Version', type: 'text', required: true },
  { name: 'circularRef', label: 'Bank circular / memo', type: 'text', required: true },
  { name: 'issuedBy', label: 'Issued by', type: 'text', required: true, span: 2 },
  { name: 'format', label: 'Format', type: 'select', required: true, options: toOptions(['Bank Excel (.xlsx)', 'Excel-compatible CSV', 'Print / PDF Layout', 'CSV + Print Layout']) },
  { name: 'status', label: 'Status', type: 'select', required: true, options: toOptions(['Active', 'Inactive']) },
  { name: 'effectiveFrom', label: 'Effective from', type: 'date', required: true },
  { name: 'fileName', label: 'Export file stem', type: 'text', required: true },
  { name: 'excelHeaderRow', label: 'Excel header row (1-based, optional)', type: 'number' },
  { name: 'excelSheetName', label: 'Excel sheet name (optional)', type: 'text' },
  { name: 'paperSize', label: 'Paper size', type: 'select', required: true, options: toOptions(['A4', 'Letter']) },
  { name: 'orientation', label: 'Orientation', type: 'select', required: true, options: toOptions(['Portrait', 'Landscape']) },
  { name: 'headerLine1', label: 'Letterhead line 1', type: 'text', required: true, span: 2 },
  { name: 'headerLine2', label: 'Letterhead line 2', type: 'text', required: true, span: 2 },
  { name: 'footerNote', label: 'Footer note', type: 'textarea', span: 2 },
  { name: 'description', label: 'Description', type: 'textarea', span: 2 },
];

/** Library of official bank-provided report templates — upload the bank's real .xlsx here. */
export function BankTemplatesTab() {
  const navigate = useNavigate();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingUploadId = useRef<string>('');

  const pickExcel = (templateId: string) => {
    pendingUploadId.current = templateId;
    fileRef.current?.click();
  };

  const onExcelChosen = async (file: File | undefined) => {
    const id = pendingUploadId.current;
    pendingUploadId.current = '';
    if (!file || !id) return;
    try {
      const updated = await uploadBankExcelTemplate(id, file);
      toast.success('Bank Excel uploaded', `${updated.excelFileName} linked to ${updated.code}`);
    } catch (err) {
      toast.error('Upload failed', err instanceof Error ? err.message : 'Could not store bank Excel file.');
    }
  };

  const columns: Column<BankReportTemplate>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-navy-800">{r.code}</div>
          <div className="text-[10px] text-slate-500">v{r.version}</div>
        </div>
      ),
      accessor: (r) => r.code,
    },
    {
      key: 'name',
      header: 'Bank template',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-800">{r.name}</div>
          <div className="text-[11px] text-slate-500">{r.description}</div>
        </div>
      ),
      accessor: (r) => r.name,
    },
    { key: 'category', header: 'Category' },
    { key: 'circularRef', header: 'Circular' },
    {
      key: 'excelFile',
      header: 'Bank Excel file',
      accessor: (r) => r.excelFileName || '',
      render: (r) =>
        hasBankExcelFile(r) ? (
          <div className="text-[11px]">
            <div className="flex items-center gap-1 font-medium text-emerald-800">
              <FileSpreadsheet size={12} /> {r.excelFileName}
            </div>
            <div className="text-slate-500">Uploaded {formatDate(r.excelUploadedAt)}</div>
          </div>
        ) : (
          <span className="text-[11px] text-amber-700">Not uploaded</span>
        ),
    },
    { key: 'format', header: 'Format' },
    {
      key: 'paper',
      header: 'Paper',
      accessor: (r) => `${r.paperSize} ${r.orientation}`,
    },
    {
      key: 'effectiveFrom',
      header: 'Effective',
      accessor: (r) => r.effectiveFrom,
      render: (r) => formatDate(r.effectiveFrom),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
  ];

  return (
    <div className="space-y-3">
      <Banner tone="info" title="Upload the bank’s Excel template">
        Register the template, then use <b>Upload bank Excel (.xlsx)</b> to attach the file the bank issued. Report Center fills that same file and downloads a real <b>.xlsx</b>. Until a file is uploaded, blank/export still generate a system Excel with bank letterhead.
      </Banner>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        className="hidden"
        aria-label="Upload bank Excel template file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void onExcelChosen(f);
        }}
      />
      <CrudView
        collection="bank_report_templates"
        entityLabel="Bank report template"
        columns={columns}
        fields={fields}
        exportName="bank_report_templates"
        nameOf={(r) => `${r.code} – ${r.name}`}
        createLabel="Register bank template"
        defaults={() => ({
          code: '',
          name: '',
          engineReportType: REPORT_TYPES[0],
          category: CATEGORIES[0],
          version: '1.0',
          issuedBy: 'Special Asset Management Division, NCC Bank PLC',
          circularRef: 'SAM/MIS/YYYY/XX-00',
          format: 'Bank Excel (.xlsx)',
          status: 'Active',
          effectiveFrom: new Date().toISOString().slice(0, 10),
          fileName: 'Bank_Report_Template_v1',
          paperSize: 'A4',
          orientation: 'Landscape',
          headerLine1: 'NCC Bank PLC',
          headerLine2: 'Special Asset Management Division – Official Report Format',
          footerNote: 'Generated from bank-provided template. For internal MIS use.',
          description: '',
        })}
        prepare={(v) => ({
          ...(v as Partial<BankReportTemplate>),
          description: String(v.description ?? ''),
          footerNote: String(v.footerNote ?? ''),
          excelHeaderRow: v.excelHeaderRow === '' || v.excelHeaderRow == null ? undefined : Number(v.excelHeaderRow),
          excelSheetName: v.excelSheetName ? String(v.excelSheetName) : undefined,
        })}
        rowActions={[
          {
            label: 'Upload bank Excel (.xlsx)',
            icon: <Upload size={15} />,
            onClick: (r) => pickExcel(r.id),
          },
          {
            label: 'Download blank / filled layout',
            icon: <Download size={15} />,
            onClick: (r) => {
              const name = downloadBlankBankTemplate(r);
              toast.success(hasBankExcelFile(r) ? 'Blank bank Excel downloaded' : 'Generated Excel downloaded', name);
            },
          },
          {
            label: 'Download original bank file',
            icon: <FileSpreadsheet size={15} />,
            disabledReason: (r) => (hasBankExcelFile(r) ? undefined : 'Upload a bank Excel file first'),
            onClick: (r) => {
              try {
                const name = downloadOriginalBankExcel(r);
                toast.success('Original bank file downloaded', name);
              } catch (err) {
                toast.error('Download failed', err instanceof Error ? err.message : 'No file');
              }
            },
          },
          {
            label: 'Remove uploaded Excel',
            icon: <Trash2 size={15} />,
            disabledReason: (r) => (hasBankExcelFile(r) ? undefined : 'No Excel file uploaded'),
            onClick: (r) => {
              clearBankExcelTemplate(r.id);
              toast.info('Bank Excel removed', r.code);
            },
          },
          {
            label: 'Open in Report Center',
            icon: <Play size={15} />,
            onClick: (r) => navigate(`/analytics?tab=reports&template=${encodeURIComponent(r.code)}`),
          },
        ]}
      />
    </div>
  );
}
