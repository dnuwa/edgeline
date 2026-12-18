'use client';

import { useState } from 'react';
import { Loading, useApp } from '@/components/AppShell';
import { Card, Field, buttonCls, ghostButtonCls, inputCls } from '@/components/ui';
import { ApiError, api, type Account, type AccountInput } from '@/lib/api';
import { money } from '@/lib/format';

const blank = {
  name: '',
  broker: 'FundedNext',
  login: '',
  platform: 'mt5' as Account['platform'],
  currency: 'USD',
  startingBalance: '5000',
  serverUtcOffsetHours: '2',
  profitTarget: '',
  dailyLossLimit: '',
  maxLossLimit: '',
};
type Form = typeof blank;

const toForm = (a: Account): Form => ({
  name: a.name,
  broker: a.broker,
  login: a.login ?? '',
  platform: a.platform,
  currency: a.currency,
  startingBalance: String(a.startingBalance),
  serverUtcOffsetHours: String(a.serverUtcOffsetMinutes / 60),
  profitTarget: a.profitTarget?.toString() ?? '',
  dailyLossLimit: a.dailyLossLimit?.toString() ?? '',
  maxLossLimit: a.maxLossLimit?.toString() ?? '',
});

const fromForm = (f: Form): AccountInput => ({
  name: f.name,
  broker: f.broker,
  login: f.login || null,
  platform: f.platform,
  currency: f.currency,
  startingBalance: Number(f.startingBalance),
  serverUtcOffsetMinutes: Math.round(Number(f.serverUtcOffsetHours) * 60),
  profitTarget: f.profitTarget ? Number(f.profitTarget) : null,
  dailyLossLimit: f.dailyLossLimit ? Number(f.dailyLossLimit) : null,
  maxLossLimit: f.maxLossLimit ? Number(f.maxLossLimit) : null,
});

export default function AccountsPage() {
  const { ready, accounts, reloadAccounts, selectAccount } = useApp();
  const [chosen, setEditing] = useState<Account | 'new' | null>(null);
  // With no accounts yet, open the new-account form straight away.
  const editing = chosen ?? (ready && accounts.length === 0 ? 'new' : null);

  if (!ready) return <Loading />;

  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Accounts</h1>
        {editing === null && (
          <button className={buttonCls} onClick={() => setEditing('new')}>
            Add account
          </button>
        )}
      </div>

      {editing && (
        <AccountForm
          initial={editing === 'new' ? blank : toForm(editing)}
          title={editing === 'new' ? 'New account' : `Edit ${editing.name}`}
          onCancel={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') {
              const a = await api.createAccount(input);
              selectAccount(a.id);
            } else {
              await api.updateAccount(editing.id, input);
            }
            await reloadAccounts();
            setEditing(null);
          }}
        />
      )}

      {accounts.map((a) => (
        <AccountCard key={a.id} a={a} onEdit={() => setEditing(a)} onDeleted={reloadAccounts} />
      ))}
    </div>
  );
}

function AccountCard({ a, onEdit, onDeleted }: { a: Account; onEdit: () => void; onDeleted: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const offset = a.serverUtcOffsetMinutes / 60;

  async function newKey() {
    if (!window.confirm('Create a new add-on key? Any add-on using the old key will stop sending trades.')) return;
    setBusy(true);
    try {
      setKey((await api.newIngestKey(a.id)).key);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!window.confirm(`Delete ${a.name} and all its trades? This can't be undone.`)) return;
    await api.deleteAccount(a.id);
    onDeleted();
  }

  return (
    <Card title={a.name}>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <D label="Broker" v={`${a.broker}${a.login ? ` · ${a.login}` : ''}`} />
        <D label="Starting balance" v={money(a.startingBalance, { currency: a.currency })} />
        <D label="Server time" v={`UTC${offset >= 0 ? '+' : ''}${offset}`} />
        <D label="Platform" v={a.platform.toUpperCase()} />
        <D label="Profit target" v={money(a.profitTarget)} />
        <D label="Daily loss limit" v={money(a.dailyLossLimit)} />
        <D label="Max loss limit" v={money(a.maxLossLimit)} />
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={ghostButtonCls} onClick={onEdit}>Edit</button>
        {a.platform !== 'other' && (
          <button className={ghostButtonCls} onClick={newKey} disabled={busy}>
            {busy ? 'Creating…' : 'Create MT5 add-on key'}
          </button>
        )}
        <button className={`${ghostButtonCls} hover:border-rose-500 hover:text-rose-300`} onClick={remove}>
          Delete
        </button>
      </div>
      {key && (
        <div className="mt-3 rounded-md border border-amber-700 bg-amber-950/50 p-3 text-sm">
          <p className="mb-2 text-amber-200">
            Copy this key into the add-on&apos;s <code>IngestKey</code> setting now. It won&apos;t be shown again.
          </p>
          <code className="block break-all rounded bg-slate-950 p-2 text-slate-100">{key}</code>
          <button className="mt-2 text-xs text-slate-300 underline" onClick={() => navigator.clipboard?.writeText(key)}>
            Copy
          </button>
        </div>
      )}
    </Card>
  );
}

function D({ label, v }: { label: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-200">{v}</dd>
    </div>
  );
}

function AccountForm({
  initial,
  title,
  onSave,
  onCancel,
}: {
  initial: Form;
  title: string;
  onSave: (a: AccountInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave(fromForm(f));
    } catch (err) {
      const e2 = err as ApiError;
      setError(e2.issues?.map((i) => `${i.path}: ${i.message}`).join('; ') || e2.message);
      setBusy(false);
    }
  }

  return (
    <Card title={title}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" hint="e.g. Stellar Lite 5K Phase 2">
          <input className={inputCls} required value={f.name} onChange={set('name')} />
        </Field>
        <Field label="Broker or prop firm">
          <input className={inputCls} required value={f.broker} onChange={set('broker')} />
        </Field>
        <Field label="Login number (optional)">
          <input className={inputCls} value={f.login} onChange={set('login')} />
        </Field>
        <Field label="Platform">
          <select className={inputCls} value={f.platform} onChange={set('platform')}>
            <option value="mt5">MT5</option>
            <option value="mt4">MT4</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Starting balance">
          <input className={inputCls} type="number" step="0.01" min="0" required value={f.startingBalance} onChange={set('startingBalance')} />
        </Field>
        <Field label="Currency">
          <input className={inputCls} maxLength={3} required value={f.currency} onChange={set('currency')} />
        </Field>
        <Field label="Broker server time (hours from UTC)" hint="Most MT5 brokers use +2 in winter, +3 in summer.">
          <input className={inputCls} type="number" step="0.5" min="-12" max="14" required value={f.serverUtcOffsetHours} onChange={set('serverUtcOffsetHours')} />
        </Field>
        <Field label="Profit target (optional)">
          <input className={inputCls} type="number" step="0.01" min="0" value={f.profitTarget} onChange={set('profitTarget')} />
        </Field>
        <Field label="Daily loss limit (optional)">
          <input className={inputCls} type="number" step="0.01" min="0" value={f.dailyLossLimit} onChange={set('dailyLossLimit')} />
        </Field>
        <Field label="Max loss limit (optional)">
          <input className={inputCls} type="number" step="0.01" min="0" value={f.maxLossLimit} onChange={set('maxLossLimit')} />
        </Field>
        {error && <p className="text-sm text-rose-300 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className={buttonCls} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className={ghostButtonCls} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </Card>
  );
}
