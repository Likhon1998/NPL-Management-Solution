/**
 * Module 8 — AI BOT & Notifications engine (PURE).
 *
 * SIMULATION NOTICE: All BOT voice calls, SMS dispatches, repayment probability scores,
 * borrower behavior indicators and AI-driven SMS suggestions in this module are
 * rule-based / deterministic simulations on fictional sample data. No external telecom,
 * SMS gateway or ML service is connected, and no real call or SMS is ever sent.
 */
import type {
  BotCallLog,
  BotCallOutcome,
  BotCallStatus,
  BotCampaign,
  BorrowerSentiment,
  CallLog,
  Customer,
  LegalCase,
  Loan,
  Ptp,
  Recovery,
  Reminder,
  RepaymentScore,
} from '../types';
import { daysBetween, formatBDT } from '../utils/format';
import { isLiveLoan } from './derived';
import { BANKS, getBank } from '../theme/bankTheme';

const bnBank = () => {
  const id = getBank();
  if (id === 'nrb') return 'এনআরবি ব্যাংক';
  if (id === 'asia') return 'ব্যাংক এশিয়া';
  return 'এনসিসি ব্যাংক';
};

export const BOT_CALL_STATUSES: BotCallStatus[] = ['Answered', 'No Answer', 'Busy', 'Failed'];
export const BOT_CALL_OUTCOMES: BotCallOutcome[] = [
  'Commitment (PTP)',
  'Callback Requested',
  'Partial Payment Promised',
  'Refused / Dispute',
  'No Answer',
  'Busy',
  'Wrong / Unreachable',
];

export function defaultVoiceScripts(): Record<'Bangla' | 'English', string> {
  return {
    Bangla: `আসসালামু আলাইকুম {{customerName}}। ${bnBank()} থেকে বলছি। আপনার ঋণ হিসাব {{accountNo}} এ {{overdueAmount}} বকেয়া রয়েছে ({{dpd}} দিন অতিক্রান্ত)। পরিশোধের তারিখ নিশ্চিত করতে ১ চাপুন অথবা কলব্যাকের জন্য ২ চাপুন। (সিমুলেটেড ডেমো)`,
    English: `Hello {{customerName}}. This is an automated reminder call from ${BANKS[getBank()].legal} regarding loan account {{accountNo}}, which has an overdue balance of {{overdueAmount}} ({{dpd}} DPD). Press 1 to confirm a payment commitment or 2 to request an RM callback. (SIMULATED)`,
  };
}

export function defaultSmsScripts(): Record<'Bangla' | 'English', string> {
  return {
    Bangla: `প্রিয় {{customerName}}, আপনার ${bnBank()} হিসাব {{accountNo}} এ {{overdueAmount}} বকেয়া আছে। দ্রুত পরিশোধ করে খেলাপি ঝুঁকি এড়ান। সহায়ক: {{rmName}} ({{rmPhone}})। [ডেমো সিমুলেশন]`,
    English: `Dear {{customerName}}, your ${BANKS[getBank()].legal} loan A/C {{accountNo}} has {{overdueAmount}} overdue ({{dpd}} DPD). Please arrange payment or contact {{rmName}} ({{rmPhone}}). [SIMULATED]`,
  };
}

export interface CampaignAudienceFilter {
  targetMode?: 'Segment' | 'Selected Borrowers';
  minDpd: number;
  maxDpd: number;
  borrowerSegment?: string;
  classification?: string;
  branchId?: string;
  loanIds?: string[];
}

export function resolveCampaignTargets(
  filter: CampaignAudienceFilter,
  loans: Loan[],
  customers: Customer[],
): Loan[] {
  const custMap = new Map(customers.map((c) => [c.id, c]));
  const liveOverdue = loans.filter((l) => isLiveLoan(l) && l.overdue > 0);
  if (filter.targetMode === 'Selected Borrowers' && filter.loanIds?.length) {
    const picked = new Set(filter.loanIds);
    return liveOverdue.filter((l) => picked.has(l.id));
  }
  return liveOverdue.filter((l) => {
    if (l.dpd < filter.minDpd || l.dpd > filter.maxDpd) return false;
    if (filter.classification && l.classification !== filter.classification) return false;
    if (filter.branchId && l.branchId !== filter.branchId) return false;
    if (filter.borrowerSegment) {
      const c = custMap.get(l.customerId);
      if (!c || c.borrowerType !== filter.borrowerSegment) return false;
    }
    return true;
  });
}

export interface BehaviorContext {
  ptps: Ptp[];
  calls: CallLog[];
  recoveries: Recovery[];
  cases: LegalCase[];
  botCalls: BotCallLog[];
}

export interface ComputedAssessment {
  loanId: string;
  customerId: string;
  probabilityPct: number;
  band: 'High' | 'Medium' | 'Low';
  behaviorIndicators: RepaymentScore['behaviorIndicators'];
  drivers: string[];
  suggestedSmsEn: string;
  suggestedSmsBn: string;
  recommendedChannel: RepaymentScore['recommendedChannel'];
}

export function computeRepaymentAssessment(
  loan: Loan,
  customer: Customer | undefined,
  ctx: BehaviorContext,
  today: string,
  rmName = 'your Recovery Manager',
  rmPhone = '01700-000000',
): ComputedAssessment {
  const myPtps = ctx.ptps.filter((p) => p.loanId === loan.id);
  const brokenPtps = myPtps.filter((p) => p.status === 'Broken').length;
  const keptCount = myPtps.filter((p) => p.status === 'Kept' || p.status === 'Partially Kept').length;
  const closedPtps = keptCount + brokenPtps;
  const keptRatioPct = closedPtps > 0 ? Math.round((keptCount / closedPtps) * 100) : 50;

  const myCalls = ctx.calls.filter((c) => c.loanId === loan.id);
  const reachedCalls = myCalls.filter((c) => !['No Response', 'Wrong Number'].includes(c.outcome)).length;
  const contactRatePct = myCalls.length > 0 ? Math.round((reachedCalls / myCalls.length) * 100) : 55;

  const myBot = ctx.botCalls.filter((b) => b.loanId === loan.id);
  const answeredBot = myBot.filter((b) => b.callStatus === 'Answered').length;
  const botAnswerRatePct = myBot.length > 0 ? Math.round((answeredBot / myBot.length) * 100) : contactRatePct;

  const myRecs = ctx.recoveries.filter((r) => r.loanId === loan.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const lastPayDate = loan.lastPaymentDate || myRecs[0]?.date;
  const daysSinceLastPayment = lastPayDate ? Math.max(0, daysBetween(lastPayDate, today)) : undefined;

  const hasOpenLegalCase = ctx.cases.some((c) => c.loanId === loan.id && c.status !== 'Closed');
  const overdueRatioPct = loan.outstanding > 0 ? Math.round((loan.overdue / loan.outstanding) * 100) : 0;

  const latestCallSentiment = myCalls
    .slice()
    .sort((a, b) => (a.callDate < b.callDate ? 1 : -1))
    .find((c) => c.sentiment)?.sentiment;
  const latestPtpSentiment = myPtps
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .find((p) => p.sentiment)?.sentiment;
  const recentSentiment: BorrowerSentiment =
    latestCallSentiment ??
    latestPtpSentiment ??
    (brokenPtps >= 2 ? 'Evasive' : loan.dpd >= 180 ? 'Distressed' : keptCount > brokenPtps ? 'Cooperative' : 'Neutral');

  // Transparent additive probability score (clamped 5..96)
  let score = 74;
  const drivers: string[] = [];

  const dpdPenalty = Math.min(36, Math.round(loan.dpd * 0.13));
  score -= dpdPenalty;
  if (loan.dpd >= 180) drivers.push(`High delinquency (${loan.dpd} DPD)`);
  else if (loan.dpd <= 45) drivers.push(`Early delinquency stage (${loan.dpd} DPD)`);

  if (brokenPtps > 0) {
    const p = Math.min(24, brokenPtps * 9);
    score -= p;
    drivers.push(`${brokenPtps} broken promise${brokenPtps > 1 ? 's' : ''} to pay`);
  } else if (keptCount > 0) {
    score += 10;
    drivers.push(`Consistent PTP track record (${keptRatioPct}% kept)`);
  }

  if (daysSinceLastPayment !== undefined) {
    if (daysSinceLastPayment <= 30) {
      score += 12;
      drivers.push(`Recent payment ${daysSinceLastPayment}d ago`);
    } else if (daysSinceLastPayment <= 60) {
      score += 5;
      drivers.push(`Payment within 60 days`);
    } else if (daysSinceLastPayment > 120) {
      score -= 8;
      drivers.push(`No payment for ${daysSinceLastPayment} days`);
    }
  } else {
    score -= 7;
    drivers.push('No recorded recovery history');
  }

  if (myCalls.length > 0) {
    if (contactRatePct >= 65) {
      score += 7;
      drivers.push(`Responsive on calls (${contactRatePct}% contact rate)`);
    } else if (contactRatePct < 35) {
      score -= 8;
      drivers.push(`Low contactability (${contactRatePct}% contact rate)`);
    }
  }

  if (myBot.length > 0 && botAnswerRatePct >= 60) {
    score += 4;
  }

  if (overdueRatioPct >= 65) {
    score -= 9;
    drivers.push(`High overdue ratio (${overdueRatioPct}% of outstanding)`);
  }

  if (hasOpenLegalCase) {
    score -= 12;
    drivers.push('Active legal proceedings underway');
  }

  if (recentSentiment === 'Cooperative') score += 6;
  else if (recentSentiment === 'Hostile' || recentSentiment === 'Evasive') score -= 8;
  else if (recentSentiment === 'Distressed') score -= 4;

  const probabilityPct = Math.max(5, Math.min(96, Math.round(score)));
  const band: ComputedAssessment['band'] = probabilityPct >= 68 ? 'High' : probabilityPct >= 40 ? 'Medium' : 'Low';

  const custName = customer?.name ?? 'Valued Borrower';
  const overdueStr = formatBDT(loan.overdue);
  const emiStr = formatBDT(loan.emi || Math.round(loan.overdue * 0.25));

  let suggestedSmsEn = '';
  let suggestedSmsBn = '';
  let recommendedChannel: ComputedAssessment['recommendedChannel'] = 'SMS';

  if (band === 'High') {
    suggestedSmsEn = `[SIMULATED AI SMS] Dear ${custName}, thank you for keeping in touch on A/C ${loan.accountNo}. Paying ${overdueStr} (or installment ${emiStr}) within 5 days keeps your record regular. Contact ${rmName} (${rmPhone}).`;
    suggestedSmsBn = `[সিমুলেটেড AI SMS] প্রিয় ${custName}, আপনার ঋণ হিসাব ${loan.accountNo} নিয়মিত রাখতে অনুগ্রহ করে ৫ দিনের মধ্যে বকেয়া ${overdueStr} (বা কিস্তি ${emiStr}) পরিশোধ করুন। সহায়তায় ${rmName} (${rmPhone})।`;
    recommendedChannel = 'SMS';
  } else if (band === 'Medium') {
    suggestedSmsEn = `[SIMULATED AI SMS] Dear ${custName}, A/C ${loan.accountNo} is ${loan.dpd} days past due (${overdueStr}). Partial payment of ${emiStr} or rescheduling review can prevent classification downgrade. Call ${rmName} (${rmPhone}).`;
    suggestedSmsBn = `[সিমুলেটেড AI SMS] প্রিয় ${custName}, হিসাব ${loan.accountNo} ${loan.dpd} দিন বকেয়া (${overdueStr})। ন্যূনতম ${emiStr} জমা দিয়ে বা রিশিডিউলিং পরামর্শের জন্য ${rmName} (${rmPhone}) এর সাথে যোগাযোগ করুন।`;
    recommendedChannel = myBot.some((b) => b.callStatus === 'Answered') || contactRatePct >= 45 ? 'BOT Call' : 'SMS';
  } else {
    suggestedSmsEn = `[SIMULATED AI SMS] URGENT: ${custName}, A/C ${loan.accountNo} has ${overdueStr} overdue (${loan.dpd} DPD)${brokenPtps > 0 ? ` with ${brokenPtps} missed promise(s)` : ''}. Please settle immediately or meet ${rmName} (${rmPhone}) to avoid escalation.`;
    suggestedSmsBn = `[সিমুলেটেড AI SMS] জরুরি: ${custName}, হিসাব ${loan.accountNo} এ ${overdueStr} বকেয়া (${loan.dpd} দিন)${brokenPtps > 0 ? ` এবং ${brokenPtps}টি প্রতিশ্রুতি ভঙ্গ` : ''} হয়েছে। আইনি/বিভাগীয় পদক্ষেপ এড়াতে অবিলম্বে ${rmName} (${rmPhone}) এর সাথে যোগাযোগ করুন।`;
    recommendedChannel = 'RM Follow-up';
  }

  return {
    loanId: loan.id,
    customerId: loan.customerId,
    probabilityPct,
    band,
    behaviorIndicators: {
      brokenPtps,
      keptRatioPct,
      contactRatePct,
      botAnswerRatePct,
      daysSinceLastPayment,
      dpd: loan.dpd,
      overdueRatioPct,
      hasOpenLegalCase,
      recentSentiment,
    },
    drivers: drivers.slice(0, 4),
    suggestedSmsEn,
    suggestedSmsBn,
    recommendedChannel,
  };
}

export interface BotDashboardSummary {
  totalCampaigns: number;
  voiceCampaigns: number;
  smsCampaigns: number;
  runningCampaigns: number;
  totalSimulatedCalls: number;
  answeredCalls: number;
  answerRatePct: number;
  commitmentCalls: number;
  commitmentRatePct: number;
  totalSimulatedSms: number;
  smsDelivered: number;
  smsDeliveryRatePct: number;
  outcomeDistribution: { name: string; value: number; color: string }[];
  languageBreakdown: { language: string; total: number; answered: number; commitments: number; answerRate: number }[];
  probabilityBands: { name: string; value: number; color: string }[];
}

const OUTCOME_COLORS: Record<BotCallOutcome, string> = {
  'Commitment (PTP)': '#10b981',
  'Partial Payment Promised': '#0ea5e9',
  'Callback Requested': '#3b82f6',
  'No Answer': '#f59e0b',
  Busy: '#fb923c',
  'Refused / Dispute': '#ef4444',
  'Wrong / Unreachable': '#94a3b8',
};

export function summarizeBotDashboard(
  campaigns: BotCampaign[],
  callLogs: BotCallLog[],
  reminders: Reminder[],
  scores: RepaymentScore[],
): BotDashboardSummary {
  const voiceCampaigns = campaigns.filter((c) => c.channel === 'BOT Call').length;
  const smsCampaigns = campaigns.filter((c) => c.channel === 'SMS').length;
  const runningCampaigns = campaigns.filter((c) => c.status === 'Running').length;

  const totalSimulatedCalls = callLogs.length;
  const answeredCalls = callLogs.filter((c) => c.callStatus === 'Answered').length;
  const answerRatePct = totalSimulatedCalls > 0 ? Math.round((answeredCalls / totalSimulatedCalls) * 1000) / 10 : 0;
  const commitmentCalls = callLogs.filter((c) => c.outcome === 'Commitment (PTP)' || c.outcome === 'Partial Payment Promised').length;
  const commitmentRatePct = answeredCalls > 0 ? Math.round((commitmentCalls / answeredCalls) * 1000) / 10 : 0;

  const smsReminders = reminders.filter((r) => r.channel === 'SMS');
  const totalSimulatedSms = smsReminders.length;
  const smsDelivered = smsReminders.filter((r) => r.status === 'Delivered').length;
  const smsDeliveryRatePct = totalSimulatedSms > 0 ? Math.round((smsDelivered / totalSimulatedSms) * 1000) / 10 : 0;

  const outcomeDistribution = BOT_CALL_OUTCOMES.map((o) => ({
    name: o,
    value: callLogs.filter((c) => c.outcome === o).length,
    color: OUTCOME_COLORS[o],
  })).filter((x) => x.value > 0);

  const languageBreakdown = (['Bangla', 'English'] as const).map((lang) => {
    const mine = callLogs.filter((c) => c.language === lang);
    const ans = mine.filter((c) => c.callStatus === 'Answered').length;
    const com = mine.filter((c) => c.outcome === 'Commitment (PTP)' || c.outcome === 'Partial Payment Promised').length;
    return {
      language: lang,
      total: mine.length,
      answered: ans,
      commitments: com,
      answerRate: mine.length ? Math.round((ans / mine.length) * 1000) / 10 : 0,
    };
  });

  const probabilityBands = [
    { name: 'High (≥68%)', value: scores.filter((s) => s.band === 'High').length, color: '#10b981' },
    { name: 'Medium (40–67%)', value: scores.filter((s) => s.band === 'Medium').length, color: '#f59e0b' },
    { name: 'Low (<40%)', value: scores.filter((s) => s.band === 'Low').length, color: '#ef4444' },
  ].filter((x) => x.value > 0);

  return {
    totalCampaigns: campaigns.length,
    voiceCampaigns,
    smsCampaigns,
    runningCampaigns,
    totalSimulatedCalls,
    answeredCalls,
    answerRatePct,
    commitmentCalls,
    commitmentRatePct,
    totalSimulatedSms,
    smsDelivered,
    smsDeliveryRatePct,
    outcomeDistribution,
    languageBreakdown,
    probabilityBands,
  };
}
