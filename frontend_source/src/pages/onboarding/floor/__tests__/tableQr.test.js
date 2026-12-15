import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { encodeTablePayload, parseTablePayload, resolveScannedTable, stickerList } from '../tableQr';

const layout = {
  rooms: [{ id: 'in', name: 'פנים', kind: 'inside' }, { id: 'ter', name: 'מרפסת', kind: 'terrace' }],
  tables: [
    { id: 't10', roomId: 'in', code: '10' }, { id: 't2', roomId: 'in', code: '2' },
    { id: 'm1', roomId: 'ter', code: 'מ1' }, { id: 'x', roomId: 'in', code: '' },
  ],
};

/** Render a QR string to RGBA pixels (4 px per module, 4-module quiet zone) and decode it with jsQR. */
function roundTrip(text) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size; const scale = 4; const q = 4; const size = (n + 2 * q) * scale;
  const px = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) {
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const i = (((y + q) * scale + dy) * size + (x + q) * scale + dx) * 4;
      px[i] = px[i + 1] = px[i + 2] = 0;
    }
  }
  return jsQR(px, size, size)?.data ?? null;
}

describe('table QR payload', () => {
  it('encodes ids and the URI-encoded code, nothing else', () => {
    const p = encodeTablePayload({ businessId: 'biz-1', tableId: 'm1', code: 'מ1' });
    expect(p).toBe('ICAFFE-TABLE:1:biz-1:m1:%D7%9E1');
    expect(p).not.toMatch(/https?:|token|key|secret|pin/i);
    expect(parseTablePayload(p)).toEqual({ ok: true, businessId: 'biz-1', tableId: 'm1', code: 'מ1' });
  });
  it('rejects bad input when encoding and parsing', () => {
    expect(() => encodeTablePayload({ businessId: 'a:b', tableId: 't', code: '1' })).toThrow();
    expect(() => encodeTablePayload({ businessId: 'a', tableId: 't', code: ' ' })).toThrow('code_empty');
    expect(parseTablePayload('https://evil.example/t/1').error).toBe('not_a_table_qr');
    expect(parseTablePayload('ICAFFE-TABLE:2:a:b:1').error).toBe('unsupported_version');
    expect(parseTablePayload('ICAFFE-TABLE:1:a/b:t:1').error).toBe('malformed');
    expect(parseTablePayload('ICAFFE-TABLE:1:a:t:%E0%A4%A').error).toBe('malformed');
    expect(parseTablePayload('x'.repeat(400)).error).toBe('too_long');
  });
  it('resolves by id, falls back to the unique code, rejects other businesses and unknown tables', () => {
    expect(resolveScannedTable(encodeTablePayload({ businessId: 'b1', tableId: 'm1', code: 'מ1' }), { businessId: 'b1', layout })).toMatchObject({ ok: true, matchedBy: 'id', table: { id: 'm1' }, room: { id: 'ter' } });
    expect(resolveScannedTable(encodeTablePayload({ businessId: 'b1', tableId: 'old', code: '10' }), { businessId: 'b1', layout })).toMatchObject({ ok: true, matchedBy: 'code', table: { id: 't10' } });
    expect(resolveScannedTable(encodeTablePayload({ businessId: 'b2', tableId: 'm1', code: 'מ1' }), { businessId: 'b1', layout }).error).toBe('other_business');
    expect(resolveScannedTable(encodeTablePayload({ businessId: 'b1', tableId: 'zz', code: '99' }), { businessId: 'b1', layout }).error).toBe('unknown_table');
  });
  it('sticker list: one per named table, ordered by zone then numeric code', () => {
    expect(stickerList(layout, 'b1').map((s) => `${s.zone}/${s.code}`)).toEqual(['פנים/2', 'פנים/10', 'מרפסת/מ1']);
  });
  it('a generated QR decodes back to the same payload (qrcode -> jsQR)', () => {
    for (const s of stickerList(layout, '11111111-1111-1111-1111-111111111111')) {
      expect(roundTrip(s.payload)).toBe(s.payload);
      expect(resolveScannedTable(roundTrip(s.payload), { businessId: '11111111-1111-1111-1111-111111111111', layout }).table.id).toBe(s.tableId);
    }
  });
});
