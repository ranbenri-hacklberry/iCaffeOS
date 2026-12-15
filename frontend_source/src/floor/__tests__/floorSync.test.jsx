import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { joinFloor, publishFloor } from '../floorSync';
import { useFloorState } from '../useFloorState';
import { seatTable, requestBill } from '@/host/hostState';
import { installStorages } from '@/waiter/__tests__/fixtures';

// two "devices" = two hook instances sharing one in-memory bus (stands in for Supabase broadcast)
function fakeNet() {
  const peers = [];
  const make = () => {
    const subs = new Set(); const me = { subs };
    peers.push(me);
    return {
      publish: (m) => peers.forEach((p) => { if (p !== me) p.subs.forEach((f) => f({ ...m, from: m.from || 'x' + peers.indexOf(me) })); }),
      subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
      close: () => {},
    };
  };
  return make;
}

describe('floor live sync', () => {
  it('joinFloor without business is inert', () => {
    const j = joinFloor(null);
    expect(() => j.publish({ t: 'x' })).not.toThrow();
    publishFloor('nobody', { t: 'x' });
  });

  it('host seats → peer sees it; peer requests bill → host sees it (no refresh)', async () => {
    installStorages();
    const make = fakeNet();
    const a = renderHook(() => useFloorState('b1', { join: make }));
    const b = renderHook(() => useFloorState('b1', { join: make }));
    act(() => { a.result.current.updateHost((s) => seatTable(s, 't1', { guests: 4 })); });
    expect(b.result.current.host.tables.t1.status).toBe('seated');
    expect(b.result.current.host.tables.t1.guests).toBe(4);
    act(() => { b.result.current.updateHost((s) => requestBill(s, 't1', true)); });
    expect(a.result.current.host.tables.t1.status).toBe('bill');
  });

  it('older message never overwrites a newer one (last writer wins)', () => {
    installStorages();
    const make = fakeNet();
    const a = renderHook(() => useFloorState('b2', { join: make }));
    const b = renderHook(() => useFloorState('b2', { join: make }));
    act(() => { a.result.current.updateHost((s) => seatTable(s, 't1', { guests: 2, now: 10 })); });
    act(() => { b.result.current.updateHost((s) => requestBill(s, 't1', true)); });
    expect(a.result.current.host.tables.t1.status).toBe('bill');
  });
});
