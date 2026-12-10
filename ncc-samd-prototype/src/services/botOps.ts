/**
 * Module 8 — AI BOT & Notifications operations (VALIDATED + AUDITED).
 *
 * Every call, SMS, repayment probability calculation, and AI SMS suggestion is
 * strictly SIMULATED in LocalStorage and audited. No real call or SMS is ever sent.
 */
import type {
  BotCallLog,
  BotCallOutcome,
  BotCallStatus,
  BotCampaign,
  BorrowerSentiment,
  Loan,
  MessageTemplate,
  RepaymentScore,
} from '../types';
import { addDays, formatBDT, todayISO } from '../utils/format';
import { renderTemplate } from '../utils/template';
import {
  computeRepaymentAssessment,
  defaultSmsScripts,
  defaultVoiceScripts,
  resolveCampaignTargets,
} from './botEngine';
import { createAuditLog, createRecord, pushNotification, removeRecord, updateRecord } from './repository';
import { appendMany, getAll, getItem } from './storage';
import { getActor } from './session';
import { generateId } from '../utils/id';

export interface CreateCampaignInput {
  name: string;
  channel: 'BOT Call' | 'SMS' | 'Email';
  language: 'Bangla' | 'English';
  templateId: string;
  scriptText?: string;
  targetMode: 'Segment' | 'Selected Borrowers';
  minDpd: number;
  maxDpd: number;
  borrowerSegment?: string;
  classification?: string;
  branchId?: string;
  loanIds?: string[];
  scheduledAt: string;
  startImmediately?: boolean;
}

function renderScriptForLoan(scriptText: string, loan: Loan): string {
  const cust = getItem('customers', loan.customerId);
  const branch = getItem('branches', loan.branchId);
  const rm = getItem('rms', loan.rmId);
  return renderTemplate(scriptText, {
    customerName: cust?.name ?? 'Borrower',
    accountNo: loan.accountNo,
    overdueAmount: formatBDT(loan.overdue),
    outstanding: formatBDT(loan.outstanding),
    dpd: loan.dpd,
    branchName: branch?.name ?? '',
    rmName: rm?.name ?? '',
    rmPhone: rm?.phone ?? '',
    dueDate: addDays(todayISO(), 5),
  });
}

function defaultScriptFor(channel: BotCampaign['channel'], language: 'Bangla' | 'English', tpl?: MessageTemplate): string {
  if (tpl?.body) return tpl.body;
  return channel === 'BOT Call' ? defaultVoiceScripts()[language] : defaultSmsScripts()[language];
}

export function createSimulatedCampaign(input: CreateCampaignInput): BotCampaign {
  const name = input.name.trim();
  if (!name) throw new Error('Campaign name is required.');
  if (input.targetMode === 'Segment' && input.maxDpd < input.minDpd) {
    throw new Error('Maximum DPD must be greater than or equal to minimum DPD.');
  }
  const tpl = getItem('templates', input.templateId);
  const targets = resolveCampaignTargets(input, getAll('loans'), getAll('customers'));
  if (targets.length === 0) {
    throw new Error('No live overdue loans match the selected borrowers / segment criteria.');
  }
  const scriptText = (input.scriptText ?? '').trim() || defaultScriptFor(input.channel, input.language, tpl);
  const campaign = createRecord(
    'bot_campaigns',
    {
      name,
      channel: input.channel,
      language: input.language,
      templateId: input.templateId || getAll('templates').find((t) => t.channel === input.channel)?.id || 'TPL-00001',
      scriptText,
      targetMode: input.targetMode,
      minDpd: input.minDpd,
      maxDpd: input.maxDpd,
      borrowerSegment: input.borrowerSegment || '',
      classification: input.classification || '',
      branchId: input.branchId || '',
      loanIds: input.targetMode === 'Selected Borrowers' ? targets.map((l) => l.id) : undefined,
      scheduledAt: input.scheduledAt || new Date().toISOString(),
      status: 'Draft',
      totalTargets: targets.length,
      sent: 0,
      delivered: 0,
      failed: 0,
      answered: 0,
      promisedCount: 0,
    },
    {
      action: 'CREATE_SIM_CAMPAIGN',
      description: `Created simulated ${input.channel} (${input.language}) campaign "${name}" targeting ${targets.length} loan(s). No real call/SMS sent.`,
    },
  );
  if (input.startImmediately) {
    return startSimulatedCampaign(campaign.id);
  }
  return campaign;
}

function deterministicPick(seed: number): { status: BotCallStatus; outcome: BotCallOutcome; dtmf: string; durationSec: number; sentiment: BorrowerSentiment; ptpFrac: number } {
  const m = Math.abs(seed) % 20;
  if (m < 5) return { status: 'Answered', outcome: 'Commitment (PTP)', dtmf: '1 – Confirmed PTP', durationSec: 48 + (m * 13), sentiment: 'Cooperative', ptpFrac: 0.3 };
  if (m < 8) return { status: 'Answered', outcome: 'Partial Payment Promised', dtmf: '1 – Confirmed PTP', durationSec: 55 + (m * 9), sentiment: 'Cooperative', ptpFrac: 0.15 };
  if (m < 11) return { status: 'Answered', outcome: 'Callback Requested', dtmf: '2 – Requested RM Callback', durationSec: 36 + (m * 7), sentiment: 'Neutral', ptpFrac: 0 };
  if (m < 13) return { status: 'Answered', outcome: 'Refused / Dispute', dtmf: '9 – Disputed Amount', durationSec: 62 + (m * 5), sentiment: 'Evasive', ptpFrac: 0 };
  if (m < 16) return { status: 'No Answer', outcome: 'No Answer', dtmf: 'None', durationSec: 0, sentiment: 'Neutral', ptpFrac: 0 };
  if (m < 18) return { status: 'Busy', outcome: 'Busy', dtmf: 'None', durationSec: 0, sentiment: 'Neutral', ptpFrac: 0 };
  return { status: 'Failed', outcome: 'Wrong / Unreachable', dtmf: 'None', durationSec: 0, sentiment: 'Neutral', ptpFrac: 0 };
}

export function startSimulatedCampaign(campaignId: string, completeAll = false): BotCampaign {
  const campaign = getItem('bot_campaigns', campaignId);
  if (!campaign) throw new Error('Campaign not found.');
  const targets = resolveCampaignTargets(
    {
      targetMode: campaign.targetMode ?? (campaign.loanIds?.length ? 'Selected Borrowers' : 'Segment'),
      minDpd: campaign.minDpd,
      maxDpd: campaign.maxDpd,
      borrowerSegment: campaign.borrowerSegment,
      classification: campaign.classification,
      branchId: campaign.branchId,
      loanIds: campaign.loanIds,
    },
    getAll('loans'),
    getAll('customers'),
  );
  if (targets.length === 0) throw new Error('No live overdue borrowers match this campaign.');
  const started = updateRecord(
    'bot_campaigns',
    campaign.id,
    {
      status: 'Running',
      startedAt: campaign.startedAt ?? new Date().toISOString(),
      stoppedAt: undefined,
      totalTargets: targets.length,
    },
    {
      action: 'START_SIM_CAMPAIGN',
      description: `Started simulated ${campaign.channel} campaign "${campaign.name}" (${targets.length} targets). No real calls or SMS are dispatched.`,
    },
  )!;
  return simulateCampaignWave(started.id, completeAll);
}

export function simulateCampaignWave(campaignId: string, completeAll = false): BotCampaign {
  const campaign = getItem('bot_campaigns', campaignId);
  if (!campaign) throw new Error('Campaign not found.');
  if (campaign.status !== 'Running') {
    throw new Error('Start the campaign first before simulating calls or SMS.');
  }

  const allTargets = resolveCampaignTargets(
    {
      targetMode: campaign.targetMode ?? (campaign.loanIds?.length ? 'Selected Borrowers' : 'Segment'),
      minDpd: campaign.minDpd,
      maxDpd: campaign.maxDpd,
      borrowerSegment: campaign.borrowerSegment,
      classification: campaign.classification,
      branchId: campaign.branchId,
      loanIds: campaign.loanIds,
    },
    getAll('loans'),
    getAll('customers'),
  );
  if (allTargets.length === 0) throw new Error('No matching live overdue accounts.');

  const tpl = getItem('templates', campaign.templateId);
  const language: 'Bangla' | 'English' = campaign.language ?? tpl?.language ?? 'Bangla';
  const scriptBase = (campaign.scriptText ?? '').trim() || defaultScriptFor(campaign.channel, language, tpl);
  const gatewayActive = getAll('gateways').some((g) => g.channel === campaign.channel && g.status === 'Active');

  const alreadyProcessed =
    campaign.channel === 'BOT Call'
      ? new Set(getAll('bot_call_logs').filter((b) => b.campaignId === campaign.id).map((b) => b.loanId))
      : new Set(
          getAll('bot_call_logs').length >= 0
            ? allTargets.slice(0, campaign.sent).map((l) => l.id)
            : [],
        );

  const pending = allTargets.filter((l) => !alreadyProcessed.has(l.id));
  const wavePool = pending.length > 0 ? pending : allTargets; // allow re-simulation wave if already full
  const takeCount = completeAll ? wavePool.length : Math.min(wavePool.length, Math.max(2, Math.ceil(wavePool.length * 0.5)));
  const batch = wavePool.slice(0, takeCount);
  const nowIso = new Date().toISOString();
  const today = todayISO();

  let sentDelta = 0;
  let deliveredDelta = 0;
  let failedDelta = 0;
  let answeredDelta = 0;
  let promisedDelta = 0;

  if (campaign.channel === 'BOT Call') {
    const newLogs: BotCallLog[] = [];
    const existingLogs = getAll('bot_call_logs');
    batch.forEach((loan, i) => {
      const message = renderScriptForLoan(scriptBase, loan);
      const seedNum = loan.dpd + existingLogs.length + i * 7 + campaign.sent;
      const pick = gatewayActive
        ? deterministicPick(seedNum)
        : { status: 'Failed' as BotCallStatus, outcome: 'Wrong / Unreachable' as BotCallOutcome, dtmf: 'None', durationSec: 0, sentiment: 'Neutral' as BorrowerSentiment, ptpFrac: 0 };
      const promisedAmt = pick.ptpFrac > 0 ? Math.max(5000, Math.round((loan.overdue * pick.ptpFrac) / 1000) * 1000) : undefined;
      const promisedDate = pick.ptpFrac > 0 ? addDays(today, 4 + (i % 5)) : undefined;

      const log: BotCallLog = {
        id: generateId('bot_call_logs', [...existingLogs, ...newLogs]),
        createdAt: nowIso,
        updatedAt: nowIso,
        createdBy: getActor().id,
        updatedBy: getActor().id,
        campaignId: campaign.id,
        loanId: loan.id,
        customerId: loan.customerId,
        language,
        templateId: campaign.templateId,
        scriptPreview: message,
        callStatus: pick.status,
        outcome: pick.outcome,
        dtmfChoice: pick.dtmf,
        durationSec: pick.durationSec,
        calledAt: nowIso,
        simulatedSentiment: pick.sentiment,
        promisedAmount: promisedAmt,
        promisedDate,
        simulatedNote: gatewayActive
          ? `Simulated ${language} voice BOT call (${pick.status} · ${pick.outcome}). No real phone call was placed.`
          : 'Simulated BOT call failed: no active BOT Call gateway.',
      };
      newLogs.push(log);

      const remStatus = pick.status === 'Answered' ? 'Delivered' : pick.status === 'Failed' ? 'Failed' : 'Sent';
      createRecord(
        'reminders',
        {
          loanId: loan.id,
          customerId: loan.customerId,
          channel: 'BOT Call',
          templateId: campaign.templateId,
          message,
          status: remStatus,
          sentAt: nowIso,
          source: 'Campaign',
          failureReason: remStatus === 'Failed' ? 'Simulated BOT unreachable' : undefined,
        },
        { silent: true },
      );

      sentDelta += 1;
      if (pick.status === 'Answered') {
        answeredDelta += 1;
        deliveredDelta += 1;
      } else if (pick.status === 'Failed') {
        failedDelta += 1;
      }
      if (pick.outcome === 'Commitment (PTP)' || pick.outcome === 'Partial Payment Promised') {
        promisedDelta += 1;
      }
    });
    if (newLogs.length) {
      appendMany('bot_call_logs', newLogs);
      newLogs.forEach((log) => {
        createAuditLog({
          module: 'AI BOT & Notifications',
          action: 'BOT_CALL_LOGGED',
          entityType: 'Bot Call Outcome',
          entityId: log.id,
          fieldChanged: 'outcome',
          oldValue: '',
          newValue: `${log.callStatus} · ${log.outcome}`,
          description: `Simulated BOT call for campaign ${log.campaignId} on loan ${log.loanId}: ${log.callStatus}, ${log.outcome}.`,
          after: log,
        });
      });
    }
  } else {
    batch.forEach((loan, i) => {
      const message = renderScriptForLoan(scriptBase, loan);
      const mod = (loan.dpd + i + campaign.sent) % 14;
      const status = !gatewayActive || mod === 0 ? 'Failed' : mod === 1 ? 'Sent' : 'Delivered';
      createRecord(
        'reminders',
        {
          loanId: loan.id,
          customerId: loan.customerId,
          channel: campaign.channel,
          templateId: campaign.templateId,
          message,
          status,
          sentAt: nowIso,
          source: 'Campaign',
          failureReason: status === 'Failed' ? (!gatewayActive ? `No active ${campaign.channel} gateway (simulated)` : 'Simulated delivery bounce / unreachable') : undefined,
        },
        { silent: true },
      );
      sentDelta += 1;
      if (status === 'Delivered') deliveredDelta += 1;
      else if (status === 'Failed') failedDelta += 1;
    });
  }

  const nextSent = Math.min(allTargets.length, (pending.length > 0 ? campaign.sent : 0) + sentDelta);
  const nextDelivered = (pending.length > 0 ? campaign.delivered : 0) + deliveredDelta;
  const nextFailed = (pending.length > 0 ? campaign.failed : 0) + failedDelta;
  const nextAnswered = (pending.length > 0 ? campaign.answered ?? 0 : 0) + answeredDelta;
  const nextPromised = (pending.length > 0 ? campaign.promisedCount ?? 0 : 0) + promisedDelta;
  const isDone = nextSent >= allTargets.length || completeAll;

  const updated = updateRecord(
    'bot_campaigns',
    campaign.id,
    {
      totalTargets: allTargets.length,
      sent: nextSent,
      delivered: nextDelivered,
      failed: nextFailed,
      answered: nextAnswered,
      promisedCount: nextPromised,
      status: isDone ? 'Completed' : 'Running',
      stoppedAt: isDone ? nowIso : undefined,
    },
    {
      action: isDone ? 'COMPLETE_SIM_CAMPAIGN' : 'WAVE_SIM_CAMPAIGN',
      description: `Simulated ${batch.length} ${campaign.channel} attempts for "${campaign.name}" (${nextSent}/${allTargets.length}). No real call/SMS sent.`,
    },
  )!;

  if (isDone) {
    pushNotification({
      title: `Simulated campaign completed: ${campaign.name}`,
      message: `${updated.sent} ${campaign.channel} attempts simulated (${updated.delivered} answered/delivered, ${updated.failed} failed). Simulation only.`,
      type: updated.failed > 0 ? 'Warning' : 'Success',
      route: '/ai-notifications',
      source: 'AI BOT (Simulated)',
    });
  }
  return updated;
}

export function stopSimulatedCampaign(campaignId: string, reason?: string): BotCampaign {
  const campaign = getItem('bot_campaigns', campaignId);
  if (!campaign) throw new Error('Campaign not found.');
  if (!['Running', 'Scheduled'].includes(campaign.status)) {
    throw new Error('Only Running or Scheduled campaigns can be stopped.');
  }
  const updated = updateRecord(
    'bot_campaigns',
    campaign.id,
    {
      status: 'Stopped',
      stoppedAt: new Date().toISOString(),
    },
    {
      action: 'STOP_SIM_CAMPAIGN',
      description: `Stopped simulated campaign "${campaign.name}"${reason ? ` (${reason})` : ''}.`,
    },
  )!;
  return updated;
}

export function generateAllRepaymentScores(): { count: number; high: number; medium: number; low: number } {
  const loans = getAll('loans').filter((l) => l.dpd > 0 && ['Active', 'Rescheduled', 'In Litigation'].includes(l.status));
  const customers = new Map(getAll('customers').map((c) => [c.id, c]));
  const rms = new Map(getAll('rms').map((r) => [r.id, r]));
  const ctx = {
    ptps: getAll('ptps'),
    calls: getAll('calls'),
    recoveries: getAll('recoveries'),
    cases: getAll('legal_cases'),
    botCalls: getAll('bot_call_logs'),
  };
  const today = todayISO();
  const nowIso = new Date().toISOString();
  const actor = getActor();

  const existing = getAll('repayment_scores');
  const existingByLoan = new Map(existing.map((s) => [s.loanId, s]));
  const kept = new Set<string>();
  const next: RepaymentScore[] = [];
  const scoreFields = (s: Pick<RepaymentScore, 'probabilityPct' | 'band' | 'behaviorIndicators' | 'drivers' | 'suggestedSmsEn' | 'suggestedSmsBn' | 'recommendedChannel' | 'customerId'>) =>
    JSON.stringify({
      probabilityPct: s.probabilityPct,
      band: s.band,
      behaviorIndicators: s.behaviorIndicators,
      drivers: s.drivers,
      suggestedSmsEn: s.suggestedSmsEn,
      suggestedSmsBn: s.suggestedSmsBn,
      recommendedChannel: s.recommendedChannel,
      customerId: s.customerId,
    });

  loans.forEach((loan) => {
    const cust = customers.get(loan.customerId);
    const rm = rms.get(loan.rmId);
    const calc = computeRepaymentAssessment(loan, cust, ctx, today, rm?.name, rm?.phone);
    const prev = existingByLoan.get(loan.id);
    const payload = {
      loanId: loan.id,
      customerId: loan.customerId,
      probabilityPct: calc.probabilityPct,
      band: calc.band,
      generatedAt: nowIso,
      behaviorIndicators: calc.behaviorIndicators,
      drivers: calc.drivers,
      suggestedSmsEn: calc.suggestedSmsEn,
      suggestedSmsBn: calc.suggestedSmsBn,
      recommendedChannel: calc.recommendedChannel,
    };
    if (prev) {
      kept.add(prev.id);
      if (scoreFields(prev) === scoreFields(payload)) {
        next.push(prev);
        return;
      }
      const updated = updateRecord('repayment_scores', prev.id, payload, {
        action: 'REPAYMENT_SCORE_UPDATED',
        description: `Repayment score refreshed for loan ${loan.accountNo}: ${calc.probabilityPct}% (${calc.band}).`,
      });
      if (updated) next.push(updated);
      return;
    }
    next.push(
      createRecord('repayment_scores', payload, {
        action: 'REPAYMENT_SCORE_CREATED',
        description: `Repayment score generated for loan ${loan.accountNo}: ${calc.probabilityPct}% (${calc.band}).`,
      }),
    );
  });

  existing.forEach((score) => {
    if (!kept.has(score.id) && !next.some((s) => s.id === score.id)) {
      removeRecord('repayment_scores', score.id, {
        action: 'REPAYMENT_SCORE_REMOVED',
        description: `Repayment score ${score.id} removed because loan ${score.loanId} is no longer a live overdue account.`,
      });
    }
  });

  createAuditLog({
    module: 'AI BOT & Notifications',
    action: 'GENERATE_REPAYMENT_SCORES',
    entityType: 'RepaymentScore',
    entityId: 'PORTFOLIO',
    fieldChanged: 'probabilityPct, band',
    oldValue: String(existing.length),
    newValue: String(next.length),
    description: `Generated simulated repayment probability scores & AI SMS suggestions for ${next.length} live overdue loan(s).`,
    actor: { id: actor.id, name: actor.name, role: actor.role },
  });

  return {
    count: next.length,
    high: next.filter((s) => s.band === 'High').length,
    medium: next.filter((s) => s.band === 'Medium').length,
    low: next.filter((s) => s.band === 'Low').length,
  };
}

export function queueSimulatedAiSms(loanId: string, language: 'Bangla' | 'English', customMessage?: string) {
  const loan = getItem('loans', loanId);
  if (!loan) throw new Error('Loan account not found.');
  const cust = getItem('customers', loan.customerId);
  const rm = getItem('rms', loan.rmId);
  const existing = getAll('repayment_scores').find((s) => s.loanId === loanId);
  const fallback = computeRepaymentAssessment(
    loan,
    cust,
    {
      ptps: getAll('ptps'),
      calls: getAll('calls'),
      recoveries: getAll('recoveries'),
      cases: getAll('legal_cases'),
      botCalls: getAll('bot_call_logs'),
    },
    todayISO(),
    rm?.name,
    rm?.phone,
  );
  const message =
    (customMessage ?? '').trim() ||
    (language === 'Bangla' ? existing?.suggestedSmsBn ?? fallback.suggestedSmsBn : existing?.suggestedSmsEn ?? fallback.suggestedSmsEn);

  const gatewayOk = getAll('gateways').some((g) => g.channel === 'SMS' && g.status === 'Active');
  const reminder = createRecord(
    'reminders',
    {
      loanId: loan.id,
      customerId: loan.customerId,
      channel: 'SMS',
      message,
      status: gatewayOk ? 'Delivered' : 'Failed',
      sentAt: new Date().toISOString(),
      source: 'Manual',
      failureReason: gatewayOk ? undefined : 'No active SMS gateway configured (simulated)',
    },
    {
      action: 'SIMULATED_AI_SMS',
      description: `Simulated AI-driven ${language} SMS logged for ${loan.accountNo} (${cust?.name ?? ''}). No real SMS was sent.`,
    },
  );
  return reminder;
}
