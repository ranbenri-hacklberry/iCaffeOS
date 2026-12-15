import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, renderHook, act } from '@testing-library/react';
import { planFull, planEqual, planItems, tipAmount, planFor } from '../paymentPlan';
import { registerProvider, getProvider, stubProvider } from '../paymentProviders';
import { normalizeGuestSettings, cleanBase, ensureTableCodes, guestTableUrl, tableIdForCode, codeFromUrl, loadGuestToken, saveGuestToken, newTableCode } from '../guestConfig';
import { applyDraftMessage, pendingDrafts, applyPayment, alertsMe, draftToCart } from '../guestDrafts';
import { draftTotal, stageIndex } from '../guestApi';
import PayPanel from '../PayPanel';
import { useFloorState } from '@/floor/useFloorState';
import { installStorages } from '@/waiter/__tests__/fixtures';

const pay = (o = {}) => ({
  total: 211, balance: 211, equal: null, modes: { full: true, equal: true, items: true },
  units: [{ key: '1#0', name: 'Smash', price: 66, paid: false }, { key: '1#1', name: 'Smash', price: 66, paid: false }, { key: '2#0', name: 'Smoky', price: 79, paid: false }], ...o,
});

describe('payment plans (full / equal / items / tip)', () => {
  it('full = whole balance', () => expect(planFull(pay({ balance: 100 }))).toEqual({ mode: 'full', amount: 100 }));
  it('equal N ways, last share takes the remainder so the total is exact', () => {
    const p1 = planEqual(pay({ total: 145, balance: 145 }), 3);
    expect(p1).toEqual({ mode: 'equal', amount: 48.33, equalN: 3 });
    const last = planEqual(pay({ total: 145, balance: 48.34, equal: { n: 3, paid: 2 } }), 3);
    expect(last.amount).toBe(48.34);
    expect(48.33 * 2 + last.amount).toBeCloseTo(145, 5);
  });
  it('equal is clamped to 2..12', () => { expect(planEqual(pay(), 1).equalN).toBe(2); expect(planEqual(pay(), 99).equalN).toBe(12); });
  it('items: paid units are locked and unknown keys ignored', () => {
    const p = pay(); p.units[0].paid = true;
    expect(planItems(p, ['1#0', '1#1', 'zzz', '1#1'])).toEqual({ mode: 'items', amount: 66, units: ['1#1'] });
  });
  it('tip: presets, custom, never above the amount', () => {
    expect(tipAmount(100, { kind: 'pct', value: 12 })).toBe(12);
    expect(tipAmount(100, { kind: 'custom', value: 7.5 })).toBe(7.5);
    expect(tipAmount(100, { kind: 'custom', value: 500 })).toBe(100);
    expect(tipAmount(100, { kind: 'none' })).toBe(0);
    expect(tipAmount(100, { kind: 'custom', value: -5 })).toBe(0);
  });
  it('planFor dispatches', () => { expect(planFor(pay(), 'items', { selected: ['2#0'] }).amount).toBe(79); expect(planFor(pay(), 'full').mode).toBe('full'); });
});

describe('provider adapter', () => {
  it('stub is test mode, charges nothing real, rejects empty amounts', async () => {
    expect(stubProvider.testMode).toBe(true);
    expect((await stubProvider.pay({ amount: 10, reference: 'd1' })).status).toBe('succeeded');
    expect((await stubProvider.pay({ amount: 0 })).status).toBe('failed');
  });
  it('a real provider plugs in by registration, unknown id falls back to stub', () => {
    registerProvider({ id: 'cardcom', label: 'Cardcom', testMode: false, pay: async () => ({ status: 'succeeded', providerRef: 'c1' }) });
    expect(getProvider('cardcom').label).toBe('Cardcom');
    expect(getProvider('nope')).toBe(stubProvider);
    registerProvider({ id: 'bad' }); expect(getProvider('bad')).toBe(stubProvider);
  });
});

describe('guest config / table QR URL', () => {
  it('defaults are safe: ordering off, session required', () => {
    const s = normalizeGuestSettings(null);
    expect(s).toMatchObject({ enabled: false, payment_enabled: false, require_open_session: true, base_url: '' });
  });
  it('payment needs ordering', () => expect(normalizeGuestSettings({ enabled: false, payment_enabled: true }).payment_enabled).toBe(false));
  it('cleanBase keeps only http(s) origins', () => {
    expect(cleanBase('https://cafe.example.com/')).toBe('https://cafe.example.com');
    expect(cleanBase('javascript:alert(1)')).toBe('');
    expect(cleanBase('not a url')).toBe('');
  });
  it('short external URL <base>/t/<code>; LAN origin is only the fallback', () => {
    const s = ensureTableCodes(normalizeGuestSettings({ enabled: true }), [{ id: 'a' }, { id: 'b' }]);
    expect(s.table_codes.a).toMatch(/^[a-z0-9]{8}$/);
    expect(guestTableUrl(s, { id: 'a' }, 'http://192.168.0.5:4191')).toBe(`http://192.168.0.5:4191/t/${s.table_codes.a}`);
    const pub = { ...s, base_url: 'https://cafe.example.com' };
    expect(guestTableUrl(pub, { id: 'a' }, 'http://192.168.0.5:4191')).toBe(`https://cafe.example.com/t/${s.table_codes.a}`);
    expect(ensureTableCodes(s, [{ id: 'a' }])).toBe(s); // stickers never rotate
  });
  it('codeFromUrl / tableIdForCode round-trip, ignore junk', () => {
    const s = { table_codes: { t7: 'abcd2345' } };
    expect(codeFromUrl('https://x.io/t/ABCD2345')).toBe('abcd2345');
    expect(codeFromUrl('https://x.io/t/ab')).toBeNull();
    expect(codeFromUrl('ICAFFE-TABLE:xyz')).toBeNull();
    expect(tableIdForCode(s, 'abcd2345')).toBe('t7');
    expect(tableIdForCode(s, 'zzzzzzzz')).toBeNull();
  });
  it('newTableCode is 8 unambiguous chars', () => expect(newTableCode()).toMatch(/^[a-hj-km-np-z2-9]{8}$/));
  it('session token lives per code on the phone and can be cleared', () => {
    const storage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; }, removeItem(k) { delete this.m[k]; } };
    saveGuestToken('abcd2345', 'tok', { storage }); expect(loadGuestToken('abcd2345', { storage })).toBe('tok');
    saveGuestToken('abcd2345', '', { storage }); expect(loadGuestToken('abcd2345', { storage })).toBe('');
  });
});

describe('guest drafts store', () => {
  const d = (o = {}) => ({ id: 'd1', code: '3', status: 'draft', createdAt: 10, updatedAt: 10, items: [{ id: '1', name: 'Smash', price: 66, quantity: 2 }], ...o });
  it('last-writer-wins and idempotent', () => {
    const a = applyDraftMessage({}, { t: 'draft', tableId: 't3', draft: d() });
    expect(applyDraftMessage(a, { t: 'draft', tableId: 't3', draft: d() })).toBe(a);
    expect(applyDraftMessage(a, { t: 'draft', tableId: 't3', draft: d({ status: 'cancelled', updatedAt: 5 }) })).toBe(a);
    const c = applyDraftMessage(a, { t: 'draft', tableId: 't3', draft: d({ status: 'confirmed', updatedAt: 20 }) });
    expect(c.t3.status).toBe('confirmed'); expect(pendingDrafts(c)).toHaveLength(0);
    expect(applyDraftMessage(c, { t: 'draft', tableId: 't3', draft: d({ status: 'cancelled', updatedAt: 30 }) })).toEqual({});
  });
  it('payments dedupe by id', () => { const a = applyPayment([], { id: 'p1' }); expect(applyPayment(a, { id: 'p1' })).toBe(a); expect(applyPayment(a, { id: 'p2' })).toHaveLength(2); });
  it('alerts go to the assigned waiter, or everyone when nobody is assigned', () => {
    expect(alertsMe(d(), null, 'w1')).toBe(true);
    expect(alertsMe(d(), { waiter: { id: 'w2' } }, 'w1')).toBe(false);
    expect(alertsMe(d(), { waiter: { id: 'w1' } }, 'w1')).toBe(true);
  });
  it('draftToCart builds POS cart lines', () => {
    const c = draftToCart(d(), 1);
    expect(c[0]).toMatchObject({ id: '1', quantity: 2, price: 66, selectedOptions: [], fromGuest: true });
    expect(draftTotal(d().items)).toBe(132); expect(stageIndex('ready')).toBeGreaterThan(stageIndex('received'));
  });
});

describe('PayPanel', () => {
  const setup = (p = pay()) => { const onPay = vi.fn(async () => {}); render(<PayPanel pay={p} draftId="d1" onPay={onPay} />); return onPay; };
  it('full payment with default 10% tip, via the stub provider', async () => {
    const onPay = setup(pay({ balance: 100, total: 100 }));
    expect(screen.getByTestId('pay-tip').textContent).toContain('10');
    fireEvent.click(screen.getByTestId('pay-btn'));
    await waitFor(() => expect(onPay).toHaveBeenCalled(), { timeout: 3000 });
    expect(onPay.mock.calls[0][0]).toMatchObject({ plan: { mode: 'full', amount: 100 }, tip: 10, provider: 'stub', status: 'succeeded' });
  });
  it('items mode: paid units are disabled/locked, ticking adds the price', () => {
    const p = pay(); p.units[0].paid = true; p.balance = 145;
    setup(p);
    fireEvent.click(screen.getByTestId('pay-mode-items'));
    expect(screen.getByTestId('unit-1#0').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('unit-2#0'));
    expect(screen.getByTestId('pay-amount').textContent).toContain('79');
  });
  it('equal mode stepper changes the share; running split hides the stepper', () => {
    setup(pay({ total: 120, balance: 120 }));
    fireEvent.click(screen.getByTestId('pay-mode-equal'));
    fireEvent.click(screen.getByTestId('equal-plus')); // 3
    expect(screen.getByTestId('equal-n').textContent).toBe('3');
    expect(screen.getByTestId('pay-amount').textContent).toContain('40');
  });
  it('custom tip', () => {
    setup(pay({ balance: 100, total: 100 }));
    fireEvent.change(screen.getByTestId('tip-custom'), { target: { value: '7' } });
    expect(screen.getByTestId('pay-tip').textContent).toContain('7');
  });
  it('a mode the server disallows is disabled (e.g. items after an equal split began)', () => {
    setup(pay({ modes: { full: true, equal: true, items: false } }));
    expect(screen.getByTestId('pay-mode-items').disabled).toBe(true);
  });
});

describe('waiter/host alerts for guest drafts and payments (live, no refresh)', () => {
  const fakeNet = () => { const peers = []; return () => { const subs = new Set(); const me = { subs }; peers.push(me); return { publish: (m) => peers.forEach((p) => { if (p !== me) p.subs.forEach((f) => f({ ...m, from: m.from || 'x' })); }), subscribe: (f) => { subs.add(f); return () => subs.delete(f); }, close: () => {} }; }; };
  it('draft → violet alert + table seated; partial vs 100% payment alerts differ; 100% marks table dirty/paid', () => {
    installStorages();
    const make = fakeNet();
    const guestServer = make(); // stands in for the DB trigger → realtime
    const waiter = renderHook(() => useFloorState('b1', { join: make }));
    act(() => guestServer.publish({ t: 'draft', tableId: 't3', ts: 1, draft: { id: 'd1', tableId: 't3', code: '3', status: 'draft', createdAt: 1, updatedAt: 1, items: [{ id: '1', name: 'Smash', price: 66, quantity: 2 }] } }));
    expect(waiter.result.current.alerts[0]).toMatchObject({ kind: 'draft', tableId: 't3' });
    expect(waiter.result.current.host.tables.t3.status).toBe('seated');
    act(() => guestServer.publish({ t: 'pay', ts: 2, closed: false, balance: 45, payment: { id: 'p1', tableId: 't3', code: '3', amount: 66, tip: 0 } }));
    const partial = waiter.result.current.alerts.find((a) => a.kind === 'pay');
    expect(partial.text).toContain('שולם חלקית'); expect(partial.text).toContain('45'); expect(partial.closed).toBe(false);
    expect(waiter.result.current.host.tables.t3.status).not.toBe('dirty');
    act(() => guestServer.publish({ t: 'pay', ts: 3, closed: true, balance: 0, payment: { id: 'p2', tableId: 't3', code: '3', amount: 45, tip: 5 } }));
    const full = waiter.result.current.alerts.find((a) => a.id === 'p:p2');
    expect(full.text).toContain('שולם 100%'); expect(full.text).toContain('מוכן לפינוי'); expect(full.text).toContain('טיפ');
    expect(waiter.result.current.host.tables.t3).toMatchObject({ status: 'dirty', paid: true });
  });
});

describe('per-unit pay lock on the phone (60 s hold of ONLY the ticked units)', () => {
  const lockedPay = () => { const p = pay(); p.units[0].locked = true; p.units[1].mine = true; return p; };
  it('units another phone is paying are greyed, not tickable and never counted', () => {
    expect(planItems(lockedPay(), ['1#0', '2#0'])).toEqual({ mode: 'items', amount: 79, units: ['2#0'] });
    render(<PayPanel pay={lockedPay()} onPay={vi.fn()} />);
    fireEvent.click(screen.getByTestId('pay-mode-items'));
    expect(screen.getByTestId('unit-1#0').disabled).toBe(true);
    expect(screen.getByTestId('urow-1#0').getAttribute('data-locked')).toBe('true');
    expect(screen.getByTestId('ulocked-1#0')).toBeTruthy();
    expect(screen.getByTestId('unit-2#0').disabled).toBe(false);
  });
  it('tap pay: lock → charge → ledger row carries the attempt id', async () => {
    const calls = []; const onLock = vi.fn(async (u) => { calls.push('lock'); return { ok: true, attempt_id: 'att1', units: u }; });
    const onPay = vi.fn(async () => { calls.push('pay'); });
    render(<PayPanel pay={pay()} onLock={onLock} onPay={onPay} />);
    fireEvent.click(screen.getByTestId('pay-mode-items'));
    fireEvent.click(screen.getByTestId('unit-2#0'));
    fireEvent.click(screen.getByTestId('pay-btn'));
    await waitFor(() => expect(onPay).toHaveBeenCalled(), { timeout: 3000 });
    expect(onLock).toHaveBeenCalledWith(['2#0']);
    expect(calls).toEqual(['lock', 'pay']);
    expect(onPay.mock.calls[0][0].attemptId).toBe('att1');
  });
  it('someone else got the unit first → no charge, clear message', async () => {
    const onPay = vi.fn(); const onLock = vi.fn(async () => ({ ok: false, error: 'items_locked' }));
    render(<PayPanel pay={pay()} onLock={onLock} onPay={onPay} />);
    fireEvent.click(screen.getByTestId('pay-mode-items'));
    fireEvent.click(screen.getByTestId('unit-2#0'));
    fireEvent.click(screen.getByTestId('pay-btn'));
    await waitFor(() => expect(screen.getByTestId('pay-note')).toBeTruthy());
    expect(onPay).not.toHaveBeenCalled();
  });
  it('provider declines → the units are released at once', async () => {
    registerProvider({ id: 'decline', label: 'x', testMode: true, pay: async () => ({ status: 'failed', providerRef: '' }) });
    const onRelease = vi.fn(async () => {}); const onPay = vi.fn();
    render(<PayPanel pay={pay()} providerId="decline" onLock={async () => ({ ok: true, attempt_id: 'att9' })} onRelease={onRelease} onPay={onPay} />);
    fireEvent.click(screen.getByTestId('pay-mode-items'));
    fireEvent.click(screen.getByTestId('unit-2#0'));
    fireEvent.click(screen.getByTestId('pay-btn'));
    await waitFor(() => expect(onRelease).toHaveBeenCalledWith('att9', 'failed'));
    expect(onPay).not.toHaveBeenCalled();
  });
  it('full / equal modes take no lock', async () => {
    const onLock = vi.fn(); const onPay = vi.fn(async () => {});
    render(<PayPanel pay={pay({ balance: 100, total: 100 })} onLock={onLock} onPay={onPay} />);
    fireEvent.click(screen.getByTestId('pay-btn'));
    await waitFor(() => expect(onPay).toHaveBeenCalled(), { timeout: 3000 });
    expect(onLock).not.toHaveBeenCalled();
  });
});

describe('table auto-close + late additions reach the staff maps live', () => {
  const fakeNet = () => { const peers = []; return () => { const subs = new Set(); const me = { subs }; peers.push(me); return { publish: (m) => peers.forEach((p) => { if (p !== me) p.subs.forEach((f) => f({ ...m, from: m.from || 'x' })); }), subscribe: (f) => { subs.add(f); return () => subs.delete(f); }, close: () => {} }; }; };
  it('staff cash closing the bill (server trigger) = same "paid 100%" alert + dirty on both screens; a late item re-opens it', () => {
    installStorages();
    const make = fakeNet(); const server = make();
    const waiter = renderHook(() => useFloorState('b1', { join: make }));
    const host = renderHook(() => useFloorState('b1', { join: make }));
    act(() => server.publish({ t: 'pay', ts: 10, closed: true, balance: 0, payment: { id: 'c1', tableId: 't3', code: '3', amount: 12, tip: 0, via: 'staff', provider: 'cash' } }));
    [waiter, host].forEach((d) => { expect(d.result.current.host.tables.t3).toMatchObject({ status: 'dirty', paid: true }); expect(d.result.current.alerts[0].text).toContain('שולם 100%'); });
    act(() => server.publish({ t: 'reopen', ts: 20, tableId: 't3', code: '3', balance: 12 }));
    [waiter, host].forEach((d) => { expect(d.result.current.host.tables.t3).toMatchObject({ status: 'seated', paid: false }); expect(d.result.current.alerts.some((a) => a.text.includes('נפתח מחדש'))).toBe(true); });
  });
});
