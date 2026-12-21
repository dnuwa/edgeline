import { supabase } from './supabase';

// Same-origin path; next.config.ts forwards /api/* to the API (see API_URL there).
const BASE = '/api';

export type SessionKey = 'asian' | 'london' | 'overlap' | 'ny' | 'late';

export interface Account {
  id: string;
  name: string;
  broker: string;
  login?: string | null;
  platform: 'mt4' | 'mt5' | 'other';
  currency: string;
  startingBalance: number;
  serverUtcOffsetMinutes: number;
  profitTarget?: number | null;
  dailyLossLimit?: number | null;
  maxLossLimit?: number | null;
}
export type AccountInput = Omit<Account, 'id'>;

export interface Violation {
  rule: string;
  message: string;
}

export interface TradeRow {
  id: string;
  accountId: string;
  externalId?: string | null;
  symbol: string;
  side: 'buy' | 'sell';
  volume: number;
  openTime: string;
  closeTime: string;
  openPrice: number;
  closePrice: number;
  commission: number;
  swap: number;
  profit: number;
  net: number;
  holdMinutes: number;
  session: SessionKey;
  source: 'live' | 'upload' | 'manual';
  note?: string | null;
  violations: Violation[];
}

export interface TradeInput {
  symbol: string;
  side: 'buy' | 'sell';
  volume: number;
  openTime: string;
  closeTime: string;
  openPrice: number;
  closePrice: number;
  commission: number;
  swap: number;
  profit: number;
  note?: string | null;
}

export interface GroupStats {
  trades: number;
  net: number;
  wins: number;
  losses: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number | null;
  bigWins: number;
  bigLosses: number;
}

export interface Analysis {
  summary: GroupStats & {
    startingBalance: number;
    finalBalance: number;
    peakBalance: number;
    maxDrawdown: number;
    maxLossStreak: number;
    tradingDays: number;
    tradesPerDay: number;
    breakevenPayoff: number | null;
    payoff: number | null;
    medianHoldWinMin: number | null;
    medianHoldLossMin: number | null;
  };
  winLoss: {
    scratchWins: { count: number; total: number; below: number };
    runnerWins: { count: number; total: number; atLeast: number };
    bigLosses: { count: number; total: number; atLeast: number };
  };
  reentries: { minutes: number; count: number; net: number };
  bySession: (GroupStats & { key: SessionKey; name: string; startUtc: number; endUtc: number })[];
  byHold: (GroupStats & { key: string; name: string })[];
  byHour: (GroupStats & { hour: number })[];
  bySide: (GroupStats & { side: 'buy' | 'sell' })[];
  byDay: (GroupStats & { date: string })[];
  equity: { n: number; time: string; balance: number }[];
  rules: { followed: GroupStats; broken: GroupStats; byRule: (GroupStats & { rule: string })[] };
}

export interface Today {
  date: string;
  session: SessionKey;
  tradesToday: number;
  maxTradesPerDay: number | null;
  lossStreakToday: number;
  dailyPnl: number;
  dailyLossRemaining: number | null;
  balance: number;
  toTarget: number | null;
  maxLossRoom: number | null;
  cooldownUntil: string | null;
  canTrade: boolean;
  blocks: string[];
}

export interface Rules {
  timeZone: string;
  maxTradesPerDay: number | null;
  stopAfterConsecutiveLosses: number | null;
  cooldownAfterLossMinutes: number | null;
  blockedSessions: SessionKey[];
  blockedHours: number[];
  minWinToClose: number | null;
}

export interface ImportResult {
  format: 'csv' | 'mt5-html' | 'mt5-xlsx';
  inserted: number;
  updated: number;
  errors: { row: number; message: string }[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "Can't reach the Edgeline API. Check your connection.");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.issues);
  return body as T;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  accounts: () => request<Account[]>('/accounts'),
  createAccount: (a: AccountInput) => request<Account>('/accounts', json('POST', a)),
  updateAccount: (id: string, a: Partial<AccountInput>) => request<Account>(`/accounts/${id}`, json('PATCH', a)),
  deleteAccount: (id: string) => request<void>(`/accounts/${id}`, { method: 'DELETE' }),
  newIngestKey: (id: string) => request<{ key: string }>(`/accounts/${id}/ingest-key`, { method: 'POST' }),

  trades: (accountId: string) => request<TradeRow[]>(`/accounts/${accountId}/trades`),
  addTrade: (accountId: string, t: TradeInput) => request<{ ok: true }>(`/accounts/${accountId}/trades`, json('POST', t)),
  updateTrade: (id: string, t: Partial<TradeInput>) => request<TradeRow>(`/trades/${id}`, json('PATCH', t)),
  deleteTrade: (id: string) => request<void>(`/trades/${id}`, { method: 'DELETE' }),
  importFile: (accountId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<ImportResult>(`/accounts/${accountId}/import`, { method: 'POST', body: fd });
  },

  analysis: (accountId: string) => request<Analysis>(`/accounts/${accountId}/analysis`),
  today: (accountId: string) => request<Today>(`/accounts/${accountId}/today`),
  rules: () => request<Rules>('/rules'),
  saveRules: (r: Rules) => request<Rules>('/rules', json('PUT', r)),
};
