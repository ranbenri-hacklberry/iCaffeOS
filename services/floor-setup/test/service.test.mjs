import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFloorSetupService } from '../server.mjs';
import { createStore, assertSafeDataDir } from '../store.mjs';
import { buildRedrawWorkflow, assertLoopbackUrl, createComfyClient, pngSize, outputSize, sketchRefSize } from '../comfy.mjs';
import { hasImageMetadata, stripImageMetadata } from '../metadata.mjs';

const seg = (m, p) => { const l = p.length + 2; return [0xff, m, l >> 8, l & 255, ...p]; };
const A = (s) => [...s].map((c) => c.charCodeAt(0));
const jpegWithGps = () => Buffer.from([0xff, 0xd8, ...seg(0xe0, A('JFIF\0')), ...seg(0xe1, A('Exif\0\0GPS32.08N')), ...seg(0xda, [1, 1, 0, 0, 63, 0]), 9, 9, 0xff, 0xd9]);
function tinyPng(w = 32, h = 16) {
  const b = Buffer.alloc(8 + 25 + 12);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  b.writeUInt32BE(0, 33); b.write('IEND', 37, 'ascii');
  return b;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'floor-setup-'));

async function call(svc, method, url, body, headers = {}) {
  const { Readable } = await import('node:stream');
  const req = Readable.from(body ? [Buffer.isBuffer(body) ? body : Buffer.from(body)] : []);
  req.method = method; req.url = url; req.headers = headers;
  let status = 0; let out = '';
  const res = { statusCode: 0, writeHead(c) { status = c; this.statusCode = c; }, end(s) { out = s; } };
  await svc.handler(req, res);
  return { status, body: JSON.parse(out) };
}

test('refuses non-loopback bind, foreign ports and data dirs inside served folders', () => {
  assert.throws(() => createFloorSetupService({ env: { FLOOR_SETUP_HOST: '0.0.0.0', FLOOR_SETUP_DATA_DIR: tmp() } }), /127\.0\.0\.1 only/);
  for (const p of [4028, 4029, 4032, 8188]) assert.throws(() => createFloorSetupService({ env: { FLOOR_SETUP_PORT: String(p), FLOOR_SETUP_DATA_DIR: tmp() } }), /another service/);
  assert.throws(() => assertSafeDataDir('/x/frontend_source/public/floor'), /served folder/);
  assert.throws(() => assertSafeDataDir('/x/dist/floor'), /served folder/);
  assert.throws(() => createFloorSetupService({ env: { FLOOR_SETUP_COMFY_URL: 'https://api.example.com', FLOOR_SETUP_DATA_DIR: tmp() } }), /non-loopback/);
});

test('layout round trip, business id validation', async () => {
  const svc = createFloorSetupService({ env: { FLOOR_SETUP_DATA_DIR: tmp() } });
  assert.equal((await call(svc, 'GET', '/api/floor-setup/layout?business=b1')).body.layout, null);
  const layout = { version: 1, status: 'draft', rooms: [{ id: 'r1', name: 'A', lengthCm: 800, widthCm: 600 }], tables: [] };
  assert.equal((await call(svc, 'PUT', '/api/floor-setup/layout?business=b1', JSON.stringify({ layout }))).status, 200);
  assert.deepEqual((await call(svc, 'GET', '/api/floor-setup/layout?business=b1')).body.layout, layout);
  assert.equal((await call(svc, 'GET', '/api/floor-setup/layout?business=../etc')).status, 400);
  assert.equal((await call(svc, 'PUT', '/api/floor-setup/layout?business=b1', JSON.stringify({ layout: { rooms: 1 } }))).status, 400);
});

test('photo is stored on disk outside public/ with EXIF/GPS stripped; max 2; non-images rejected', async () => {
  const dir = tmp();
  const svc = createFloorSetupService({ env: { FLOOR_SETUP_DATA_DIR: dir } });
  const r = await call(svc, 'POST', '/api/floor-setup/photo?business=b1', jpegWithGps());
  assert.equal(r.status, 201);
  const files = fs.readdirSync(path.join(dir, 'b1', 'photos')).filter((f) => !f.endsWith('.json'));
  assert.equal(files.length, 1);
  const saved = fs.readFileSync(path.join(dir, 'b1', 'photos', files[0]));
  assert.equal(hasImageMetadata(saved), false);
  assert.ok(!saved.toString('latin1').includes('GPS'));
  assert.ok(!path.join(dir, 'b1').split(path.sep).includes('public'));
  await call(svc, 'POST', '/api/floor-setup/photo?business=b1', jpegWithGps());
  assert.equal((await call(svc, 'POST', '/api/floor-setup/photo?business=b1', jpegWithGps())).status, 409);
  // max 2 per seating zone: another zone still accepts photos, and keeps its zone id
  const z = await call(svc, 'POST', '/api/floor-setup/photo?business=b1&room=terrace', jpegWithGps());
  assert.equal(z.status, 201);
  assert.equal(z.body.roomId, 'terrace');
  assert.equal((await call(svc, 'GET', '/api/floor-setup/photos?business=b1')).body.photos.filter((p) => p.roomId === 'terrace').length, 1);
  assert.equal((await call(svc, 'POST', '/api/floor-setup/photo?business=b1&room=../x', jpegWithGps())).status, 400);
  assert.equal((await call(svc, 'POST', '/api/floor-setup/photo?business=b2', Buffer.from('GIF89a'))).status, 400);
});

test('default data dir is <repo>/data/floor-setup and is git-ignored', () => {
  const svc = createFloorSetupService({ env: {} });
  assert.match(svc.store.root, /[/\\]data[/\\]floor-setup$/);
  const gi = fs.readFileSync(path.resolve(svc.store.root, '..', '..', '.gitignore'), 'utf8');
  assert.match(gi, /^\/?data\/floor-setup\/?$/m);
});

test('redraw stores a PROPOSED illustration (seat alignment pending) and only talks to loopback ComfyUI', async () => {
  const dir = tmp();
  const urls = [];
  const out = tinyPng(32, 16);
  const fetchImpl = async (u, init) => {
    urls.push(String(u));
    if (String(u).endsWith('/upload/image')) return { ok: true, json: async () => ({ name: 'x.png' }) };
    if (String(u).endsWith('/prompt')) { JSON.parse(init.body); return { ok: true, json: async () => ({ prompt_id: 'p1' }) }; }
    if (String(u).includes('/history/')) return { ok: true, json: async () => ({ p1: { outputs: { 12: { images: [{ filename: 'o.png', type: 'temp' }] } } } }) };
    if (String(u).includes('/view')) return { ok: true, arrayBuffer: async () => out };
    throw new Error('unexpected');
  };
  const comfy = createComfyClient({ fetchImpl, pollMs: 0, sleep: async () => {} });
  const svc = createFloorSetupService({ env: { FLOOR_SETUP_DATA_DIR: dir }, comfy });
  const layout = { version: 1, status: 'approved', rooms: [{ id: 'r1', name: 'A', lengthCm: 800, widthCm: 600 }], tables: [] };
  await call(svc, 'PUT', '/api/floor-setup/layout?business=b1', JSON.stringify({ layout }));
  assert.equal((await call(svc, 'POST', '/api/floor-setup/redraw?business=b1&room=nope', tinyPng())).status, 400);
  const r = await call(svc, 'POST', '/api/floor-setup/redraw?business=b1&room=r1', tinyPng(32, 16));
  assert.equal(r.status, 201);
  assert.equal(r.body.art.status, 'proposed');
  assert.equal(r.body.art.seatAlignment, 'pending');
  assert.equal(r.body.art.humanReview, 'pending');
  assert.ok(fs.existsSync(path.join(dir, 'b1', 'art', 'proposed', `${r.body.art.artId}.png`)));
  for (const u of urls) assert.match(u, /^http:\/\/127\.0\.0\.1:8188\//);
});

test('workflow: default ref mode (sketch + style photo as small references); hybrid mode; sizes', () => {
  const def = buildRedrawWorkflow({ sketchName: 's.png', styleName: 'p.jpg', width: 768, height: 576 });
  assert.equal(def[5].class_type, 'EmptyFlux2LatentImage');                 // default 'ref': empty latent
  assert.deepEqual(def[35].inputs.latent, ['38', 0]);                       // sketch (small) = 1st reference
  assert.deepEqual(def[36].inputs.conditioning, ['35', 0]);                 // style photo = 2nd reference
  assert.deepEqual([def[37].inputs.width, def[33].inputs.width], [512, 512]);
  assert.deepEqual(outputSize(960, 720), { width: 768, height: 576 });
  assert.deepEqual(outputSize(1024, 448), { width: 768, height: 336 });
  const wf = buildRedrawWorkflow({ sketchName: 's.png', styleName: 'p.jpg', width: 960, height: 720, mode: 'hybrid' });
  assert.deepEqual(wf[10].inputs.latent_image, ['31', 0]); // sketch = init latent (structure)
  assert.equal(wf[36].class_type, 'ReferenceLatent');      // style photo = the only reference
  assert.deepEqual(wf[36].inputs.conditioning, ['4', 0]);
  assert.deepEqual([wf[33].inputs.width, wf[33].inputs.height], [512, 384]); // small reference
  assert.equal(wf[35], undefined);
  assert.match(wf[4].inputs.text, /no people/);
  const noStyle = buildRedrawWorkflow({ sketchName: 's.png', width: 960, height: 720, mode: 'ref' });
  assert.equal(noStyle[32], undefined);
  assert.equal(noStyle[5].class_type, 'EmptyFlux2LatentImage');
  assert.throws(() => buildRedrawWorkflow({ sketchName: 's', width: 950, height: 720 }));
  assert.throws(() => assertLoopbackUrl('http://10.0.0.5:8188'));
  assert.deepEqual(pngSize(tinyPng(960, 720)), { width: 960, height: 720 });
});

test('metadata.mjs is identical to the frontend copy and strips GPS', () => {
  const here = path.dirname(new URL(import.meta.url).pathname);
  const fe = path.resolve(here, '..', '..', '..', 'frontend_source', 'src', 'pages', 'onboarding', 'floor', 'photoMetadata.js');
  assert.equal(fs.readFileSync(path.resolve(here, '..', 'metadata.mjs'), 'utf8'), fs.readFileSync(fe, 'utf8'));
  assert.equal(hasImageMetadata(stripImageMetadata(jpegWithGps())), false);
});

test('no cloud endpoints or SDKs in the service source', () => {
  const here = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const f of fs.readdirSync(here).filter((x) => x.endsWith('.mjs'))) {
    const src = fs.readFileSync(path.join(here, f), 'utf8');
    assert.doesNotMatch(src, /x\.ai|grok|openai|anthropic|gemini|replicate|supabase\.co|amazonaws|firebase/i, f);
    const urls = (src.match(/https?:\/\/[^\s'"`)]+/g) || []).filter((u) => !/^https?:\/\/(127\.0\.0\.1|local|\$\{svc\.host\})/.test(u));
    assert.deepEqual(urls, [], f);
  }
});

test('portrait rooms keep their aspect in the sketch reference; art PNG served only by safe id', async () => {
  assert.deepEqual(sketchRefSize(576, 1024), { width: 288, height: 512 });
  assert.deepEqual(sketchRefSize(1024, 512), { width: 512, height: 256 });
  const wf = buildRedrawWorkflow({ sketchName: 's.png', styleName: 'p.jpg', width: 576, height: 1024 });
  assert.deepEqual([wf[37].inputs.width, wf[37].inputs.height], [288, 512]);
  assert.deepEqual(outputSize(576, 1024, 1024), { width: 576, height: 1024 });
  const dir = tmp();
  const store = createStore({ dataDir: dir });
  const rec = store.saveProposedArt('b1', { png: tinyPng(), meta: { roomId: 'r1' } });
  const svc = createFloorSetupService({ env: { FLOOR_SETUP_DATA_DIR: dir }, store, comfy: {} });
  const { Readable } = await import('node:stream');
  const get = async (u) => { const req = Readable.from([]); req.method = 'GET'; req.url = u; req.headers = {}; const r = { statusCode: 0, h: null, out: null, writeHead(c, h) { this.statusCode = c; this.h = h; }, end(b) { this.out = b; } }; await svc.handler(req, r); return r; };
  const ok = await get(`/api/floor-setup/art?business=b1&art=${rec.artId}`);
  assert.equal(ok.statusCode, 200); assert.equal(ok.h['content-type'], 'image/png');
  assert.equal((await get('/api/floor-setup/art?business=b1&art=../../etc')).statusCode, 404);
  const list = await get('/api/floor-setup/arts?business=b1');
  assert.equal(JSON.parse(list.out).arts[0].artId, rec.artId);
});

test('inpaint: mask PNG, region from cm (old + new table), composite keeps outside pixels; loopback only', async () => {
  const { maskPng, regionPx, buildInpaintWorkflow } = await import('../inpaint.mjs');
  const m = maskPng(64, 32, { x: 8, y: 4, w: 16, h: 8 });
  assert.deepEqual(pngSize(m), { width: 64, height: 32 });
  const zlib = await import('node:zlib');
  const idat = m.subarray(m.indexOf('IDAT') + 4, m.length - 12 - 4);
  const raw = zlib.inflateSync(idat);
  const px = (x, y) => raw[y * 65 + 1 + x];
  assert.equal(px(8, 4), 255); assert.equal(px(23, 11), 255); assert.equal(px(7, 4), 0); assert.equal(px(8, 12), 0);
  const room = { lengthCm: 900, widthCm: 1600 }; const art = { width: 576, height: 1024 };
  const r = regionPx({ room, art, regions: [{ x: 470, y: 420, fw: 70, fd: 70 }, { x: 470, y: 470, fw: 70, fd: 70 }], marginCm: 0 });
  assert.deepEqual(r, { x: Math.floor((470 - 95) * 0.64), y: Math.floor((420 - 95) * 0.64), w: Math.ceil(565 * 0.64) - Math.floor(375 * 0.64), h: Math.ceil(565 * 0.64) - Math.floor(325 * 0.64) });
  assert.throws(() => regionPx({ room, art, regions: [{ x: 450, y: 800, fw: 900, fd: 1600 }] }), /region_too_large/);
  const wf = buildInpaintWorkflow({ artName: 'a.png', maskName: 'm.png', sketchName: 's.png', width: 576, height: 1024 });
  assert.deepEqual(wf[10].inputs.latent_image, ['43', 0]);              // masked latent of the current picture
  assert.equal(wf[44].class_type, 'ImageCompositeMasked');             // outside pixels come from the original
  assert.deepEqual([wf[44].inputs.destination, wf[44].inputs.mask], [['40', 0], ['41', 0]]);
  assert.deepEqual(wf[12].inputs.images, ['44', 0]);
  // service route with a fake comfy client
  const dir = tmp(); const store = createStore({ dataDir: dir });
  store.saveLayout('b1', { rooms: [{ id: 'r1', lengthCm: 900, widthCm: 1600 }], tables: [] });
  const base = store.saveProposedArt('b1', { png: tinyPng(576, 1024), meta: { roomId: 'r1' } });
  let got = null;
  const comfy = { inpaint: async (a) => { got = a; return { png: tinyPng(576, 1024), settings: { mode: 'inpaint' } }; } };
  const svc = createFloorSetupService({ env: { FLOOR_SETUP_DATA_DIR: dir }, store, comfy });
  const body = JSON.stringify({ sketchPngB64: tinyPng(576, 1024).toString('base64'), regions: [{ x: 470, y: 420, fw: 70, fd: 70 }] });
  const out = await call(svc, 'POST', `/api/floor-setup/inpaint?business=b1&room=r1&art=${base.artId}`, body);
  assert.equal(out.status, 201);
  assert.equal(out.body.art.baseArtId, base.artId);
  assert.equal(out.body.art.status, 'proposed');
  assert.deepEqual(pngSize(got.maskPng), { width: 576, height: 1024 });
  assert.equal((await call(svc, 'POST', '/api/floor-setup/inpaint?business=b1&room=r1&art=art_nope', body)).status, 404);
});

test('detect: homography maps the photo floor quad onto the room; detections snap to furniture; loopback only', async () => {
  const { homography, applyH, proposeLayout, detectFurniture } = await import('../detect.mjs');
  const H = homography([[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 0], [20, 0], [20, 20], [0, 20]]);
  assert.deepEqual(applyH(H, [5, 5]).map((v) => Math.round(v)), [10, 10]);
  // perspective: far edge narrow (back wall), near edge wide
  const floor = { backLeft: [400, 400], backRight: [600, 400], frontRight: [1000, 1000], frontLeft: [0, 1000] };
  const room = { id: 'r1', lengthCm: 900, widthCm: 1600 };
  const det = { floor, items: [
    { type: 'table', seats: 2, x: 500, y: 1000, against: 'none' },      // front centre
    { type: 'table', seats: 4, x: 420, y: 420, booth: true },            // far left booth
    { type: 'bar', x1: 450, y1: 405, x2: 550, y2: 405, stools: 4 },
    { type: 'bench', side: 'right', x1: 590, y1: 420, x2: 950, y2: 950 },
    { type: 'kitchen_door', x: 580, y: 400 },
  ] };
  const { layout, notes } = proposeLayout(det, room, { frontCm: 1450 });
  assert.equal(layout.tables.length, 2);
  assert.deepEqual([layout.tables[0].x, layout.tables[0].y], [450, 1450]);          // front edge of the photo = 1450 cm
  assert.equal(layout.tables[1].bench, 'both'); assert.equal(layout.tables[1].w, 140);
  assert.ok(layout.tables[1].y < 600 && layout.tables[1].x < 300);  // back-left part of the room (perspective: far rows are compressed in the photo)
  assert.equal(layout.fixtures.filter((f) => f.kind === 'stool').length, 4);
  assert.ok(layout.fixtures.some((f) => f.kind === 'bench' && f.x > 850));
  assert.ok(layout.fixtures.some((f) => f.kind === 'door' && f.y === 12));
  assert.ok(notes.includes('tables:2'));
  await assert.rejects(detectFurniture({ photoBytes: Buffer.from('x'), ollamaUrl: 'https://cloud.example.com' }), /non-loopback/);
  // service route with a fake detector
  const dir = tmp(); const store = createStore({ dataDir: dir });
  store.saveLayout('b1', { rooms: [room], tables: [] });
  const ph = store.savePhoto('b1', jpegWithGps(), 'r1');
  const svc = createFloorSetupService({ env: { FLOOR_SETUP_DATA_DIR: dir }, store, comfy: {}, detect: async () => det });
  const r = await call(svc, 'POST', `/api/floor-setup/detect?business=b1&room=r1&photo=${ph.photoId}`, JSON.stringify({ lengthCm: 900, widthCm: 1600, frontCm: 1450 }));
  assert.equal(r.status, 200);
  assert.equal(r.body.proposal.tables.length, 2);
});
