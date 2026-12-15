// @vitest-environment jsdom
// Host screen v3: live states from KDS, realistic people (no pills), single-table focus, details bar on the other side.
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { layout, BIZ, installStorages } from '@/waiter/__tests__/fixtures';
installStorages();

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ currentUser: { id: 'u', business_id: 'biz1', business_name: 'קפה בדיקה' } }) }));
vi.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }));
vi.mock('@/context/MusicContext', () => ({ useMusic: () => ({ playbackTarget: null, setPlaybackTarget: () => {} }), default: React.createContext(null) }));
vi.mock('@/components/music/MiniMusicPlayer', () => ({ default: () => null }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: async () => ({ data: null, error: { message: 'offline' } }), from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: { message: 'offline' } }) }) }) }) } }));
vi.mock('@/db/database', () => ({ default: { orders: { get: async () => null, where: () => ({ equals: () => ({ first: async () => null }) }) }, order_items: { where: () => ({ equals: () => ({ toArray: async () => [] }) }) }, menu_items: { bulkGet: async () => [] } } }));

import HostApp from '../HostApp';
import { STAGE_PROPS, STATUS_META, addReservation, emptyHost, printBill, requestBill, seatTable, stageOf, tableStatus } from '../hostState';
import { normalizeOrder, summarizeOrder, loadTableOrder } from '../tableKds';
import { kitchenLine } from '../TableOrderBar';
import { propSpot } from '@/floor/IllustratedRoom';

const HOST_KEY = `icaffeos.host.v1.${BIZ}`;
const LINKS_KEY = `icaffeos.waiter.tableOrders.v1.${BIZ}`;
const DEMO_KEY = `icaffeos.demo.kds.v1.${BIZ}`;
const mount = () => render(<MemoryRouter initialEntries={['/tables']}><HostApp layoutLoader={async () => layout} /></MemoryRouter>);
const t1 = layout.tables[0];
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();

beforeEach(() => localStorage.clear());

describe('live table state (host + KDS)', () => {
  it('label typo fixed: seated is הושבו', () => { expect(STATUS_META.seated.label).toBe('הושבו'); });
  it('free → seated → eating (KDS has items) → payment started → bussed', () => {
    const link = { orderId: 'o1' };
    expect(tableStatus(undefined, undefined)).toBe('free');
    expect(tableStatus({ status: 'seated' }, undefined)).toBe('seated');
    expect(tableStatus({ status: 'seated' }, link, { total: 3, active: 2 })).toBe('ordered');
    expect(tableStatus({ status: 'seated' }, link, { total: 0, active: 0 })).toBe('seated'); // all items cancelled
    expect(tableStatus({ status: 'seated' }, link, { total: 3, active: 0, paying: true })).toBe('bill'); // a guest paid part
    expect(tableStatus({ status: 'seated' }, link, { total: 3, active: 0, paid: true })).toBe('bill');
    expect(tableStatus({ status: 'seated', billPrintAt: 1 }, link)).toBe('bill');
    expect(tableStatus({ status: 'dirty' }, link)).toBe('dirty');
  });
  it('printBill = payment started + a synced print request; cancelling the bill clears it', () => {
    let s = seatTable(emptyHost(), 't1', { guests: 2 });
    s = printBill(s, 't1', 1000);
    expect(s.tables.t1).toMatchObject({ status: 'bill', billPrintAt: 1000, billPrints: 1 });
    s = printBill(s, 't1', 2000);
    expect(s.tables.t1.billPrints).toBe(2);
    expect(requestBill(s, 't1', false).tables.t1.billPrintAt).toBeUndefined();
  });
});

describe('KDS order source', () => {
  it('normalizes Dexie rows; dish "left the kitchen" = updated_at of a done item (approx), cancelled dropped', () => {
    const o = normalizeOrder({ id: 'o1', order_number: 7, order_status: 'in_progress', created_at: iso(20) }, [
      { id: 'i1', menu_item_id: 5, quantity: 2, price: 10, item_status: 'completed', created_at: iso(20), item_fired_at: iso(18), updated_at: iso(5) },
      { id: 'i2', menu_item_id: 6, price: 30, item_status: 'in_progress', created_at: iso(20), item_fired_at: iso(8) },
      { id: 'i3', menu_item_id: 7, price: 99, item_status: 'cancelled' },
    ], (id) => ({ 5: 'צ׳יפס', 6: 'המבורגר' }[id]));
    expect(o.items.map((i) => i.name)).toEqual(['צ׳יפס', 'המבורגר']);
    expect(o.items[0].readyApprox).toBe(true);
    expect(o.items[1].readyAt).toBeNull();
    expect(o.total).toBe(50);
    expect(summarizeOrder(o)).toMatchObject({ total: 2, done: 1, active: 1, paid: false });
    expect(kitchenLine(o.items[0]).tone).toBe('green');
    expect(kitchenLine(o.items[1]).tone).toBe('blue');
  });
  it('prefers the real KDS (Dexie); demo fixture only when Dexie has nothing', async () => {
    const real = await loadTableOrder('b', { orderId: 'o1' }, { dexie: async () => ({ id: 'o1', items: [] }) });
    expect(real.source).toBe('kds');
    localStorage.setItem('icaffeos.demo.kds.v1.b', JSON.stringify({ o2: { order: { id: 'o2', created_at: iso(3) }, items: [] } }));
    expect((await loadTableOrder('b', { orderId: 'o2' }, { dexie: async () => null })).source).toBe('demo');
    expect((await loadTableOrder('b', { orderId: 'o3' }, { dexie: async () => null })).source).toBe('none');
  });
});

describe('host screen v3', () => {
  it('no pills/labels on tables; seated guests drawn as people on chairs', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(seatTable(emptyHost(), t1.id, { guests: 2, now: Date.now() - 12 * 60000 })));
    mount();
    const g = await screen.findByTestId(`host-table-${t1.code}`);
    expect(g.textContent.trim()).toBe('');
    expect(screen.getByTestId(`people-${t1.code}`).querySelectorAll('[data-testid="person"]')).toHaveLength(2);
  });

  it('selecting a reservation with a table highlights ONLY that table', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(addReservation(emptyHost(), { name: 'מיכל', size: 2, tableId: t1.id })));
    mount();
    fireEvent.click(await screen.findByTestId('res-card-מיכל'));
    expect(screen.getByTestId('res-card-מיכל')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute('data-focus', 'true');
    layout.tables.filter((t) => t.roomId === t1.roomId && t.id !== t1.id).forEach((t) => expect(screen.getByTestId(`host-table-${t.code}`)).toHaveAttribute('data-focus', 'none'));
    expect(screen.queryByTestId('focus-dim')).toBeNull();
    fireEvent.click(screen.getByTestId('res-card-מיכל')); // toggle off
    expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute('data-focus', 'none');
  });

  it('tapping an occupied table opens the order bar on the other side with times, dish timeline and הדפס חשבון', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(seatTable(emptyHost(), t1.id, { guests: 3, now: Date.now() - 30 * 60000 })));
    localStorage.setItem(LINKS_KEY, JSON.stringify({ [t1.id]: { orderId: 'o-9', orderNumber: 1090, code: t1.code, at: Date.now() - 25 * 60000 } }));
    localStorage.setItem(DEMO_KEY, JSON.stringify({ 'o-9': { order: { id: 'o-9', order_number: 1090, order_status: 'in_progress', created_at: iso(25) }, items: [
      { id: 'x1', name: 'המבורגר', price: 60, item_status: 'completed', created_at: iso(25), item_fired_at: iso(22), updated_at: iso(6) },
      { id: 'x2', name: 'סלט', price: 40, item_status: 'in_progress', created_at: iso(25), item_fired_at: iso(10) },
    ] } }));
    mount();
    fireEvent.click(await screen.findByTestId(`host-table-${t1.code}`));
    const bar = await screen.findByTestId('table-bar');
    expect(screen.getByTestId('host-panel')).toBeInTheDocument(); // persistent panel stays (list)
    expect(screen.getByTestId('host-add-reservation')).toBeInTheDocument();
    expect(bar).toHaveTextContent('#1090');
    expect(screen.getByTestId('bar-seated').textContent).toMatch(/\d{2}:\d{2}/);
    expect(screen.getByTestId('bar-ordered').textContent).toMatch(/\d{2}:\d{2}/);
    await waitFor(() => expect(screen.getByTestId('bar-item-x1')).toHaveAttribute('data-kitchen', 'green'));
    expect(screen.getByTestId('bar-item-x1')).toHaveTextContent('יצא מהמטבח');
    expect(screen.getByTestId('bar-item-x2')).toHaveAttribute('data-kitchen', 'blue');
    expect(screen.getByTestId('bar-total')).toHaveTextContent('100');
    fireEvent.click(screen.getByTestId('print-bill'));
    await waitFor(() => expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute('data-status', 'bill'));
    expect(screen.getByTestId('bill-printed')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(HOST_KEY)).tables[t1.id]).toMatchObject({ status: 'bill', billPrints: 1 });
    fireEvent.click(screen.getByTestId('act-dirty'));
    await waitFor(() => expect(screen.getByTestId(`host-table-${t1.code}`)).toHaveAttribute('data-status', 'dirty'));
    expect(screen.getByTestId('sheet-status')).toHaveTextContent('פונה');
    fireEvent.click(screen.getByTestId('bar-close'));
    expect(screen.queryByTestId('table-bar')).toBeNull();
  });
});

describe('host screen v4: scene instead of squares', () => {
  const NOW = Date.now();
  it('stage mapping: ordered = nothing out yet, eating = a dish left the kitchen, each stage has ONE exclusive prop set', () => {
    const link = { orderId: 'o' };
    expect(stageOf({ status: 'seated' }, link, { total: 2, active: 2, done: 0 })).toBe('ordered');
    expect(stageOf({ status: 'seated' }, link, { total: 2, active: 1, done: 1 })).toBe('eating');
    expect(stageOf({ status: 'seated' }, link, { total: 2, active: 0, done: 2 })).toBe('eating');
    expect(stageOf({ status: 'bill' }, link, { total: 2, active: 0, done: 2 })).toBe('bill');
    expect(STAGE_PROPS).toEqual({ free: null, dirty: null, seated: 'menu', ordered: 'set', eating: 'food', bill: 'bill' });
    expect(STATUS_META.ordered.label).toBe('הוזמן'); expect(STATUS_META.eating.label).toBe('אוכלים');
  });
  it('props sit on the table top: clamped inside the footprint, on the side of their seat', () => {
    const h = { x: 100, y: 100, fw: 70, fd: 70 }; const s = 32;
    for (const seat of [{ x: 100, y: 40 }, { x: 100, y: 160 }, { x: 10, y: 100 }, { x: 400, y: 400 }, { x: 100, y: 100 }]) {
      const q = propSpot(h, seat, s);
      expect(Math.abs(q.x - h.x) + s / 2).toBeLessThanOrEqual(h.fw / 2);
      expect(Math.abs(q.y - h.y) + s / 2).toBeLessThanOrEqual(h.fd / 2);
    }
    expect(propSpot(h, { x: 100, y: 40 }, s).y).toBeLessThan(100); // top seat → top side
  });

  const props = (code) => screen.getByTestId(`props-${code}`);
  it('no coloured outline/fill on tables; props follow the meal stage', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(seatTable(emptyHost(), t1.id, { guests: 2, now: NOW - 5 * 60000 })));
    mount();
    const g = await screen.findByTestId(`host-table-${t1.code}`);
    const NEUTRAL = ['#fff', '#cbd5e1', '#e2e8f0', 'transparent', 'none'];
    const colours = [...g.querySelectorAll('rect,circle')].flatMap((n) => [n.getAttribute('fill'), n.getAttribute('stroke')]).filter(Boolean);
    expect(colours.filter((c) => !NEUTRAL.includes(c))).toEqual([]); // no status colours on the table itself
    expect(props(t1.code)).toHaveAttribute('data-stage', 'seated');
    expect([...props(t1.code).querySelectorAll('image')].every((i) => /menu-1\.png$/.test(i.getAttribute('href')))).toBe(true);
  });

  it('ordered → set table (no food, no menus); eating → dishes only; bill → only the bill tray', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(seatTable(emptyHost(), t1.id, { guests: 2, now: NOW - 30 * 60000 })));
    localStorage.setItem(LINKS_KEY, JSON.stringify({ [t1.id]: { orderId: 'o-9', orderNumber: 1, code: t1.code, at: NOW - 25 * 60000 } }));
    const demo = (status) => JSON.stringify({ 'o-9': { order: { id: 'o-9', created_at: iso(25) }, items: [{ id: 'x', name: 'א', price: 5, item_status: status, created_at: iso(25), updated_at: iso(2) }] } });
    localStorage.setItem(DEMO_KEY, demo('in_progress'));
    mount();
    await waitFor(() => expect(props(t1.code)).toHaveAttribute('data-stage', 'ordered'));
    expect([...props(t1.code).querySelectorAll('image')].every((i) => /set-1\.png$/.test(i.getAttribute('href')))).toBe(true);
    cleanup(); localStorage.setItem(DEMO_KEY, demo('ready'));
    mount();
    await waitFor(() => expect(props(t1.code)).toHaveAttribute('data-stage', 'eating'));
    expect([...props(t1.code).querySelectorAll('image')].every((i) => /food-\d\.png$/.test(i.getAttribute('href')))).toBe(true);
    fireEvent.click(screen.getByTestId(`host-table-${t1.code}`));
    fireEvent.click(await screen.findByTestId('print-bill'));
    await waitFor(() => expect(props(t1.code)).toHaveAttribute('data-stage', 'bill'));
    expect(screen.getByTestId('prop-bill')).toBeInTheDocument();
    expect(props(t1.code).querySelectorAll('image').length).toBe(1); // only the bill tray
  });

  it('tapped table glows (soft halo, no square); a selected reservation glows only its table', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(seatTable(addReservation(emptyHost(), { name: 'מיכל', size: 2, tableId: layout.tables[1].id }), t1.id, { guests: 2 })));
    mount();
    fireEvent.click(await screen.findByTestId(`host-table-${t1.code}`));
    await screen.findByTestId('table-bar');
    expect(screen.getByTestId(`glow-${t1.code}`)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('bar-close'));
    expect(screen.queryByTestId(`glow-${t1.code}`)).toBeNull();
    fireEvent.click(screen.getByTestId('res-card-מיכל'));
    expect(screen.getByTestId(`glow-${layout.tables[1].code}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`glow-${t1.code}`)).toBeNull();
  });

  it('legend lists the stages', async () => {
    mount();
    const bar = await screen.findByTestId('host-summary');
    ['free', 'seated', 'ordered', 'eating', 'bill', 'dirty'].forEach((s) => expect(bar.querySelector(`[data-testid="host-summary-${s}"]`)).toBeInTheDocument());
  });
});
