import { useMemo, useState } from 'react';
import { CheckCircle2, FastForward, MessageSquare, PhoneCall, Play, Plus, Radio, Search, Square, Undo2 } from 'lucide-react';
import type { BotCampaign } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { Banner, KV, MiniTable, useAct, useConfirm } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import {
  defaultSmsScripts,
  defaultVoiceScripts,
  resolveCampaignTargets,
} from '../../services/botEngine';
import {
  createSimulatedCampaign,
  simulateCampaignWave,
  startSimulatedCampaign,
  stopSimulatedCampaign,
} from '../../services/botOps';
import { isLiveLoan } from '../../services/derived';
import { renderTemplate } from '../../utils/template';
import { addDays, formatBDT, formatDateTime, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';

const STATUSES: BotCampaign['status'][] = ['Draft', 'Scheduled', 'Running', 'Paused', 'Stopped', 'Completed'];
const SEGMENTS = ['Corporate', 'SME', 'Retail', 'Cards'];
const CLASSIFICATIONS = ['SMA', 'Sub-Standard', 'Doubtful', 'Bad/Loss'];

export function BotCampaignsManager({ channel }: { channel: 'BOT Call' | 'SMS' }) {
  const campaigns = useCollection('bot_campaigns');
  const templates = useCollection('templates');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const botCallLogs = useCollection('bot_call_logs');
  const refs = useRefs();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();

  const [createOpen, setCreateOpen] = useState(false);
  const [inspect, setInspect] = useState<BotCampaign | null>(null);

  // Create form state
  const [name, setName] = useState('');
  const [language, setLanguage] = useState<'Bangla' | 'English'>('Bangla');
  const [templateId, setTemplateId] = useState('');
  const [scriptText, setScriptText] = useState('');
  const [targetMode, setTargetMode] = useState<'Segment' | 'Selected Borrowers'>('Segment');
  const [minDpd, setMinDpd] = useState(30);
  const [maxDpd, setMaxDpd] = useState(179);
  const [borrowerSegment, setBorrowerSegment] = useState('');
  const [classification, setClassification] = useState('');
  const [branchId, setBranchId] = useState('');
  const [selectedLoanIds, setSelectedLoanIds] = useState<string[]>([]);
  const [loanSearch, setLoanSearch] = useState('');
  const [startImmediately, setStartImmediately] = useState(false);

  const channelCampaigns = useMemo(
    () => campaigns.filter((c) => c.channel === channel),
    [campaigns, channel],
  );

  const channelTemplates = useMemo(
    () => templates.filter((t) => t.channel === channel && t.status === 'Active'),
    [templates, channel],
  );

  const liveOverdueLoans = useMemo(
    () => loans.filter((l) => isLiveLoan(l) && l.overdue > 0).sort((a, b) => b.dpd - a.dpd),
    [loans],
  );

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const openCreator = () => {
    const defaultLang: 'Bangla' | 'English' = 'Bangla';
    const matchingTpl = channelTemplates.find((t) => t.language === defaultLang) ?? channelTemplates[0];
    setName(
      channel === 'BOT Call'
        ? `Voice BOT Wave (${defaultLang})`
        : `SMS Reminder Wave (${defaultLang})`,
    );
    setLanguage(defaultLang);
    setTemplateId(matchingTpl?.id ?? '');
    setScriptText(
      matchingTpl?.body ??
        (channel === 'BOT Call' ? defaultVoiceScripts()[defaultLang] : defaultSmsScripts()[defaultLang]),
    );
    setTargetMode('Segment');
    setMinDpd(30);
    setMaxDpd(179);
    setBorrowerSegment('');
    setClassification('');
    setBranchId('');
    setSelectedLoanIds([]);
    setLoanSearch('');
    setStartImmediately(false);
    setCreateOpen(true);
  };

  const switchLanguage = (lang: 'Bangla' | 'English') => {
    setLanguage(lang);
    const tpl = channelTemplates.find((t) => t.language === lang) ?? channelTemplates[0];
    setTemplateId(tpl?.id ?? '');
    setScriptText(
      tpl?.language === lang
        ? tpl.body
        : channel === 'BOT Call'
          ? defaultVoiceScripts()[lang]
          : defaultSmsScripts()[lang],
    );
  };

  const selectTemplate = (id: string) => {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) {
      setLanguage(tpl.language);
      setScriptText(tpl.body);
    }
  };

  const previewTargets = useMemo(
    () =>
      resolveCampaignTargets(
        {
          targetMode,
          minDpd,
          maxDpd,
          borrowerSegment,
          classification,
          branchId,
          loanIds: selectedLoanIds,
        },
        loans,
        customers,
      ),
    [targetMode, minDpd, maxDpd, borrowerSegment, classification, branchId, selectedLoanIds, loans, customers],
  );

  const renderedPreview = useMemo(() => {
    const sample = previewTargets[0] ?? liveOverdueLoans[0];
    if (!sample) return scriptText;
    const cust = custMap.get(sample.customerId);
    return renderTemplate(scriptText, {
      customerName: cust?.name ?? 'Borrower',
      accountNo: sample.accountNo,
      overdueAmount: formatBDT(sample.overdue),
      outstanding: formatBDT(sample.outstanding),
      dpd: sample.dpd,
      branchName: refs.branchName(sample.branchId),
      rmName: refs.rmName(sample.rmId),
      rmPhone: '01700-000000',
      dueDate: addDays(todayISO(), 5),
    });
  }, [scriptText, previewTargets, liveOverdueLoans, custMap, refs]);

  const searchableLoans = useMemo(() => {
    const q = loanSearch.trim().toLowerCase();
    return liveOverdueLoans.filter((l) => {
      if (!q) return true;
      const c = custMap.get(l.customerId);
      return (
        l.accountNo.toLowerCase().includes(q) ||
        (c?.name ?? '').toLowerCase().includes(q) ||
        (c?.cif ?? '').toLowerCase().includes(q)
      );
    });
  }, [liveOverdueLoans, loanSearch, custMap]);

  const toggleLoan = (id: string) => {
    setSelectedLoanIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreate = () => {
    const created = act(
      () =>
        createSimulatedCampaign({
          name,
          channel,
          language,
          templateId,
          scriptText,
          targetMode,
          minDpd,
          maxDpd,
          borrowerSegment,
          classification,
          branchId,
          loanIds: selectedLoanIds,
          scheduledAt: new Date().toISOString(),
          startImmediately,
        }),
      startImmediately
        ? `Simulated ${channel} campaign created & started (no real call/SMS sent)`
        : `Simulated ${channel} campaign saved`,
    );
    if (created) setCreateOpen(false);
  };

  const handleStop = async (c: BotCampaign) => {
    const r = await confirm({
      title: 'Stop simulated campaign?',
      message: `Stop "${c.name}"? Remaining targets will not be processed. Remember: all campaign actions are simulated and no real ${channel} has been sent.`,
      confirmLabel: 'Stop campaign',
      danger: true,
      remarks: { label: 'Stop reason (optional)' },
    });
    if (r === null) return;
    act(() => stopSimulatedCampaign(c.id, r), 'Simulated campaign stopped');
  };

  const handleStart = async (c: BotCampaign) => {
    const ok = await confirm({
      title: `Start simulated ${channel} campaign?`,
      message: `This will simulate an initial wave for "${c.name}" (${c.language ?? 'Bangla'} script). All statuses and outcomes are simulated locally — NO real phone call or SMS will be sent.`,
      confirmLabel: 'Start simulation',
    });
    if (ok === null) return;
    act(() => startSimulatedCampaign(c.id, false), `Simulated ${channel} campaign started`);
  };

  const columns: Column<BotCampaign>[] = [
    {
      key: 'name',
      header: 'Campaign',
      accessor: (c) => `${c.name} ${c.language ?? ''} ${c.borrowerSegment ?? ''}`,
      render: (c) => (
        <div>
          <div className="font-medium text-slate-800">{c.name}</div>
          <div className="text-[11px] text-slate-500">
            {c.targetMode === 'Selected Borrowers'
              ? `${c.loanIds?.length ?? c.totalTargets} selected borrowers`
              : `Segment: DPD ${c.minDpd}–${c.maxDpd >= 9999 ? '∞' : c.maxDpd}${c.borrowerSegment ? ` · ${c.borrowerSegment}` : ''}${c.classification ? ` · ${c.classification}` : ''}`}
          </div>
        </div>
      ),
    },
    {
      key: 'language',
      header: 'Script',
      accessor: (c) => c.language ?? 'English',
      render: (c) => <StatusBadge status={c.language ?? 'English'} />,
    },
    {
      key: 'progress',
      header: 'Progress (Sim.)',
      align: 'right',
      accessor: (c) => c.sent,
      render: (c) => (
        <span className="tabular-nums text-xs">
          <b>{c.sent}</b> / {c.totalTargets}
        </span>
      ),
    },
    {
      key: 'delivered',
      header: channel === 'BOT Call' ? 'Answered' : 'Delivered',
      align: 'right',
      accessor: (c) => c.delivered,
      render: (c) => {
        const rate = c.sent > 0 ? Math.round((c.delivered / c.sent) * 100) : 0;
        return (
          <span className="tabular-nums text-xs">
            {c.delivered} <span className="text-slate-400">({rate}%)</span>
          </span>
        );
      },
    },
    ...(channel === 'BOT Call'
      ? [
          {
            key: 'promisedCount',
            header: 'Promises',
            align: 'right' as const,
            accessor: (c: BotCampaign) => c.promisedCount ?? 0,
            render: (c: BotCampaign) => <span className="font-medium text-emerald-700">{c.promisedCount ?? 0}</span>,
          },
        ]
      : []),
    { key: 'failed', header: 'Failed', align: 'right', accessor: (c) => c.failed },
    { key: 'scheduledAt', header: 'Scheduled / Last Run', accessor: (c) => c.startedAt ?? c.scheduledAt, render: (c) => formatDateTime(c.startedAt ?? c.scheduledAt) },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
  ];

  const filters: FilterDef<BotCampaign>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (c) => c.status },
    { key: 'language', label: 'Language', options: toOptions(['Bangla', 'English']), accessor: (c) => c.language ?? 'English' },
  ];

  const inspectLogs = useMemo(
    () => (inspect ? botCallLogs.filter((b) => b.campaignId === inspect.id) : []),
    [inspect, botCallLogs],
  );

  return (
    <div className="space-y-4">
      <Banner
        tone="warning"
        title={channel === 'BOT Call' ? 'Simulated Voice BOT Campaigns — No Real Calls Placed' : 'Simulated SMS Campaigns — No Real SMS Sent'}
        action={
          <button className="btn btn-primary btn-sm" onClick={openCreator}>
            <Plus size={14} /> Create {channel === 'BOT Call' ? 'voice campaign' : 'SMS campaign'}
          </button>
        }
      >
        Select Bangla or English scripts, target by loan segment or individual borrowers, start or stop simulated runs, and inspect simulated delivery/call outcomes. No real external telecom or SMS dispatch happens.
      </Banner>

      <DataTable<BotCampaign>
        data={channelCampaigns}
        columns={columns}
        filters={filters}
        exportName={channel === 'BOT Call' ? 'voice_bot_campaigns_simulated' : 'sms_campaigns_simulated'}
        exportModule="AI BOT & Notifications"
        defaultSort={{ key: 'scheduledAt', dir: 'desc' }}
        onRowClick={(c) => setInspect(c)}
        toolbar={
          <button className="btn btn-primary btn-sm" onClick={openCreator}>
            <Plus size={14} /> New {channel === 'BOT Call' ? 'Voice BOT' : 'SMS'} campaign
          </button>
        }
        actions={(c) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            {describeStepBack('campaign', c.id) && (
              <button className="btn btn-secondary btn-sm" title="Step back one stage" onClick={() => void stepBack('campaign', c.id, c.name)}>
                <Undo2 size={13} /> Step back
              </button>
            )}
            {c.status === 'Running' ? (
              <>
                <button
                  className="btn btn-secondary btn-sm"
                  title="Simulate next batch"
                  onClick={() => act(() => simulateCampaignWave(c.id, false), 'Simulated next wave')}
                >
                  <FastForward size={13} /> Wave
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  title="Complete simulation"
                  onClick={() => act(() => simulateCampaignWave(c.id, true), 'Simulation completed (no real call/SMS sent)')}
                >
                  <CheckCircle2 size={13} /> Complete
                </button>
                <button
                  className="btn btn-secondary btn-sm text-red-600"
                  title="Stop simulated campaign"
                  onClick={() => handleStop(c)}
                >
                  <Square size={13} /> Stop
                </button>
              </>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => handleStart(c)}>
                <Play size={13} /> {c.status === 'Completed' ? 'Re-simulate' : 'Start'}
              </button>
            )}
          </div>
        )}
      />

      {/* Create Campaign Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={`Create ${channel === 'BOT Call' ? 'Voice BOT' : 'SMS'} campaign (Simulated)`}
        subtitle="Configure Bangla or English script and select target borrowers or loan segment."
        size="xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span className="text-[11px] text-amber-700">
              Simulation only: {previewTargets.length} live overdue loan(s) matched. No real {channel} will be sent.
            </span>
            <div className="flex gap-2">
              <button className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={previewTargets.length === 0 || !name.trim()}
                onClick={handleCreate}
              >
                {startImmediately ? <Radio size={14} /> : channel === 'BOT Call' ? <PhoneCall size={14} /> : <MessageSquare size={14} />}
                {startImmediately ? 'Create & Start Simulation' : 'Create Campaign'}
              </button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Left: Script & Language */}
          <div className="space-y-3">
            <div>
              <label className="label">Campaign name *</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bangla Voice Reminder – Sub-Standard" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Script language *</label>
                <div className="flex rounded-lg border border-slate-200 p-0.5">
                  {(['Bangla', 'English'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => switchLanguage(lang)}
                      className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                        language === lang ? 'bg-navy-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {lang === 'Bangla' ? 'বাংলা (Bangla)' : 'English'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label">Template preset</label>
                <select className="input" value={templateId} onChange={(e) => selectTemplate(e.target.value)}>
                  <option value="">Custom {language} script</option>
                  {channelTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.language})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="label">Script / message text ({language})</label>
              <textarea
                rows={4}
                className="input text-xs leading-relaxed"
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
              />
              <div className="mt-1 text-[11px] text-slate-400">
                Tokens: {'{{customerName}}'}, {'{{accountNo}}'}, {'{{overdueAmount}}'}, {'{{dpd}}'}, {'{{rmName}}'}, {'{{rmPhone}}'}
              </div>
            </div>

            <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
                Sample rendered {channel === 'BOT Call' ? 'voice script' : 'SMS'} preview (Simulated)
              </div>
              <p className="mt-1 text-xs text-slate-700">{renderedPreview}</p>
            </div>

            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={startImmediately}
                onChange={(e) => setStartImmediately(e.target.checked)}
              />
              Start simulated campaign immediately after creation
            </label>
          </div>

          {/* Right: Target Audience */}
          <div className="space-y-3">
            <div>
              <label className="label">Audience selection mode *</label>
              <div className="flex rounded-lg border border-slate-200 p-0.5">
                {(['Segment', 'Selected Borrowers'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTargetMode(m)}
                    className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                      targetMode === m ? 'bg-navy-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {m === 'Segment' ? 'By Loan Segment & DPD' : `Select Borrowers (${selectedLoanIds.length})`}
                  </button>
                ))}
              </div>
            </div>

            {targetMode === 'Segment' ? (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Min DPD</label>
                    <input type="number" className="input" min={0} value={minDpd} onChange={(e) => setMinDpd(Number(e.target.value))} />
                  </div>
                  <div>
                    <label className="label">Max DPD</label>
                    <input type="number" className="input" min={0} value={maxDpd} onChange={(e) => setMaxDpd(Number(e.target.value))} />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="label">Borrower segment</label>
                    <select className="input" value={borrowerSegment} onChange={(e) => setBorrowerSegment(e.target.value)}>
                      <option value="">All segments</option>
                      {SEGMENTS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Classification</label>
                    <select className="input" value={classification} onChange={(e) => setClassification(e.target.value)}>
                      <option value="">All</option>
                      {CLASSIFICATIONS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Branch</label>
                    <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                      <option value="">All branches</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-2.5 text-xs text-slate-600">
                  <strong>{previewTargets.length}</strong> live overdue account(s) match this segment filter.
                </div>
                <div className="max-h-44 overflow-y-auto rounded border border-slate-100 divide-y divide-slate-100">
                  {previewTargets.slice(0, 12).map((l) => (
                    <div key={l.id} className="flex items-center justify-between px-2.5 py-1.5 text-xs">
                      <span>
                        <strong className="text-navy-800">{l.accountNo}</strong> · {custMap.get(l.customerId)?.name}
                      </span>
                      <span className="text-slate-500">
                        {l.dpd} DPD · {formatBDT(l.overdue)}
                      </span>
                    </div>
                  ))}
                  {previewTargets.length === 0 && (
                    <div className="p-3 text-center text-xs text-slate-400">No matching borrowers. Adjust DPD or segment filters.</div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    className="input pl-8 text-xs"
                    value={loanSearch}
                    onChange={(e) => setLoanSearch(e.target.value)}
                    placeholder="Filter by borrower name, CIF or loan account…"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{selectedLoanIds.length} selected</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="text-navy-600 hover:underline"
                      onClick={() => setSelectedLoanIds(searchableLoans.slice(0, 10).map((l) => l.id))}
                    >
                      Select top 10
                    </button>
                    <button type="button" className="text-slate-500 hover:underline" onClick={() => setSelectedLoanIds([])}>
                      Clear
                    </button>
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto rounded border border-slate-100 divide-y divide-slate-100">
                  {searchableLoans.slice(0, 40).map((l) => {
                    const cust = custMap.get(l.customerId);
                    const checked = selectedLoanIds.includes(l.id);
                    return (
                      <label
                        key={l.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-xs hover:bg-slate-50 ${
                          checked ? 'bg-navy-50/60' : ''
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input type="checkbox" checked={checked} onChange={() => toggleLoan(l.id)} />
                          <span className="truncate">
                            <strong className="text-navy-800">{cust?.name}</strong> ({cust?.cif}) · {l.accountNo}
                          </span>
                        </span>
                        <span className="shrink-0 text-slate-500">
                          {l.dpd} DPD · {formatBDT(l.overdue)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* Campaign Detail Modal */}
      <Modal
        open={!!inspect}
        onClose={() => setInspect(null)}
        title={inspect ? `${inspect.name} (Simulated)` : ''}
        subtitle={inspect ? `${inspect.channel} · ${inspect.language ?? 'English'} · Status: ${inspect.status}` : ''}
        size="lg"
        footer={
          inspect && (
            <div className="flex gap-2">
              {inspect.status === 'Running' ? (
                <>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      act(() => simulateCampaignWave(inspect.id, true), 'Simulation completed');
                      setInspect(null);
                    }}
                  >
                    <CheckCircle2 size={14} /> Complete simulation
                  </button>
                  <button
                    className="btn btn-secondary btn-sm text-red-600"
                    onClick={() => {
                      void handleStop(inspect);
                      setInspect(null);
                    }}
                  >
                    <Square size={14} /> Stop
                  </button>
                </>
              ) : (
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    act(() => startSimulatedCampaign(inspect.id, false), 'Simulated campaign started');
                    setInspect(null);
                  }}
                >
                  <Play size={14} /> Start simulation
                </button>
              )}
            </div>
          )
        }
      >
        {inspect && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-2.5 text-xs"><div className="text-slate-500">Targets</div><div className="text-base font-semibold">{inspect.totalTargets}</div></div>
              <div className="rounded-lg bg-slate-50 p-2.5 text-xs"><div className="text-slate-500">Processed (Sim.)</div><div className="text-base font-semibold">{inspect.sent}</div></div>
              <div className="rounded-lg bg-emerald-50 p-2.5 text-xs"><div className="text-emerald-700">{channel === 'BOT Call' ? 'Answered' : 'Delivered'}</div><div className="text-base font-semibold text-emerald-800">{inspect.delivered}</div></div>
              <div className="rounded-lg bg-red-50 p-2.5 text-xs"><div className="text-red-700">Failed</div><div className="text-base font-semibold text-red-800">{inspect.failed}</div></div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="section-title mb-1">Configured {inspect.language ?? 'English'} script</div>
              <p className="text-xs text-slate-700">{inspect.scriptText || templates.find((t) => t.id === inspect.templateId)?.body || '—'}</p>
            </div>
            <div>
              <KV label="Target criteria" value={inspect.targetMode === 'Selected Borrowers' ? `${inspect.loanIds?.length ?? inspect.totalTargets} specific borrowers` : `DPD ${inspect.minDpd}–${inspect.maxDpd >= 9999 ? '∞' : inspect.maxDpd}`} />
              <KV label="Started at" value={formatDateTime(inspect.startedAt)} />
              <KV label="Stopped / Completed at" value={formatDateTime(inspect.stoppedAt)} />
            </div>
            {channel === 'BOT Call' && (
              <div>
                <h4 className="section-title mb-2">Simulated Call Outcomes ({inspectLogs.length})</h4>
                <MiniTable
                  rows={inspectLogs.slice(0, 10)}
                  empty="No simulated call attempts recorded yet. Click Start to simulate calls."
                  cols={[
                    { header: 'Borrower / Loan', cell: (b) => `${refs.customerName(b.customerId)} · ${refs.loanAccount(b.loanId)}` },
                    { header: 'Call Status', cell: (b) => <StatusBadge status={b.callStatus} /> },
                    { header: 'Outcome', cell: (b) => <StatusBadge status={b.outcome} /> },
                    { header: 'Duration', right: true, cell: (b) => `${b.durationSec}s` },
                  ]}
                />
              </div>
            )}
            <div className="text-[11px] text-slate-500">
              Reminder: All metrics shown above are locally simulated. No real {channel} was dispatched.
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
