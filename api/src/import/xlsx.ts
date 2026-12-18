import { unzipSync } from 'fflate';

/** True for a ZIP container, which is what .xlsx files are (even when renamed to .csv). */
export const isZip = (buf: Buffer) => buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

/** XML parts are normally UTF-8, but MT5 writes them as UTF-16 with a byte-order mark. */
function xmlText(u8: Uint8Array) {
  const b = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le');
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2)).swap16().toString('utf16le');
  return b.toString('utf8').replace(/^\uFEFF/, '');
}

/** Joins every <t>…</t> inside a fragment (handles rich text runs). */
const textOf = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join('');

/** "AB12" -> 27 (0-based column index) */
function colIndex(ref: string) {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Reads the first worksheet of an .xlsx file into rows of strings.
 * Minimal on purpose: enough for MT5 reports (text, numbers, shared strings).
 */
export function readXlsxRows(buf: Buffer, maxCells = 200_000): string[][] {
  const MAX_UNZIPPED = 50 * 1024 * 1024; // guards against "zip bombs"
  const files = unzipSync(new Uint8Array(buf), {
    filter: (f) => {
      const wanted = f.name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name);
      if (wanted && f.originalSize > MAX_UNZIPPED) throw new Error('Spreadsheet is too large');
      return wanted;
    },
  });
  const sheetName = Object.keys(files)
    .filter((n) => n.startsWith('xl/worksheets/'))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new Error('This Excel file has no worksheet');

  const shared = files['xl/sharedStrings.xml']
    ? [...xmlText(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
    : [];

  const sheet = xmlText(files[sheetName]);
  const rows: string[][] = [];
  let cells = 0;
  for (const rm of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowNum = Number(rm[1].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1);
    const row: string[] = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (++cells > maxCells) throw new Error('Spreadsheet is too large');
      const attrs = cm[1];
      const body = cm[2] ?? '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (type === 's' && v != null) value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textOf(body);
      else if (v != null) value = decodeXml(v);
      row[ref ? colIndex(ref) : row.length] = value;
    }
    rows[rowNum - 1] = Array.from(row, (x) => x ?? '');
  }
  return Array.from(rows, (r) => r ?? []);
}
