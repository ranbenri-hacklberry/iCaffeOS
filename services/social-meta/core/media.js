// Image preparation for publishing: sniff format/size, convert to JPEG (sRGB), fit Instagram's
// aspect-ratio window (4:5 .. 1.91:1) and width (<= 1440), keep under 8 MB.
// Converter backends: `sharp` if installed, else macOS `sips`. Tests inject a fake converter.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { LIMITS } from './policy.js';

export class MediaError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'MediaError';
    this.code = code;
    this.status = 400;
  }
}

/** Reads format + pixel size from the file header (JPEG, PNG, WebP, GIF, HEIC brand only). */
export function sniffImage(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
  if (b.length < 12) return { format: 'unknown', width: 0, height: 0 };
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') {
    return { format: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (b.toString('ascii', 0, 3) === 'GIF') return { format: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = b.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { format: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { format: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    return { format: 'webp', width: 0, height: 0 };
  }
  if (b.toString('ascii', 4, 8) === 'ftyp' && /hei|mif|avif/.test(b.toString('ascii', 8, 12))) return { format: 'heic', width: 0, height: 0 };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { format: 'jpeg', height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
    return { format: 'jpeg', width: 0, height: 0 };
  }
  return { format: 'unknown', width: 0, height: 0 };
}

export const ACCEPTED_INPUT_FORMATS = Object.freeze(['jpeg', 'png', 'webp', 'gif', 'heic']);

/** Center-crop box that brings width/height into Instagram's ratio window. null when already fine. */
export function planInstagramCrop(width, height) {
  if (!width || !height) return null;
  const r = width / height;
  if (r < LIMITS.igMinRatio) return { width, height: Math.floor(width / LIMITS.igMinRatio) };
  if (r > LIMITS.igMaxRatio) return { width: Math.floor(height * LIMITS.igMaxRatio), height };
  return null;
}

export const CROP_MODES = Object.freeze(['auto', 'none', 'square', 'portrait', 'landscape']);
const CROP_RATIO = { square: 1, portrait: 4 / 5, landscape: 1.91 };

/** Crop box for a mode: auto = only if outside Instagram's window; none = never; else a fixed ratio. */
export function planCrop(width, height, mode = 'auto') {
  if (!width || !height || mode === 'none') return null;
  if (mode === 'auto' || !CROP_RATIO[mode]) return planInstagramCrop(width, height);
  const r = CROP_RATIO[mode];
  const cur = width / height;
  if (Math.abs(cur - r) / r < 0.005) return null;
  return cur > r ? { width: Math.floor(height * r), height } : { width, height: Math.floor(width / r) };
}

export function checkInstagramSpec({ format, width, height, bytes }) {
  const problems = [];
  if (format !== 'jpeg') problems.push('format');
  if (bytes > LIMITS.igImageMaxBytes) problems.push('size');
  const r = width && height ? width / height : 0;
  if (!r || r < LIMITS.igMinRatio - 0.005 || r > LIMITS.igMaxRatio + 0.005) problems.push('ratio');
  if (width && (width < LIMITS.igMinWidth || width > LIMITS.igMaxWidth)) problems.push('width');
  return { ok: problems.length === 0, problems };
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 60_000 }, (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message).slice(0, 300))) : resolve(stdout)));
  });
}

/** macOS `sips` backend (no npm dependency). */
export function createSipsConverter({ bin = '/usr/bin/sips' } = {}) {
  return {
    name: 'sips',
    async toJpeg(input, { crop = null, maxWidth = LIMITS.igMaxWidth, quality = 85 } = {}) {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meta-media-'));
      const src = path.join(dir, `in-${crypto.randomBytes(4).toString('hex')}`);
      const out = path.join(dir, 'out.jpg');
      try {
        await fs.writeFile(src, input, { mode: 0o600 });
        await run(bin, ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), '-m', '/System/Library/ColorSync/Profiles/sRGB Profile.icc', src, '--out', out]).catch(async () => {
          await run(bin, ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), src, '--out', out]);
        });
        if (crop) await run(bin, ['-c', String(crop.height), String(crop.width), out]);
        const dims = sniffImage(await fs.readFile(out));
        if (dims.width > maxWidth) await run(bin, ['--resampleWidth', String(maxWidth), out]);
        return await fs.readFile(out);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    },
  };
}

/** `sharp` backend when the package is installed (not a dependency today). */
export async function createSharpConverter() {
  const mod = await import('sharp').catch(() => null);
  if (!mod) return null;
  const sharp = mod.default || mod;
  return {
    name: 'sharp',
    async toJpeg(input, { crop = null, maxWidth = LIMITS.igMaxWidth, quality = 85 } = {}) {
      let img = sharp(input, { failOn: 'error' }).rotate().toColorspace('srgb');
      if (crop) img = img.resize(crop.width, crop.height, { fit: 'cover', position: 'centre' });
      img = img.resize({ width: maxWidth, withoutEnlargement: true });
      return img.jpeg({ quality, mozjpeg: true }).withMetadata({}).toBuffer();
    },
  };
}

export async function getDefaultConverter() {
  const sharp = await createSharpConverter();
  if (sharp) return sharp;
  if (process.platform === 'darwin') return createSipsConverter();
  return null;
}

/**
 * Converts any accepted upload into a publish-ready JPEG.
 * Returns { buffer, width, height, bytes, converted, cropped, converter }.
 */
export async function prepareImageForPublishing(input, converter, { maxInputBytes = 25 * 1024 * 1024, crop: cropMode = 'auto' } = {}) {
  if (!CROP_MODES.includes(cropMode)) throw new MediaError('INVALID_CROP', `crop must be one of: ${CROP_MODES.join(', ')}`);
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  if (!buf.length) throw new MediaError('EMPTY_IMAGE', 'לא התקבלה תמונה.');
  if (buf.length > maxInputBytes) throw new MediaError('IMAGE_TOO_LARGE', 'התמונה גדולה מדי (עד 25MB).');
  const info = sniffImage(buf);
  if (!ACCEPTED_INPUT_FORMATS.includes(info.format)) throw new MediaError('UNSUPPORTED_IMAGE', 'סוג הקובץ לא נתמך. העלו JPEG, PNG, WebP או HEIC.');
  const crop = planCrop(info.width, info.height, cropMode);
  const needsWork = info.format !== 'jpeg' || crop || info.width > LIMITS.igMaxWidth || buf.length > LIMITS.igImageMaxBytes;
  if (!needsWork) {
    return finish({ buffer: buf, width: info.width, height: info.height, bytes: buf.length, converted: false, cropped: false, converter: 'none' });
  }
  if (!converter) throw new MediaError('CONVERTER_UNAVAILABLE', 'המרת תמונות לא זמינה בשרת הזה (נדרש sharp או sips).');
  let quality = 85;
  let out = await converter.toJpeg(buf, { crop, maxWidth: LIMITS.igMaxWidth, quality });
  while (out.length > LIMITS.igImageMaxBytes && quality > 45) {
    quality -= 15;
    out = await converter.toJpeg(buf, { crop, maxWidth: LIMITS.igMaxWidth, quality });
  }
  const after = sniffImage(out);
  if (after.format !== 'jpeg') throw new MediaError('CONVERSION_FAILED', 'המרת התמונה ל-JPEG נכשלה.');
  if (out.length > LIMITS.igImageMaxBytes) throw new MediaError('IMAGE_TOO_LARGE', 'גם אחרי דחיסה התמונה גדולה מ-8MB.');
  return finish({ buffer: out, width: after.width, height: after.height, bytes: out.length, converted: true, cropped: Boolean(crop), converter: converter.name || 'custom' });
}

function finish(r) {
  r.sha256 = crypto.createHash('sha256').update(r.buffer).digest('hex');
  r.instagramCompatible = checkInstagramSpec({ format: 'jpeg', width: r.width, height: r.height, bytes: r.bytes }).ok;
  return r;
}
