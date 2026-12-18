import { describe, expect, it } from 'vitest';
import { parseTradesCsv } from './csv.js';
import { decodeUpload, parseMt5Report } from './mt5Report.js';
import { parseBrokerTime, parseNumber } from './time.js';

describe('parseBrokerTime', () => {
  it('shifts naive server time to UTC', () => {
    expect(parseBrokerTime('2026.12.18 04:30:49', 120).toISOString()).toBe('2026-12-18T02:30:49.000Z');
    expect(parseBrokerTime('2026-12-18 04:30', 120).toISOString()).toBe('2026-12-18T02:30:00.000Z');
  });
  it('keeps explicit offsets', () => {
    expect(parseBrokerTime('2026-12-18T04:30:00+03:00', 120).toISOString()).toBe('2026-12-18T01:30:00.000Z');
  });
  it('rejects junk', () => {
    expect(() => parseBrokerTime('yesterday', 0)).toThrow();
  });
});

describe('parseNumber', () => {
  it('handles currency and separators', () => {
    expect(parseNumber('-$40.04')).toBe(-40.04);
    expect(parseNumber('3,687.33')).toBe(3687.33);
    expect(parseNumber('1 234.5')).toBe(1234.5);
    expect(parseNumber('')).toBe(0);
  });
});

describe('parseTradesCsv', () => {
  it('reports missing columns', () => {
    const r = parseTradesCsv('Symbol,Profit\nXAUUSD,5', { accountId: 'a', serverUtcOffsetMinutes: 0 });
    expect(r.trades).toHaveLength(0);
    expect(r.errors[0].message).toMatch(/side/);
  });
  it('reports bad rows and keeps good ones', () => {
    const csv = 'Symbol,Type,Open Time,Close Time,Profit\nxauusd,Buy,2026.12.18 04:30,2026.12.18 06:01,-39.84\nXAUUSD,hold,2026.12.18 04:30,2026.12.18 06:01,1';
    const r = parseTradesCsv(csv, { accountId: 'a', serverUtcOffsetMinutes: 120 });
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ symbol: 'XAUUSD', side: 'buy', profit: -39.84 });
    expect(r.errors).toEqual([{ row: 3, message: 'Unknown side "hold"' }]);
  });
});

describe('parseMt5Report', () => {
  const html = `<html><body><div>Trade History Report</div><table>
    <tr><th colspan="13">Positions</th></tr>
    <tr><td>Time</td><td>Position</td><td>Symbol</td><td>Type</td><td class="hidden">x</td><td>Volume</td><td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>Price</td><td>Commission</td><td>Swap</td><td>Profit</td></tr>
    <tr><td>2026.12.18 04:30:49</td><td>305037726</td><td>XAUUSD</td><td>buy</td><td class="hidden">x</td><td>0.03</td><td>3687.33</td><td></td><td></td><td>2026.12.18 06:01:26</td><td>3674.05</td><td>-0.20</td><td>0.00</td><td>-39.84</td></tr>
    <tr><td>2026.12.18 03:19:42</td><td>305021804</td><td>XAUUSD</td><td>buy</td><td class="hidden">x</td><td>0.03</td><td>3701.84</td><td></td><td></td><td>2026.12.18 04:30:00</td><td>3690.98</td><td>-0.20</td><td>0.00</td><td>-32.58</td></tr>
    <tr><th colspan="13">Orders</th></tr>
    <tr><td>2026.12.18 04:30:49</td><td>1</td><td>XAUUSD</td><td>buy</td></tr>
  </table></body></html>`;

  it('reads the Positions table only', () => {
    const r = parseMt5Report(html, { accountId: 'a', serverUtcOffsetMinutes: 120 });
    expect(r.errors).toEqual([]);
    expect(r.trades).toHaveLength(2);
    expect(r.trades[0]).toMatchObject({
      externalId: '305037726',
      side: 'buy',
      volume: 0.03,
      openPrice: 3687.33,
      closePrice: 3674.05,
      commission: -0.2,
      profit: -39.84,
    });
    expect(r.trades[0].openTime.toISOString()).toBe('2026-12-18T02:30:49.000Z');
  });

  it('decodes UTF-16LE files', () => {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(html, 'utf16le')]);
    expect(decodeUpload(buf)).toBe(html);
  });
});
