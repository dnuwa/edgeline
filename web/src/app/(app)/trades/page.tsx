'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { NeedAccount, useApp } from '@/components/AppShell';
import { ghostButtonCls, inputCls } from '@/components/ui';
import { api, type TradeRow } from '@/lib/api';
import { SESSION_NAMES, dateTime, duration, money, pnlClass } from '@/lib/format';

export default function TradesPage() {
  const { account, accounts, timeZone } = useApp();
  const [trades, setTrades] = useState<TradeRow[] | null>(null);
  const [onlyBroken, setOnlyBroken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!account) return;
    api.trades(account.id).then(setTrades).catch((e) => setError(e.message));
  }, [account]);
  useEffect(load, [load]);

  const shown = useMemo(
    () => (trades ?? []).filter((t) => !onlyBroken || t.violations.length > 0).reverse(),
    [trades, onlyBroken],
  );

  if (!account) return accounts.length ? null : <NeedAccount />;
  if (error) return <p className="text-rose-300">{error}</p>;
  if (!trades) return <p className="text-slate-400">Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Trades</h1>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={onlyBroken} onChange={(e) => setOnlyBroken(e.target.checked)} />
          Only trades that broke a rule
        </label>
      </div>
      <p className="text-sm text-slate-400">
        {trades.length} trades, newest first. Times are {timeZone.replace('_', ' ')}.
      </p>
      <div className="space-y-2">
        {shown.map((t) => (
          <TradeItem key={t.id} t={t} timeZone={timeZone} onChange={load} />
        ))}
        {shown.length === 0 && <p className="text-slate-400">Nothing to show.</p>}
      </div>
    </div>
  );
}

function TradeItem({ t, timeZone, onChange }: { t: TradeRow; timeZone: string; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(t.note ?? '');
  const [busy, setBusy] = useState(false);

  async function saveNote() {
    setBusy(true);
    await api.updateTrade(t.id, { note: note || null }).catch((e) => alertLater(e.message));
    setBusy(false);
    setEditing(false);
    onChange();
  }
  async function remove() {
    if (!window.confirm(`Delete this ${t.symbol} trade? This can't be undone.`)) return;
    setBusy(true);
    await api.deleteTrade(t.id).catch((e) => alertLater(e.message));
    onChange();
  }

  return (
    <article className="rounded-lg border border-slate-800 bg-slate-900 p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className={`w-24 font-semibold tabular-nums ${pnlClass(t.net)}`}>{money(t.net, { sign: true })}</span>
        <span className="font-medium">{t.symbol}</span>
        <span className={`rounded px-1.5 text-xs uppercase ${t.side === 'buy' ? 'bg-sky-900 text-sky-200' : 'bg-amber-900 text-amber-200'}`}>
          {t.side}
        </span>
        <span className="text-sm text-slate-400">{t.volume} lots</span>
        <span className="text-sm text-slate-300">{dateTime(t.openTime, timeZone)}</span>
        <span className="text-sm text-slate-400">held {duration(t.holdMinutes)}</span>
        <span className="text-sm text-slate-500">{SESSION_NAMES[t.session]}</span>
        <span className="ml-auto text-xs text-slate-500">{t.source}</span>
      </div>
      {t.violations.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {t.violations.map((v) => (
            <li key={v.rule} className="rounded bg-rose-950 px-2 py-0.5 text-xs text-rose-200">
              {v.message}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <div className="mt-2 flex gap-2">
          <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you took it, how it went" />
          <button className={ghostButtonCls} disabled={busy} onClick={saveNote}>Save</button>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-3 text-sm">
          {t.note && <p className="text-slate-300">{t.note}</p>}
          <button className="text-slate-500 hover:text-slate-200" onClick={() => setEditing(true)}>
            {t.note ? 'Edit note' : 'Add note'}
          </button>
          <button className="text-slate-500 hover:text-rose-300" disabled={busy} onClick={remove}>
            Delete
          </button>
        </div>
      )}
    </article>
  );
}

function alertLater(msg: string) {
  setTimeout(() => window.alert(msg), 0);
}
