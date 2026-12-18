import type { RuleSet } from './rules.js';
import { SESSIONS, localDate, localHour, sessionOf } from './sessions.js';
import { netPnl, type Account, type Trade } from './types.js';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * "Can I trade right now?" — today's counters and which rules currently block a new trade.
 */
export function todayStatus(account: Account, trades: Trade[], rules: RuleSet, now = new Date()) {
  const tz = rules.timeZone;
  const today = localDate(now, tz);
  const sorted = [...trades].sort((a, b) => a.openTime.getTime() - b.openTime.getTime());
  const todays = sorted.filter((t) => localDate(t.openTime, tz) === today);

  let lossStreak = 0;
  for (const t of todays) lossStreak = netPnl(t) < 0 ? lossStreak + 1 : 0;

  const lastLoss = [...sorted].reverse().find((t) => netPnl(t) < 0);
  const cooldownUntil =
    rules.cooldownAfterLossMinutes && lastLoss
      ? new Date(lastLoss.closeTime.getTime() + rules.cooldownAfterLossMinutes * 60000)
      : null;

  const dailyPnl = round2(todays.reduce((s, t) => s + netPnl(t), 0));
  const balance = round2(account.startingBalance + sorted.reduce((s, t) => s + netPnl(t), 0));
  const session = sessionOf(now);

  const blocks: string[] = [];
  if (rules.maxTradesPerDay && todays.length >= rules.maxTradesPerDay)
    blocks.push(`Daily limit reached: ${todays.length} of ${rules.maxTradesPerDay} trades`);
  if (rules.stopAfterConsecutiveLosses && lossStreak >= rules.stopAfterConsecutiveLosses)
    blocks.push(`${lossStreak} losses in a row today: stop for the day`);
  if (cooldownUntil && cooldownUntil > now)
    blocks.push(`Cooling down after a loss for ${Math.ceil((cooldownUntil.getTime() - now.getTime()) / 60000)} more min`);
  if (rules.blockedSessions.includes(session))
    blocks.push(`${SESSIONS.find((s) => s.key === session)!.name} is off-limits`);
  if (rules.blockedHours.includes(localHour(now, tz))) blocks.push('This hour is off-limits');
  if (account.dailyLossLimit && -dailyPnl >= account.dailyLossLimit) blocks.push('Daily loss limit reached');

  return {
    date: today,
    session,
    tradesToday: todays.length,
    maxTradesPerDay: rules.maxTradesPerDay,
    lossStreakToday: lossStreak,
    dailyPnl,
    dailyLossRemaining: account.dailyLossLimit ? round2(account.dailyLossLimit + Math.min(dailyPnl, 0)) : null,
    balance,
    toTarget: account.profitTarget ? round2(account.startingBalance + account.profitTarget - balance) : null,
    maxLossRoom: account.maxLossLimit ? round2(balance - (account.startingBalance - account.maxLossLimit)) : null,
    cooldownUntil: cooldownUntil && cooldownUntil > now ? cooldownUntil.toISOString() : null,
    canTrade: blocks.length === 0,
    blocks,
  };
}
