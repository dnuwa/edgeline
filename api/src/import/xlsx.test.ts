import { zipSync } from 'fflate';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MemoryRepo } from '../db/memoryRepo.js';
import { createApp } from '../http/app.js';
import { parseMt5Rows } from './mt5Report.js';
import { isZip, readXlsxRows } from './xlsx.js';

/** Builds a minimal .xlsx shaped like MT5's report: shared strings, numbers, and UTF-16 XML parts. */
function mt5Workbook(utf16 = true): Buffer {
  const strings = [
    'Trade History Report', 'Positions', 'Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P',
    'Commission', 'Swap', 'Profit', '2026.12.18 07:16:04', 'XAUUSD', 'buy', '0.03', '2026.12.18 10:48:48', 'Orders',
    'buy stop', '0.03 / 0.03',
  ];
  const s = (i: number) => `<v>${i}</v>`;
  const cell = (ref: string, body: string, t = 's') => `<c r="${ref}" t="${t}">${body}</c>`;
  const num = (ref: string, v: number) => `<c r="${ref}"><v>${v}</v></c>`;
  const sheet = `<?xml version="1.0" encoding="UTF-16"?><worksheet><sheetData>
    <row r="1">${cell('A1', s(0))}</row>
    <row r="6">${cell('A6', s(1))}</row>
    <row r="7">${cell('A7', s(2))}${cell('B7', s(3))}${cell('C7', s(4))}${cell('D7', s(5))}${cell('E7', s(6))}${cell('F7', s(7))}${cell('G7', s(8))}${cell('H7', s(9))}${cell('I7', s(2))}${cell('J7', s(7))}${cell('K7', s(10))}${cell('L7', s(11))}${cell('M7', s(12))}</row>
    <row r="8">${cell('A8', s(13))}${num('B8', 217391109)}${cell('C8', s(14))}${cell('D8', s(15))}${cell('E8', s(16))}${num('F8', 3676.32)}${num('G8', 3666.36)}${num('H8', 3810.12)}${cell('I8', s(17))}${num('J8', 3666.35)}${num('K8', -0.2)}${num('L8', 0)}${num('M8', -29.91)}</row>
    <row r="9">${cell('A9', s(18))}</row>
    <row r="10">${cell('A10', s(13))}${num('B10', 1)}${cell('C10', s(14))}${cell('D10', s(19))}${cell('E10', s(20))}</row>
  </sheetData></worksheet>`;
  const sst = `<?xml version="1.0"?><sst>${strings.map((x) => `<si><t>${x}</t></si>`).join('')}</sst>`;
  const enc = (x: string) =>
    utf16 ? new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(x, 'utf16le')])) : new Uint8Array(Buffer.from(x));
  return Buffer.from(
    zipSync({ 'xl/worksheets/sheet1.xml': enc(sheet), 'xl/sharedStrings.xml': enc(sst), 'xl/workbook.xml': enc('<workbook/>') }),
  );
}

describe('MT5 Excel reports', () => {
  it.each([true, false])('reads the Positions table (UTF-16 parts: %s)', (utf16) => {
    const buf = mt5Workbook(utf16);
    expect(isZip(buf)).toBe(true);
    const r = parseMt5Rows(readXlsxRows(buf), { accountId: 'a', serverUtcOffsetMinutes: 120 });
    expect(r.errors).toEqual([]);
    expect(r.trades).toHaveLength(1); // the Orders row is not a trade
    expect(r.trades[0]).toMatchObject({
      externalId: '217391109',
      symbol: 'XAUUSD',
      side: 'buy',
      volume: 0.03,
      openPrice: 3676.32,
      closePrice: 3666.35,
      commission: -0.2,
      profit: -29.91,
    });
    expect(r.trades[0].openTime.toISOString()).toBe('2026-12-18T05:16:04.000Z');
  });

  it('imports an .xlsx even when it is named .csv', async () => {
    const repo = new MemoryRepo();
    const app = createApp({ repo, verify: async () => ({ userId: 'u' }), corsOrigins: [] });
    const acc = await repo.createAccount('u', {
      name: 'P1',
      broker: 'FundedNext',
      platform: 'mt5',
      currency: 'USD',
      startingBalance: 5000,
      serverUtcOffsetMinutes: 120,
    });
    const r = await request(app)
      .post(`/accounts/${acc.id}/import`)
      .set('Authorization', 'Bearer x')
      .attach('file', mt5Workbook(), 'ReportHistory-123.csv');
    expect(r.body).toMatchObject({ format: 'mt5-xlsx', inserted: 1, errors: [] });
  });

  it('rejects a zip that is not a workbook', async () => {
    expect(() => readXlsxRows(Buffer.from(zipSync({ 'readme.txt': new Uint8Array([65]) })))).toThrow(/no worksheet/);
  });
});
