// Single-job image generation queue in front of the local ComfyUI (FLUX.2 klein 9B Q8 GGUF, already installed).
// - one job at a time, bounded queue, per-job timeout (ComfyUI /interrupt), global kill switch
// - low resolution only (384/448/512 px)
// - after the queue has been idle for `idleUnloadMs` the models are unloaded from ComfyUI (POST /free) so the
//   Studio's memory is released — but only if ComfyUI has nothing else queued/running.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

export const IMAGE_SIZES = { '1:1': [512, 512], '4:3': [512, 384], '3:4': [384, 512], '1:1-small': [384, 384] };

export function buildWorkflow({ prompt, width, height, steps = 4, seed }) {
  return {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'flux-2-klein-9b-Q8_0.gguf' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3-8b-heretic_fp8_e4m3fn.safetensors', type: 'flux2' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'flux2-vae.safetensors' } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    5: { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } },
    6: { class_type: 'Flux2Scheduler', inputs: { steps, width, height } },
    7: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    8: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    9: { class_type: 'BasicGuider', inputs: { model: ['1', 0], conditioning: ['4', 0] } },
    10: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['8', 0], guider: ['9', 0], sampler: ['7', 0], sigmas: ['6', 0], latent_image: ['5', 0] } },
    11: { class_type: 'VAEDecode', inputs: { samples: ['10', 0], vae: ['3', 0] } },
    12: { class_type: 'PreviewImage', inputs: { images: ['11', 0] } },
  };
}

/**
 * Built-in dish-photo prompt (the template used for the B2B demo images; confirmed against ComfyUI history).
 * Final text for phrase "Smash Station double smash burger", style "studio":
 *   Appetizing professional food photograph of Smash Station double smash burger, appetizing food photo, no text, no logo, no brand,
 *   on a light neutral studio surface, centered, soft natural window light, shallow depth of field, sharp focus, restaurant menu photo,
 *   no text, no people, no hands, no logos
 * Params: FLUX.2 klein 9B Q8 GGUF, 512x512, 4 steps, euler, BasicGuider (see buildWorkflow).
 * Tip that made the demo images good: pass a DESCRIPTIVE English dish name as `phrase` (name + key ingredients).
 */
export const IMAGE_PROMPT_LEAD = 'Appetizing professional food photograph of';
export const IMAGE_PROMPT_DEFAULT_EXTRA = 'appetizing food photo, no text, no logo, no brand';
export const IMAGE_PROMPT_BACKGROUNDS = {
  studio: 'on a light neutral studio surface',
  plain: 'on a clean plain white background',
  rustic: 'on a rustic wooden cafe table',
};
export const IMAGE_PROMPT_TAIL = 'centered, soft natural window light, shallow depth of field, sharp focus, restaurant menu photo, no text, no people, no hands, no logos';

/** `phrase` is a short English dish name; user text is length-limited and quoted as data. A caller's `extra` is added after the default extra. */
export function buildImagePrompt({ phrase, description = '', category = '', style = 'studio', extra = '' }) {
  const clip = (s, n) => String(s || '').replace(/[\u0000-\u001f"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const bg = IMAGE_PROMPT_BACKGROUNDS[style] || IMAGE_PROMPT_BACKGROUNDS.studio;
  const parts = [`${IMAGE_PROMPT_LEAD} ${clip(phrase, 80)}`, IMAGE_PROMPT_DEFAULT_EXTRA];
  const e = clip(extra, 160);
  if (e && e !== IMAGE_PROMPT_DEFAULT_EXTRA) parts.push(e);
  parts.push(`${bg}, ${IMAGE_PROMPT_TAIL}`);
  void description; void category;
  return parts.join(', ');
}

const psRss = (pid) => new Promise((resolve) => {
  execFile('ps', ['-o', 'rss=', '-p', String(pid)], (e, out) => resolve(e ? null : (parseInt(String(out).trim(), 10) || 0) / 1048576));
});
const findPid = (port) => new Promise((resolve) => {
  execFile('/usr/sbin/lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], (e, out) => resolve(e ? null : (parseInt(String(out).split('\n')[0], 10) || null)));
});

export function createImageQueue({
  comfyUrl = 'http://127.0.0.1:8188', maxQueue = 8, jobTimeoutMs = 240_000, idleUnloadMs = 45_000, keepResults = 24, pollMs = 500,
  fetchImpl = fetch, now = () => Date.now(), log = () => {}, rssProbe = true, waitForComfyMs = 90_000,
} = {}) {
  const jobs = new Map();
  const pending = [];
  let running = null;
  let disabled = false;
  let idleTimer = null;
  let unloads = 0;
  const comfyPort = Number(new URL(comfyUrl).port) || 80;

  const j = async (path, init) => {
    const res = await fetchImpl(`${comfyUrl}${path}`, init);
    if (!res.ok) { const t = await res.text().catch(() => ''); throw Object.assign(new Error(`comfy_http_${res.status}`), { detail: t.slice(0, 300) }); }
    return res;
  };
  const post = (path, body) => j(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const prune = () => {
    const done = [...jobs.values()].filter((x) => ['done', 'error', 'cancelled', 'timeout'].includes(x.status)).sort((a, b) => a.finishedAt - b.finishedAt);
    while (done.length > keepResults) jobs.delete(done.shift().id);
  };

  async function comfyBusyWithOthers() {
    try { const q = await (await j('/queue')).json(); return (q.queue_running?.length || 0) + (q.queue_pending?.length || 0) > 0; } catch { return false; }
  }

  async function unloadIfIdle() {
    if (running || pending.length) return false;
    if (await comfyBusyWithOthers()) return false;
    try { await post('/free', { unload_models: true, free_memory: true }); unloads++; log('unload'); return true; } catch { return false; }
  }
  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { unloadIfIdle(); }, idleUnloadMs);
    idleTimer.unref?.();
  };

  async function execute(job) {
    job.status = 'running';
    job.startedAt = now();
    let sampler = null;
    let promptId = null;
    try {
      // never interleave with someone else's ComfyUI work
      const waitStart = now();
      while (await comfyBusyWithOthers()) {
        if (job.cancel) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        if (now() - waitStart > waitForComfyMs) throw Object.assign(new Error('comfy_busy'), { code: 'comfy_busy' });
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (rssProbe) {
        const pid = await findPid(comfyPort);
        if (pid) {
          job.rssBeforeGB = await psRss(pid);
          job.peakRssGB = job.rssBeforeGB || 0;
          sampler = setInterval(async () => { const v = await psRss(pid); if (v && v > job.peakRssGB) job.peakRssGB = v; }, 500);
          job.comfyPid = pid;
        }
      }
      const wf = buildWorkflow({ prompt: job.prompt, width: job.width, height: job.height, steps: job.steps, seed: job.seed });
      promptId = (await (await post('/prompt', { prompt: wf })).json()).prompt_id;
      const deadline = now() + jobTimeoutMs;
      let entry = null;
      while (!entry) {
        if (job.cancel) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        if (now() > deadline) throw Object.assign(new Error('timeout'), { code: 'timeout' });
        await new Promise((r) => setTimeout(r, pollMs));
        const h = await (await j(`/history/${promptId}`)).json();
        if (h[promptId]) entry = h[promptId];
      }
      if (entry.status?.status_str !== 'success') throw Object.assign(new Error('comfy_failed'), { code: 'failed' });
      const im = entry.outputs?.['12']?.images?.[0];
      if (!im) throw Object.assign(new Error('no_image'), { code: 'failed' });
      const png = Buffer.from(await (await j(`/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder || '')}&type=${encodeURIComponent(im.type)}`)).arrayBuffer());
      job.png = png;
      job.status = 'done';
    } catch (e) {
      if (promptId && ['timeout', 'cancelled'].includes(e.code)) {
        try { await post('/interrupt', { prompt_id: promptId }); } catch { /* */ }
        try { await post('/queue', { delete: [promptId] }); } catch { /* */ }
      }
      job.status = e.code === 'timeout' ? 'timeout' : e.code === 'cancelled' ? 'cancelled' : 'error';
      job.error = e.code || e.message;
    } finally {
      if (sampler) clearInterval(sampler);
      job.finishedAt = now();
      job.ms = job.finishedAt - job.startedAt;
    }
  }

  async function pump() {
    if (running) return;
    const job = pending.shift();
    if (!job) { armIdle(); return; }
    clearTimeout(idleTimer);
    running = job;
    try { await execute(job); } finally { running = null; prune(); pump(); }
  }

  const view = (job) => ({
    id: job.id, status: job.status, ms: job.ms ?? null, error: job.error ?? null,
    position: job.status === 'queued' ? pending.indexOf(job) + 1 : 0, width: job.width, height: job.height, steps: job.steps,
    peakRssGB: job.peakRssGB ? Math.round(job.peakRssGB * 10) / 10 : null,
  });

  return {
    enqueue({ prompt, size = '1:1', seed, steps = 4, owner = '' }) {
      if (disabled) throw Object.assign(new Error('disabled'), { code: 'disabled' });
      if (pending.length >= maxQueue) throw Object.assign(new Error('queue_full'), { code: 'queue_full' });
      const [width, height] = IMAGE_SIZES[size] || IMAGE_SIZES['1:1'];
      const job = {
        id: crypto.randomBytes(9).toString('base64url'), status: 'queued', createdAt: now(), prompt, width, height,
        steps: Math.max(2, Math.min(8, steps | 0 || 4)), seed: Number.isInteger(seed) ? seed : crypto.randomInt(1, 2 ** 31), owner, cancel: false,
      };
      jobs.set(job.id, job);
      pending.push(job);
      pump();
      return view(job);
    },
    get(id) { const job = jobs.get(id); return job ? view(job) : null; },
    png(id) { const job = jobs.get(id); return job?.status === 'done' ? job.png : null; },
    owner(id) { return jobs.get(id)?.owner; },
    cancel(id) {
      const job = jobs.get(id);
      if (!job) return false;
      if (job.status === 'queued') { pending.splice(pending.indexOf(job), 1); job.status = 'cancelled'; job.finishedAt = now(); job.ms = 0; return true; }
      if (job.status === 'running') { job.cancel = true; return true; }
      return false;
    },
    /** Kill switch: cancel everything, interrupt ComfyUI, refuse new jobs until enable(). */
    async kill() {
      disabled = true;
      while (pending.length) { const q = pending.shift(); q.status = 'cancelled'; q.finishedAt = now(); q.ms = 0; }
      if (running) running.cancel = true;
      return true; // the running job interrupts its own ComfyUI prompt (never a global /interrupt: ComfyUI is shared)
    },
    enable() { disabled = false; },
    unloadIfIdle,
    state() { return { disabled, running: running ? view(running) : null, queued: pending.length, unloads, maxQueue }; },
    shutdown() { clearTimeout(idleTimer); },
  };
}
