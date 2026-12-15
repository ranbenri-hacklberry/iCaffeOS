// File-backed storage for the floor-setup service. Everything lives under DATA_DIR/<business>/:
//   layout.json            the editor layout (draft or approved)
//   photos/<id>.<ext>      style photos of an EMPTY seating zone, metadata stripped (+ <id>.json: { roomId })
//   art/proposed/<id>.png  FLUX redraw candidates + <id>.json (status "proposed", seat alignment "pending")
// DATA_DIR must not be inside any public/ or dist/ directory, and is git-ignored (data/ in the repo root).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { stripImageMetadata, sniffImageType } from './metadata.mjs';

export const BIZ_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ID_RE = /^[a-z0-9_]{1,64}$/;

export function assertSafeDataDir(dir) {
  const abs = path.resolve(dir);
  const parts = abs.split(path.sep);
  if (parts.some((p) => ['public', 'dist', 'dist-prev', 'static', 'www'].includes(p))) throw new Error(`floor-setup: DATA_DIR ${abs} is inside a served folder`);
  return abs;
}

export function createStore({ dataDir, now = () => Date.now() }) {
  const root = assertSafeDataDir(dataDir);
  const bizDir = (biz) => {
    if (!BIZ_RE.test(String(biz || ''))) throw Object.assign(new Error('bad_business'), { status: 400 });
    return path.join(root, biz);
  };
  const ensure = (d) => { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
  const writeAtomic = (file, data) => { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, data, { mode: 0o600 }); fs.renameSync(tmp, file); };
  const newId = (p) => `${p}_${now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

  return {
    root,
    loadLayout(biz) {
      const f = path.join(bizDir(biz), 'layout.json');
      return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
    },
    saveLayout(biz, layout) {
      if (!layout || typeof layout !== 'object' || !Array.isArray(layout.rooms) || !Array.isArray(layout.tables)) throw Object.assign(new Error('bad_layout'), { status: 400 });
      const clean = JSON.parse(JSON.stringify(layout));
      writeAtomic(path.join(ensure(bizDir(biz)), 'layout.json'), JSON.stringify(clean, null, 1));
      return clean;
    },
    savePhoto(biz, bytes, roomId = null) {
      if (roomId != null && roomId !== '' && !BIZ_RE.test(String(roomId))) throw Object.assign(new Error('bad_room'), { status: 400 });
      const clean = Buffer.from(stripImageMetadata(new Uint8Array(bytes)));
      const mime = sniffImageType(clean);
      const id = newId('ph');
      const file = path.join(ensure(path.join(bizDir(biz), 'photos')), `${id}.${mime === 'image/png' ? 'png' : 'jpg'}`);
      writeAtomic(file, clean);
      writeAtomic(path.join(path.dirname(file), `${id}.json`), JSON.stringify({ roomId: roomId || null }));
      return { photoId: id, roomId: roomId || null, mime, bytes: clean.length, createdAt: new Date(now()).toISOString() };
    },
    listPhotos(biz) {
      const d = path.join(bizDir(biz), 'photos');
      if (!fs.existsSync(d)) return [];
      return fs.readdirSync(d).filter((f) => /\.(jpg|png)$/.test(f)).map((f) => {
        const st = fs.statSync(path.join(d, f));
        const id = f.replace(/\.(jpg|png)$/, '');
        let roomId = null;
        try { roomId = JSON.parse(fs.readFileSync(path.join(d, `${id}.json`), 'utf8')).roomId ?? null; } catch { /* legacy */ }
        return { photoId: id, roomId, mime: f.endsWith('.png') ? 'image/png' : 'image/jpeg', bytes: st.size, createdAt: st.mtime.toISOString() };
      });
    },
    readPhoto(biz, photoId) {
      if (!ID_RE.test(String(photoId || ''))) return null;
      const d = path.join(bizDir(biz), 'photos');
      for (const ext of ['jpg', 'png']) { const f = path.join(d, `${photoId}.${ext}`); if (fs.existsSync(f)) return { bytes: fs.readFileSync(f), name: `${photoId}.${ext}` }; }
      return null;
    },
    readArt(biz, artId) {
      if (!ID_RE.test(String(artId || ''))) return null;
      const f = path.join(bizDir(biz), 'art', 'proposed', `${artId}.png`);
      return fs.existsSync(f) ? fs.readFileSync(f) : null;
    },
    listArt(biz) {
      const d = path.join(bizDir(biz), 'art', 'proposed');
      if (!fs.existsSync(d)) return [];
      return fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { return null; } }).filter(Boolean);
    },
    saveProposedArt(biz, { png, meta }) {
      const id = newId('art');
      const d = ensure(path.join(bizDir(biz), 'art', 'proposed'));
      const clean = Buffer.from(stripImageMetadata(new Uint8Array(png)));
      writeAtomic(path.join(d, `${id}.png`), clean);
      const record = { ...meta, artId: id, status: 'proposed', seatAlignment: 'pending', humanReview: 'pending', sha256: crypto.createHash('sha256').update(clean).digest('hex'), createdAt: new Date(now()).toISOString() };
      writeAtomic(path.join(d, `${id}.json`), JSON.stringify(record, null, 1));
      return record;
    },
  };
}
