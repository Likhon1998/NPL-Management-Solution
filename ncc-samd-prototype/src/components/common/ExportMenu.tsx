import { Download, FileJson, FileSpreadsheet, Printer } from 'lucide-react';
import { PopoverMenu } from './PopoverMenu';
import { downloadCsv, downloadJson, type ExportColumn } from '../../utils/export';
import { writeAudit } from '../../services/repository';
import { useToast } from '../../hooks/useToast';

interface ExportMenuProps<T> {
  rows: T[];
  columns: ExportColumn<T>[];
  filename: string;
  moduleName?: string;
  label?: string;
}

/** Export CSV (opens in Excel), JSON, or Print/PDF – all generated client-side. */
export function ExportMenu<T>({ rows, columns, filename, moduleName = 'Analytics & Reporting', label = 'Export' }: ExportMenuProps<T>) {
  const toast = useToast();
  const stamp = new Date().toISOString().slice(0, 10);
  const log = (fmt: string) =>
    writeAudit({ module: moduleName, action: 'EXPORT', entityType: 'Export', entityId: filename, description: `Exported ${rows.length} rows of "${filename}" as ${fmt}` });

  return (
    <PopoverMenu
      width={230}
      items={[
        {
          label: 'Export as CSV (Excel)',
          icon: <FileSpreadsheet size={15} />,
          disabled: rows.length === 0,
          onClick: () => {
            downloadCsv(rows, columns, `${filename}_${stamp}`);
            log('CSV');
            toast.success('Export ready', `${rows.length} rows saved as CSV.`);
          },
        },
        {
          label: 'Export as JSON',
          icon: <FileJson size={15} />,
          disabled: rows.length === 0,
          onClick: () => {
            const data = rows.map((r) => Object.fromEntries(columns.map((c) => [c.header, c.value(r)])));
            downloadJson(data, `${filename}_${stamp}`);
            log('JSON');
            toast.success('Export ready', `${rows.length} rows saved as JSON.`);
          },
        },
        {
          label: 'Print / Save as PDF',
          icon: <Printer size={15} />,
          onClick: () => {
            log('Print/PDF');
            window.print();
          },
        },
      ]}
      trigger={({ toggle, ref, open }) => (
        <button ref={ref} className="btn btn-secondary btn-sm" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
          <Download size={14} />
          {label}
        </button>
      )}
    />
  );
}
