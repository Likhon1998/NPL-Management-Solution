import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CloudUpload, FileClock, FileText, FileWarning, FolderOpen, HardDrive } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { DmsBanner, DocumentTable } from '../../components/docs/DocComponents';
import { LoanDocumentsPanel } from '../../components/docs/LoanDocumentsPanel';
import { KpiGrid, useAct } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { DOC_CATEGORY_LIST, expiryState } from '../../services/infoEngine';
import { simulateDmsSync } from '../../services/infoOps';
import { todayISO } from '../../utils/format';

export function RepositoryTab() {
  const docs = useCollection('documents');
  const attachments = useCollection('attachments');
  const act = useAct();
  const [params] = useSearchParams();
  const today = todayISO();
  const stats = useMemo(() => {
    const live = docs.filter((d) => d.status !== 'Archived');
    return {
      total: docs.length,
      expired: live.filter((d) => expiryState(d.expiryDate, today).state === 'Expired').length,
      expiring: live.filter((d) => expiryState(d.expiryDate, today).state === 'Expiring soon').length,
      pending: docs.filter((d) => (d.dmsStatus ?? 'Pending sync') !== 'Synced'),
      stored: attachments.filter((a) => a.ownerType === 'document' && a.contentStored).length,
      byCat: DOC_CATEGORY_LIST.map((c) => ({ name: c, count: docs.filter((d) => d.category === c && d.status !== 'Archived').length })),
    };
  }, [docs, attachments, today]);
  const initial: Record<string, string> = {};
  ['category', 'expiry', 'status', 'dms'].forEach((k) => params.get(k) && (initial[k] = params.get(k)!));

  return (
    <div className="space-y-4">
      <DmsBanner />
      <section className="card p-4">
        <h3 className="section-title mb-3">Scanned document upload against a loan</h3>
        <LoanDocumentsPanel docs={docs} allowLoanPick />
      </section>
      <KpiGrid cols={5}>
        <StatCard label="Documents" value={stats.total} hint={`${stats.stored} files stored in this browser`} icon={FolderOpen} accent="navy" />
        <StatCard label="Expired" value={stats.expired} icon={FileWarning} accent={stats.expired ? 'red' : 'emerald'} />
        <StatCard label="Expiring soon" value={stats.expiring} icon={FileClock} accent={stats.expiring ? 'amber' : 'emerald'} />
        <StatCard label="Pending DMS sync (simulated)" value={stats.pending.length} icon={CloudUpload} accent="sky" />
        <StatCard label="Local file storage" value={`${stats.stored}`} hint="Files up to 300 KB keep their content" icon={HardDrive} accent="violet" />
      </KpiGrid>
      <div className="flex flex-wrap gap-2">
        {stats.byCat.map((c) => (
          <span key={c.name} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600"><FileText size={12} className="text-navy-600" /> {c.name} <b className="text-navy-800">{c.count}</b></span>
        ))}
      </div>
      <DocumentTable
        docs={docs}
        exportName="document_register"
        initialFilters={initial}
        toolbarExtra={
          <button className="btn btn-secondary btn-sm" disabled={stats.pending.length === 0} onClick={() => act(() => simulateDmsSync(stats.pending.map((d) => d.id)), 'DMS sync simulated', (n) => `${n} document(s) marked Synced – no external DMS was contacted`)}>
            <CloudUpload size={14} /> Sync all pending (simulated)
          </button>
        }
      />
    </div>
  );
}
