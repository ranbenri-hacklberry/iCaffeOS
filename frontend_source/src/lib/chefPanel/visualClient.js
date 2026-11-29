import {
  BASE,
  health as aiHealth,
  imageStatus,
  cancelImage,
  imageUrl,
} from '@/lib/menuImport/aiClient';
import {
  exportLowRes,
  loadImage,
  fitWithin,
  dataUrlBytes,
  blobToDataUrl,
} from '@/lib/menuImport/imageEdit';

const HEADERS = { 'content-type': 'application/json', 'x-icaffeos-menuimport': '1' };
const MAX_TARGET_BYTES = 120 * 1024;

export { imageStatus, cancelImage, imageUrl };

export async function checkVisualHealth(opts = {}) {
  const res = await aiHealth(opts);
  if (!res.ok) return { available: false, reason: res.reason || 'unavailable' };
  return {
    available: Boolean(res.data?.imageGen),
    killed: Boolean(res.data?.killed),
    images: res.data?.images || null,
  };
}

export async function startDishVisual(payload, { fetchImpl = (...a) => globalThis.fetch(...a), signal } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 30000);
  signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  try {
    const res = await fetchImpl(`${BASE}/dish-visual`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        reason: res.status === 429 ? 'rate_limited' : res.status === 503 ? 'unavailable' : data.error || 'bad_request',
        status: res.status,
      };
    }
    return {
      ok: true,
      id: data.id || data.job?.id,
      job: data.job,
      prompt: data.prompt,
      seed: data.seed,
      workflowHash: data.workflowHash,
      grid: data.grid || null,
    };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'cancelled' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateDishVisual(
  payload,
  { onStatus, signal, pollMs = 1500, maxWaitMs = 600000, fetchImpl = (...a) => globalThis.fetch(...a) } = {}
) {
  const started = await startDishVisual(payload, { fetchImpl, signal });
  if (!started.ok) return started;

  const id = started.id;
  const t0 = Date.now();

  for (;;) {
    if (signal?.aborted) {
      await cancelImage(id, { fetchImpl });
      return { ok: false, reason: 'cancelled' };
    }
    if (Date.now() - t0 > maxWaitMs) {
      await cancelImage(id, { fetchImpl });
      return { ok: false, reason: 'timeout' };
    }

    await new Promise((r) => setTimeout(r, pollMs));
    const st = await imageStatus(id, { fetchImpl });
    if (!st.ok) return st;

    const job = st.data?.job;
    if (!job) return { ok: false, reason: 'not_found' };

    onStatus?.(job);

    if (job.status === 'done') {
      try {
        const res = await fetchImpl(imageUrl(id), { signal });
        if (!res.ok) return { ok: false, reason: 'download_failed' };
        const blob = await res.blob();
        return {
          ok: true,
          id,
          blob,
          job,
          prompt: started.prompt,
          seed: started.seed,
          workflowHash: started.workflowHash,
          grid: started.grid,
        };
      } catch (e) {
        return { ok: false, reason: e?.name === 'AbortError' ? 'cancelled' : 'network' };
      }
    }

    if (job.status === 'cancelled' || job.status === 'timeout' || job.status === 'error') {
      return { ok: false, reason: job.error || job.status };
    }
  }
}

/**
 * Downscales and encodes a generated PNG blob the exact same way ImageEditor.jsx saves menu photos:
 * longest side <= 512px, WebP/JPEG data URL targeting <= 120 KB.
 */
export async function blobToLowResDataUrl(blob, maxSide = 512) {
  const rawUrl = await blobToDataUrl(blob);
  const img = await loadImage(rawUrl);
  const { w, h } = fitWithin(img.naturalWidth || maxSide, img.naturalHeight || maxSide, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);

  let quality = 0.82;
  let dataUrl = exportLowRes(canvas, quality);
  while (dataUrlBytes(dataUrl) > MAX_TARGET_BYTES && quality > 0.45) {
    quality -= 0.1;
    dataUrl = exportLowRes(canvas, quality);
  }
  return { dataUrl, width: w, height: h };
}
