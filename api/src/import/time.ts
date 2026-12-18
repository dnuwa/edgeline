/**
 * Parses a broker timestamp into a UTC Date.
 *
 * Accepts ISO strings with an offset or "Z" (used as-is), and naive timestamps like
 * "2026.12.18 04:30:49", "2026-12-18 04:30" or "2026/12/18 04:30:49", which are
 * read as broker server time and shifted by `serverUtcOffsetMinutes`.
 */
export function parseBrokerTime(raw: string, serverUtcOffsetMinutes: number): Date {
  const s = raw.trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const m = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) throw new Error(`Unrecognised time "${raw}"`);
  const [, y, mo, d, h, mi, se] = m;
  const asUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, se ? +se : 0);
  return new Date(asUtc - serverUtcOffsetMinutes * 60000);
}

/** Parses numbers like "1 234.56", "-$40.04", "3,687.33". */
export function parseNumber(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return raw;
  if (raw == null || String(raw).trim() === '') return 0;
  const cleaned = String(raw).replace(/[\s$€£,]/g, '').replace(/\u2212/g, '-');
  const n = Number(cleaned);
  if (Number.isNaN(n)) throw new Error(`Not a number: "${raw}"`);
  return n;
}
