import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellOff, CloudUpload, Eye, FileClock, FileWarning, MoreHorizontal, RefreshCw, ShieldCheck, User } from 'lucide-react';
import type { DocumentRecord } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DocumentFormModal, DocumentPreviewModal, RenewDocumentModal, type DocDefaults } from '../../components/docs/DocComponents';
import { Banner, KpiGrid, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useExpiryAlerts } from '../../hooks/useModuleData';
import type { ExpiryAlert } from '../../services/infoEngine';
import { acknowledgeExpiryAlert } from '../../services/infoOps';
import { formatDate } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmAnyFilter } from '../../utils/rmFilter';

type Row = ExpiryAlert & { id: string };

const DERIVED_DEFAULTS: Record<ExpiryAlert['kind'], { category: string; docType: string }> = {
  Document: { category: 'Loan Documents', docType: '' },
  Insurance: { category: 'Insurance Documents', docType: 'Insurance Policy' },
  Valuation: { category: 'Valuation Documents', docType: 'Valuation Report' },
  'Trade License': { category: 'KYC Documents', docType: 'Trade License' },
  'KYC review': { category: 'KYC Documents', docType: 'KYC Form' },
};

export function ExpiryAlertsTab() {
  const { alerts, alertDays } = useExpiryAlerts();
  const documents = useCollection('documents');
  const refs = useRefs();
  const nav = useNavigate();
  const act = useAct();
  const [ack, setAck] = useState<Row | null>(null);
  const [renew, setRenew] = useState<DocumentRecord | null>(null);
  const [preview, setPreview] = useState<DocumentRecord | null>(null);
  const [upload, setUpload] = useState<DocDefaults | null>(null);
  const rows: Row[] = useMemo(() => alerts.map((a) => ({ ...a, id: a.key })), [alerts]);
  const docOf = (a: Row) => documents.find((d) => d.id === a.docId);
  const expired = rows.filter((r) => r.state === 'Expired');
  const soon = rows.filter((r) => r.state === 'Expiring soon');

  const columns: Column<Row>[] = [
    { key: 'severity', header: 'Severity', accessor: (r) => r.severity, render: (r) => <StatusBadge status={r.severity} /> },
    { key: 'kind', header: 'Item type', accessor: (r) => r.kind },
    { key: 'title', header: 'Document / item', accessor: (r) => r.title, render: (r) => <div className="max-w-[300px]"><div className="font-medium text-slate-800">{r.title}</div><div className="text-[11px] text-slate-500">{r.category}{r.derived ? ' · from borrower / collateral register (no document on file)' : ''}</div></div> },
    { key: 'borrower', header: 'Borrower', accessor: (r) => refs.customerName(r.customerId), render: (r) => (r.customerId ? <button className="text-navy-700 hover:underline" onClick={() => nav(`/documentation/borrowers/${r.customerId}`)}>{refs.customerName(r.customerId)}</button> : '—') },
    { key: 'loan', header: 'Loan', accessor: (r) => refs.loans.get(r.loanId ?? '')?.accountNo ?? '', render: (r) => (r.loanId ? <button className="text-navy-700 hover:underline" onClick={() => nav(`/loan-monitoring/loans/${r.loanId}`)}>{refs.loans.get(r.loanId)?.accountNo}</button> : '—') },
    { key: 'due', header: 'Expiry date', accessor: (r) => r.dueDate, render: (r) => formatDate(r.dueDate) },
    { key: 'days', header: 'Days', align: 'right', accessor: (r) => r.daysLeft, render: (r) => <b className={r.daysLeft < 0 ? 'text-red-600' : 'text-amber-600'}>{r.daysLeft < 0 ? `${-r.daysLeft} overdue` : `${r.daysLeft} left`}</b> },
    { key: 'state', header: 'State', accessor: (r) => r.state, render: (r) => <StatusBadge status={r.state} /> },
    { key: 'ack', header: 'Acknowledged', accessor: (r) => (r.acknowledged ? 'Yes' : 'No'), render: (r) => (r.acknowledged ? <span className="text-xs text-emerald-700" title={r.ackNote}>Yes – {r.ackNote}</span> : <span className="text-xs text-slate-400">{r.derived ? 'n/a' : 'No'}</span>) },
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'state', label: 'State', options: toOptions(['Expired', 'Expiring soon']), accessor: (r) => r.state },
    { key: 'severity', label: 'Severity', options: toOptions(['Critical', 'High', 'Medium']), accessor: (r) => r.severity },
    { key: 'kind', label: 'Item type', options: toOptions(['Document', 'Insurance', 'Valuation', 'Trade License', 'KYC review']), accessor: (r) => r.kind },
    { key: 'ack', label: 'Acknowledged', options: toOptions(['Yes', 'No']), accessor: (r) => (r.acknowledged ? 'Yes' : 'No') },
    assignedRmAnyFilter(refs.rms.values(), (r) => (r.loanId ? [refs.loans.get(r.loanId)?.rmId] : [...refs.loans.values()].filter((l) => l.customerId === r.customerId).map((l) => l.rmId))),
  ];

  return (
    <div className="space-y-4">
      <KpiGrid cols={4}>
        <StatCard label="Expired" value={expired.length} hint={`${expired.filter((r) => r.severity === 'Critical').length} critical (30+ days)`} icon={FileWarning} accent={expired.length ? 'red' : 'emerald'} />
        <StatCard label={`Expiring within ${alertDays} days`} value={soon.length} icon={FileClock} accent={soon.length ? 'amber' : 'emerald'} />
        <StatCard label="Acknowledged" value={rows.filter((r) => r.acknowledged).length} hint="A renewal has been requested" icon={BellOff} accent="sky" />
        <StatCard label="From registers (no document)" value={rows.filter((r) => r.derived).length} hint="Insurance, valuation, licence, KYC" icon={ShieldCheck} accent="violet" />
      </KpiGrid>
      <Banner tone="info" title="How alerts are raised">
        Active documents whose expiry date is past or within <b>{alertDays} days</b> (Global Parameter DOC_EXPIRY_ALERT_DAYS). Where no document is filed, expiries held on the collateral register (insurance, valuation validity) or the borrower profile (trade licence, KYC review) are shown instead. <b>Renewing</b> a document with a new date clears its alert; <b>acknowledging</b> only records that action is under way and resets when the expiry date changes.
      </Banner>
      <DataTable<Row>
        data={rows}
        columns={columns}
        filters={filters}
        exportName="document_expiry_alerts"
        exportModule="Information Management & Documentation"
        defaultSort={{ key: 'days', dir: 'asc' }}
        searchPlaceholder="Search document, borrower, loan…"
        rowClassName={(r) => (r.state === 'Expired' && !r.acknowledged ? 'bg-red-50/40' : undefined)}
        emptyTitle="No expiry alerts"
        emptyMessage="Nothing has expired or is about to expire."
        actions={(r) => {
          const doc = docOf(r);
          return (
            <PopoverMenu
              width={250}
              items={[
                { label: 'Preview document', icon: <Eye size={15} />, hidden: !doc, onClick: () => doc && setPreview(doc) },
                { label: 'Renew / upload new version', icon: <RefreshCw size={15} />, hidden: !doc, onClick: () => doc && setRenew(doc) },
                { label: 'Acknowledge (renewal requested)', icon: <BellOff size={15} />, hidden: !doc || r.acknowledged, onClick: () => setAck(r) },
                { label: 'Add replacement document', icon: <CloudUpload size={15} />, hidden: !r.derived, onClick: () => setUpload({ customerId: r.customerId, loanId: r.loanId, collateralId: r.collateralId, ...DERIVED_DEFAULTS[r.kind] }) },
                { label: 'Open borrower 360°', icon: <User size={15} />, hidden: !r.customerId, onClick: () => nav(`/documentation/borrowers/${r.customerId}?tab=360`), divider: true },
              ]}
              trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Alert actions" onClick={toggle}><MoreHorizontal size={16} /></button>}
            />
          );
        }}
      />
      {ack && (
        <FormModal
          open
          title="Acknowledge expiry alert"
          subtitle={ack.title}
          fields={[{ name: 'note', label: 'Note', type: 'textarea', required: true, placeholder: 'e.g. Renewal requested from the branch on …' }]}
          defaultValues={{}}
          submitLabel="Acknowledge"
          onClose={() => setAck(null)}
          onSubmit={(v) => { if (ack.docId && act(() => acknowledgeExpiryAlert(ack.docId!, String(v.note)), 'Alert acknowledged')) setAck(null); }}
        />
      )}
      <RenewDocumentModal doc={renew} onClose={() => setRenew(null)} />
      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
      {upload && <DocumentFormModal open defaults={upload} onClose={() => setUpload(null)} />}
    </div>
  );
}
