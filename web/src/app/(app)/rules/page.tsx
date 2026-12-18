'use client';

import { useState } from 'react';
import { useApp } from '@/components/AppShell';
import { Card, Field, buttonCls, inputCls } from '@/components/ui';
import { api, type Rules, type SessionKey } from '@/lib/api';
import { SESSION_NAMES, sessionHours } from '@/lib/format';

const SESSIONS = Object.keys(SESSION_NAMES) as SessionKey[];

export default function RulesPage() {
  const { rules, setRules } = useApp();
  // Edits live in a draft; until the first edit, show the saved rules.
  const [draft, setR] = useState<Rules | null>(null);
  const r = draft ?? rules;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!r) return <p className="text-slate-400">Loading…</p>;

  const num = (k: keyof Rules) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setR({ ...r, [k]: e.target.value === '' ? null : Number(e.target.value) });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!r) return;
    setBusy(true);
    setMsg(null);
    try {
      const saved = await api.saveRules(r);
      setRules(saved);
      setMsg({ ok: true, text: 'Saved. Trades are re-checked against these rules everywhere.' });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Your trading rules</h1>
      <p className="text-sm text-slate-400">Leave a number empty to switch that rule off.</p>

      <Card title="Limits">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Max trades per day">
            <input className={inputCls} type="number" min="1" value={r.maxTradesPerDay ?? ''} onChange={num('maxTradesPerDay')} />
          </Field>
          <Field label="Stop after this many losses in a row">
            <input className={inputCls} type="number" min="1" value={r.stopAfterConsecutiveLosses ?? ''} onChange={num('stopAfterConsecutiveLosses')} />
          </Field>
          <Field label="Wait after a loss (minutes)">
            <input className={inputCls} type="number" min="1" value={r.cooldownAfterLossMinutes ?? ''} onChange={num('cooldownAfterLossMinutes')} />
          </Field>
          <Field label="Don't close a winner for less than ($)">
            <input className={inputCls} type="number" min="0" step="0.5" value={r.minWinToClose ?? ''} onChange={num('minWinToClose')} />
          </Field>
        </div>
      </Card>

      <Card title="When not to trade">
        <Field label="Your time zone" hint="Used for days, hours and session times.">
          <input className={inputCls} value={r.timeZone} onChange={(e) => setR({ ...r, timeZone: e.target.value })} />
        </Field>
        <fieldset className="mt-4">
          <legend className="mb-2 text-sm text-slate-300">Blocked sessions</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {SESSIONS.map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={r.blockedSessions.includes(s)}
                  onChange={(e) =>
                    setR({
                      ...r,
                      blockedSessions: e.target.checked ? [...r.blockedSessions, s] : r.blockedSessions.filter((x) => x !== s),
                    })
                  }
                />
                {SESSION_NAMES[s]} <span className="text-slate-500">{sessionHours(s, r.timeZone)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-4">
          <legend className="mb-2 text-sm text-slate-300">Blocked hours (tap to toggle)</legend>
          <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
            {Array.from({ length: 24 }, (_, h) => {
              const on = r.blockedHours.includes(h);
              return (
                <button
                  type="button"
                  key={h}
                  aria-pressed={on}
                  onClick={() =>
                    setR({ ...r, blockedHours: on ? r.blockedHours.filter((x) => x !== h) : [...r.blockedHours, h].sort((a, b) => a - b) })
                  }
                  className={`rounded py-1.5 text-xs tabular-nums ${on ? 'bg-rose-700 text-white' : 'bg-slate-800 text-slate-400'}`}
                >
                  {String(h).padStart(2, '0')}
                </button>
              );
            })}
          </div>
        </fieldset>
      </Card>

      {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{msg.text}</p>}
      <button className={buttonCls} disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button>
    </form>
  );
}
