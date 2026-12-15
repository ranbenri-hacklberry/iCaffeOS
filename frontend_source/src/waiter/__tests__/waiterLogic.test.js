import { describe, it, expect, afterEach, vi } from 'vitest';
import { memStorage, layout, BIZ } from './fixtures';
import { loadTableOrders, linkTableOrder, releaseTable, tableStatesFrom, applyOrderToTable } from '../waiterTables';
import { extractTablePayload, tableUrl, resolveScan, encodeTablePayload } from '../floor/tableQr';
import { nfcSupport, recordsToTexts, startNfcScan, setNativeNfcBackend } from '../nfc';
import { loadFloorLayout } from '../layoutSource';

describe('table ↔ order links (UI only)', () => {
  it('open order occupies the table, paid order frees it', () => {
    const s = memStorage();
    const t = layout.tables[0];
    applyOrderToTable(BIZ, t, { orderId: 'o1', orderNumber: 12, isPaid: false }, { storage: s });
    expect(loadTableOrders(BIZ, { storage: s })).toHaveProperty('t1');
    expect(tableStatesFrom(layout, loadTableOrders(BIZ, { storage: s }))).toEqual({ t1: 'seated', t2: 'free', t7: 'free' });
    applyOrderToTable(BIZ, t, { orderId: 'o1', isPaid: true }, { storage: s });
    expect(loadTableOrders(BIZ, { storage: s })).toEqual({});
  });
  it('ignores links without an order id; release is idempotent', () => {
    const s = memStorage();
    expect(linkTableOrder(BIZ, { id: 't1', code: '1' }, {}, { storage: s })).toEqual({});
    expect(releaseTable(BIZ, 'nope', { storage: s })).toEqual({});
  });
});

describe('table QR / NFC payloads', () => {
  const payload = encodeTablePayload({ businessId: BIZ, tableId: 't2', code: '2' });
  it('extracts the payload from a URL record or plain text', () => {
    expect(extractTablePayload(payload)).toBe(payload);
    expect(extractTablePayload(tableUrl('https://app.example.com/', { businessId: BIZ, tableId: 't2', code: '2' }))).toBe(payload);
    expect(extractTablePayload('https://x.com/other')).toBe('https://x.com/other');
  });
  it('resolves against the layout, and without one for the same business only', () => {
    expect(resolveScan(payload, { businessId: BIZ, layout })).toMatchObject({ ok: true, table: { id: 't2' } });
    expect(resolveScan(payload, { businessId: BIZ, layout: null })).toMatchObject({ ok: true, table: { id: 't2', code: '2' } });
    expect(resolveScan(payload, { businessId: 'other', layout: null })).toEqual({ ok: false, error: 'other_business' });
    expect(resolveScan('hello', { businessId: BIZ, layout })).toMatchObject({ ok: false });
  });
});

describe('Web NFC feature detection', () => {
  afterEach(() => setNativeNfcBackend(null));
  it('is unsupported without NDEFReader (iOS Safari / WebView)', async () => {
    expect(nfcSupport({}).supported).toBe(false);
    await expect(startNfcScan({ win: {} })).rejects.toMatchObject({ code: 'unsupported' });
  });
  it('is supported with NDEFReader in a secure context and decodes text/url records', async () => {
    let inst;
    class Reader { constructor() { inst = this; } scan = vi.fn(async () => {}); }
    const win = { NDEFReader: Reader, isSecureContext: true };
    expect(nfcSupport(win)).toEqual({ supported: true, kind: 'web' });
    expect(nfcSupport({ NDEFReader: Reader, isSecureContext: false }).supported).toBe(false);
    const got = [];
    const stop = await startNfcScan({ win, onText: (t) => got.push(t) });
    const enc = (s) => new TextEncoder().encode(s);
    inst.onreading({ message: { records: [{ recordType: 'text', data: enc('A') }, { recordType: 'mime', data: enc('x') }, { recordType: 'url', data: enc('https://h/waiter?t=B') }] } });
    expect(got).toEqual(['A', 'https://h/waiter?t=B']);
    expect(recordsToTexts({ records: [] })).toEqual([]);
    expect(typeof stop).toBe('function');
  });
  it('maps NotAllowedError to denied', async () => {
    class Reader { scan = async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); }; }
    await expect(startNfcScan({ win: { NDEFReader: Reader } })).rejects.toMatchObject({ code: 'denied' });
  });
  it('uses a registered native backend (Capacitor wrapper)', async () => {
    const stop = vi.fn();
    setNativeNfcBackend({ start: vi.fn(async () => stop) });
    expect(nfcSupport({})).toEqual({ supported: true, kind: 'native' });
    expect(await startNfcScan({ onText: () => {} })).toBe(stop);
  });
});

describe('layout source', () => {
  it('falls back to the local layout key and returns null when none', async () => {
    const s = memStorage();
    const noFetch = async () => { throw new Error('down'); };
    expect(await loadFloorLayout(BIZ, { fetchImpl: noFetch, storage: s })).toBeNull();
    s.setItem(`icaffeos.floorLayout.v1.${BIZ}`, JSON.stringify(layout));
    expect((await loadFloorLayout(BIZ, { fetchImpl: noFetch, storage: s })).rooms).toHaveLength(2);
  });
});
