import Papa from 'papaparse';
import type { Side, Trade } from '../domain/types.js';
import { parseBrokerTime, parseNumber } from './time.js';

/** Accepted header names for each field (compared lowercase, spaces/underscores ignored). */
const ALIASES: Record<string, string[]> = {
  externalId: ['externalid', 'position', 'ticket', 'positionid', 'tradeid', 'id', 'order'],
  symbol: ['symbol', 'instrument', 'pair'],
  side: ['side', 'type', 'direction', 'action'],
  volume: ['volume', 'lots', 'size', 'quantity', 'lot'],
  openTime: ['opentime', 'timeopen', 'opendate', 'entrytime', 'time'],
  closeTime: ['closetime', 'timeclose', 'closedate', 'exittime'],
  openPrice: ['openprice', 'priceopen', 'entryprice', 'entry', 'open'],
  closePrice: ['closeprice', 'priceclose', 'exitprice', 'exit', 'close'],
  commission: ['commission', 'commissions', 'fee', 'fees'],
  swap: ['swap', 'swaps', 'rollover'],
  profit: ['profit', 'grossprofit', 'grosspnl', 'pnl', 'net', 'netpnl', 'result'],
  note: ['note', 'notes', 'comment'],
};

const norm = (h: string) => h.toLowerCase().replace(/[\s_\-()/]/g, '');

export interface ImportResult {
  trades: Trade[];
  errors: { row: number; message: string }[];
}

export function parseSide(raw: string): Side {
  const s = raw.trim().toLowerCase();
  if (s.startsWith('b') || s === 'long') return 'buy';
  if (s.startsWith('s') || s === 'short') return 'sell';
  throw new Error(`Unknown side "${raw}"`);
}

/**
 * Parses a CSV of closed trades. Column names are matched loosely (see ALIASES), so
 * Edgeline's own export, most broker CSVs and hand-made sheets all work.
 * If only a net P&L column is present it is used as profit with zero commission and swap.
 */
export function parseTradesCsv(
  text: string,
  opts: { accountId: string; serverUtcOffsetMinutes: number },
): ImportResult {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: true,
  });
  const headers = parsed.meta.fields ?? [];
  const col: Partial<Record<keyof typeof ALIASES, string>> = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    const h = names.map((n) => headers.find((x) => norm(x) === n)).find(Boolean);
    if (h) col[field as keyof typeof ALIASES] = h;
  }
  const required = ['symbol', 'side', 'openTime', 'closeTime', 'profit'] as const;
  const missing = required.filter((r) => !col[r]);
  if (missing.length) {
    return { trades: [], errors: [{ row: 0, message: `Missing columns: ${missing.join(', ')}` }] };
  }

  const trades: Trade[] = [];
  const errors: ImportResult['errors'] = [];
  parsed.data.forEach((r, i) => {
    const get = (f: keyof typeof ALIASES) => (col[f] ? r[col[f]!] ?? '' : '');
    try {
      trades.push({
        accountId: opts.accountId,
        externalId: get('externalId') || null,
        symbol: get('symbol').trim().toUpperCase(),
        side: parseSide(get('side')),
        volume: parseNumber(get('volume')),
        openTime: parseBrokerTime(get('openTime'), opts.serverUtcOffsetMinutes),
        closeTime: parseBrokerTime(get('closeTime'), opts.serverUtcOffsetMinutes),
        openPrice: parseNumber(get('openPrice')),
        closePrice: parseNumber(get('closePrice')),
        commission: parseNumber(get('commission')),
        swap: parseNumber(get('swap')),
        profit: parseNumber(get('profit')),
        source: 'upload',
        note: get('note') || null,
      });
    } catch (e) {
      errors.push({ row: i + 2, message: (e as Error).message });
    }
  });
  return { trades, errors };
}
