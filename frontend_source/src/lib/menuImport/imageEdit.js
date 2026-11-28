// Client-side image editing helpers (canvas). The geometry helpers are pure and unit-tested; the canvas
// functions only run in the browser. Output is always low-res (<= 512px longest side) WebP.

export const CROP_PRESETS = [
  { id: '1:1', ratio: 1, labelKey: '1:1' },
  { id: '4:3', ratio: 4 / 3, labelKey: '4:3' },
  { id: 'kiosk', ratio: 1, labelKey: 'kiosk' }, // kiosk card is square, same as the POS cards
  { id: 'free', ratio: null, labelKey: 'free' },
];
export const MAX_OUT = 512;

/** Size after rotating by a multiple of 90 degrees. */
export const rotatedSize = (w, h, deg) => (Math.abs(deg) % 180 === 90 ? { w: h, h: w } : { w, h });

/**
 * Crop rectangle (in source pixels) for an aspect ratio, a zoom (>=1) and a centre (0..1 of the source).
 * The rect is always fully inside the source.
 */
export function cropRect(srcW, srcH, ratio, zoom = 1, cx = 0.5, cy = 0.5) {
  const r = ratio || srcW / srcH;
  let w = srcW;
  let h = w / r;
  if (h > srcH) { h = srcH; w = h * r; }
  w /= Math.max(1, zoom);
  h /= Math.max(1, zoom);
  let x = cx * srcW - w / 2;
  let y = cy * srcH - h / 2;
  x = Math.min(Math.max(0, x), srcW - w);
  y = Math.min(Math.max(0, y), srcH - h);
  return { x, y, w, h };
}

/** Longest side capped at `max`, never upscaled. */
export function fitWithin(w, h, max = MAX_OUT) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export const clampFilter = (v) => Math.min(200, Math.max(0, Number.isFinite(+v) ? +v : 100));
export const filterString = ({ brightness = 100, contrast = 100, saturation = 100 } = {}) =>
  `brightness(${clampFilter(brightness)}%) contrast(${clampFilter(contrast)}%) saturate(${clampFilter(saturation)}%)`;
export const isNeutral = (e) => !e || ((e.brightness ?? 100) === 100 && (e.contrast ?? 100) === 100 && (e.saturation ?? 100) === 100);

export const isSafeBrandColor = (c) => /^#[0-9a-fA-F]{6}$/.test(c || '');

/** Data URL byte size estimate. */
export const dataUrlBytes = (u) => { const i = String(u).indexOf(','); return i < 0 ? 0 : Math.floor((String(u).length - i - 1) * 3 / 4); };

// ---------------------------------------------------------------- browser-only below
export const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('image_load_failed'));
  img.src = src;
});

export const fileToDataUrl = (file) => new Promise((resolve, reject) => {
  if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file?.type || '')) return reject(new Error('unsupported_image'));
  if (file.size > 8 * 1024 * 1024) return reject(new Error('too_large'));
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result));
  fr.onerror = () => reject(new Error('read_failed'));
  fr.readAsDataURL(file);
});

/**
 * Render the edited image to a canvas.
 * state: { rotate:0|90|180|270, flipH, ratio:number|null, zoom, cx, cy, filters:{...}, bg:'original'|'white'|'brand'|'transparent', brand:'#rrggbb' }
 * `base` = HTMLImageElement of the working image; `cutout` = HTMLImageElement with alpha (background removed) or null.
 */
export function renderEdit(base, cutout, state, maxSide = MAX_OUT) {
  const useCut = cutout && state.bg !== 'original';
  const src = useCut ? cutout : base;
  const { w: rw, h: rh } = rotatedSize(src.naturalWidth || src.width, src.naturalHeight || src.height, state.rotate || 0);
  // 1. rotated/flipped full image on an intermediate canvas
  const full = document.createElement('canvas');
  full.width = rw; full.height = rh;
  const fctx = full.getContext('2d');
  fctx.save();
  fctx.translate(rw / 2, rh / 2);
  fctx.rotate(((state.rotate || 0) * Math.PI) / 180);
  if (state.flipH) fctx.scale(-1, 1);
  fctx.drawImage(src, -(src.naturalWidth || src.width) / 2, -(src.naturalHeight || src.height) / 2);
  fctx.restore();
  // 2. crop
  const rect = cropRect(rw, rh, state.ratio, state.zoom, state.cx, state.cy);
  const out = fitWithin(rect.w, rect.h, maxSide);
  const c = document.createElement('canvas');
  c.width = out.w; c.height = out.h;
  const ctx = c.getContext('2d');
  if (useCut && state.bg === 'white') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.w, out.h); }
  if (useCut && state.bg === 'brand') { ctx.fillStyle = isSafeBrandColor(state.brand) ? state.brand : '#f97316'; ctx.fillRect(0, 0, out.w, out.h); }
  ctx.filter = filterString(state.filters);
  ctx.drawImage(full, rect.x, rect.y, rect.w, rect.h, 0, 0, out.w, out.h);
  ctx.filter = 'none';
  return c;
}

/** Canvas -> low-res WebP data URL (JPEG fallback where WebP encoding is unsupported). */
export function exportLowRes(canvas, quality = 0.82) {
  let url = canvas.toDataURL('image/webp', quality);
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
  return url;
}

export const blobToDataUrl = (blob) => new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = reject; fr.readAsDataURL(blob); });

/** Make a downscaled PNG/JPEG data URL (<= maxSide) from any image URL, for sending to the local service. */
export async function downscaleToDataUrl(src, maxSide = 768, type = 'image/png') {
  const img = await loadImage(src);
  const { w, h } = fitWithin(img.naturalWidth, img.naturalHeight, maxSide);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return c.toDataURL(type);
}
