import { z } from 'zod';
import { groupStats } from './analysis.js';
import { SESSIONS, localDate, localHour, sessionOf } from './sessions.js';
import { netPnl, type Trade } from './types.js';

const sessionKeys = SESSIONS.map((s) => s.key) as [string, ...string[]];

export const RuleSetSchema = z.object({
  timeZone: z.string().default('Africa/Kampala'),
  /** Null turns a rule off. */
  maxTradesPerDay: z.number().int().positive().nullable().default(4),
  stopAfterConsecutiveLosses: z.number().int().positive().nullable().default(2),
  cooldownAfterLossMinutes: z.number().int().positive().nullable().default(30),
  blockedSessions: z.array(z.enum(sessionKeys)).default(['london']),
  /** Hours (0-23, in timeZone) when no new trade may be opened. */
  blockedHours: z.array(z.number().int().min(0).max(23)).default([4]),
  /** A winning trade closed for less than this counts as a scratch. Null turns it off. */
  minWinToClose: z.number().positive().nullable().default(5),
});

export type RuleSet = z.infer<typeof RuleSetSchema>;

export const DEFAULT_RULES: RuleSet = RuleSetSchema.parse({});

export type RuleKey =
  | 'maxTradesPerDay'
  | 'stopAfterConsecutiveLosses'
  | 'cooldownAfterLoss'
  | 'blockedSession'
  | 'blockedHour'
  | 'scratchedWinner';

export interface Violation {
  rule: RuleKey;
  message: string;
}

export interface CheckedTrade {
  trade: Trade;
  net: number;
  violations: Violation[];
}

/**
 * Checks every trade against the rule set. Trades are evaluated in open-time order,
 * and daily counters reset at local midnight in the rule set's time zone.
 */
export function checkRules(input: Trade[], rules: RuleSet) {
  const trades = [...input].sort((a, b) => a.openTime.getTime() - b.openTime.getTime());
  const sessionName = (k: string) => SESSIONS.find((s) => s.key === k)?.name ?? k;

  let day = '';
  let countToday = 0;
  let lossStreakToday = 0;
  let lastLossClose: Date | null = null;

  const checked: CheckedTrade[] = trades.map((t) => {
    const v: Violation[] = [];
    const net = netPnl(t);
    const d = localDate(t.openTime, rules.timeZone);
    if (d !== day) {
      day = d;
      countToday = 0;
      lossStreakToday = 0;
    }
    countToday++;

    if (rules.maxTradesPerDay && countToday > rules.maxTradesPerDay) {
      v.push({ rule: 'maxTradesPerDay', message: `Trade ${countToday} of the day (limit ${rules.maxTradesPerDay})` });
    }
    if (rules.stopAfterConsecutiveLosses && lossStreakToday >= rules.stopAfterConsecutiveLosses) {
      v.push({
        rule: 'stopAfterConsecutiveLosses',
        message: `Opened after ${lossStreakToday} losses in a row today`,
      });
    }
    if (rules.cooldownAfterLossMinutes && lastLossClose) {
      const gap = (t.openTime.getTime() - lastLossClose.getTime()) / 60000;
      if (gap >= 0 && gap < rules.cooldownAfterLossMinutes) {
        v.push({
          rule: 'cooldownAfterLoss',
          message: `Opened ${Math.round(gap)} min after a loss (wait ${rules.cooldownAfterLossMinutes})`,
        });
      }
    }
    const session = sessionOf(t.openTime);
    if (rules.blockedSessions.includes(session)) {
      v.push({ rule: 'blockedSession', message: `Opened in ${sessionName(session)}` });
    }
    const hour = localHour(t.openTime, rules.timeZone);
    if (rules.blockedHours.includes(hour)) {
      v.push({ rule: 'blockedHour', message: `Opened in the ${String(hour).padStart(2, '0')}:00 hour` });
    }
    if (rules.minWinToClose && net > 0 && net < rules.minWinToClose) {
      v.push({ rule: 'scratchedWinner', message: `Winner closed for only ${net.toFixed(2)}` });
    }

    if (net < 0) {
      lossStreakToday++;
      lastLossClose = t.closeTime;
    } else {
      lossStreakToday = 0;
    }
    return { trade: t, net, violations: v };
  });

  const followed = checked.filter((c) => c.violations.length === 0).map((c) => c.net);
  const broken = checked.filter((c) => c.violations.length > 0).map((c) => c.net);
  const byRule = new Map<RuleKey, number[]>();
  for (const c of checked) for (const v of c.violations) {
    if (!byRule.has(v.rule)) byRule.set(v.rule, []);
    byRule.get(v.rule)!.push(c.net);
  }

  return {
    checked,
    followed: groupStats(followed),
    broken: groupStats(broken),
    byRule: [...byRule.entries()].map(([rule, nets]) => ({ rule, ...groupStats(nets) })),
  };
}
