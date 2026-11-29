import { describe, it, expect, vi } from 'vitest';
import {
  KDS_WAIT_WARN_MINUTES,
  KDS_WAIT_CRITICAL_MINUTES,
  KDS_STATION_STORAGE_KEY,
  filterOrdersByStation,
  splitOrdersByZone,
  getWaitMinutes,
  getWaitTone,
  getItemCount,
  collectOrderNotes,
  canAdvanceStage,
  getAdvanceAction,
  applyAdvanceAction,
  persistStationView,
  readStoredStationView,
  resolveStationView,
  formatElapsedTimer,
} from './kdsMobileOverview';

const kitchenLatte = {
  id: 'i-k1',
  name: 'לאטה',
  quantity: 2,
  production_area: 'Kitchen',
  status: 'in_progress',
};
const kitchenSandwich = {
  id: 'i-k2',
  name: 'כריך',
  quantity: 1,
  production_area: 'Kitchen',
  status: 'in_progress',
};
const barEspresso = {
  id: 'i-b1',
  name: 'אספרסו',
  quantity: 1,
  production_area: 'Bar',
  status: 'in_progress',
};
const mixedOrder = {
  id: 'ord-mix',
  originalOrderId: 'ord-mix',
  orderNumber: '1042',
  customerName: 'יוסי',
  orderStatus: 'in_progress',
  created_at: '2026-11-29T06:00:00.000Z',
  items: [kitchenLatte, barEspresso],
};
const kitchenOnly = {
  id: 'ord-kit',
  originalOrderId: 'ord-kit',
  orderNumber: '1043',
  customerName: 'דנה',
  orderStatus: 'in_progress',
  created_at: '2026-11-29T06:10:00.000Z',
  items: [kitchenSandwich],
};
const readyKitchen = {
  id: 'ord-ready',
  originalOrderId: 'ord-ready',
  orderNumber: '1040',
  customerName: 'נועה',
  orderStatus: 'ready',
  created_at: '2026-11-29T05:50:00.000Z',
  items: [{ ...kitchenLatte, id: 'i-r1', status: 'ready' }],
};

describe('filterOrdersByStation', () => {
  it('shows every order in the Checker (all) view', () => {
    const result = filterOrdersByStation([mixedOrder, kitchenOnly], 'Checker');
    expect(result).toHaveLength(2);
    expect(result[0].items).toHaveLength(2);
  });

  it('keeps only kitchen items when Kitchen is selected', () => {
    const result = filterOrdersByStation([mixedOrder, kitchenOnly], 'Kitchen');
    expect(result).toHaveLength(2);
    expect(result[0].items.map((i) => i.id)).toEqual(['i-k1']);
    expect(result[1].items.map((i) => i.id)).toEqual(['i-k2']);
  });

  it('drops orders that have no items for the selected station', () => {
    const result = filterOrdersByStation([mixedOrder, kitchenOnly], 'Bar');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('ord-mix');
    expect(result[0].items.map((i) => i.id)).toEqual(['i-b1']);
  });
});

describe('splitOrdersByZone', () => {
  it('puts current orders in בהכנה and completed orders in מוכן למסירה for Checker', () => {
    const { preparing, ready } = splitOrdersByZone({
      currentOrders: [mixedOrder, kitchenOnly],
      completedOrders: [readyKitchen],
      stationView: 'Checker',
    });
    expect(preparing.map((o) => o.id)).toEqual(['ord-mix', 'ord-kit']);
    expect(ready.map((o) => o.id)).toEqual(['ord-ready']);
  });

  it('filters both zones by the selected station', () => {
    const readyBar = {
      ...readyKitchen,
      id: 'ord-ready-bar',
      items: [{ id: 'i-rb', name: 'קוקטייל', quantity: 1, production_area: 'Bar', status: 'ready' }],
    };
    const { preparing, ready } = splitOrdersByZone({
      currentOrders: [mixedOrder, kitchenOnly],
      completedOrders: [readyKitchen, readyBar],
      stationView: 'Bar',
    });
    expect(preparing).toHaveLength(1);
    expect(preparing[0].id).toBe('ord-mix');
    expect(preparing[0].items).toHaveLength(1);
    expect(ready.map((o) => o.id)).toEqual(['ord-ready-bar']);
  });

  it('splits a station order across zones when only some items were sent', () => {
    const partial = {
      id: 'ord-partial',
      orderStatus: 'in_progress',
      items: [
        { ...kitchenSandwich, is_early_delivered: false },
        { ...kitchenLatte, id: 'i-sent', is_early_delivered: true },
      ],
    };
    const { preparing, ready } = splitOrdersByZone({
      currentOrders: [partial],
      completedOrders: [],
      stationView: 'Kitchen',
    });
    expect(preparing).toHaveLength(1);
    expect(preparing[0].items.map((i) => i.id)).toEqual(['i-k2']);
    expect(ready).toHaveLength(1);
    expect(ready[0].items.map((i) => i.id)).toEqual(['i-sent']);
  });
});

describe('wait-time color thresholds', () => {
  const now = Date.parse('2026-11-29T07:00:00.000Z');

  it('uses the refined KDS mockup cutoffs of 5 / 10 minutes', () => {
    expect(KDS_WAIT_WARN_MINUTES).toBe(5);
    expect(KDS_WAIT_CRITICAL_MINUTES).toBe(10);
  });

  it('is on-time (ok/blue) below 5 minutes', () => {
    expect(getWaitTone(0)).toBe('ok');
    expect(getWaitTone(4)).toBe('ok');
    expect(getWaitMinutes(new Date(now - 4 * 60 * 1000).toISOString(), now)).toBe(4);
  });

  it('turns delayed (warn) at 5 minutes and stays delayed until 10', () => {
    expect(getWaitTone(5)).toBe('warn');
    expect(getWaitTone(9)).toBe('warn');
  });

  it('turns late (red) at 10 minutes', () => {
    expect(getWaitTone(10)).toBe('late');
    expect(getWaitTone(11)).toBe('late');
    expect(getWaitTone(6, { isReady: true })).toBe('ready');
  });

  it('formats a running timer as mm:ss', () => {
    expect(formatElapsedTimer(0)).toBe('00:00');
    expect(formatElapsedTimer(75)).toBe('01:15');
    expect(formatElapsedTimer(3661)).toBe('1:01:01');
  });
});

describe('item count and notes', () => {
  it('sums quantities on the visible items', () => {
    expect(getItemCount(mixedOrder)).toBe(3);
    expect(getItemCount({ items: [] })).toBe(0);
  });

  it('collects order-level and item note modifiers without duplicates', () => {
    const order = {
      notes: 'בלי בצל',
      items: [
        {
          name: 'כריך',
          notes: 'בלי בצל',
          modifiers: [
            { text: 'ללא חרדל', isNote: true },
            { text: 'סויה', isNote: false },
          ],
        },
      ],
    };
    expect(collectOrderNotes(order)).toEqual(['בלי בצל', 'ללא חרדל']);
  });
});

describe('read-only default and toggle gating', () => {
  it('blocks stage advance while the sheet is in the default read-only state', () => {
    expect(canAdvanceStage()).toBe(false);
    expect(canAdvanceStage({ readOnly: true, allowAdvance: false })).toBe(false);
  });

  it('allows stage advance only after the dedicated toggle is turned on', () => {
    expect(canAdvanceStage({ readOnly: false, allowAdvance: true })).toBe(true);
    expect(canAdvanceStage({ readOnly: true, allowAdvance: true })).toBe(false);
    expect(canAdvanceStage({ readOnly: false, allowAdvance: false })).toBe(false);
  });

  it('does not call status-update handlers when the toggle is off', async () => {
    const onOrderStatusUpdate = vi.fn();
    const action = getAdvanceAction({ zone: 'preparing', stationView: 'Checker', order: mixedOrder });
    const result = await applyAdvanceAction(action, {
      onOrderStatusUpdate,
      readOnly: true,
      allowAdvance: false,
    });
    expect(result).toEqual({ ok: false, reason: 'gated' });
    expect(onOrderStatusUpdate).not.toHaveBeenCalled();
  });

  it('calls the existing order-status update on Checker after the toggle is on', async () => {
    const onOrderStatusUpdate = vi.fn().mockResolvedValue(undefined);
    const action = getAdvanceAction({ zone: 'preparing', stationView: 'Checker', order: mixedOrder });
    expect(action).toMatchObject({ type: 'orderStatus', orderId: 'ord-mix', nextStage: 'ready' });
    const result = await applyAdvanceAction(action, {
      onOrderStatusUpdate,
      readOnly: false,
      allowAdvance: true,
    });
    expect(result).toEqual({ ok: true });
    expect(onOrderStatusUpdate).toHaveBeenCalledWith('ord-mix', 'in_progress');
  });

  it('uses handleReadyItems / handleDeliverItems for a station view', () => {
    const ready = getAdvanceAction({ zone: 'preparing', stationView: 'Kitchen', order: kitchenOnly });
    expect(ready).toMatchObject({ type: 'readyItems', orderId: 'ord-kit', itemIds: ['i-k2'], nextStage: 'ready' });
    const deliver = getAdvanceAction({ zone: 'ready', stationView: 'Kitchen', order: readyKitchen });
    expect(deliver).toMatchObject({ type: 'deliverItems', nextStage: 'delivered' });
  });
});

describe('station selection persistence', () => {
  it('remembers the last selected station in localStorage under the existing KDS key', () => {
    const store = {};
    const storage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    };
    expect(readStoredStationView(storage)).toBe('Checker');
    persistStationView('Bar', storage);
    expect(store[KDS_STATION_STORAGE_KEY]).toBe('Bar');
    expect(readStoredStationView(storage)).toBe('Bar');
  });

  it('falls back to Checker when a stored station is no longer configured', () => {
    expect(resolveStationView('Patio', ['Checker', 'Kitchen', 'Bar'])).toBe('Checker');
    expect(resolveStationView('Kitchen', ['Checker', 'Kitchen', 'Bar'])).toBe('Kitchen');
  });
});
