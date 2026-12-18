'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { NeedAccount, useApp } from '@/components/AppShell';
import { Card, Field, buttonCls, inputCls } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { localInputToIso } from '@/lib/format';

const empty = {
  symbol: 'XAUUSD',
  side: 'buy' as 'buy' | 'sell',
  volume: '0.03',
  openTime: '',
  closeTime: '',
  openPrice: '',
  closePrice: '',
  commission: '0',
  swap: '0',
  profit: '',
  note: '',
};

export default function NewTradePage() {
  const { account, accounts, timeZone } = useApp();
  const router = useRouter();
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!account) return accounts.length ? null : <NeedAccount />;

  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) return;
    setBusy(true);
    setError(null);
    try {
      await api.addTrade(account.id, {
        symbol: f.symbol,
        side: f.side,
        volume: Number(f.volume),
        openTime: localInputToIso(f.openTime, timeZone),
        closeTime: localInputToIso(f.closeTime, timeZone),
        openPrice: Number(f.openPrice || 0),
        closePrice: Number(f.closePrice || 0),
        commission: Number(f.commission || 0),
        swap: Number(f.swap || 0),
        profit: Number(f.profit),
        note: f.note || null,
      });
      router.push('/trades');
    } catch (err) {
      const e2 = err as ApiError;
      setError(e2.issues?.map((i) => `${i.path}: ${i.message}`).join('; ') || e2.message);
      setBusy(false);
    }
  }

  return (
    <Card title={`Add a trade to ${account.name}`} className="max-w-2xl">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Symbol">
          <input className={inputCls} required value={f.symbol} onChange={set('symbol')} />
        </Field>
        <Field label="Direction">
          <select className={inputCls} value={f.side} onChange={set('side')}>
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </select>
        </Field>
        <Field label={`Opened (${timeZone.replace('_', ' ')})`}>
          <input className={inputCls} type="datetime-local" required value={f.openTime} onChange={set('openTime')} />
        </Field>
        <Field label={`Closed (${timeZone.replace('_', ' ')})`}>
          <input className={inputCls} type="datetime-local" required value={f.closeTime} onChange={set('closeTime')} />
        </Field>
        <Field label="Lots">
          <input className={inputCls} type="number" step="0.01" min="0" value={f.volume} onChange={set('volume')} />
        </Field>
        <Field label="Profit before fees" hint="Use a minus sign for a loss, e.g. -39.84">
          <input className={inputCls} type="number" step="0.01" required value={f.profit} onChange={set('profit')} />
        </Field>
        <Field label="Open price">
          <input className={inputCls} type="number" step="any" min="0" value={f.openPrice} onChange={set('openPrice')} />
        </Field>
        <Field label="Close price">
          <input className={inputCls} type="number" step="any" min="0" value={f.closePrice} onChange={set('closePrice')} />
        </Field>
        <Field label="Commission" hint="Usually negative, e.g. -0.20">
          <input className={inputCls} type="number" step="0.01" value={f.commission} onChange={set('commission')} />
        </Field>
        <Field label="Swap">
          <input className={inputCls} type="number" step="0.01" value={f.swap} onChange={set('swap')} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Note (optional)">
            <textarea className={inputCls} rows={2} value={f.note} onChange={set('note')} placeholder="Why you took it, how you felt" />
          </Field>
        </div>
        {error && <p className="text-sm text-rose-300 sm:col-span-2">{error}</p>}
        <div className="sm:col-span-2">
          <button className={buttonCls} disabled={busy}>
            {busy ? 'Saving…' : 'Save trade'}
          </button>
        </div>
      </form>
    </Card>
  );
}
