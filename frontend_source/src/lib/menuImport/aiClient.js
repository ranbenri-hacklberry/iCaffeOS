// Browser client for the local menu-import service (/api/menu-import/*, same origin via the dev/preview proxy).
// Every call fails soft: { ok:false, reason } so the wizard can fall back to heuristics.
import { addSuggestions, addFlags, heuristicEnrich } from './enrichment.js';

export const BASE = '/api/menu-import';
const HEADERS = { 'content-type': 'application/json', 'x-icaffeos-menuimport': '1' };

const toReason = (e, status) => (status === 429 ? 'rate_limited' : status === 503 ? 'unavailable' : status === 504 ? 'timeout' : e?.name === 'AbortError' ? 'timeout' : 'network');

async function call(path, body, { timeoutMs = 120000, fetchImpl = (...a) => globalThis.fetch(...a), signal } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  try {
    const res = await fetchImpl(`${BASE}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: HEADERS, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, reason: data.error === 'rate_limited' ? 'rate_limited' : toReason(null, res.status), status: res.status, retryAfterSec: data.retryAfterSec };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, reason: toReason(e) };
  } finally { clearTimeout(timer); }
}

export const health = (o) => call('/health', undefined, { timeoutMs: 4000, ...o });

export async function proposeMapping(headers, rows, o = {}) {
  const sample = rows.slice(0, 8).map((r) => r.map((c) => (typeof c === 'number' ? c : String(c).slice(0, 80))));
  const t0 = Date.now();
  const r = await call('/map', { headers, sample }, { timeoutMs: 180000, ...o });
  return r.ok ? { ok: true, columns: r.data.columns || [], model: r.data.model, ms: r.data.ms ?? Date.now() - t0 } : r;
}

const CHUNK = 20;
/**
 * Enrich rows in chunks. Returns {rows, ok, reason, model, ms, aiSuggestions}. Falls back to keyword categories
 * when the model is unreachable. Rows never change here except for pending suggestions / AI flags.
 */
export async function enrichRows(rows, want, { existingCategories = [], onProgress, signal, ...o } = {}) {
  let cur = rows;
  let model = null;
  let ms = 0;
  let failure = null;
  const targets = rows.filter((r) => r.include && r.name);
  const idByIndex = new Map();
  const chunks = [];
  for (let i = 0; i < targets.length; i += CHUNK) chunks.push(targets.slice(i, i + CHUNK));
  let done = 0;
  let idx = 0;
  for (const chunk of chunks) {
    if (signal?.aborted) break;
    const payload = chunk.map((r) => { const i = idx++; idByIndex.set(i, r.id); return { i, name: r.name, category: r.category, description: r.description, nameEn: r.nameEn, nameAr: r.nameAr, price: r.price }; });
    const res = await call('/enrich', { rows: payload, existingCategories, want }, { timeoutMs: 240000, signal, ...o });
    if (!res.ok) { failure = res; break; }
    model = res.data.model; ms += res.data.ms || 0;
    cur = addSuggestions(cur, (res.data.suggestions || []).map((s) => ({ rowId: idByIndex.get(s.i), field: s.field, value: s.value, reason: s.reason, source: 'ai' })).filter((s) => s.rowId));
    cur = addFlags(cur, (res.data.flags || []).map((f) => ({ rowId: idByIndex.get(f.i), code: f.code, message: f.message })).filter((f) => f.rowId));
    done++;
    onProgress?.(done, chunks.length);
  }
  if (failure) cur = addSuggestions(cur, heuristicEnrich(cur));
  return { rows: cur, ok: !failure, reason: failure?.reason || null, model, ms };
}

// ---- images ----------------------------------------------------------------------------------
export async function startImage({ name, nameEn, description, category, style, size, prompt }, o = {}) {
  const r = await call('/image', { name, nameEn, description, category, style, size, prompt }, { timeoutMs: 60000, ...o });
  return r.ok ? { ok: true, job: r.data.job, phrase: r.data.phrase } : r;
}
export const imageStatus = (id, o) => call(`/image/${id}`, undefined, { timeoutMs: 8000, ...o });
export const cancelImage = (id, o) => call(`/image/${id}/cancel`, {}, { timeoutMs: 8000, ...o });
export const imageUrl = (id) => `${BASE}/image/${id}/file`;

/** Generate and wait. onStatus({status, position, ms}). Resolves {ok, url (blob), job} */
export async function generateImage(args, { onStatus, signal, pollMs = 1500, maxWaitMs = 600000, ...o } = {}) {
  const s = await startImage(args, o);
  if (!s.ok) return s;
  const id = s.job.id;
  const t0 = Date.now();
  for (;;) {
    if (signal?.aborted) { cancelImage(id, o); return { ok: false, reason: 'cancelled' }; }
    if (Date.now() - t0 > maxWaitMs) { cancelImage(id, o); return { ok: false, reason: 'timeout' }; }
    const st = await imageStatus(id, o);
    if (!st.ok) return st;
    const job = st.data.job;
    onStatus?.(job);
    if (job.status === 'done') {
      const f = await (o.fetchImpl || ((...a) => globalThis.fetch(...a)))(imageUrl(id));
      if (!f.ok) return { ok: false, reason: 'network' };
      return { ok: true, blob: await f.blob(), job, phrase: s.phrase };
    }
    if (['error', 'timeout', 'cancelled'].includes(job.status)) return { ok: false, reason: job.status === 'cancelled' ? 'cancelled' : 'failed', job };
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

export async function removeBackground(dataUrl, o = {}) {
  const r = await call('/bg-remove', { image: dataUrl }, { timeoutMs: 90000, ...o });
  return r.ok ? { ok: true, image: r.data.image, ms: r.data.ms } : r;
}
