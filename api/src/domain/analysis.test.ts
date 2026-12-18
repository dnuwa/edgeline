import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTradesCsv } from '../import/csv.js';
import { analyze } from './analysis.js';
import { DEFAULT_RULES, checkRules } from './rules.js';

// Account 14444972 (FundedNext Stellar Lite 2-Step $5K), Dec 4-18 2026.
// Times are MT5 server time (UTC+2). Expected values match the performance review doc.
const csv = readFileSync(new URL('../../test/fixtures/fundednext-14444972.csv', import.meta.url), 'utf8');
const { trades, errors } = parseTradesCsv(csv, { accountId: 'a1', serverUtcOffsetMinutes: 120 });
const a = analyze(trades, { timeZone: 'Africa/Kampala', startingBalance: 5000 });

describe('analysis of account 14444972', () => {
  it('imports all trades', () => {
    expect(errors).toEqual([]);
    expect(trades).toHaveLength(114);
  });

  it('matches the summary numbers', () => {
    expect(a.summary.net).toBe(-402.46);
    expect(a.summary.wins).toBe(54);
    expect(a.summary.losses).toBe(60);
    expect(a.summary.avgWin).toBe(22.12);
    expect(a.summary.avgLoss).toBe(-26.62);
    expect(a.summary.profitFactor).toBe(0.75);
    expect(a.summary.maxLossStreak).toBe(8);
    expect(a.summary.finalBalance).toBe(4597.54);
    expect(a.summary.tradingDays).toBe(11);
  });

  it('splits wins and losses like the report', () => {
    expect(a.winLoss.scratchWins).toMatchObject({ count: 34, total: 56.3 });
    expect(a.winLoss.runnerWins).toMatchObject({ count: 15, total: 1094.71 });
    expect(a.winLoss.bigLosses).toMatchObject({ count: 36, total: -1261.45 });
  });

  it('groups by session (UTC hours)', () => {
    const s = Object.fromEntries(a.bySession.map((x) => [x.key, [x.trades, x.net]]));
    expect(s).toEqual({
      asian: [37, -76.78],
      london: [26, -187.09],
      overlap: [16, -79.85],
      ny: [28, -50],
      late: [7, -8.74],
    });
  });

  // Buckets are [min, max): a trade held exactly 15 min counts as 15-60. (The Dec 18 report
  // put two 15-minute trades in "under 15", giving 38 / -537.36.)
  it("groups by hold time", () => {
    const h = Object.fromEntries(a.byHold.map((x) => [x.key, [x.trades, x.net]]));
    expect(h).toEqual({ under15: [36, -498.74], '15to60': [37, -323.64], '1to3h': [31, -177.65], over3h: [10, 597.57] });
  });

  it('counts quick re-entries after a loss', () => {
    expect(a.reentries).toMatchObject({ count: 35, net: -147.53 });
  });

  it('groups by Kampala date and hour', () => {
    const dec17 = a.byDay.find((d) => d.date === '2026-12-17')!;
    expect([dec17.trades, dec17.net]).toEqual([23, -146.2]);
    const h4 = a.byHour.find((h) => h.hour === 4)!;
    expect([h4.trades, h4.net]).toEqual([13, -220.26]);
  });
});

describe('rule checks on account 14444972', () => {
  const r = checkRules(trades, DEFAULT_RULES);

  it('checks every trade', () => {
    expect(r.checked).toHaveLength(114);
    expect(r.followed.trades + r.broken.trades).toBe(114);
  });

  it('flags the 34 scratched winners', () => {
    const scratched = r.checked.filter((c) => c.violations.some((v) => v.rule === 'scratchedWinner'));
    expect(scratched).toHaveLength(34);
  });

  it('flags trades past the daily limit', () => {
    const over = r.checked.filter((c) => c.violations.some((v) => v.rule === 'maxTradesPerDay'));
    // 114 trades over 11 days with a 4/day limit
    expect(over.length).toBeGreaterThan(60);
  });
});
