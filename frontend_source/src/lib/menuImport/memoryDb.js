// Tiny in-memory stand-in for the supabase-js query builder (only what the importer uses).
// Used by tests and by the sandbox route so nothing real is ever written during development / demos.
let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

export function createMemoryDb(seed = {}) {
  const tables = {
    item_category: [], menu_items: [], optiongroups: [], optionvalues: [], menuitemoptions: [],
    ...Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v.map((r) => ({ ...r }))])),
  };
  let itemSeq = tables.menu_items.reduce((m, r) => Math.max(m, r.id || 0), 0);
  const log = [];
  const from = (table) => {
    if (!tables[table]) return { select: () => ({ eq: () => Promise.resolve({ data: null, error: { message: `unknown table ${table}` } }) }) };
    const q = { op: 'select', filters: [], payload: null, returning: false };
    const apply = () => {
      const match = (r) => q.filters.every((f) => (f.kind === 'eq' ? r[f.col] === f.val : f.vals.includes(r[f.col])));
      const rows = tables[table];
      if (q.op === 'select') return { data: rows.filter(match).map((r) => ({ ...r })), error: null };
      if (q.op === 'insert') {
        const out = q.payload.map((p) => {
          const row = { ...p };
          if (table === 'menu_items') row.id = ++itemSeq; else if (!row.id) row.id = uid();
          rows.push(row);
          return { ...row };
        });
        log.push({ op: 'insert', table, count: out.length });
        return { data: q.single ? out[0] : out, error: null };
      }
      if (q.op === 'update') { const hit = rows.filter(match); hit.forEach((r) => Object.assign(r, q.payload)); log.push({ op: 'update', table, count: hit.length }); return { data: hit, error: null }; }
      if (q.op === 'delete') { const keep = rows.filter((r) => !match(r)); const removed = rows.length - keep.length; tables[table] = keep; log.push({ op: 'delete', table, count: removed }); return { data: null, error: null }; }
      return { data: null, error: { message: 'bad op' } };
    };
    const api = {
      select() { if (q.op === 'insert') q.returning = true; return api; },
      insert(p) { q.op = 'insert'; q.payload = Array.isArray(p) ? p : [p]; return api; },
      update(p) { q.op = 'update'; q.payload = p; return api; },
      delete() { q.op = 'delete'; return api; },
      eq(col, val) { q.filters.push({ kind: 'eq', col, val }); return api; },
      in(col, vals) { q.filters.push({ kind: 'in', col, vals }); return api; },
      single() { q.single = true; return api; },
      then(res, rej) { try { return Promise.resolve(apply()).then(res, rej); } catch (e) { return Promise.reject(e).then(res, rej); } },
    };
    return api;
  };
  return { from, tables, log };
}
