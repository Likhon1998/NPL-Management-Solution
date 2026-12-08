import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, FileSpreadsheet, FileUp, Percent, Rows3 } from 'lucide-react';
import type { CbsImport } from '../../types';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { useCollection } from '../../hooks/useData';
import { downloadBlob } from '../../utils/export';
import { formatDateTime, formatNumber, timeAgo } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { errorsToCsv } from '../../services/cbsImport';

/** Data Upload History – every simulated CBS file with its row counts, errors and outcome. */
export function UploadHistoryTab() {
  const imports = useCollection('cbs_imports');
  const audits = useCollection('audit_logs');
  const [openId, setOpenId] = useState<string | null>(null);
  const open = imports.find((i) => i.id === openId);

  const totalRows = imports.reduce((s, i) => s + i.totalRows, 0);
  const valid = imports.reduce((s, i) => s + i.validRows, 0);
  const latest = [...imports].sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : -1))[0];

  const columns: Column<CbsImport>[] = [
    { key: 'id', header: 'Import ID', render: (i) => <span className="font-medium text-navy-800">{i.id}</span> },
    { key: 'fileName', header: 'File name', render: (i) => <span className="inline-flex items-center gap-1.5"><FileSpreadsheet size={14} className="text-emerald-600" />{i.fileName}</span>, accessor: (i) => i.fileName },
    { key: 'uploadedAt', header: 'Uploaded at', accessor: (i) => i.uploadedAt, render: (i) => <div>{formatDateTime(i.uploadedAt)}<div className="text-[11px] text-slate-400">{timeAgo(i.uploadedAt)}</div></div> },
    { key: 'uploadedByName', header: 'Uploaded by' },
    { key: 'source', header: 'Source' },
    { key: 'totalRows', header: 'Rows', align: 'right' },
    { key: 'validRows', header: 'Successful', align: 'right', render: (i) => <span className="font-medium text-emerald-700">{i.validRows}</span>, accessor: (i) => i.validRows },
    { key: 'failedRows', header: 'Failed', align: 'right', render: (i) => <span className={i.failedRows ? 'font-medium text-red-600' : 'text-slate-400'}>{i.failedRows}</span>, accessor: (i) => i.failedRows },
    { key: 'updatedLoans', header: 'Updated', align: 'right' },
    { key: 'createdLoans', header: 'New', align: 'right' },
    { key: 'status', header: 'Status', render: (i) => <StatusBadge status={i.status} />, accessor: (i) => i.status },
  ];

  const importAudits = audits.filter((a) => open && a.entityId === open.id).sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Files uploaded" value={imports.length} hint={latest ? `Last ${timeAgo(latest.uploadedAt)}` : 'No uploads yet'} icon={FileUp} accent="navy" />
        <StatCard label="Rows processed" value={formatNumber(totalRows)} hint={`${formatNumber(valid)} successful`} icon={Rows3} accent="sky" />
        <StatCard label="Row success rate" value={totalRows ? `${((valid / totalRows) * 100).toFixed(1)}%` : '—'} hint={`${formatNumber(totalRows - valid)} failed rows`} icon={Percent} accent="emerald" />
        <StatCard label="Loans updated" value={formatNumber(imports.reduce((s, i) => s + i.updatedLoans, 0))} hint={`${imports.reduce((s, i) => s + i.createdLoans, 0)} created`} icon={FileSpreadsheet} accent="violet" />
      </div>

      <DataTable<CbsImport>
        data={imports}
        columns={columns}
        filters={[
          { key: 'status', label: 'Status', options: toOptions(['Completed', 'Completed with errors', 'Failed']), accessor: (i) => i.status },
          { key: 'source', label: 'Source', options: toOptions(['Manual upload', 'Sample file', 'Scheduled feed (simulated)']), accessor: (i) => i.source },
        ]}
        searchPlaceholder="Search file name, ID or user…"
        exportName="cbs_upload_history"
        exportModule="Loan Monitoring"
        defaultSort={{ key: 'uploadedAt', dir: 'desc' }}
        onRowClick={(i) => setOpenId(i.id)}
        emptyTitle="No uploads recorded"
        emptyMessage="Use the CBS Import tab to upload a file."
        toolbar={<Link to="/loan-monitoring?tab=import" className="btn btn-primary btn-sm"><FileUp size={14} /> New CBS import</Link>}
        actions={(i) => <button className="btn-icon" title="View details" aria-label={`View ${i.fileName}`} onClick={() => setOpenId(i.id)}><Eye size={16} /></button>}
      />

      <DetailDrawer open={!!open} title={open?.fileName ?? ''} subtitle={open ? `${open.id} · ${formatDateTime(open.uploadedAt)}` : undefined} headerExtra={open ? <StatusBadge status={open.status} /> : undefined} onClose={() => setOpenId(null)} width="lg">
        {open && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Uploaded by', value: open.uploadedByName },
                { label: 'Source', value: open.source },
                { label: 'File size', value: `${open.fileSizeKb} KB` },
                { label: 'Total rows', value: open.totalRows },
                { label: 'Successful rows', value: open.validRows },
                { label: 'Failed rows', value: open.failedRows },
                { label: 'Loans updated', value: open.updatedLoans },
                { label: 'Accounts created', value: open.createdLoans },
                { label: 'Unchanged', value: open.unchangedLoans },
                { label: 'Outcome', value: open.remarks, wide: true },
              ]}
            />
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="section-title">Validation errors ({open.errors.length})</h4>
                {open.errors.length > 0 && <button className="btn btn-secondary btn-sm" onClick={() => downloadBlob('\ufeff' + errorsToCsv(open.errors), `${open.id}_errors.csv`, 'text/csv;charset=utf-8')}><Download size={13} /> Error report (CSV)</button>}
              </div>
              {open.errors.length === 0 ? <p className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">No errors – every row passed validation.</p> : (
                <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-max border-collapse">
                    <thead className="sticky top-0 bg-slate-50"><tr><th className="th">Row</th><th className="th">Account</th><th className="th">Error</th></tr></thead>
                    <tbody>{open.errors.map((e, idx) => <tr key={idx}><td className="td">{e.row}</td><td className="td font-medium">{e.accountNo}</td><td className="td whitespace-normal text-red-700">{e.message}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
            <section>
              <h4 className="section-title mb-2">Audit trail</h4>
              {importAudits.length === 0 ? <p className="text-xs text-slate-400">No audit entries are linked to this historical file.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {importAudits.map((a) => <li key={a.id} className="px-3 py-2"><div className="font-medium text-slate-700">{a.action} · {a.userName}</div><div className="text-slate-500">{a.description}</div><div className="text-[11px] text-slate-400">{formatDateTime(a.timestamp)}</div></li>)}
                </ul>
              )}
            </section>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}

