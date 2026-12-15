// Local FLUX redraw on ComfyUI (loopback only). FLUX.2 klein 9B Q8 GGUF, the same models as the menu-import
// service. Input: the clean top-down sketch rendered from the editor's coordinates (structure) and, optionally,
// one empty-room side photo (style reference). The output is only a PROPOSED illustration: it never becomes
// the geometric source of truth and must pass the seat-alignment gate and a human review.
// Settings below are UNVALIDATED starting values from the 4 Dec 2026 experiment, to be tuned by eye.
// Defaults = the best of 6 settings tried on 4 Dec 2026 (synthetic 8x6 m sketch, 6 tables): 'ref' kept all 6 tables,
// their shapes and approximate positions, and took the style from the photo. Still UNVALIDATED starting values.
export const REDRAW_DEFAULTS = Object.freeze({ mode: 'ref', denoise: 0.75, steps: 8, maxOutPx: 768, timeoutMs: 900_000 });

const STYLE_HINT = 'copy the exact materials and colours of the restaurant in the second image: its floor (concrete and wooden planks), dark wood table tops, brown leather chairs, leather banquettes and benches, bar counter and plants, warm lighting; tables are clearly visible as tables with tableware';
export const REDRAW_PROMPT = 'Turn the floor plan sketch in the first image into a photorealistic strictly top-down orthographic view seen from the ceiling of the same room. Keep exactly the same tables, the same number of tables, the same positions, sizes and shapes (rectangles stay rectangular tables, circles stay round tables) and the same chairs at the small squares. Grey filled shapes are fixed furniture: light grey long shapes are upholstered benches and banquettes, the dark grey bar is the bar counter with bar stools at the small circles, mid grey along the wall is the back-bar shelf, white strips on the wall are windows, the dashed shape is the kitchen door. ' +
  `${STYLE_HINT}. Empty room, no people, no faces, no text, no letters, no sketch lines.`;

/** Bar zones: the sketch has no tables, only the counter, back-bar shelf and stools; say so, or FLUX invents dining tables. */
export const BAR_PROMPT = 'Turn the sketch in the first image into a photorealistic strictly top-down orthographic view seen from the ceiling of a restaurant BAR area. The long dark grey shape is the bar counter (dark wood and stone top with glasses and bottles), the mid grey strip along the top wall is the back-bar shelf with bottles, the small circles are round bar stools with brown leather seats in front of the counter, exactly as many and exactly where the circles are. NO dining tables, no chairs other than the stools. ' +
  `${STYLE_HINT}. Empty, no people, no faces, no text, no letters, no sketch lines.`;
export const promptForKind = (kind) => (kind === 'bar' ? BAR_PROMPT : REDRAW_PROMPT);

export function assertLoopbackUrl(u) {
  const url = new URL(u);
  if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname)) throw new Error(`floor-setup: refusing non-loopback ComfyUI URL ${url.hostname}`);
  return url.origin;
}

export const STYLE_REF_SIZE = Object.freeze({ width: 512, height: 384 });
export const SKETCH_REF_MAX = 512;

/** Sketch reference size: same aspect ratio as the sketch (a portrait room stays portrait), longest side 512. */
export function sketchRefSize(width, height, max = SKETCH_REF_MAX) {
  const k = max / Math.max(width, height);
  return { width: Math.max(16, Math.round((width * k) / 16) * 16), height: Math.max(16, Math.round((height * k) / 16) * 16) };
}

/** Output size for 'ref' mode: the sketch's aspect ratio, longest side <= maxOutPx, multiples of 16. */
export function outputSize(width, height, maxOutPx = REDRAW_DEFAULTS.maxOutPx) {
  const k = Math.min(1, maxOutPx / Math.max(width, height));
  return { width: Math.max(16, Math.floor((width * k) / 16) * 16), height: Math.max(16, Math.floor((height * k) / 16) * 16) };
}

/**
 * mode 'ref' (default): empty latent; the sketch (aspect kept, longest side 512) and the style photo (512x384) are both
 *   ReferenceLatents. Best result in the experiment (table count, shapes and positions kept).
 * mode 'hybrid': the sketch is the init latent (structure, partially denoised) and the style photo,
 *   scaled down to 512x384, is the only ReferenceLatent. Full-size reference latents made one test run on Max
 *   (32 GB) stall for 18 minutes, so references stay small.
 * In the experiment hybrid at denoise 0.75 kept positions but stayed line-art; at 0.9 it lost 2 of 6 tables.
 */
export function buildRedrawWorkflow({ sketchName, styleName = null, width, height, seed = 701, mode = REDRAW_DEFAULTS.mode, denoise = REDRAW_DEFAULTS.denoise, steps = REDRAW_DEFAULTS.steps, prompt = REDRAW_PROMPT }) {
  if (width % 16 || height % 16) throw new Error('width/height must be multiples of 16');
  const { width: RW, height: RH } = STYLE_REF_SIZE;
  const { width: SW, height: SH } = sketchRefSize(width, height);
  const g = {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'flux-2-klein-9b-Q8_0.gguf' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3-8b-heretic_fp8_e4m3fn.safetensors', type: 'flux2' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'flux2-vae.safetensors' } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    6: { class_type: 'Flux2Scheduler', inputs: { steps, width, height } },
    7: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    8: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    30: { class_type: 'LoadImage', inputs: { image: sketchName } },
    31: { class_type: 'VAEEncode', inputs: { pixels: ['30', 0], vae: ['3', 0] } },
  };
  let cond = ['4', 0];
  if (mode === 'ref') {
    g[37] = { class_type: 'ImageScale', inputs: { image: ['30', 0], upscale_method: 'lanczos', width: SW, height: SH, crop: 'disabled' } };
    g[38] = { class_type: 'VAEEncode', inputs: { pixels: ['37', 0], vae: ['3', 0] } };
    g[35] = { class_type: 'ReferenceLatent', inputs: { conditioning: cond, latent: ['38', 0] } };
    cond = ['35', 0];
  }
  if (styleName) {
    Object.assign(g, {
      32: { class_type: 'LoadImage', inputs: { image: styleName } },
      33: { class_type: 'ImageScale', inputs: { image: ['32', 0], upscale_method: 'lanczos', width: RW, height: RH, crop: 'center' } },
      34: { class_type: 'VAEEncode', inputs: { pixels: ['33', 0], vae: ['3', 0] } },
      36: { class_type: 'ReferenceLatent', inputs: { conditioning: cond, latent: ['34', 0] } },
    });
    cond = ['36', 0];
  }
  g[9] = { class_type: 'BasicGuider', inputs: { model: ['1', 0], conditioning: cond } };
  if (mode === 'ref') {
    g[5] = { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } };
    g[10] = { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['8', 0], guider: ['9', 0], sampler: ['7', 0], sigmas: ['6', 0], latent_image: ['5', 0] } };
  } else {
    g[23] = { class_type: 'SplitSigmasDenoise', inputs: { sigmas: ['6', 0], denoise } };
    g[10] = { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['8', 0], guider: ['9', 0], sampler: ['7', 0], sigmas: ['23', 1], latent_image: ['31', 0] } };
  }
  g[11] = { class_type: 'VAEDecode', inputs: { samples: ['10', 0], vae: ['3', 0] } };
  g[12] = { class_type: 'PreviewImage', inputs: { images: ['11', 0] } };
  return g;
}

/** PNG width/height from the IHDR chunk. */
export function pngSize(buf) {
  if (buf.length < 24 || buf[0] !== 0x89 || buf.toString('ascii', 12, 16) !== 'IHDR') throw new Error('not_png');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export function createComfyClient({ comfyUrl = 'http://127.0.0.1:8188', fetchImpl = fetch, pollMs = 3000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  const base = assertLoopbackUrl(comfyUrl);
  const upload = async (bytes, name, mime) => {
    const fd = new FormData();
    fd.append('image', new Blob([bytes], { type: mime }), name);
    fd.append('overwrite', 'true');
    const res = await fetchImpl(`${base}/upload/image`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error(`comfy_upload_${res.status}`);
    return (await res.json()).name;
  };
  const runAndFetch = async (wf, timeoutMs) => {
    const sub = await (await fetchImpl(`${base}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf, client_id: 'icaffeos-floor-setup' }) })).json();
    if (!sub.prompt_id) throw new Error('comfy_submit_failed');
    const t0 = now();
    while (now() - t0 < timeoutMs) {
      await sleep(pollMs);
      const h = await (await fetchImpl(`${base}/history/${sub.prompt_id}`)).json();
      const e = h[sub.prompt_id];
      if (e?.status?.status_str === 'error') throw new Error('comfy_generation_error');
      const im = e?.outputs?.['12']?.images?.[0];
      if (im) {
        const r = await fetchImpl(`${base}/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder || '')}&type=${im.type}`);
        return Buffer.from(await r.arrayBuffer());
      }
    }
    throw new Error('comfy_timeout');
  };
  return {
    base,
    /** Masked edit of one region of an existing illustration (see inpaint.mjs). Returns PNG bytes, same size. */
    async inpaint({ artPng, maskPng, sketchPng, stylePhoto = null, seed = 702, steps, timeoutMs = REDRAW_DEFAULTS.timeoutMs, buildWorkflow }) {
      const { width, height } = pngSize(Buffer.from(artPng));
      const tag = `floorsetup_${now().toString(36)}`;
      const artName = await upload(artPng, `${tag}_art.png`, 'image/png');
      const maskName = await upload(maskPng, `${tag}_mask.png`, 'image/png');
      const sketchName = await upload(sketchPng, `${tag}_sketch.png`, 'image/png');
      const styleName = stylePhoto ? await upload(stylePhoto.bytes, `${tag}_style.${stylePhoto.name.split('.').pop()}`, stylePhoto.name.endsWith('.png') ? 'image/png' : 'image/jpeg') : null;
      const wf = buildWorkflow({ artName, maskName, sketchName, styleName, width, height, seed, steps });
      return { png: await runAndFetch(wf, timeoutMs), settings: { mode: 'inpaint', steps: steps || 8, seed, width, height } };
    },
    /** Returns PNG bytes of the redraw. Does not start, stop or unload ComfyUI. */
    async redraw({ sketchPng, stylePhoto = null, seed, mode, denoise, steps, prompt, maxOutPx = REDRAW_DEFAULTS.maxOutPx, timeoutMs = REDRAW_DEFAULTS.timeoutMs }) {
      const sk = pngSize(Buffer.from(sketchPng));
      const { width, height } = (mode || REDRAW_DEFAULTS.mode) === 'ref' ? outputSize(sk.width, sk.height, Math.min(1024, Math.max(256, maxOutPx))) : sk;
      const tag = `floorsetup_${now().toString(36)}`;
      const sketchName = await upload(sketchPng, `${tag}_sketch.png`, 'image/png');
      const styleName = stylePhoto ? await upload(stylePhoto.bytes, `${tag}_style.${stylePhoto.name.split('.').pop()}`, stylePhoto.name.endsWith('.png') ? 'image/png' : 'image/jpeg') : null;
      const wf = buildRedrawWorkflow({ sketchName, styleName, width, height, seed, mode, denoise, steps, ...(prompt ? { prompt } : {}) });
      const sub = await (await fetchImpl(`${base}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf, client_id: 'icaffeos-floor-setup' }) })).json();
      if (!sub.prompt_id) throw new Error('comfy_submit_failed');
      const t0 = now();
      while (now() - t0 < timeoutMs) {
        await sleep(pollMs);
        const h = await (await fetchImpl(`${base}/history/${sub.prompt_id}`)).json();
        const e = h[sub.prompt_id];
        if (e?.status?.status_str === 'error') throw new Error('comfy_generation_error');
        const im = e?.outputs?.['12']?.images?.[0];
        if (im) {
          const r = await fetchImpl(`${base}/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder || '')}&type=${im.type}`);
          return { png: Buffer.from(await r.arrayBuffer()), settings: { mode: mode || REDRAW_DEFAULTS.mode, denoise: denoise ?? REDRAW_DEFAULTS.denoise, steps: steps || REDRAW_DEFAULTS.steps, seed, width, height } };
        }
      }
      throw new Error('comfy_timeout');
    },
  };
}
