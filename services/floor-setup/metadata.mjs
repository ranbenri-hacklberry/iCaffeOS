/**
 * Remove metadata (EXIF incl. GPS, XMP, IPTC, comments, text chunks) from JPEG and PNG bytes
 * without re-encoding pixels. Pure JS, works in the browser, in Node and in tests.
 * Unknown formats are rejected (the onboarding photo must be JPEG or PNG).
 * The same logic is in services/floor-setup/metadata.mjs (kept identical by a test there).
 */
export function sniffImageType(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  return null;
}

export function stripImageMetadata(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const type = sniffImageType(b);
  if (type === 'image/jpeg') return stripJpeg(b);
  if (type === 'image/png') return stripPng(b);
  throw Object.assign(new Error('unsupported_image'), { code: 'unsupported_image' });
}

function stripJpeg(b) {
  const out = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw Object.assign(new Error('bad_jpeg'), { code: 'bad_jpeg' });
    const marker = b[i + 1];
    if (marker === 0xda) { out.push(b.subarray(i)); break; } // start of scan: copy the rest as is
    if (marker === 0xd9) { out.push(b.subarray(i, i + 2)); break; }
    const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i, i + 2 + len);
    // drop APP1..APP15 (EXIF, XMP, IPTC, ...) and COM; keep APP0 (JFIF) and APP14 (Adobe colour transform)
    const isApp = marker >= 0xe1 && marker <= 0xef && marker !== 0xee;
    if (!isApp && marker !== 0xfe) out.push(seg);
    i += 2 + len;
  }
  return concat(out);
}

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
function stripPng(b) {
  const out = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    const end = i + 12 + len;
    if (end > b.length) throw Object.assign(new Error('bad_png'), { code: 'bad_png' });
    if (!PNG_DROP.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return concat(out);
}

function concat(parts) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const r = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { r.set(p, o); o += p.length; }
  return r;
}

/** True when the bytes still carry an EXIF/XMP block or PNG text/eXIf chunk. */
export function hasImageMetadata(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const type = sniffImageType(b);
  if (type === 'image/jpeg') {
    let i = 2;
    while (i + 4 <= b.length && b[i] === 0xff) {
      const m = b[i + 1];
      if (m === 0xda || m === 0xd9) return false;
      if ((m >= 0xe1 && m <= 0xef && m !== 0xee) || m === 0xfe) return true;
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return false;
  }
  if (type === 'image/png') {
    let i = 8;
    while (i + 12 <= b.length) {
      const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
      const t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (PNG_DROP.has(t)) return true;
      i += 12 + len;
    }
  }
  return false;
}
