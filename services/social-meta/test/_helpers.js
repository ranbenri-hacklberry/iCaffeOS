// Shared test helpers: tiny PNG/JPEG builders, a fake converter (no sharp/sips needed), signed-call helpers.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { sniffImage } from '../core/media.js';

function crc32(buf) {
  let c; const table = [];
  for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function makePng(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) { row[1 + x * 3] = (x * 7) & 255; row[2 + x * 3] = 120; row[3 + x * 3] = 200; }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export function makeJpegHeader(width, height) {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}
export const fakeConverter = {
  name: 'fake',
  async toJpeg(input, { crop }) {
    const info = sniffImage(input);
    const w = Math.min(1440, crop?.width || info.width);
    const h = Math.round((crop?.height || info.height) * (w / (crop?.width || info.width)));
    return makeJpegHeader(w, h);
  },
};

/** P-256 key pair as the worker would have it (private JWK) and the service would (public PEM). */
export function makeCallerKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { jwk: JSON.stringify(privateKey.export({ format: 'jwk' })), publicKey, pem: publicKey.export({ type: 'spki', format: 'pem' }) };
}

export const UID = {
  pro: '11111111-1111-4111-8111-111111111111',
  free: '22222222-2222-4222-8222-222222222222',
  founder: '33333333-3333-4333-8333-333333333333',
  expired: '44444444-4444-4444-8444-444444444444',
  other: '55555555-5555-4555-8555-555555555555',
};
export function account(uid, patch = {}) {
  return { user_id: uid, community_id: 'klil', business_name: 'עסק לדוגמה', status: 'active', subscription_tier: 'pro_monthly', billing_cycle: 'monthly', is_comp: false, trial_ends_at: null, subscription_expires_at: null, ...patch };
}
export const MOCK_ENV = { NODE_ENV: 'development', META_GRAPH_MOCK: '1' };
