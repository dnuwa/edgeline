/**
 * Trading sessions, defined in UTC hours [start, end).
 * Kampala (UTC+3) equivalents: Asian 03-10, London morning 10-15,
 * overlap 15-19, New York afternoon 19-00, late 00-03.
 */
export const SESSIONS = [
  { key: 'asian', name: 'Asian', startUtc: 0, endUtc: 7 },
  { key: 'london', name: 'London morning', startUtc: 7, endUtc: 12 },
  { key: 'overlap', name: 'London/NY overlap', startUtc: 12, endUtc: 16 },
  { key: 'ny', name: 'New York afternoon', startUtc: 16, endUtc: 21 },
  { key: 'late', name: 'Late', startUtc: 21, endUtc: 24 },
] as const;

export type SessionKey = (typeof SESSIONS)[number]['key'];

export function sessionOf(time: Date): SessionKey {
  const h = time.getUTCHours();
  const s = SESSIONS.find((x) => h >= x.startUtc && h < x.endUtc);
  return (s ?? SESSIONS[0]).key;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function partsIn(time: Date, timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(time).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/** Hour of day (0-23) in an IANA time zone such as "Africa/Kampala". */
export const localHour = (time: Date, timeZone: string) => partsIn(time, timeZone).hour;

/** Calendar date (YYYY-MM-DD) in an IANA time zone. */
export const localDate = (time: Date, timeZone: string) => partsIn(time, timeZone).date;
