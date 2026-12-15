import { describe, it, expect, vi } from 'vitest';
import { createLocalPersistence, createHttpPersistence, pickPersistence } from '../floorPersistence';
import { hasImageMetadata } from '../photoMetadata';
import { fakeJpegWithExif } from './photoMetadata.test';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

describe('floor persistence', () => {
  it('local mock round-trips the layout per business and strips photo metadata', async () => {
    const p = createLocalPersistence({ storage: memStorage() });
    expect(await p.load('b1')).toBeNull();
    await p.save('b1', { version: 1, rooms: [{ id: 'r' }], tables: [] });
    expect((await p.load('b1')).rooms).toHaveLength(1);
    expect(await p.load('b2')).toBeNull();
    const rec = await p.savePhoto('b1', fakeJpegWithExif(), { roomId: 'terrace' });
    expect(rec).toMatchObject({ mime: 'image/jpeg', roomId: 'terrace' });
    expect((await p.listPhotos('b1'))).toHaveLength(1);
    expect(await p.listPhotos('b2')).toHaveLength(0);
  });
  it('http persistence only uses same-origin /api/floor-setup paths and sends stripped bytes', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ layout: { ok: 1 }, photoId: 'p1', photos: [] }) }; });
    const p = createHttpPersistence({ fetchImpl });
    await p.load('b 1');
    await p.save('b1', { a: 1 });
    await p.savePhoto('b1', fakeJpegWithExif(), { roomId: 'r1' });
    expect(calls.map((c) => c.url)).toEqual(['/api/floor-setup/layout?business=b%201', '/api/floor-setup/layout?business=b1', '/api/floor-setup/photo?business=b1&room=r1']);
    expect(hasImageMetadata(calls[2].init.body)).toBe(false);
    expect(() => createHttpPersistence({ base: 'https://example.com/api' })).toThrow();
  });
  it('falls back to the local mock when the service is not running', async () => {
    const p = await pickPersistence({ fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
    expect(p.kind).toBe('local');
    const q = await pickPersistence({ fetchImpl: async () => ({ ok: true }) });
    expect(q.kind).toBe('http');
  });
});
