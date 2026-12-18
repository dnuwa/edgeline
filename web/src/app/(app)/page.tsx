'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { NeedAccount, useApp } from '@/components/AppShell';
import { BalanceChart, DailyBars, PnlBars } from '@/components/charts';
import { Card, Stat } from '@/components/ui';
import { api, type Analysis, type Today } from '@/lib/api';
import { SESSION_NAMES, duration, money, pct, pnlClass, sessionHours } from '@/lib/format';

const RULE_NAMES: Record<string, string> = {
  maxTradesPerDay: 'Over daily trade limit',
  stopAfterConsecutiveLosses: 'Traded after loss streak',
  cooldownAfterLoss: 'Re-entered too soon after a loss',
  blockedSession: 'Traded a blocked session',
  blockedHour: 'Traded a blocked hour',
  scratchedWinner: 'Closed a winner too early',
};

export default function Dashboard() {
  const { account, accounts, timeZone } = useApp();
  const [data, setData] = useState<{ a: Analysis; t: Today } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    let live = true;
    const load = () =>
      Promise.all([api.analysis(account.id), api.today(account.id)])
        .then(([a, t]) => live && (setData({ a, t }), setError(null)))
        .catch((e) => live && setError(e.message));
    load();
    const timer = setInterval(load, 60_000); // keep "today" fresh while open
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [account]);

  if (!account) return accounts.length ? null : <NeedAccount />;
  if (error) return <p className="text-rose-300">{error}</p>;
  if (!data) return <p className="text-slate-400">Loading…</p>;

  const { a, t } = data;
  const s = a.summary;
  const target = account.profitTarget ? account.startingBalance + account.profitTarget : null;
  const floor = account.maxLossLimit ? account.startingBalance - account.maxLossLimit : null;

  if (s.trades === 0) {
    return (
      <div className="space-y-4">
        <TodayCard t={t} />
        <Card title="No trades yet">
          <p className="text-sm text-slate-300">
            <Link className="text-emerald-400 underline" href="/import">Import a file</Link>,{' '}
            <Link className="text-emerald-400 underline" href="/trades/new">add a trade</Link>, or connect the MT5
            add-on from <Link className="text-emerald-400 underline" href="/accounts">Accounts</Link>.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <TodayCard t={t} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Net P&L" value={money(s.net, { sign: true })} tone={pnlClass(s.net)} hint={`${s.trades} trades, ${s.tradingDays} days`} />
        <Stat label="Win rate" value={pct(s.winRate)} hint={`${s.wins} wins / ${s.losses} losses`} />
        <Stat
          label="Avg win / avg loss"
          value={`${money(s.avgWin)} / ${money(-s.avgLoss)}`}
          hint={s.breakevenPayoff ? `Need ${s.breakevenPayoff.toFixed(2)}× to break even, have ${s.payoff?.toFixed(2)}×` : undefined}
          tone={s.payoff != null && s.breakevenPayoff != null && s.payoff < s.breakevenPayoff ? 'text-rose-400' : undefined}
        />
        <Stat label="Profit factor" value={s.profitFactor?.toFixed(2) ?? '—'} hint={`Max losing streak ${s.maxLossStreak}`} />
      </div>

      <Card title="Balance after each trade">
        <BalanceChart points={a.equity} start={s.startingBalance} target={target} floor={floor} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Net P&L by how long you held">
          <PnlBars rows={a.byHold.map((h) => ({ label: h.name, sub: `${h.trades} trades`, net: h.net, detail: `${pct(h.winRate)} win rate` }))} />
          <p className="mt-2 text-xs text-slate-400">
            Median hold: winners {s.medianHoldWinMin != null ? duration(s.medianHoldWinMin) : '—'}, losers{' '}
            {s.medianHoldLossMin != null ? duration(s.medianHoldLossMin) : '—'}.
          </p>
        </Card>

        <Card title={`Net P&L by session (${timeZone.split('/').pop()?.replace('_', ' ')} time)`}>
          <PnlBars
            rows={a.bySession
              .filter((x) => x.trades > 0)
              .map((x) => ({
                label: SESSION_NAMES[x.key],
                sub: `${sessionHours(x.key, timeZone)} · ${x.trades} trades`,
                net: x.net,
                detail: `win ${money(x.avgWin, { decimals: 0 })} / loss ${money(-x.avgLoss, { decimals: 0 })}`,
              }))}
          />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Wins and losses">
          <ul className="space-y-2 text-sm">
            <Row label={`Wins under ${money(a.winLoss.scratchWins.below)} (scratched)`} count={a.winLoss.scratchWins.count} total={a.winLoss.scratchWins.total} />
            <Row label={`Wins of ${money(a.winLoss.runnerWins.atLeast)}+ (runners)`} count={a.winLoss.runnerWins.count} total={a.winLoss.runnerWins.total} />
            <Row label={`Losses of ${money(a.winLoss.bigLosses.atLeast)}+`} count={a.winLoss.bigLosses.count} total={a.winLoss.bigLosses.total} />
            <Row label={`Opened within ${a.reentries.minutes} min of a loss`} count={a.reentries.count} total={a.reentries.net} />
          </ul>
        </Card>

        <Card title="Did following the rules pay?">
          <div className="mb-3 grid grid-cols-2 gap-3">
            <Stat label="Rules followed" value={money(a.rules.followed.net, { sign: true })} tone={pnlClass(a.rules.followed.net)} hint={`${a.rules.followed.trades} trades, ${pct(a.rules.followed.winRate)} win rate`} />
            <Stat label="Rules broken" value={money(a.rules.broken.net, { sign: true })} tone={pnlClass(a.rules.broken.net)} hint={`${a.rules.broken.trades} trades, ${pct(a.rules.broken.winRate)} win rate`} />
          </div>
          <ul className="space-y-1 text-sm">
            {[...a.rules.byRule]
              .sort((x, y) => x.net - y.net)
              .map((r) => (
                <li key={r.rule} className="flex justify-between gap-2">
                  <span className="text-slate-300">{RULE_NAMES[r.rule] ?? r.rule} ({r.trades})</span>
                  <span className={`tabular-nums ${pnlClass(r.net)}`}>{money(r.net, { sign: true })}</span>
                </li>
              ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">A trade can break more than one rule, so rule rows overlap.</p>
        </Card>
      </div>

      <Card title="Daily results">
        <DailyBars
          rows={a.byDay.map((d) => ({ label: d.date.slice(5).replace('-', '/'), net: d.net, trades: d.trades }))}
          dailyLimit={account.dailyLossLimit}
        />
      </Card>
    </div>
  );
}

function TodayCard({ t }: { t: Today }) {
  return (
    <section
      className={`rounded-xl border p-4 ${t.canTrade ? 'border-emerald-800 bg-emerald-950/40' : 'border-rose-800 bg-rose-950/40'}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`text-lg font-semibold ${t.canTrade ? 'text-emerald-300' : 'text-rose-300'}`}>
          {t.canTrade ? 'Clear to trade' : 'Hold off'}
        </h2>
        <span className="text-sm text-slate-400">Now: {SESSION_NAMES[t.session]}</span>
      </div>
      {t.blocks.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-sm text-rose-200">
          {t.blocks.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        <Item label="Trades today" value={`${t.tradesToday}${t.maxTradesPerDay ? ` / ${t.maxTradesPerDay}` : ''}`} />
        <Item label="Today's P&L" value={money(t.dailyPnl, { sign: true })} tone={pnlClass(t.dailyPnl)} />
        <Item label="Daily loss room" value={money(t.dailyLossRemaining)} />
        <Item label="To target" value={t.toTarget != null ? money(Math.max(t.toTarget, 0)) : '—'} />
        <Item label="Max loss room" value={money(t.maxLossRoom)} />
      </dl>
    </section>
  );
}

function Item({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className={`font-medium tabular-nums ${tone ?? 'text-slate-100'}`}>{value}</dd>
    </div>
  );
}

function Row({ label, count, total }: { label: string; count: number; total: number }) {
  return (
    <li className="flex justify-between gap-2">
      <span className="text-slate-300">
        {label} <span className="text-slate-500">({count})</span>
      </span>
      <span className={`tabular-nums ${pnlClass(total)}`}>{money(total, { sign: true })}</span>
    </li>
  );
}
