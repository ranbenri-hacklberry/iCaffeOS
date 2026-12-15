import { describe, it, expect, vi } from 'vitest';
import { memStorage } from '@/waiter/__tests__/fixtures';
import {
  ensureThisDevice, getThisDevice, updateThisDevice, loadDeviceList, upsertThisDevice, renameDevice, removeDevice,
  syncThisDevice, applyDeviceType, createSettingsRemote, cleanName, describePlatform,
} from '../deviceRegistry';

describe('this device', () => {
  it('creates a stable identity (type full) and persists type changes', () => {
    const s = memStorage();
    const a = ensureThisDevice({ storage: s });
    expect(a.type).toBe('full');
    expect(ensureThisDevice({ storage: s }).id).toBe(a.id);
    updateThisDevice({ type: 'waiter', name: '  Tablet   1 ' }, { storage: s });
    expect(getThisDevice({ storage: s })).toMatchObject({ id: a.id, type: 'waiter', name: 'Tablet 1' });
    updateThisDevice({ type: 'bogus' }, { storage: s });
    expect(getThisDevice({ storage: s }).type).toBe('full');
  });
  it('describes platforms and trims names', () => {
    expect(describePlatform('Mozilla/5.0 (Linux; Android 15) AppleWebKit Chrome/130 Safari/537')).toBe('Android · Chrome');
    expect(cleanName('x'.repeat(100))).toHaveLength(40);
  });
});

describe('list helpers', () => {
  it('upsert keeps the assigned type, rename/remove work', () => {
    const me = { id: 'd1', name: 'A', type: 'full' };
    let list = upsertThisDevice([{ id: 'd1', name: 'A', type: 'host' }], me, { now: 'N', platform: 'P' });
    expect(list[0]).toMatchObject({ type: 'host', lastSeen: 'N' });
    list = upsertThisDevice(list, { id: 'd2', name: 'B', type: 'kitchen' });
    expect(list).toHaveLength(2);
    expect(renameDevice(list, 'd2', 'Kitchen')[1].name).toBe('Kitchen');
    expect(removeDevice(list, 'd1').map((d) => d.id)).toEqual(['d2']);
  });
});

const fakeRemote = (initial, { failSave = false, failLoad = false } = {}) => {
  let db = initial;
  return { load: vi.fn(async () => { if (failLoad) throw new Error('offline'); return db; }), save: vi.fn(async (_b, l) => { if (failSave) throw new Error('rls'); db = l; }), get db() { return db; } };
};

describe('syncThisDevice / applyDeviceType', () => {
  it('adopts the type the owner assigned remotely and registers the device', async () => {
    const s = memStorage();
    const me = ensureThisDevice({ storage: s });
    const remote = fakeRemote([{ id: me.id, name: 'X', type: 'waiter' }]);
    const r = await syncThisDevice('b', remote, { storage: s });
    expect(r.source).toBe('remote');
    expect(getThisDevice({ storage: s }).type).toBe('waiter');
    expect(remote.save).toHaveBeenCalled();
    expect(loadDeviceList('b', { storage: s })[0].type).toBe('waiter');
  });
  it('seeds the remote list from the local cache when the owner never saved one', async () => {
    const s = memStorage();
    const me = ensureThisDevice({ storage: s });
    s.setItem('icaffeos.devices.v1.b', JSON.stringify([{ id: 'k1', name: 'K', type: 'kitchen' }]));
    const remote = fakeRemote(null);
    const r = await syncThisDevice('b', remote, { storage: s });
    expect(r.list.map((d) => d.id).sort()).toEqual([me.id, 'k1'].sort());
    expect(remote.db).toHaveLength(2);
  });
  it('works offline (local only) without throwing', async () => {
    const s = memStorage();
    const r = await syncThisDevice('b', fakeRemote([], { failLoad: true }), { storage: s });
    expect(r.source).toBe('local');
    expect(loadDeviceList('b', { storage: s })).toHaveLength(1);
  });
  it('applyDeviceType updates the list and this device even when the remote save fails', async () => {
    const s = memStorage();
    const me = ensureThisDevice({ storage: s });
    await syncThisDevice('b', null, { storage: s });
    const out = await applyDeviceType({ businessId: 'b', id: me.id, type: 'host', remote: fakeRemote([], { failSave: true }), storage: s });
    expect(out.synced).toBe(false);
    expect(out.list[0].type).toBe('host');
    expect(getThisDevice({ storage: s }).type).toBe('host');
  });
  it('settings remote preserves other business settings', async () => {
    let settings = { currency: 'ILS' };
    const calls = [];
    const supabase = { from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { settings }, error: null }) }) }),
      update: (patch) => ({ eq: async () => { calls.push(patch); settings = patch.settings; return { error: null }; } }),
    }) };
    const remote = createSettingsRemote(supabase);
    await remote.save('b', [{ id: 'd1', name: 'A', type: 'kitchen' }]);
    expect(settings).toMatchObject({ currency: 'ILS', connected_devices: [{ id: 'd1', type: 'kitchen' }] });
    expect(await remote.load('b')).toHaveLength(1);
  });
});
