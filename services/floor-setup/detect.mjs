// "Propose the floor plan FROM THE PHOTO" (Chapter 10 seating), local only.
//  1. A local vision model (Ollama on 127.0.0.1, e.g. qwen3.5:9b) lists the furniture it sees in the side photo,
//     each with the image point where it touches the floor, plus the 4 corners of the visible floor.
//  2. A ground-plane homography maps those image points onto the room rectangle (owner-confirmed size, cm).
//  3. The detections are snapped to standard furniture (2-top 70x70 / 4-top / booth 140x70 + banquettes,
//     wall bench, bar counter + stools, kitchen door, POS) -> a PROPOSED layout the owner confirms and fixes.
// Everything here is an estimate from one perspective photo; nothing is applied without the owner.
import http from 'node:http';
import { assertLoopbackUrl } from './comfy.mjs';

/** POST JSON over plain node:http (global fetch gives up after 300 s of no headers; a cold vision model can take longer to load). */
function httpPostJson(url, body, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const txt = Buffer.concat(chunks).toString('utf8'); resolve({ ok: res.statusCode < 300, status: res.statusCode, json: async () => JSON.parse(txt) }); });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('ollama_timeout')));
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

export const DETECT_MODEL = 'qwen3.5:9b-q8_0';
export const DETECT_PROMPT = `You are looking at ONE photo of an empty restaurant dining room taken from the entrance, looking towards the back wall.
List the furniture standing on the floor. Use image coordinates normalised to 0..1000 (x from the left edge, y from the top edge).
For every item give the point where it touches the FLOOR (the bottom centre of the table legs / bench base), not the table top.
Return ONLY JSON of this shape:
{"floor":{"backLeft":[x,y],"backRight":[x,y],"frontLeft":[x,y],"frontRight":[x,y]},
 "items":[{"type":"table","seats":2,"x":0,"y":0,"against":"none|left_wall|right_wall|bench","booth":false}, {"type":"bench","side":"left|right","x1":0,"y1":0,"x2":0,"y2":0}, {"type":"bar","x1":0,"y1":0,"x2":0,"y2":0,"stools":0}, {"type":"kitchen_door","x":0,"y":0}, {"type":"pos","x":0,"y":0}]}
"floor" = where the floor meets the back wall (left/right corners) and where the floor leaves the photo at the bottom (left/right).
Count every table you can see, including partly hidden ones far away. "seats" = chairs + bench places at that table.`;

/** 3x3 homography H with H*[u,v,1] ~ [x,y,1] from 4 point pairs (DLT, Gaussian elimination). */
export function homography(src, dst) {
  const A = []; const b = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = src[i]; const [x, y] = dst[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  const n = 8; const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error('degenerate_floor');
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const h = M.map((r, i) => r[n] / r[i]);
  return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
}
export function applyH(H, [u, v]) {
  const w = H[2][0] * u + H[2][1] * v + H[2][2];
  return [(H[0][0] * u + H[0][1] * v + H[0][2]) / w, (H[1][0] * u + H[1][1] * v + H[1][2]) / w];
}

/**
 * Image floor quad -> room rectangle. The back corners map to the back wall (y = 0). The photo's bottom edge
 * is not the entrance wall: the camera stands inside the room, so the front edge maps to y = frontCm
 * (default: the room depth minus 150 cm, an estimate the owner can correct by confirming the size).
 */
export function floorMapping(floor, room, { frontCm = Math.max(100, room.widthCm - 150) } = {}) {
  const src = [floor.backLeft, floor.backRight, floor.frontRight, floor.frontLeft];
  const dst = [[0, 0], [room.lengthCm, 0], [room.lengthCm, frontCm], [0, frontCm]];
  return homography(src, dst);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r5 = (v) => Math.round(v / 5) * 5;

/** Detections (image space) -> proposed layout (cm). Returns { layout, notes }. */
export function proposeLayout(det, room, { frontCm } = {}) {
  const H = floorMapping(det.floor, room, { frontCm });
  const toCm = (x, y) => { const [cx, cy] = applyH(H, [x, y]); return [clamp(r5(cx), 0, room.lengthCm), clamp(r5(cy), 0, room.widthCm)]; };
  const tables = []; const fixtures = []; const notes = [];
  let n = 0; let fx = 0;
  const items = Array.isArray(det.items) ? det.items : [];
  for (const it of items) {
    if (it.type === 'table') {
      const [x, y] = toCm(it.x, it.y);
      const seats = clamp(Math.round(Number(it.seats) || 2), 1, 12);
      const booth = !!it.booth;
      const big = booth || seats >= 4;
      const nearRight = it.against === 'right_wall' || (it.against === 'bench' && x > room.lengthCm / 2);
      const nearLeft = it.against === 'left_wall' || (it.against === 'bench' && x <= room.lengthCm / 2);
      const w = booth ? 140 : big ? 120 : (nearLeft || nearRight ? 60 : 70);
      const d = booth ? 70 : big ? 75 : (nearLeft || nearRight ? 75 : 70);
      n += 1;
      tables.push({ id: `auto_t${n}`, roomId: room.id, code: String(n), shape: 'rect', w, d, seats: booth ? Math.max(4, seats) : seats, rot: 0,
        x: clamp(x, w / 2, room.lengthCm - w / 2), y: clamp(y, d / 2, room.widthCm - d / 2), ...(booth ? { bench: 'both' } : nearRight ? { bench: 'right' } : nearLeft && it.against === 'bench' ? { bench: 'left' } : {}), auto: true });
      if (booth) {
        const t = tables[tables.length - 1];
        fixtures.push({ id: `auto_f${++fx}`, roomId: room.id, kind: 'bench', x: t.x, y: t.y - 80, w: 160, d: 45 }, { id: `auto_f${++fx}`, roomId: room.id, kind: 'bench', x: t.x, y: t.y + 80, w: 160, d: 45 });
      }
    } else if (it.type === 'bench' || it.type === 'bar') {
      const [x1, y1] = toCm(it.x1, it.y1); const [x2, y2] = toCm(it.x2, it.y2);
      const along = Math.abs(y2 - y1) >= Math.abs(x2 - x1);
      const thick = it.type === 'bar' ? 70 : 55;
      const cx = (x1 + x2) / 2; const cy = (y1 + y2) / 2;
      const len = Math.max(100, along ? Math.abs(y2 - y1) : Math.abs(x2 - x1));
      let f = { id: `auto_f${++fx}`, roomId: room.id, kind: it.type, x: r5(cx), y: r5(cy), w: along ? thick : r5(len), d: along ? r5(len) : thick };
      if (it.type === 'bench' && it.side === 'right') f = { ...f, x: room.lengthCm - thick / 2 - 5 };
      if (it.type === 'bench' && it.side === 'left') f = { ...f, x: thick / 2 + 5 };
      fixtures.push(f);
      const stools = it.type === 'bar' ? clamp(Math.round(Number(it.stools) || 0), 0, 30) : 0;
      if (stools) {
        const span = (along ? f.d : f.w) - 20;
        for (let i = 0; i < stools; i++) {
          const o = -span / 2 + (span * (i + 0.5)) / stools;
          fixtures.push({ id: `auto_f${++fx}`, roomId: room.id, kind: 'stool', w: 30, d: 30, ...(along ? { x: f.x - thick / 2 - 30, y: r5(f.y + o) } : { x: r5(f.x + o), y: f.y + thick / 2 + 30 }) });
        }
        notes.push(`bar_stools:${stools}`);
      }
    } else if (it.type === 'kitchen_door' || it.type === 'pos') {
      const [x, y] = toCm(it.x, it.y);
      fixtures.push({ id: `auto_f${++fx}`, roomId: room.id, kind: it.type === 'pos' ? 'pos' : 'door', x, y: it.type === 'pos' ? y : 12, w: it.type === 'pos' ? 60 : 130, d: it.type === 'pos' ? 50 : 24 });
    }
  }
  notes.push(`tables:${tables.length}`);
  return { layout: { tables, fixtures }, notes };
}

/** Ask the local vision model. Loopback Ollama only. */
export async function detectFurniture({ photoBytes, ollamaUrl = 'http://127.0.0.1:11434', model = DETECT_MODEL, fetchImpl = null, timeoutMs = 900_000 }) {
  const base = assertLoopbackUrl(ollamaUrl);
  const payload = {
    model, stream: false, format: 'json', think: false, keep_alive: '2m', options: { temperature: 0.1, num_ctx: 8192 },
    messages: [{ role: 'user', content: DETECT_PROMPT, images: [Buffer.from(photoBytes).toString('base64')] }],
  };
  {
    const res = fetchImpl
      ? await fetchImpl(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      : await httpPostJson(`${base}/api/chat`, payload, { timeoutMs });
    if (!res.ok) throw new Error(`ollama_${res.status}`);
    const body = await res.json();
    const txt = body?.message?.content || '';
    const json = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
    if (!json?.floor || !Array.isArray(json.items)) throw new Error('bad_detection');
    return json;
  }
}
