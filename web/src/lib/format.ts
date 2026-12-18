export const SESSION_NAMES: Record<string, string> = {
  asian: 'Asian',
  london: 'London morning',
  overlap: 'London/NY overlap',
  ny: 'New York afternoon',
  late: 'Late',
};

export const SESSION_UTC: Record<string, [number, number]> = {
  asian: [0, 7],
  london: [7, 12],
  overlap: [12, 16],
  ny: [16, 21],
  late: [21, 24],
};

/** "-$40.04", "+$47.68" */
export function money(n: number | null | undefined, { sign = false, currency = 'USD', decimals = 2 } = {}) {
  if (n == null) return '—';
  const s = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(
    Math.abs(n),
  );
  if (n < 0) return `-${s}`;
  return sign && n > 0 ? `+${s}` : s;
}

export const pct = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n)}%`);

export function duration(min: number) {
  if (min < 60) return `${Math.round(min)}m`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function dateTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

/** Session hours shown in a time zone, e.g. "19:00–00:00". */
export function sessionHours(key: string, timeZone: string) {
  const [a, b] = SESSION_UTC[key] ?? [0, 0];
  const at = (h: number) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
      new Date(Date.UTC(2026, 0, 1, h % 24)),
    );
  return `${at(a)}–${at(b)}`;
}

export const pnlClass = (n: number) => (n > 0 ? 'text-emerald-400' : n < 0 ? 'text-rose-400' : 'text-slate-300');

/** Converts a datetime-local input value in a time zone to an ISO string (UTC). */
export function localInputToIso(value: string, timeZone: string) {
  // Treat the value as UTC first, then correct by the zone's offset at that moment.
  const asUtc = new Date(`${value}:00Z`);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(asUtc);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(asUtc.getTime() - (shown - asUtc.getTime())).toISOString();
}
