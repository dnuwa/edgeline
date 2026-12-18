'use client';

import type { Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type Account, type Rules } from '@/lib/api';
import { supabase } from '@/lib/supabase';

interface Ctx {
  /** True once sign-in is confirmed and accounts have loaded. */
  ready: boolean;
  session: Session | null;
  accounts: Account[];
  account: Account | null;
  selectAccount: (id: string) => void;
  reloadAccounts: () => Promise<void>;
  rules: Rules | null;
  setRules: (r: Rules) => void;
  timeZone: string;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp must be used inside <AppShell>');
  return c;
}

const NAV = [
  { href: '/', label: 'Dashboard' },
  { href: '/trades', label: 'Trades' },
  { href: '/trades/new', label: 'Add trade' },
  { href: '/import', label: 'Import' },
  { href: '/rules', label: 'Rules' },
  { href: '/accounts', label: 'Accounts' },
];

const ACCOUNT_KEY = 'edgeline.account';

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === null) router.replace('/login');
  }, [session, router]);

  const reloadAccounts = useCallback(
    () =>
      api
        .accounts()
        .then((list) => {
          setAccounts(list);
          setAccountId((cur) => {
            const saved = cur ?? safeGet(ACCOUNT_KEY);
            return list.find((a) => a.id === saved)?.id ?? list[0]?.id ?? null;
          });
          setError(null);
        })
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoaded(true)),
    [],
  );

  useEffect(() => {
    if (!session) return;
    reloadAccounts();
    api.rules().then(setRules).catch(() => {});
  }, [session, reloadAccounts]);

  const selectAccount = (id: string) => {
    setAccountId(id);
    safeSet(ACCOUNT_KEY, id);
  };

  // Always render {children}: pages show their own loading state until `ready`.
  // (Next.js validates every page for instant navigation and flags layouts that drop them.)
  const ready = !!session && loaded;
  const account = accounts.find((a) => a.id === accountId) ?? null;

  return (
    <AppCtx.Provider
      value={{
        ready,
        session: session ?? null,
        accounts,
        account,
        selectAccount,
        reloadAccounts,
        rules,
        setRules,
        timeZone: rules?.timeZone ?? 'Africa/Kampala',
      }}
    >
      <header className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="text-lg font-semibold tracking-tight text-slate-100">
            Edge<span className="text-emerald-400">line</span>
          </Link>
          <nav className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto text-sm sm:order-none sm:w-auto">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 ${
                  path === n.href ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {ready && accounts.length > 0 && (
              <select
                aria-label="Account"
                value={accountId ?? ''}
                onChange={(e) => selectAccount(e.target.value)}
                className="max-w-48 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
            {session && (
              <button onClick={() => supabase().auth.signOut()} className="text-sm text-slate-400 hover:text-slate-100">
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {error && <p className="mb-4 rounded-md bg-rose-950 px-3 py-2 text-sm text-rose-200">{error}</p>}
        {children}
      </main>
    </AppCtx.Provider>
  );
}

export function Loading() {
  return <p className="text-slate-400">Loading…</p>;
}

/** For pages that need an account: loading, or a prompt to add the first one. */
export function NoAccount() {
  const { ready } = useApp();
  return ready ? <NeedAccount /> : <Loading />;
}

/** Shown by pages that need an account when none exists yet. */
export function NeedAccount() {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-slate-300">
      <p className="mb-3">Add your first trading account to get started.</p>
      <Link href="/accounts" className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white">
        Add account
      </Link>
    </div>
  );
}

function safeGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}
