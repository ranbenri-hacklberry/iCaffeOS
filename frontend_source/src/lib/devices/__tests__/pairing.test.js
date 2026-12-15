import { describe, it, expect, vi } from 'vitest';
import { memStorage } from '@/waiter/__tests__/fixtures';
import { createInvite, randomCode, pairUrl, parsePairParams, issueInvite, claimInvite, liveInvites, isLoopbackHost, setPending, getPending, INVITE_TTL_MS } from '../pairing';
import { getThisDevice, loadDeviceList } from '../deviceRegistry';

const fakeRemote = ({ invites = [], devices = [], failInvites = false } = {}) => {
  const db = { invites, devices };
  return {
    db,
    loadInvites: vi.fn(async () => { if (failInvites) throw new Error('x'); return db.invites; }),
    saveInvites: vi.fn(async (_b, l) => { db.invites = l; }),
    load: vi.fn(async () => db.devices),
    save: vi.fn(async (_b, l) => { db.devices = l; }),
  };
};

describe('pairing codes', () => {
  it('generates 128-bit hex codes from a secure RNG and refuses to fall back to Math.random', () => {
    expect(randomCode()).toMatch(/^[a-f0-9]{32}$/);
    expect(randomCode()).not.toBe(randomCode());
    expect(() => randomCode({})).toThrow('no_secure_random');
  });
  it('invites expire after 10 minutes', () => {
    const inv = createInvite({ type: 'waiter', name: ' Ipad  ', now: 1000 });
    expect(inv.exp).toBe(1000 + INVITE_TTL_MS);
    expect(inv.name).toBe('Ipad');
    expect(liveInvites([inv], 1000 + INVITE_TTL_MS - 1)).toHaveLength(1);
    expect(liveInvites([inv], 1000 + INVITE_TTL_MS)).toHaveLength(0);
    expect(createInvite({ type: 'bogus' }).type).toBe('full');
  });
  it('builds and parses the QR URL; rejects junk', () => {
    const code = 'a'.repeat(32);
    const url = pairUrl('http://192.168.0.186:4191/', 'biz1', code);
    expect(url).toBe(`http://192.168.0.186:4191/pair?b=biz1&c=${code}`);
    expect(parsePairParams(new URL(url).search)).toEqual({ businessId: 'biz1', code });
    expect(parsePairParams('?b=biz1&c=short')).toBeNull();
    expect(parsePairParams('?b=../x&c=' + code)).toBeNull();
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('192.168.0.186')).toBe(false);
  });
  it('pending claim is kept briefly', () => {
    const s = memStorage();
    setPending({ businessId: 'b', code: 'c'.repeat(32) }, { storage: s });
    expect(getPending({ storage: s })).toMatchObject({ businessId: 'b' });
    expect(getPending({ storage: s, now: Date.now() + INVITE_TTL_MS + 5 })).toBeNull();
  });
});

describe('claimInvite (one-time, registers the device with the invited type)', () => {
  it('registers a waiter device, spends the code, prunes expired ones', async () => {
    const s = memStorage();
    const live = createInvite({ type: 'waiter', name: 'iPad מלצר' });
    const stale = { ...createInvite({ type: 'host' }), exp: 1 };
    const remote = fakeRemote({ invites: [stale, live] });
    const r = await claimInvite({ businessId: 'b', code: live.code, remote, storage: s });
    expect(r.ok).toBe(true);
    expect(r.device).toMatchObject({ type: 'waiter', name: 'iPad מלצר' });
    expect(getThisDevice({ storage: s }).type).toBe('waiter');
    expect(remote.db.invites).toEqual([]);
    expect(remote.db.devices.map((d) => d.type)).toEqual(['waiter']);
    expect(loadDeviceList('b', { storage: s })).toHaveLength(1);
    // second use of the same code fails
    const again = await claimInvite({ businessId: 'b', code: live.code, remote, storage: memStorage() });
    expect(again).toEqual({ ok: false, reason: 'invalid' });
  });
  it('expired code is rejected and removed', async () => {
    const inv = createInvite({ type: 'waiter' });
    const remote = fakeRemote({ invites: [inv] });
    const r = await claimInvite({ businessId: 'b', code: inv.code, remote, storage: memStorage(), now: inv.exp + 1 });
    expect(r).toEqual({ ok: false, reason: 'expired' });
    expect(remote.db.invites).toEqual([]);
  });
  it('offline server → offline, nothing registered', async () => {
    const s = memStorage();
    const r = await claimInvite({ businessId: 'b', code: 'a'.repeat(32), remote: fakeRemote({ failInvites: true }), storage: s });
    expect(r).toEqual({ ok: false, reason: 'offline' });
    expect(getThisDevice({ storage: s })).toBeNull();
  });
  it('unknown code / malformed input registers nothing', async () => {
    const s = memStorage();
    expect(await claimInvite({ businessId: 'b', code: 'f'.repeat(32), remote: fakeRemote(), storage: s })).toEqual({ ok: false, reason: 'invalid' });
    expect(await claimInvite({ businessId: 'b', code: 'nope', remote: fakeRemote(), storage: s })).toEqual({ ok: false, reason: 'invalid' });
    expect(getThisDevice({ storage: s })).toBeNull();
  });
  it('issueInvite keeps live invites and drops expired ones', async () => {
    const old = { ...createInvite({}), exp: 1 };
    const keep = createInvite({});
    const remote = fakeRemote({ invites: [old, keep] });
    const fresh = createInvite({});
    const out = await issueInvite({ businessId: 'b', remote, invite: fresh });
    expect(out.map((i) => i.code)).toEqual([keep.code, fresh.code]);
  });
});
