// iCaffeOS menu-import AI service.
//  - Binds 127.0.0.1 ONLY (refuses any other host, and the ports of other Studio services).
//  - Exposes a deliberately narrow API under /api/menu-import/*: column mapping + enrichment (local Ollama),
//    image generation (local ComfyUI FLUX, single-job queue), background removal (local rembg).
//  - Safe to put behind a reverse proxy / tunnel that forwards ONLY /api/menu-import/* later: every endpoint has
//    size limits, per-client + global rate limits, timeouts, optional demo token and a kill switch that is only
//    reachable from the machine itself (never through the proxy).
//  - Never logs cell contents, prompts or images: only op, status and timing.
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assertLoopback, buildMapPrompt, buildEnrichPrompt, chatJson, schemas, sanitizeMapping, sanitizeEnrichment, visualPhrase, LLM_LIMITS } from './llm.mjs';
import { createImageQueue, buildImagePrompt, IMAGE_SIZES } from './images.mjs';
import { prepareDishVisualJob } from './dishVisuals.mjs';
import { createBgRemover } from './bgremove.mjs';
import { createLimiter } from './limits.mjs';

export const PREFIX = '/api/menu-import';
const FORBIDDEN_PORTS = new Set([4028, 4177, 3001, 8797, 8796, 8798, 11434, 8188, 5432, 54321]);
const PROTECTED_MODELS = new Set(['gemma4:12b-it-qat']);
const HEADER = 'x-icaffeos-menuimport';

const json = (res, code, obj, extra = {}) => {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
  res.end(body);
};

async function readBody(req, max) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max) throw Object.assign(new Error('too_large'), { code: 'too_large' });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const isLoopbackAddr = (a) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(a);

export function createMenuImportService(opts = {}) {
  const env = { ...(opts.env || process.env) };
  const host = env.MENU_IMPORT_HOST || '127.0.0.1';
  const port = Number(env.MENU_IMPORT_PORT || 8799);
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error(`menu-import: refusing to bind ${host} (127.0.0.1 only)`);
  if (FORBIDDEN_PORTS.has(port)) throw new Error(`menu-import: port ${port} belongs to another service`);
  const model = env.MENU_IMPORT_MODEL || 'gemma4:e4b-it-qat';
  if (PROTECTED_MODELS.has(model)) throw new Error('menu-import: that model is reserved and must not be used here');
  const ollamaUrl = assertLoopback(env.MENU_IMPORT_OLLAMA_URL || 'http://127.0.0.1:11434', 'MENU_IMPORT_OLLAMA_URL');
  const comfyUrl = assertLoopback(env.MENU_IMPORT_COMFY_URL || 'http://127.0.0.1:8188', 'MENU_IMPORT_COMFY_URL');
  const token = env.MENU_IMPORT_DEMO_TOKEN || '';
  const trustProxy = env.MENU_IMPORT_TRUST_PROXY === '1';
  const fetchImpl = opts.fetchImpl || fetch;
  const now = opts.now || (() => Date.now());
  const log = opts.log || (() => {});
  const cfg = {
    perClientLlmPerMin: Number(env.MENU_IMPORT_LLM_PER_MIN || 12),
    perClientImgPerHour: Number(env.MENU_IMPORT_IMG_PER_HOUR || 12),
    globalImgPerHour: Number(env.MENU_IMPORT_IMG_GLOBAL_PER_HOUR || 60),
    perClientBgPerMin: Number(env.MENU_IMPORT_BG_PER_MIN || 10),
    llmQueueMax: 3,
    llmTimeoutMs: Number(env.MENU_IMPORT_LLM_TIMEOUT_MS || 180000),
  };
  const limiter = createLimiter({ now });
  const images = opts.images || createImageQueue({ comfyUrl, fetchImpl, now, log: (m) => log({ op: 'images', msg: m }), idleUnloadMs: Number(env.MENU_IMPORT_IDLE_UNLOAD_MS || 45000), jobTimeoutMs: Number(env.MENU_IMPORT_IMAGE_TIMEOUT_MS || 240000) });
  const bg = opts.bg || createBgRemover();
  let killed = false;
  let llmActive = 0;
  let llmWaiting = 0;
  const llmTail = { p: Promise.resolve() };
  const llmRun = (fn) => {
    if (llmWaiting >= cfg.llmQueueMax) throw Object.assign(new Error('busy'), { code: 'busy' });
    llmWaiting++;
    const run = llmTail.p.then(async () => { llmWaiting--; llmActive++; try { return await fn(); } finally { llmActive--; } });
    llmTail.p = run.catch(() => {});
    return run;
  };

  const clientKey = (req) => {
    if (trustProxy) {
      const cf = req.headers['cf-connecting-ip'];
      if (cf) return `ip:${String(cf).slice(0, 64)}`;
      const xff = req.headers['x-forwarded-for'];
      if (xff) return `ip:${String(xff).split(',')[0].trim().slice(0, 64)}`;
    }
    return `ip:${req.socket.remoteAddress}`;
  };
  /** True only for a request made directly on this machine (not relayed by a proxy/tunnel). */
  const hostOk = (req) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(String(req.headers.host || ''));
  const isLocalDirect = (req) => isLoopbackAddr(req.socket.remoteAddress) && hostOk(req) && !req.headers.origin && !req.headers.referer
    && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'] && !req.headers.forwarded;

  const originOk = (req) => {
    const o = req.headers.origin;
    if (!o) return true; // same-origin GETs / curl on the box
    const allowed = (env.MENU_IMPORT_ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (allowed.includes(o)) return true;
    return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)(:\d+)?$/.test(o);
  };

  async function ollamaUp() {
    try {
      const r = await fetchImpl(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(1500) });
      if (!r.ok) return { up: false, installed: false };
      const b = await r.json();
      return { up: true, installed: (b.models || []).some((m) => m.name === model || m.model === model) };
    } catch { return { up: false, installed: false }; }
  }
  async function comfyUp() {
    try { return (await fetchImpl(`${comfyUrl}/system_stats`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
  }

  async function handle(req, res) {
    const t0 = now();
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const done = (code) => log({ op: `${req.method} ${p.replace(/\/[A-Za-z0-9_-]{12}(\/|$)/, '/:id$1')}`, status: code, ms: now() - t0 });
    const reply = (code, obj, extra) => { done(code); return json(res, code, obj, extra); };
    try {
      if (!p.startsWith(`${PREFIX}/`) && p !== PREFIX) return reply(404, { error: 'not_found' });
      const route = p.slice(PREFIX.length) || '/';
      const local = isLocalDirect(req);
      if (req.method === 'POST' && req.headers[HEADER] !== '1') return reply(400, { error: 'missing_header' });
      if (req.method === 'POST' && !originOk(req)) return reply(403, { error: 'origin' });

      // ---- admin (machine-local only; never reachable through a proxy) ----
      if (route === '/admin/kill' || route === '/admin/enable' || route === '/admin/stats') {
        if (!local) return reply(404, { error: 'not_found' });
        if (route === '/admin/stats') return reply(200, { killed, images: images.state(), llmActive, llmWaiting, cfg });
        if (req.method !== 'POST') return reply(405, { error: 'method' });
        if (route === '/admin/kill') { killed = true; bg.kill?.(); await images.kill(); return reply(200, { killed: true }); }
        killed = false; images.enable(); return reply(200, { killed: false });
      }
      if (route === '/health' && req.method === 'GET') {
        const [o, c] = await Promise.all([ollamaUp(), comfyUp()]);
        return reply(200, { ok: true, killed, model, llm: !killed && o.up && o.installed, imageGen: !killed && c && !images.state().disabled, bgRemove: !killed, images: { queued: images.state().queued, running: !!images.state().running }, limits: { rowsPerEnrich: LLM_LIMITS.maxRows, imageSizes: Object.keys(IMAGE_SIZES), imagesPerHour: cfg.perClientImgPerHour } });
      }
      if (killed) return reply(503, { error: 'disabled' });
      if (token && !local) {
        const given = String(req.headers['x-menuimport-token'] || '');
        const a = Buffer.from(given); const b = Buffer.from(token);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return reply(401, { error: 'token' });
      }
      const key = clientKey(req);

      // ---- LLM endpoints ----
      if ((route === '/map' || route === '/enrich') && req.method === 'POST') {
        const lim = limiter.hit(`llm:${key}`, cfg.perClientLlmPerMin, 60_000);
        if (!lim.ok && !local) return reply(429, { error: 'rate_limited', retryAfterSec: lim.retryAfterSec }, { 'retry-after': String(lim.retryAfterSec) });
        let body;
        try { body = JSON.parse((await readBody(req, 200 * 1024)).toString('utf8') || '{}'); } catch (e) { return reply(e.code === 'too_large' ? 413 : 400, { error: e.code === 'too_large' ? 'too_large' : 'bad_json' }); }
        if (route === '/map') {
          const headers = Array.isArray(body.headers) ? body.headers.slice(0, LLM_LIMITS.maxHeaders).map((h) => str(String(h ?? ''), 80)) : null;
          const sample = Array.isArray(body.sample) ? body.sample.slice(0, LLM_LIMITS.maxSampleRows).filter(Array.isArray) : null;
          if (!headers || !headers.length || !sample) return reply(400, { error: 'bad_request' });
          const out = await llmRun(() => chatJson({ ollamaUrl, model, fetchImpl, timeoutMs: cfg.llmTimeoutMs, prompt: buildMapPrompt({ headers, sample }), schema: schemas.map }));
          return reply(200, { columns: sanitizeMapping(out.json, headers.length), model, ms: out.ms });
        }
        const want = { categories: !!body.want?.categories, descriptions: !!body.want?.descriptions, english: !!body.want?.english, arabic: !!body.want?.arabic, flags: !!body.want?.flags };
        const rows = Array.isArray(body.rows) ? body.rows.slice(0, LLM_LIMITS.maxRows).map((r) => ({ i: Number(r?.i), name: str(r?.name, 120), category: str(r?.category, 60), description: str(r?.description, 160), nameEn: str(r?.nameEn, 120), nameAr: str(r?.nameAr, 120), price: typeof r?.price === 'number' && Number.isFinite(r.price) ? r.price : null })).filter((r) => Number.isInteger(r.i) && r.name) : null;
        if (!rows || !rows.length) return reply(400, { error: 'bad_request' });
        const cats = Array.isArray(body.existingCategories) ? body.existingCategories.slice(0, 30).map((c) => str(String(c), 60)) : [];
        const out = await llmRun(() => chatJson({ ollamaUrl, model, fetchImpl, timeoutMs: cfg.llmTimeoutMs, numPredict: 4096, prompt: buildEnrichPrompt({ rows, existingCategories: cats, want }), schema: schemas.enrich }));
        return reply(200, { ...sanitizeEnrichment(out.json, rows, want), model, ms: out.ms });
      }

      // ---- chef dish visual generation ----
      if (route === '/dish-visual' && req.method === 'POST') {
        let body;
        try { body = JSON.parse((await readBody(req, 20 * 1024)).toString('utf8') || '{}'); } catch (e) { return reply(e.code === 'too_large' ? 413 : 400, { error: e.code === 'too_large' ? 'too_large' : 'bad_json' }); }
        const g = limiter.hit('img:global', cfg.globalImgPerHour, 3600_000);
        if (!g.ok) return reply(429, { error: 'rate_limited_global', retryAfterSec: g.retryAfterSec }, { 'retry-after': String(g.retryAfterSec) });
        const c = limiter.hit(`img:${key}`, cfg.perClientImgPerHour * (local ? 10 : 1), 3600_000);
        if (!c.ok) return reply(429, { error: 'rate_limited', retryAfterSec: c.retryAfterSec }, { 'retry-after': String(c.retryAfterSec) });
        let prep;
        try { prep = prepareDishVisualJob(body); } catch (e) { return reply(400, { error: e.message || 'bad_request' }); }
        try {
          const job = images.enqueue({ prompt: prep.prompt, size: prep.size, seed: prep.seed, owner: key });
          return reply(202, {
            id: job.id,
            job,
            kind: prep.kind,
            prompt: prep.prompt,
            seed: prep.seed,
            workflowHash: prep.workflowHash,
            grid: prep.grid,
          });
        } catch (e) {
          return reply(e.code === 'queue_full' ? 429 : 503, { error: e.code || 'failed' });
        }
      }

      // ---- image generation ----
      if (route === '/image' && req.method === 'POST') {
        let body;
        try { body = JSON.parse((await readBody(req, 20 * 1024)).toString('utf8') || '{}'); } catch { return reply(400, { error: 'bad_json' }); }
        const name = str(body.name, 100).trim();
        if (!name) return reply(400, { error: 'bad_request' });
        const g = limiter.hit('img:global', cfg.globalImgPerHour, 3600_000);
        if (!g.ok) return reply(429, { error: 'rate_limited_global', retryAfterSec: g.retryAfterSec }, { 'retry-after': String(g.retryAfterSec) });
        const c = limiter.hit(`img:${key}`, cfg.perClientImgPerHour * (local ? 10 : 1), 3600_000);
        if (!c.ok) return reply(429, { error: 'rate_limited', retryAfterSec: c.retryAfterSec }, { 'retry-after': String(c.retryAfterSec) });
        const phrase = await visualPhrase({ ollamaUrl, model, name, nameEn: str(body.nameEn, 100), description: str(body.description, 120), category: str(body.category, 40), fetchImpl });
        const prompt = buildImagePrompt({ phrase, style: ['studio', 'plain', 'rustic'].includes(body.style) ? body.style : 'studio', extra: str(body.prompt, 160) });
        try {
          const job = images.enqueue({ prompt, size: typeof body.size === 'string' && IMAGE_SIZES[body.size] ? body.size : '1:1', seed: Number.isInteger(body.seed) ? body.seed : undefined, owner: key });
          return reply(202, { job, phrase });
        } catch (e) {
          return reply(e.code === 'queue_full' ? 429 : 503, { error: e.code || 'failed' });
        }
      }
      const m = route.match(/^\/image\/([A-Za-z0-9_-]{8,24})(\/file|\/cancel)?$/);
      if (m) {
        const id = m[1];
        const owner = images.owner(id);
        if (owner === undefined) return reply(404, { error: 'not_found' });
        if (owner !== key && !local) return reply(404, { error: 'not_found' });
        if (m[2] === '/cancel' && req.method === 'POST') return reply(200, { cancelled: images.cancel(id) });
        if (m[2] === '/file' && req.method === 'GET') {
          const png = images.png(id);
          if (!png) return reply(404, { error: 'not_ready' });
          done(200);
          res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'content-length': png.length });
          return res.end(png);
        }
        if (!m[2] && req.method === 'GET') return reply(200, { job: images.get(id) });
        return reply(405, { error: 'method' });
      }

      // ---- background removal ----
      if (route === '/bg-remove' && req.method === 'POST') {
        const l = limiter.hit(`bg:${key}`, cfg.perClientBgPerMin, 60_000);
        if (!l.ok && !local) return reply(429, { error: 'rate_limited', retryAfterSec: l.retryAfterSec });
        let body;
        try { body = JSON.parse((await readBody(req, Math.ceil(bg.maxBytes * 1.4) + 1024)).toString('utf8') || '{}'); } catch (e) { return reply(e.code === 'too_large' ? 413 : 400, { error: e.code === 'too_large' ? 'too_large' : 'bad_json' }); }
        const mm = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
        if (!mm) return reply(400, { error: 'bad_image' });
        try {
          const out = await bg.run(Buffer.from(mm[2], 'base64'));
          return reply(200, { image: `data:image/png;base64,${out.png.toString('base64')}`, ms: out.ms });
        } catch (e) {
          return reply(e.code === 'busy' ? 429 : e.code === 'too_large' ? 413 : 500, { error: e.code || 'failed' });
        }
      }
      return reply(404, { error: 'not_found' });
    } catch (e) {
      const code = e.code === 'busy' ? 429 : /llm_timeout|aborted/i.test(String(e.message)) ? 504 : /ollama|fetch failed|ECONNREFUSED/i.test(String(e.message)) ? 503 : 500;
      done(code);
      return json(res, code, { error: code === 429 ? 'busy' : code === 504 ? 'llm_timeout' : code === 503 ? 'llm_unavailable' : 'internal' });
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  server.headersTimeout = 15_000;
  server.requestTimeout = 60_000;
  return {
    server, handle, images, bg, config: { host, port, model, ollamaUrl, comfyUrl }, limiter,
    listen: () => new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: () => new Promise((resolve) => { images.shutdown?.(); server.close(() => resolve()); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const svc = createMenuImportService({ log: (e) => console.log(JSON.stringify({ t: new Date().toISOString(), ...e })) });
  svc.listen().then((a) => console.log(`menu-import listening on ${a.address}:${a.port} model=${svc.config.model}`));
  const stop = () => { svc.close().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
