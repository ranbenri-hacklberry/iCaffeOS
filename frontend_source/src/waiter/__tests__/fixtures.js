export const BIZ = 'biz1';
export const layout = {
  version: 1, status: 'approved',
  rooms: [
    { id: 'r_in', name: 'פנים', kind: 'inside', lengthCm: 800, widthCm: 500 },
    { id: 'r_out', name: 'חצר', kind: 'outside', lengthCm: 600, widthCm: 400 },
  ],
  tables: [
    { id: 't1', roomId: 'r_in', code: '1', shape: 'rect', w: 80, d: 80, seats: 4, rot: 0, x: 150, y: 150 },
    { id: 't2', roomId: 'r_in', code: '2', shape: 'round', w: 90, d: 90, seats: 4, rot: 0, x: 400, y: 200 },
    { id: 't7', roomId: 'r_out', code: '7', shape: 'rect', w: 120, d: 75, seats: 4, rot: 0, x: 200, y: 200 },
  ],
};
export const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};

/** The jsdom env of this repo ships a partial localStorage; install a complete in-memory one (and sessionStorage). */
export function installStorages() {
  for (const name of ['localStorage', 'sessionStorage']) {
    const m = new Map();
    Object.defineProperty(window, name, { configurable: true, value: {
      getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(),
      key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
    } });
  }
}
