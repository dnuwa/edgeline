import { parse } from 'node-html-parser';
import type { Trade } from '../domain/types.js';
import type { ImportResult } from './csv.js';
import { parseSide } from './csv.js';
import { parseBrokerTime, parseNumber } from './time.js';

const SECTION_TITLES = new Set(['positions', 'orders', 'deals', 'working orders', 'open positions', 'results']);

/** Decodes an uploaded file, handling the UTF-16LE encoding MT5 uses for HTML reports. */
export function decodeUpload(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString('utf16le');
  // UTF-16LE without BOM: every other byte is zero in ASCII text
  if (buf.length > 4 && buf[1] === 0 && buf[3] === 0) return buf.toString('utf16le');
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

export const looksLikeMt5Report = (text: string) =>
  /<html/i.test(text) && /Positions/.test(text) && /(Trade History Report|Report)/i.test(text);

/**
 * Parses the "Positions" table of an MT5 Trade History Report (Toolbox > History >
 * right-click > Report > HTML). Each row there is one closed position with open and
 * close time, which is exactly what Edgeline stores.
 */
export function parseMt5Report(
  html: string,
  opts: { accountId: string; serverUtcOffsetMinutes: number },
): ImportResult {
  const root = parse(html);
  const rows = root.querySelectorAll('tr').map((tr) =>
    tr
      .querySelectorAll('td, th')
      .filter((c) => !/\bhidden\b/.test(c.getAttribute('class') ?? ''))
      .map((c) => c.text.replace(/\u00a0/g, ' ').trim()),
  );

  const start = rows.findIndex((r) => r.filter(Boolean).length === 1 && r.find(Boolean)!.toLowerCase() === 'positions');
  if (start < 0) return { trades: [], errors: [{ row: 0, message: 'No "Positions" section found in this report' }] };

  const header = rows[start + 1].map((h) => h.toLowerCase());
  const idx = (name: string, nth = 0) => {
    let seen = -1;
    return header.findIndex((h) => h === name && ++seen === nth);
  };
  const c = {
    openTime: idx('time', 0),
    position: idx('position'),
    symbol: idx('symbol'),
    type: idx('type'),
    volume: idx('volume'),
    openPrice: idx('price', 0),
    closeTime: idx('time', 1),
    closePrice: idx('price', 1),
    commission: idx('commission'),
    swap: idx('swap'),
    profit: idx('profit'),
  };
  const missing = Object.entries(c).filter(([k, v]) => v < 0 && k !== 'commission' && k !== 'swap');
  if (missing.length) {
    return {
      trades: [],
      errors: [{ row: start + 2, message: `Positions table is missing: ${missing.map(([k]) => k).join(', ')}` }],
    };
  }

  const trades: Trade[] = [];
  const errors: ImportResult['errors'] = [];
  for (let i = start + 2; i < rows.length; i++) {
    const r = rows[i];
    const filled = r.filter(Boolean);
    if (filled.length === 0) break;
    if (filled.length === 1 && SECTION_TITLES.has(filled[0].toLowerCase())) break;
    if (r.length < header.length - 1) continue; // sub-total or spacer rows
    try {
      const type = r[c.type].toLowerCase();
      if (!type.startsWith('buy') && !type.startsWith('sell')) continue; // balance/credit rows
      // Volume may be shown as "0.03" or "0.03 / 0.03"
      const volume = parseNumber(r[c.volume].split('/')[0]);
      trades.push({
        accountId: opts.accountId,
        externalId: r[c.position] || null,
        symbol: r[c.symbol].toUpperCase(),
        side: parseSide(type),
        volume,
        openTime: parseBrokerTime(r[c.openTime], opts.serverUtcOffsetMinutes),
        closeTime: parseBrokerTime(r[c.closeTime], opts.serverUtcOffsetMinutes),
        openPrice: parseNumber(r[c.openPrice]),
        closePrice: parseNumber(r[c.closePrice]),
        commission: c.commission >= 0 ? parseNumber(r[c.commission]) : 0,
        swap: c.swap >= 0 ? parseNumber(r[c.swap]) : 0,
        profit: parseNumber(r[c.profit]),
        source: 'upload',
      });
    } catch (e) {
      errors.push({ row: i + 1, message: (e as Error).message });
    }
  }
  return { trades, errors };
}
