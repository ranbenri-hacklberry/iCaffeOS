// Menu file parsing: .xlsx / .xls (SheetJS, already an app dependency) and .csv/.tsv (own tolerant parser).
// Pure functions: they take an ArrayBuffer/Uint8Array so they run the same in the browser and in tests.
import * as XLSX from 'xlsx';
import { clean } from './text.js';

export const LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 3000, maxCols: 60 };

export class MenuFileError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

const bytesOf = (buf) => (buf instanceof Uint8Array ? buf : new Uint8Array(buf));

export function sniffFormat(buf, filename = '') {
  const b = bytesOf(buf);
  if (b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'xlsx';
  if (b.length > 3 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'xls';
  if (/\.(xlsx|xlsm)$/i.test(filename)) return 'xlsx-unknown';
  return 'text';
}

/** Decode CSV bytes. Israeli Excel often saves "CSV" as windows-1255, so fall back when UTF-8 is invalid. */
export function decodeText(buf) {
  const b = bytesOf(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, '');
  } catch { /* not utf-8 */ }
  const tryDec = (enc) => { try { return new TextDecoder(enc).decode(b); } catch { return null; } };
  const he = tryDec('windows-1255');
  if (he && /[\u05D0-\u05EA]/.test(he)) return he;
  const ar = tryDec('windows-1256');
  if (ar && /[\u0627-\u064A]/.test(ar)) return ar;
  return tryDec('windows-1252') || new TextDecoder('utf-8').decode(b);
}

export function detectDelimiter(text) {
  const head = text.split(/\r?\n/).slice(0, 8).join('\n');
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let inQ = false;
  for (const ch of head) {
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ',';
}

/** RFC-4180-ish CSV parser (quotes, escaped quotes, CRLF, embedded newlines). */
export function parseCsv(text, delimiter = detectDelimiter(text)) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQ = false;
  const pushCell = () => { row.push(cell); cell = ''; };
  const pushRow = () => { pushCell(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') inQ = true;
    else if (ch === delimiter) pushCell();
    else if (ch === '\n') pushRow();
    else if (ch === '\r') { if (text[i + 1] === '\n') i++; pushRow(); }
    else cell += ch;
  }
  if (cell !== '' || row.length) pushRow();
  return rows;
}

const isBlank = (v) => v === '' || v === null || v === undefined;
const cellVal = (v) => (typeof v === 'number' ? v : clean(v));

function trimGrid(grid) {
  const rows = grid.map((r) => r.map(cellVal)).filter((r) => r.some((c) => !isBlank(c)));
  let width = 0;
  rows.forEach((r) => { for (let i = r.length - 1; i >= 0; i--) if (!isBlank(r[i])) { width = Math.max(width, i + 1); break; } });
  return rows.map((r) => Array.from({ length: width }, (_, i) => (isBlank(r[i]) ? '' : r[i])));
}

/** Find the header row: skips title rows ("תפריט קפה 2026") that have a single filled cell. */
export function detectHeaderRow(rows) {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const limit = Math.min(rows.length - 1, 15);
  for (let i = 0; i <= limit; i++) {
    const r = rows[i];
    const filled = r.filter((c) => !isBlank(c));
    const textual = filled.filter((c) => typeof c === 'string' && !/^[\d.,\s₪$€%-]+$/.test(c));
    if (filled.length >= 2 && filled.length >= Math.ceil(width * 0.5) && textual.length >= Math.ceil(filled.length * 0.7)) return i;
  }
  return 0;
}

function buildSheet(name, grid, warnings) {
  let rows = trimGrid(grid);
  if (rows.length > LIMITS.maxRows + 1) {
    warnings.push({ code: 'rows_truncated', max: LIMITS.maxRows });
    rows = rows.slice(0, LIMITS.maxRows + 1);
  }
  if (!rows.length) return { name, headerRow: 0, headers: [], rows: [], skippedRows: 0 };
  const headerRow = detectHeaderRow(rows);
  let headers = rows[headerRow].map((h) => String(h ?? ''));
  let body = rows.slice(headerRow + 1);
  if (headers.length > LIMITS.maxCols) {
    warnings.push({ code: 'cols_truncated', max: LIMITS.maxCols });
    headers = headers.slice(0, LIMITS.maxCols);
    body = body.map((r) => r.slice(0, LIMITS.maxCols));
  }
  // drop columns that are empty in header and body
  const keep = headers.map((h, c) => h !== '' || body.some((r) => !isBlank(r[c])));
  headers = headers.filter((_, c) => keep[c]);
  body = body.map((r) => r.filter((_, c) => keep[c]));
  return { name, headerRow, headers, rows: body, skippedRows: headerRow };
}

/**
 * Parse a menu file into sheets. Throws MenuFileError for too-large / unreadable / empty files.
 * @returns {{ format: string, sheets: Array<{name,headers,rows,headerRow,skippedRows}>, warnings: any[] }}
 */
export function parseMenuBuffer(buf, filename = '') {
  const b = bytesOf(buf);
  if (b.length > LIMITS.maxBytes) throw new MenuFileError('too_large', `File is larger than ${LIMITS.maxBytes} bytes`);
  if (!b.length) throw new MenuFileError('empty', 'Empty file');
  const warnings = [];
  const format = sniffFormat(b, filename);
  let sheets = [];
  if (format === 'text') {
    if (/\.(xlsx|xls|xlsm|pdf|docx?|png|jpe?g)$/i.test(filename)) throw new MenuFileError('unsupported', 'Unsupported file type');
    const text = decodeText(b);
    const sheet = buildSheet('CSV', parseCsv(text), warnings);
    sheets = [sheet];
  } else {
    let wb;
    try {
      wb = XLSX.read(b, { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false, sheetRows: LIMITS.maxRows + 20 });
    } catch (e) {
      throw new MenuFileError('unreadable', e?.message || 'Cannot read spreadsheet');
    }
    sheets = wb.SheetNames.map((n) => {
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false });
      return buildSheet(n, grid, warnings);
    });
  }
  sheets = sheets.filter((s) => s.headers.length && s.rows.length);
  if (!sheets.length) throw new MenuFileError('empty', 'No table with data was found');
  // most populated sheet first
  sheets.sort((a, b2) => b2.rows.length * b2.headers.length - a.rows.length * a.headers.length);
  return { format, sheets, warnings };
}
