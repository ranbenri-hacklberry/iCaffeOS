// Masked local FLUX inpainting for "edit on the illustration" (Chapter 10 seating).
// After the owner changes ONE table on the picture (seats, move, rotate, delete, add), only that table's region
// is regenerated: the current illustration is the init latent, a rectangle mask limits the change, and the
// result is composited back with the same mask so every pixel outside the region stays identical.
import zlib from 'node:zlib';
import { STYLE_REF_SIZE, sketchRefSize } from './comfy.mjs';

export const INPAINT_DEFAULTS = Object.freeze({ steps: 8, marginCm: 35, maxRegionFrac: 0.6 });
export const INPAINT_PROMPT = 'Photorealistic strictly top-down orthographic view from the ceiling of a restaurant. Inside the masked area redraw the furniture so it matches the floor plan sketch in the first image exactly: same table shape, size and position, one chair at each small square. Keep the floor, lighting and style of the second image. Empty room, no people, no text.';

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** 8-bit greyscale PNG: white (255) inside rect {x, y, w, h} (pixels), black elsewhere. */
export function maskPng(width, height, rect) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width + 1);
    raw[row] = 0;
    if (y >= rect.y && y < rect.y + rect.h) raw.fill(255, row + 1 + Math.max(0, rect.x), row + 1 + Math.min(width, rect.x + rect.w));
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * Pixel rectangle to regenerate: union of the table's old and new footprint (with seats) + margin, in the
 * illustration's pixels. regions = [{x, y, fw, fd}] in cm. Refuses regions larger than maxRegionFrac of the image.
 */
export function regionPx({ room, art, regions, marginCm = INPAINT_DEFAULTS.marginCm, maxRegionFrac = INPAINT_DEFAULTS.maxRegionFrac }) {
  if (!regions?.length) throw Object.assign(new Error('no_region'), { status: 400 });
  const sx = art.width / room.lengthCm; const sy = art.height / room.widthCm;
  const SEAT = 60; // chairs reach ~60 cm past the table edge
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const r of regions) {
    x0 = Math.min(x0, r.x - r.fw / 2 - SEAT - marginCm); x1 = Math.max(x1, r.x + r.fw / 2 + SEAT + marginCm);
    y0 = Math.min(y0, r.y - r.fd / 2 - SEAT - marginCm); y1 = Math.max(y1, r.y + r.fd / 2 + SEAT + marginCm);
  }
  const px = { x: Math.max(0, Math.floor(x0 * sx)), y: Math.max(0, Math.floor(y0 * sy)) };
  px.w = Math.min(art.width, Math.ceil(x1 * sx)) - px.x; px.h = Math.min(art.height, Math.ceil(y1 * sy)) - px.y;
  if (px.w <= 0 || px.h <= 0) throw Object.assign(new Error('empty_region'), { status: 400 });
  if ((px.w * px.h) / (art.width * art.height) > maxRegionFrac) throw Object.assign(new Error('region_too_large'), { status: 400 });
  return px;
}

export function buildInpaintWorkflow({ artName, maskName, sketchName, styleName = null, width, height, seed = 702, steps = INPAINT_DEFAULTS.steps, prompt = INPAINT_PROMPT }) {
  const { width: SW, height: SH } = sketchRefSize(width, height);
  const { width: RW, height: RH } = STYLE_REF_SIZE;
  const g = {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'flux-2-klein-9b-Q8_0.gguf' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3-8b-heretic_fp8_e4m3fn.safetensors', type: 'flux2' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'flux2-vae.safetensors' } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    6: { class_type: 'Flux2Scheduler', inputs: { steps, width, height } },
    7: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    8: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    40: { class_type: 'LoadImage', inputs: { image: artName } },
    41: { class_type: 'LoadImageMask', inputs: { image: maskName, channel: 'red' } },
    42: { class_type: 'VAEEncode', inputs: { pixels: ['40', 0], vae: ['3', 0] } },
    43: { class_type: 'SetLatentNoiseMask', inputs: { samples: ['42', 0], mask: ['41', 0] } },
    30: { class_type: 'LoadImage', inputs: { image: sketchName } },
    37: { class_type: 'ImageScale', inputs: { image: ['30', 0], upscale_method: 'lanczos', width: SW, height: SH, crop: 'disabled' } },
    38: { class_type: 'VAEEncode', inputs: { pixels: ['37', 0], vae: ['3', 0] } },
    35: { class_type: 'ReferenceLatent', inputs: { conditioning: ['4', 0], latent: ['38', 0] } },
  };
  let cond = ['35', 0];
  // style reference: the current illustration itself (keeps the look consistent), or the side photo
  const styleSrc = styleName ? (g[32] = { class_type: 'LoadImage', inputs: { image: styleName } }, ['32', 0]) : ['40', 0];
  g[33] = { class_type: 'ImageScale', inputs: { image: styleSrc, upscale_method: 'lanczos', width: RW, height: RH, crop: 'center' } };
  g[34] = { class_type: 'VAEEncode', inputs: { pixels: ['33', 0], vae: ['3', 0] } };
  g[36] = { class_type: 'ReferenceLatent', inputs: { conditioning: cond, latent: ['34', 0] } };
  cond = ['36', 0];
  Object.assign(g, {
    9: { class_type: 'BasicGuider', inputs: { model: ['1', 0], conditioning: cond } },
    10: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['8', 0], guider: ['9', 0], sampler: ['7', 0], sigmas: ['6', 0], latent_image: ['43', 0] } },
    11: { class_type: 'VAEDecode', inputs: { samples: ['10', 0], vae: ['3', 0] } },
    // paste only the masked region back onto the untouched original: pixels outside the mask stay identical
    44: { class_type: 'ImageCompositeMasked', inputs: { destination: ['40', 0], source: ['11', 0], x: 0, y: 0, resize_source: false, mask: ['41', 0] } },
    12: { class_type: 'PreviewImage', inputs: { images: ['44', 0] } },
  });
  return g;
}
