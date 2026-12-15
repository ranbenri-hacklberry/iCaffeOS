/**
 * Table QR stickers (Chapter 10 seating). Pure helpers, no network.
 *
 * Payload (plain text, no secrets, no URL):  ICAFFE-TABLE:1:<businessId>:<tableId>:<code>
 *  - businessId / tableId are opaque ids from the registry (letters, digits, "_" and "-").
 *  - code is the business's own table number/name, URI-encoded (Hebrew allowed).
 * A sticker only says WHICH table it is. Scanning it inside the waiter app opens that table;
 * it grants nothing on its own (the app still needs a signed-in staff session), and a sticker
 * of another business is rejected.
 */
export const QR_PREFIX = 'ICAFFE-TABLE';
export const QR_VERSION = '1';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function encodeTablePayload({ businessId, tableId, code }) {
  if (!ID_RE.test(String(businessId || ''))) throw new Error('bad_business_id');
  if (!ID_RE.test(String(tableId || ''))) throw new Error('bad_table_id');
  const c = String(code || '').trim();
  if (!c) throw new Error('code_empty');
  return `${QR_PREFIX}:${QR_VERSION}:${businessId}:${tableId}:${encodeURIComponent(c)}`;
}

/** Parse a scanned string. Returns { ok, businessId, tableId, code } or { ok:false, error }. */
export function parseTablePayload(text) {
  const s = String(text || '').trim();
  if (s.length > 300) return { ok: false, error: 'too_long' };
  const parts = s.split(':');
  if (parts.length !== 5 || parts[0] !== QR_PREFIX) return { ok: false, error: 'not_a_table_qr' };
  if (parts[1] !== QR_VERSION) return { ok: false, error: 'unsupported_version' };
  const [, , businessId, tableId, enc] = parts;
  if (!ID_RE.test(businessId) || !ID_RE.test(tableId)) return { ok: false, error: 'malformed' };
  let code;
  try { code = decodeURIComponent(enc); } catch { return { ok: false, error: 'malformed' }; }
  if (!code) return { ok: false, error: 'malformed' };
  return { ok: true, businessId, tableId, code };
}

/**
 * Resolve a scan against the current business layout.
 * Match by table id first; if the table was re-created, fall back to the (unique) code.
 */
export function resolveScannedTable(text, { businessId, layout }) {
  const p = parseTablePayload(text);
  if (!p.ok) return p;
  if (p.businessId !== String(businessId)) return { ok: false, error: 'other_business' };
  const tables = layout?.tables || [];
  const byId = tables.find((t) => t.id === p.tableId);
  const table = byId || tables.find((t) => String(t.code).trim().toLowerCase() === p.code.toLowerCase());
  if (!table) return { ok: false, error: 'unknown_table' };
  const room = (layout.rooms || []).find((r) => r.id === table.roomId) || null;
  return { ok: true, table, room, matchedBy: byId ? 'id' : 'code' };
}

/** One sticker per table, ordered by zone then natural code order. */
export function stickerList(layout, businessId) {
  const rooms = layout?.rooms || [];
  const order = new Map(rooms.map((r, i) => [r.id, i]));
  return [...(layout?.tables || [])]
    .filter((t) => String(t.code || '').trim())
    .sort((a, b) => (order.get(a.roomId) ?? 99) - (order.get(b.roomId) ?? 99) || String(a.code).localeCompare(String(b.code), 'he', { numeric: true }))
    .map((t) => ({ tableId: t.id, code: String(t.code).trim(), zone: rooms.find((r) => r.id === t.roomId)?.name || '', payload: encodeTablePayload({ businessId, tableId: t.id, code: t.code }) }));
}
