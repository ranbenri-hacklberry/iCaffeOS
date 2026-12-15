// iCaffeOS floor-setup service (Chapter 10 seating onboarding).
//  - Binds 127.0.0.1 ONLY; refuses other hosts and the ports of other Studio services.
//  - API under /api/floor-setup/*: health, layout (GET/PUT), photo (POST, metadata stripped), photos (GET),
//    redraw (POST: local ComfyUI FLUX, result stored as a PROPOSED illustration), art (GET png), arts (GET list).
//  - Files live under FLOOR_SETUP_DATA_DIR (default <repo>/data/floor-setup), never under public/ or dist/.
//  - Never logs layouts or image bytes: only op, status and timing. No cloud calls of any kind.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.mjs';
import { createComfyClient, assertLoopbackUrl, pngSize, promptForKind } from './comfy.mjs';
import { buildInpaintWorkflow, maskPng, regionPx } from './inpaint.mjs';
import { detectFurniture, proposeLayout } from './detect.mjs';

export const PREFIX = '/api/floor-setup';
const FORBIDDEN_PORTS = new Set([4028, 4029, 4032, 4177, 3001, 8797, 8796, 8798, 8799, 11434, 8188, 5432, 54321, 54322]);
const MAX_JSON = 1_000_000;
const MAX_IMAGE = 15 * 1024 * 1024;
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(obj)); };
async function readBody(req, max) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('too_large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}

export function createFloorSetupService(opts = {}) {
  const env = { ...(opts.env || process.env) };
  const host = env.FLOOR_SETUP_HOST || '127.0.0.1';
  const port = Number(env.FLOOR_SETUP_PORT || 8806);
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error(`floor-setup: refusing to bind ${host} (127.0.0.1 only)`);
  if (FORBIDDEN_PORTS.has(port)) throw new Error(`floor-setup: port ${port} belongs to another service`);
  const comfyUrl = assertLoopbackUrl(env.FLOOR_SETUP_COMFY_URL || 'http://127.0.0.1:8188');
  const store = opts.store || createStore({ dataDir: env.FLOOR_SETUP_DATA_DIR || path.join(REPO_ROOT, 'data', 'floor-setup') });
  const comfy = opts.comfy || createComfyClient({ comfyUrl, fetchImpl: opts.fetchImpl || fetch });
  const log = opts.log || (() => {});
  let redrawBusy = false;

  const handler = async (req, res) => {
    const t0 = Date.now();
    const url = new URL(req.url, 'http://local');
    const op = url.pathname.slice(PREFIX.length) || '/';
    try {
      if (!url.pathname.startsWith(PREFIX)) return json(res, 404, { error: 'not_found' });
      const biz = url.searchParams.get('business');
      if (op === '/health' && req.method === 'GET') return json(res, 200, { ok: true, service: 'floor-setup' });
      if (op === '/layout' && req.method === 'GET') return json(res, 200, { layout: store.loadLayout(biz) });
      if (op === '/layout' && req.method === 'PUT') {
        const body = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8') || '{}');
        return json(res, 200, { layout: store.saveLayout(biz, body.layout) });
      }
      if (op === '/photos' && req.method === 'GET') return json(res, 200, { photos: store.listPhotos(biz) });
      if (op === '/photo' && req.method === 'POST') {
        const roomId = url.searchParams.get('room') || null; // seating zone the photo belongs to
        if (store.listPhotos(biz).filter((p) => p.roomId === roomId).length >= 2) return json(res, 409, { error: 'max_photos' });
        return json(res, 201, store.savePhoto(biz, await readBody(req, MAX_IMAGE), roomId));
      }
      if (op === '/redraw' && req.method === 'POST') {
        if (redrawBusy) return json(res, 429, { error: 'busy' });
        const layout = store.loadLayout(biz);
        const roomId = url.searchParams.get('room');
        if (!layout?.rooms?.some((r) => r.id === roomId)) return json(res, 400, { error: 'unknown_room' });
        const sketchPng = await readBody(req, MAX_IMAGE);
        const photoId = url.searchParams.get('photo');
        const stylePhoto = photoId ? store.readPhoto(biz, photoId) : null;
        redrawBusy = true;
        try {
          const out = await comfy.redraw({ sketchPng, stylePhoto, prompt: promptForKind(layout.rooms.find((r) => r.id === roomId)?.kind), seed: Number(url.searchParams.get('seed') || 701), maxOutPx: Number(url.searchParams.get('max') || 0) || undefined });
          const record = store.saveProposedArt(biz, { png: out.png, meta: { roomId, stylePhotoId: stylePhoto ? photoId : null, generator: 'FLUX.2 klein 9B Q8, local ComfyUI', settings: out.settings, layoutStatus: layout.status, layoutUpdatedAt: layout.updatedAt || null } });
          return json(res, 201, { art: record });
        } finally { redrawBusy = false; }
      }
      if (op === '/detect' && req.method === 'POST') {
        // Local vision model reads the zone's side photo -> PROPOSED tables/fixtures in cm for the owner to confirm.
        // query: room, photo ; body: { lengthCm, widthCm } = the room size the owner confirmed (estimate allowed)
        if (redrawBusy) return json(res, 429, { error: 'busy' });
        const layout = store.loadLayout(biz);
        const room0 = layout?.rooms?.find((r) => r.id === url.searchParams.get('room'));
        if (!room0) return json(res, 400, { error: 'unknown_room' });
        const photo = store.readPhoto(biz, url.searchParams.get('photo'));
        if (!photo) return json(res, 404, { error: 'unknown_photo' });
        const body = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8') || '{}');
        const size = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 200 && Number(v) <= 5000 ? Math.round(Number(v)) : d);
        const room = { ...room0, lengthCm: size(body.lengthCm, room0.lengthCm), widthCm: size(body.widthCm, room0.widthCm) };
        redrawBusy = true;
        try {
          const det = await (opts.detect || detectFurniture)({ photoBytes: photo.bytes, ollamaUrl: env.FLOOR_SETUP_OLLAMA_URL || 'http://127.0.0.1:11434', fetchImpl: opts.fetchImpl || null });
          const out = proposeLayout(det, room, { frontCm: Number(body.frontCm) || undefined });
          return json(res, 200, { room: { id: room.id, lengthCm: room.lengthCm, widthCm: room.widthCm }, proposal: out.layout, notes: out.notes, detection: det });
        } finally { redrawBusy = false; }
      }
      if (op === '/inpaint' && req.method === 'POST') {
        // body: { sketchPngB64, regions: [{x,y,fw,fd}] (cm) } ; query: room, art (current illustration id), photo (optional)
        if (redrawBusy) return json(res, 429, { error: 'busy' });
        const layout = store.loadLayout(biz);
        const room = layout?.rooms?.find((r) => r.id === url.searchParams.get('room'));
        if (!room) return json(res, 400, { error: 'unknown_room' });
        const baseId = url.searchParams.get('art');
        const artPng = store.readArt(biz, baseId);
        if (!artPng) return json(res, 404, { error: 'unknown_art' });
        const body = JSON.parse((await readBody(req, MAX_IMAGE * 2)).toString('utf8') || '{}');
        const sketchPng = Buffer.from(String(body.sketchPngB64 || ''), 'base64');
        pngSize(sketchPng);
        const size = pngSize(artPng);
        const rect = regionPx({ room, art: size, regions: body.regions });
        const photoId = url.searchParams.get('photo');
        redrawBusy = true;
        try {
          const out = await comfy.inpaint({ artPng, maskPng: maskPng(size.width, size.height, rect), sketchPng, stylePhoto: photoId ? store.readPhoto(biz, photoId) : null, seed: Number(url.searchParams.get('seed') || 702), buildWorkflow: buildInpaintWorkflow });
          const record = store.saveProposedArt(biz, { png: out.png, meta: { roomId: room.id, baseArtId: baseId, region: rect, generator: 'FLUX.2 klein 9B Q8, local ComfyUI (masked inpaint)', settings: out.settings } });
          return json(res, 201, { art: record });
        } finally { redrawBusy = false; }
      }
      if (op === '/art' && req.method === 'GET') {
        // PNG of a generated illustration (metadata already stripped). Same loopback/same-origin rules as the rest.
        const png = store.readArt(biz, url.searchParams.get('art'));
        if (!png) return json(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' });
        return res.end(png);
      }
      if (op === '/arts' && req.method === 'GET') return json(res, 200, { arts: store.listArt(biz) });
      return json(res, 404, { error: 'not_found' });
    } catch (err) {
      const status = err.status || (err.code === 'unsupported_image' || err.code === 'bad_jpeg' || err.code === 'bad_png' || err instanceof SyntaxError ? 400 : 500);
      return json(res, status, { error: err.code || err.message || 'error' });
    } finally {
      log({ op, method: req.method, status: res.statusCode, ms: Date.now() - t0 });
    }
  };
  return { host, port, handler, store, listen: () => new Promise((ok) => { const s = http.createServer(handler); s.listen(port, host, () => ok(s)); }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const svc = createFloorSetupService({ log: (l) => console.log(JSON.stringify(l)) });
  svc.listen().then(() => console.log(`floor-setup listening on http://${svc.host}:${svc.port}${PREFIX} (data: ${svc.store.root})`));
}
