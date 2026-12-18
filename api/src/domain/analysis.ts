import { SESSIONS, localDate, localHour, sessionOf, type SessionKey } from './sessions.js';
import { holdMinutes, netPnl, type Trade } from './types.js';

export interface GroupStats {
  trades: number;
  net: number;
  wins: number;
  losses: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  /** Gross wins / gross losses. Null when there are no losses. */
  profitFactor: number | null;
  /** Wins of at least `bigMove`. */
  bigWins: number;
  /** Losses of at least `bigMove`. */
  bigLosses: number;
}

export interface AnalysisOptions {
  timeZone: string;
  startingBalance: number;
  /** Size of a "big" win or loss, in account currency. */
  bigMove?: number;
  /** A win below this is treated as a scratch (closed too early). */
  scratchBelow?: number;
  /** A trade opened within this many minutes of closing a loss counts as a quick re-entry. */
  reentryMinutes?: number;
}

export const HOLD_BUCKETS = [
  { key: 'under15', name: 'Under 15 min', min: 0, max: 15 },
  { key: '15to60', name: '15 to 60 min', min: 15, max: 60 },
  { key: '1to3h', name: '1 to 3 hours', min: 60, max: 180 },
  { key: 'over3h', name: 'Over 3 hours', min: 180, max: Infinity },
] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function groupStats(nets: number[], bigMove = 25): GroupStats {
  const wins = nets.filter((n) => n > 0);
  const losses = nets.filter((n) => n < 0);
  const grossW = wins.reduce((a, b) => a + b, 0);
  const grossL = losses.reduce((a, b) => a + b, 0);
  return {
    trades: nets.length,
    net: round2(grossW + grossL),
    wins: wins.length,
    losses: losses.length,
    winRate: nets.length ? round2((wins.length / nets.length) * 100) : 0,
    avgWin: wins.length ? round2(grossW / wins.length) : 0,
    avgLoss: losses.length ? round2(grossL / losses.length) : 0,
    profitFactor: grossL ? round2(grossW / -grossL) : null,
    bigWins: wins.filter((n) => n >= bigMove).length,
    bigLosses: losses.filter((n) => n <= -bigMove).length,
  };
}

function groupBy<K extends string | number>(trades: Trade[], key: (t: Trade) => K) {
  const m = new Map<K, number[]>();
  for (const t of trades) {
    const k = key(t);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(netPnl(t));
  }
  return m;
}

export function analyze(input: Trade[], opts: AnalysisOptions) {
  const { timeZone, startingBalance } = opts;
  const bigMove = opts.bigMove ?? 25;
  const scratchBelow = opts.scratchBelow ?? 5;
  const reentryMinutes = opts.reentryMinutes ?? 15;

  const trades = [...input].sort((a, b) => a.openTime.getTime() - b.openTime.getTime());
  const nets = trades.map(netPnl);
  const summary = groupStats(nets, bigMove);

  // Balance curve, peak, drawdown, streaks
  let balance = startingBalance;
  let peak = startingBalance;
  let maxDrawdown = 0;
  let streak = 0;
  let maxLossStreak = 0;
  const equity = trades.map((t, i) => {
    balance += nets[i];
    peak = Math.max(peak, balance);
    maxDrawdown = Math.max(maxDrawdown, peak - balance);
    streak = nets[i] < 0 ? streak + 1 : 0;
    maxLossStreak = Math.max(maxLossStreak, streak);
    return { n: i + 1, time: t.closeTime.toISOString(), balance: round2(balance) };
  });

  // Quick re-entries after a loss
  let reentries = 0;
  let reentryNet = 0;
  for (let i = 1; i < trades.length; i++) {
    const prev = trades[i - 1];
    if (netPnl(prev) >= 0) continue;
    const gap = (trades[i].openTime.getTime() - prev.closeTime.getTime()) / 60000;
    if (gap >= 0 && gap < reentryMinutes) {
      reentries++;
      reentryNet += nets[i];
    }
  }

  const winNets = nets.filter((n) => n > 0);
  const lossNets = nets.filter((n) => n < 0);
  const sum = (a: number[]) => round2(a.reduce((x, y) => x + y, 0));
  const scratch = winNets.filter((n) => n < scratchBelow);
  const runners = winNets.filter((n) => n >= bigMove);
  const bigLosses = lossNets.filter((n) => n <= -bigMove);

  const days = groupBy(trades, (t) => localDate(t.openTime, timeZone));
  const bySessionMap = groupBy(trades, (t) => sessionOf(t.openTime));
  const byHourMap = groupBy(trades, (t) => localHour(t.openTime, timeZone));
  const bySideMap = groupBy(trades, (t) => t.side);
  const byHoldMap = groupBy(trades, (t) => {
    const m = holdMinutes(t);
    return HOLD_BUCKETS.find((b) => m >= b.min && m < b.max)!.key;
  });

  const medianOf = (xs: number[]) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  return {
    summary: {
      ...summary,
      startingBalance,
      finalBalance: round2(balance),
      peakBalance: round2(peak),
      maxDrawdown: round2(maxDrawdown),
      maxLossStreak,
      tradingDays: days.size,
      tradesPerDay: days.size ? round2(trades.length / days.size) : 0,
      /** Avg win needed per $1 of avg loss to break even at this win rate. */
      breakevenPayoff: summary.wins ? round2((100 - summary.winRate) / summary.winRate) : null,
      payoff: summary.avgLoss ? round2(summary.avgWin / -summary.avgLoss) : null,
      medianHoldWinMin: medianOf(trades.filter((_, i) => nets[i] > 0).map(holdMinutes)),
      medianHoldLossMin: medianOf(trades.filter((_, i) => nets[i] < 0).map(holdMinutes)),
    },
    winLoss: {
      scratchWins: { count: scratch.length, total: sum(scratch), below: scratchBelow },
      runnerWins: { count: runners.length, total: sum(runners), atLeast: bigMove },
      bigLosses: { count: bigLosses.length, total: sum(bigLosses), atLeast: bigMove },
    },
    reentries: { minutes: reentryMinutes, count: reentries, net: round2(reentryNet) },
    bySession: SESSIONS.map((s) => ({
      key: s.key as SessionKey,
      name: s.name,
      startUtc: s.startUtc,
      endUtc: s.endUtc,
      ...groupStats(bySessionMap.get(s.key) ?? [], bigMove),
    })),
    byHold: HOLD_BUCKETS.map((b) => ({ key: b.key, name: b.name, ...groupStats(byHoldMap.get(b.key) ?? [], bigMove) })),
    byHour: Array.from({ length: 24 }, (_, h) => ({ hour: h, ...groupStats(byHourMap.get(h) ?? [], bigMove) })).filter(
      (x) => x.trades > 0,
    ),
    bySide: (['buy', 'sell'] as const).map((s) => ({ side: s, ...groupStats(bySideMap.get(s) ?? [], bigMove) })),
    byDay: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, ns]) => ({ date, ...groupStats(ns, bigMove) })),
    equity,
  };
}

export type Analysis = ReturnType<typeof analyze>;
