import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, CalendarClock, Coins, Eye, Gavel, Hammer, MoreHorizontal, Newspaper, Plus, Send, Undo2, Wallet } from 'lucide-react';
import { describeStepBack } from '../../services/workflowBack';
import type { Auction } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { DetailDrawer, DetailGrid } from '../../components/modals/DetailDrawer';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { StatCard } from '../../components/common/StatCard';
import { AuditHistoryTimeline } from '../../components/common/AuditHistoryTimeline';
import { Banner, KpiGrid, MiniTable, useAct } from '../../components/rm/ui';
import { useLegalData } from '../../hooks/useModuleData';
import { AUCTION_STATUSES, AUCTION_TYPES, NEWSPAPERS, auctionReadiness, auctionSummary, isOpenAuction, isOpenCase } from '../../services/legalEngine';
import { addPublication, createAuction, postAuctionProceeds, recordAuctionResult, updateAuction } from '../../services/legalOps';
import { PAYMENT_MODES } from '../../services/rmEngine';
import { addDays, formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { useCollection, useRefs } from '../../hooks/useData';
import { CostModal } from './LegalModals';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useStepBack } from '../../hooks/useStepBack';
type Row = Auction & { id: string };
type Dialog = { kind: 'pub' | 'result' | 'proceeds' | 'reschedule' | 'postpone' | 'cancel' | 'cost'; a: Auction } | { kind: 'new' } | null;

/** Auction tracking: schedule auctions, newspaper publications, results and (explicit) posting of sale proceeds. */
export function AuctionManager({ caseId }: { caseId?: string }) {
  const d = useLegalData();
  const nav = useNavigate();
  const act = useAct();
  const refs = useRefs();
  const today = todayISO();
  const [dialog, setDialog] = useState<Dialog>(null);
  const stepBack = useStepBack();
  const [viewing, setViewing] = useState<string | null>(null);
  const scoped = useMemo(() => (caseId ? { ...d, auctions: d.auctions.filter((a) => a.caseId === caseId) } : d), [d, caseId]);
  const sum = useMemo(() => auctionSummary(scoped, today), [scoped, today]);
  const rows: Row[] = scoped.auctions as Row[];
  const caseOf = (id: string) => d.cases.find((c) => c.id === id);
  const loanOf = (id: string) => d.loans.find((l) => l.id === id);
  const borrower = (loanId: string) => d.customers.find((c) => c.id === loanOf(loanId)?.customerId)?.name ?? '—';
  const colOf = (id?: string) => d.collaterals.find((c) => c.id === id);
  const close = () => setDialog(null);
  const viewed = viewing ? rows.find((r) => r.id === viewing) : undefined;

  const columns: Column<Row>[] = [
    { key: 'auctionNo', header: 'Auction', render: (a) => <button className="font-semibold text-navy-700 hover:underline" onClick={() => setViewing(a.id)}>{a.auctionNo}</button> },
    ...(caseId ? [] : [{ key: 'case', header: 'Case', accessor: (a: Row) => caseOf(a.caseId)?.caseNo ?? '', render: (a: Row) => <button className="text-navy-700 hover:underline" onClick={() => nav(`/legal/cases/${a.caseId}`)}>{caseOf(a.caseId)?.caseNo}</button> } as Column<Row>]),
    { key: 'borrower', header: 'Borrower / loan', accessor: (a) => `${borrower(a.loanId)} ${loanOf(a.loanId)?.accountNo}`, render: (a) => <div className="text-xs"><div className="font-medium">{borrower(a.loanId)}</div><div className="text-slate-500">{loanOf(a.loanId)?.accountNo}</div></div> },
    { key: 'property', header: 'Property', accessor: (a) => colOf(a.collateralId)?.type ?? '', render: (a) => <div className="max-w-[200px] text-xs"><div className="font-medium">{colOf(a.collateralId)?.type ?? '—'}</div><div className="truncate text-slate-500">{colOf(a.collateralId)?.location}</div></div> },
    { key: 'attempt', header: 'Attempt', align: 'right', accessor: (a) => a.attempt },
    { key: 'date', header: 'Auction date', accessor: (a) => a.auctionDate, render: (a) => formatDate(a.auctionDate) },
    { key: 'reserve', header: 'Reserve price', align: 'right', accessor: (a) => a.reservePrice, render: (a) => formatBDT(a.reservePrice) },
    { key: 'pubs', header: 'Newspaper notices', align: 'right', accessor: (a) => a.publications.length },
    {
      key: 'ready',
      header: 'Readiness',
      accessor: (a) => (isOpenAuction(a) && a.status !== 'Held' ? (auctionReadiness(a, today).ok ? 'Ready' : 'Not ready') : ''),
      render: (a) => {
        if (!isOpenAuction(a) || a.status === 'Held') return <span className="text-slate-400">—</span>;
        const r = auctionReadiness(a, today);
        return r.ok ? <StatusBadge status="Ready" /> : <span title={r.issues.join('\n')}><StatusBadge status="Not ready" /></span>;
      },
    },
    { key: 'status', header: 'Status', accessor: (a) => a.status, render: (a) => <StatusBadge status={a.status} /> },
    { key: 'sold', header: 'Sale amount', align: 'right', accessor: (a) => a.soldAmount ?? 0, render: (a) => (a.soldAmount ? formatBDT(a.soldAmount) : '—') },
    { key: 'posted', header: 'Proceeds posted', align: 'right', accessor: (a) => a.proceedsPosted ?? 0, render: (a) => (a.status === 'Sold' ? <span className={(a.soldAmount ?? 0) - (a.proceedsPosted ?? 0) > 0 ? 'font-semibold text-amber-600' : ''}>{formatBDT(a.proceedsPosted ?? 0)}</span> : '—') },
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'status', label: 'Status', options: toOptions(AUCTION_STATUSES), accessor: (a) => a.status },
    assignedRmFilter(refs.rms.values(), (a) => loanOf(a.loanId)?.rmId),
  ];

  const actions = (a: Row) => {
    const open = a.status === 'Planned' || a.status === 'Notice Published' || a.status === 'Postponed';
    return (
      <PopoverMenu
        width={240}
        items={[
          { label: 'View details', icon: <Eye size={15} />, onClick: () => setViewing(a.id) },
          { label: 'Add newspaper publication', icon: <Newspaper size={15} />, hidden: !(open || false), onClick: () => setDialog({ kind: 'pub', a }) },
          { label: 'Record auction result', icon: <Gavel size={15} />, hidden: !isOpenAuction(a), onClick: () => setDialog({ kind: 'result', a }) },
          { label: 'Post sale proceeds to loan', icon: <Wallet size={15} />, hidden: a.status !== 'Sold' || (a.soldAmount ?? 0) - (a.proceedsPosted ?? 0) <= 0, onClick: () => setDialog({ kind: 'proceeds', a }) },
          { label: 'Reschedule', icon: <CalendarClock size={15} />, hidden: !open, onClick: () => setDialog({ kind: 'reschedule', a }) },
          { label: 'Postpone', icon: <Send size={15} />, hidden: !(a.status === 'Planned' || a.status === 'Notice Published'), onClick: () => setDialog({ kind: 'postpone', a }) },
          { label: 'Add auction-related cost', icon: <Coins size={15} />, onClick: () => setDialog({ kind: 'cost', a }) },
          { label: 'Cancel auction', icon: <Ban size={15} />, danger: true, hidden: !open, onClick: () => setDialog({ kind: 'cancel', a }) },
          { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('auction', a.id), onClick: () => void stepBack('auction', a.id, a.auctionNo) },
        ]}
        trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label={`Actions for ${a.auctionNo}`} onClick={toggle}><MoreHorizontal size={16} /></button>}
      />
    );
  };

  return (
    <div className="space-y-4">
      <KpiGrid cols={5}>
        <StatCard label="Open auctions" value={sum.open} hint={`${sum.upcoming30} in next 30 days`} icon={Hammer} accent="amber" />
        <StatCard label="Notices incomplete" value={sum.notReady} hint="Publication rule not yet met" icon={Newspaper} accent={sum.notReady ? 'red' : 'emerald'} />
        <StatCard label="Reserve value in play" value={formatBDTCompact(sum.reserveInPlay)} icon={Gavel} accent="navy" />
        <StatCard label="Sold" value={formatBDTCompact(sum.soldValue)} hint={`${sum.sold} sold · ${sum.unsold} unsold`} icon={Hammer} accent="emerald" />
        <StatCard label="Proceeds awaiting posting" value={formatBDTCompact(sum.proceedsPending)} hint="Not yet credited to the loan" icon={Wallet} accent={sum.proceedsPending ? 'amber' : 'sky'} />
      </KpiGrid>
      <Banner tone="info">
        <b>Publication rule (prototype):</b> two newspaper notices – one Bangla and one English – with the first at least 15 days before the auction. A sale result does <b>not</b> change the loan; use <b>Post sale proceeds to loan</b> to credit the money (simulated) – only then does the outstanding fall.
      </Banner>
      <DataTable<Row>
        data={rows}
        columns={columns}
        filters={filters}
        actions={actions}
        dateFilter={{ label: 'Auction date', accessor: (a) => a.auctionDate }}
        exportName={caseId ? 'case_auctions' : 'auction_tracking'}
        exportModule="Legal Management"
        defaultSort={{ key: 'date', dir: 'desc' }}
        searchPlaceholder="Search auction, borrower, property…"
        toolbar={<button className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: 'new' })}><Plus size={14} /> Schedule auction</button>}
      />

      {dialog?.kind === 'new' && <NewAuctionModal caseId={caseId} onClose={close} />}
      {dialog && dialog.kind !== 'new' && (
        <>
          {dialog.kind === 'pub' && <PublicationModal a={dialog.a} onClose={close} />}
          {dialog.kind === 'result' && <ResultModal a={dialog.a} onClose={close} />}
          {dialog.kind === 'proceeds' && <ProceedsModal a={dialog.a} onClose={close} />}
          {dialog.kind === 'cost' && <CostModal open caseId={dialog.a.caseId} auctionId={dialog.a.id} onClose={close} />}
          <FormModal
            open={dialog.kind === 'reschedule'}
            title="Reschedule auction"
            subtitle={dialog.a.auctionNo}
            fields={[
              { name: 'auctionDate', label: 'New auction date', type: 'date', required: true, validate: (v) => (v < today ? 'Choose a future date' : undefined) },
              { name: 'reservePrice', label: 'Reserve price', type: 'number', required: true, min: 1, prefix: '৳' },
              { name: 'venue', label: 'Venue', type: 'text', required: true, span: 2 },
              { name: 'remarks', label: 'Remarks', type: 'textarea' },
            ]}
            defaultValues={{ auctionDate: dialog.a.auctionDate >= today ? dialog.a.auctionDate : addDays(today, 30), reservePrice: dialog.a.reservePrice, venue: dialog.a.venue }}
            submitLabel="Reschedule"
            onClose={close}
            onSubmit={(v) => { if (act(() => updateAuction(dialog.a.id, { auctionDate: String(v.auctionDate), reservePrice: Number(v.reservePrice), venue: String(v.venue), remarks: v.remarks ? String(v.remarks) : undefined }), 'Auction rescheduled')) close(); }}
          />
          <FormModal
            open={dialog.kind === 'postpone' || dialog.kind === 'cancel'}
            title={dialog.kind === 'postpone' ? 'Postpone auction' : 'Cancel auction'}
            subtitle={dialog.a.auctionNo}
            fields={[{ name: 'remarks', label: dialog.kind === 'postpone' ? 'Reason for postponing' : 'Reason for cancelling', type: 'textarea', required: true }]}
            defaultValues={{}}
            submitLabel={dialog.kind === 'postpone' ? 'Postpone' : 'Cancel auction'}
            onClose={close}
            onSubmit={(v) => { if (act(() => updateAuction(dialog.a.id, { status: dialog.kind === 'postpone' ? 'Postponed' : 'Cancelled', remarks: String(v.remarks) }), dialog.kind === 'postpone' ? 'Auction postponed' : 'Auction cancelled')) close(); }}
          />
        </>
      )}

      <DetailDrawer open={!!viewed} title={viewed?.auctionNo ?? ''} subtitle={viewed ? `${caseOf(viewed.caseId)?.caseNo} · ${borrower(viewed.loanId)}` : undefined} onClose={() => setViewing(null)} width="lg" headerExtra={viewed && <StatusBadge status={viewed.status} />}>
        {viewed && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Auction type', value: viewed.auctionType },
                { label: 'Attempt', value: viewed.attempt },
                { label: 'Auction date', value: formatDate(viewed.auctionDate) },
                { label: 'Venue', value: viewed.venue },
                { label: 'Reserve price', value: formatBDT(viewed.reservePrice) },
                { label: 'Property', value: colOf(viewed.collateralId) ? `${colOf(viewed.collateralId)!.type} – ${colOf(viewed.collateralId)!.location}` : undefined },
                { label: 'Highest bidder', value: viewed.bidder },
                { label: 'Sale amount', value: viewed.soldAmount ? formatBDT(viewed.soldAmount) : undefined },
                { label: 'Proceeds posted to loan', value: viewed.status === 'Sold' ? formatBDT(viewed.proceedsPosted ?? 0) : undefined },
                { label: 'Remarks', value: viewed.remarks, wide: true },
              ]}
            />
            {isOpenAuction(viewed) && viewed.status !== 'Held' && (() => {
              const r = auctionReadiness(viewed, today);
              return r.ok ? <Banner tone="success">Publication requirements are met. {r.daysToAuction >= 0 ? `${r.daysToAuction} day(s) to the auction.` : 'The auction date has passed – record the result.'}</Banner> : <Banner tone="warning" title="Publication requirements not met">{r.issues.join(' · ')}</Banner>;
            })()}
            <div>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Newspaper publications</h4>
              <MiniTable rows={viewed.publications} empty="No notice published yet." cols={[{ header: 'Newspaper', cell: (p) => p.newspaper }, { header: 'Language', cell: (p) => p.language }, { header: 'Published', cell: (p) => formatDate(p.publishedOn) }, { header: 'Ad ref.', cell: (p) => p.adRef }, { header: 'Cost', cell: (p) => formatBDT(p.cost), right: true }]} />
            </div>
            <div>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Related legal costs</h4>
              <MiniTable rows={d.costs.filter((c) => c.auctionId === viewed.id)} empty="No auction-related cost recorded." cols={[{ header: 'Date', cell: (c) => formatDate(c.date) }, { header: 'Description', cell: (c) => c.description }, { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> }, { header: 'Amount', cell: (c) => formatBDT(c.amount), right: true }]} />
            </div>
            <div>
              <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">History</h4>
              <AuditHistoryTimeline collection="auctions" recordId={viewed.id} />
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}

/* ------------------------------ modals ------------------------------ */
function NewAuctionModal({ caseId, onClose }: { caseId?: string; onClose: () => void }) {
  const d = useLegalData();
  const act = useAct();
  const today = todayISO();
  const caseOptions = d.cases.filter(isOpenCase).map((c) => ({ value: c.id, label: `${c.caseNo} – ${d.customers.find((x) => x.id === d.loans.find((l) => l.id === c.loanId)?.customerId)?.name ?? ''}` }));
  const fields: FieldDef[] = [
    { name: 'caseId', label: 'Case', type: 'select', required: true, options: caseOptions, span: 2, disabled: !!caseId },
    { name: 'collateralId', label: 'Property to be auctioned', type: 'select', required: true, span: 2, options: (v) => { const c = d.cases.find((x) => x.id === (caseId ?? v.caseId)); return d.collaterals.filter((col) => col.loanId === c?.loanId && col.status !== 'Sold' && col.status !== 'Released').map((col) => ({ value: col.id, label: `${col.type} – ${col.location} (forced-sale ${formatBDTCompact(col.forcedSaleValue)})` })); }, hint: 'Properties already under an open auction cannot be selected again.' },
    { name: 'auctionType', label: 'Auction type', type: 'select', required: true, options: toOptions(AUCTION_TYPES) },
    { name: 'attempt', label: 'Attempt number', type: 'number', required: true, min: 1, step: 1 },
    { name: 'reservePrice', label: 'Reserve price', type: 'number', required: true, min: 1, prefix: '৳' },
    { name: 'auctionDate', label: 'Auction date', type: 'date', required: true, validate: (v) => (v < today ? 'Choose a future date' : undefined) },
    { name: 'venue', label: 'Venue', type: 'text', required: true, span: 2 },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];
  return (
    <FormModal
      open
      title="Schedule auction"
      subtitle="Marks the property as 'Under Auction'. Add newspaper notices afterwards."
      size="lg"
      fields={fields}
      defaultValues={{ caseId: caseId ?? '', auctionType: AUCTION_TYPES[0], attempt: 1, auctionDate: addDays(today, 30), venue: 'Artha Rin Adalat premises' }}
      submitLabel="Schedule auction"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => createAuction({ caseId: String(caseId ?? v.caseId), collateralId: String(v.collateralId), auctionType: String(v.auctionType), reservePrice: Number(v.reservePrice), auctionDate: String(v.auctionDate), venue: String(v.venue), attempt: Number(v.attempt), remarks: v.remarks ? String(v.remarks) : undefined }), 'Auction scheduled', (a) => `${a.auctionNo} on ${formatDate(a.auctionDate)}`);
        if (r) onClose();
      }}
    />
  );
}

function PublicationModal({ a, onClose }: { a: Auction; onClose: () => void }) {
  const act = useAct();
  const regNewspapers = useCollection('newspapers').filter((n) => n.status === 'Active');
  const pool = regNewspapers.length
    ? regNewspapers.map((n) => ({ name: n.name, language: n.language, standardAdCost: n.standardAdCost }))
    : NEWSPAPERS.map((n) => ({ ...n, standardAdCost: 18000 }));
  const fields: FieldDef[] = [
    { name: 'newspaper', label: 'Newspaper', type: 'select', required: true, options: pool.map((n) => ({ value: n.name, label: `${n.name} – ${n.language}` })), span: 2, hint: 'Populated from Module 12 → Newspaper Registry' },
    { name: 'publishedOn', label: 'Published on', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Cannot be in the future' : v > a.auctionDate ? 'Cannot be after the auction date' : undefined) },
    { name: 'adRef', label: 'Advertisement reference', type: 'text', required: true },
    { name: 'cost', label: 'Advertisement cost', type: 'number', required: true, min: 0, prefix: '৳' },
    { name: 'recordCost', label: 'Also record as an auction-related legal cost', type: 'checkbox' },
  ];
  return (
    <FormModal
      open
      title="Add newspaper publication"
      subtitle={`${a.auctionNo} · auction on ${formatDate(a.auctionDate)}`}
      fields={fields}
      defaultValues={{ publishedOn: todayISO() > a.auctionDate ? a.auctionDate : todayISO(), cost: pool[0]?.standardAdCost ?? 18000, recordCost: true }}
      submitLabel="Add publication"
      onClose={onClose}
      onSubmit={(v) => {
        const np = pool.find((n) => n.name === v.newspaper);
        const r = act(() => addPublication(a.id, { newspaper: String(v.newspaper), language: np?.language ?? 'Bangla', publishedOn: String(v.publishedOn), adRef: String(v.adRef), cost: Number(v.cost), recordCost: Boolean(v.recordCost) }), 'Publication recorded');
        if (r) onClose();
      }}
    />
  );
}

function ResultModal({ a, onClose }: { a: Auction; onClose: () => void }) {
  const act = useAct();
  const fields: FieldDef[] = [
    { name: 'result', label: 'Result', type: 'select', required: true, options: toOptions(['Sold', 'Unsold']) },
    { name: 'saleDate', label: 'Auction held on', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Cannot be in the future' : undefined) },
    { name: 'bidder', label: 'Successful bidder', type: 'text', hidden: (v) => v.result !== 'Sold', validate: (v, all) => (all.result === 'Sold' && !v ? 'Enter the successful bidder' : undefined) },
    { name: 'soldAmount', label: 'Sale amount', type: 'number', min: 1, prefix: '৳', hidden: (v) => v.result !== 'Sold', hint: `Reserve price ${formatBDT(a.reservePrice)} – bids below 50% are refused.`, validate: (v, all) => (all.result === 'Sold' && !v ? 'Enter the sale amount' : undefined) },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];
  return (
    <FormModal
      open
      title="Record auction result"
      subtitle={`${a.auctionNo} · the loan is not changed – post proceeds separately`}
      fields={fields}
      defaultValues={{ result: 'Sold', saleDate: todayISO() > a.auctionDate ? a.auctionDate : todayISO(), soldAmount: a.reservePrice }}
      submitLabel="Record result"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => recordAuctionResult(a.id, { result: v.result as 'Sold' | 'Unsold', bidder: v.bidder ? String(v.bidder) : undefined, soldAmount: v.soldAmount ? Number(v.soldAmount) : undefined, saleDate: String(v.saleDate), remarks: v.remarks ? String(v.remarks) : undefined }), 'Result recorded', (x) => (x.status === 'Sold' ? 'Sold – remember to post the proceeds to the loan' : 'Closed as unsold'));
        if (r) onClose();
      }}
    />
  );
}

function ProceedsModal({ a, onClose }: { a: Auction; onClose: () => void }) {
  const act = useAct();
  const remaining = (a.soldAmount ?? 0) - (a.proceedsPosted ?? 0);
  const fields: FieldDef[] = [
    { name: 'amount', label: 'Amount to post', type: 'number', required: true, min: 1, max: remaining, prefix: '৳', hint: `Sale ${formatBDT(a.soldAmount)} · not yet posted ${formatBDT(remaining)}` },
    { name: 'date', label: 'Posting date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Cannot be in the future' : a.saleDate && v < a.saleDate ? 'Cannot be before the sale date' : undefined) },
    { name: 'mode', label: 'Mode', type: 'select', required: true, options: toOptions(PAYMENT_MODES) },
    { name: 'reference', label: 'Reference', type: 'text', hint: 'Auto-generated if blank' },
  ];
  return (
    <FormModal
      open
      title="Post auction proceeds to the loan"
      subtitle={`${a.auctionNo} · simulated posting – creates a recovery and reduces the loan outstanding`}
      fields={fields}
      defaultValues={{ amount: remaining, date: todayISO(), mode: PAYMENT_MODES.includes('Bank Transfer') ? 'Bank Transfer' : PAYMENT_MODES[0] }}
      submitLabel="Post proceeds"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => postAuctionProceeds(a.id, { amount: Number(v.amount), date: String(v.date), mode: String(v.mode), reference: v.reference ? String(v.reference) : undefined }), 'Proceeds posted', (x) => `${formatBDT(x.recovery.amount)} credited to the loan`);
        if (r) onClose();
      }}
    />
  );
}

export function AuctionsTab() {
  return <AuctionManager />;
}
