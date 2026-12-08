import { useMemo, useState } from 'react';
import { Handshake, Percent, Plus, Wallet } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { useCollection } from '../../hooks/useData';
import { formatBDT } from '../../utils/format';
import { ProposalForm } from './ProposalForm';
import { ProposalListTable } from './ProposalListTable';

export function OtsProposalsTab({ onOpenMemo }: { onOpenMemo: (id: string) => void }) {
  const proposals = useCollection('restructurings');
  const [showForm, setShowForm] = useState(false);

  const otsStats = useMemo(() => {
    const ots = proposals.filter((p) => p.type === 'OTS / Compromise');
    const existing = ots.reduce((s, r) => s + (r.existingOutstanding ?? 0), 0);
    const offer = ots.reduce((s, r) => s + (r.otsOfferAmount ?? 0), 0);
    const waiver = ots.reduce((s, r) => s + (r.otsWaiverAmount ?? 0), 0);
    const recoveryPct = existing > 0 ? Math.round((offer / existing) * 1000) / 10 : 0;
    return { count: ots.length, existing, offer, waiver, recoveryPct };
  }, [proposals]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="OTS / Compromise Proposals" value={otsStats.count} icon={Handshake} accent="navy" />
        <StatCard label="Existing Exposure" value={formatBDT(otsStats.existing)} icon={Wallet} accent="sky" />
        <StatCard label="Proposed OTS Recovery" value={formatBDT(otsStats.offer)} hint={`${otsStats.recoveryPct}% recovery ratio`} icon={Percent} accent="emerald" />
        <StatCard label="Simulated Waiver Pool" value={formatBDT(otsStats.waiver)} hint="Simulated — original balance untouched" icon={Handshake} accent="amber" />
      </div>

      {showForm ? (
        <ProposalForm
          defaultType="OTS / Compromise"
          lockType
          onSaved={() => setShowForm(false)}
          onCancel={() => setShowForm(false)}
        />
      ) : (
        <div className="flex justify-end">
          <button className="btn btn-primary btn-sm" onClick={() => setShowForm(true)}>
            <Plus size={14} /> Create OTS / Compromise Proposal
          </button>
        </div>
      )}

      <ProposalListTable
        proposalType="OTS / Compromise"
        onOpenMemo={onOpenMemo}
        onCreateClick={() => setShowForm(true)}
        createLabel="New OTS / Compromise"
      />
    </div>
  );
}
