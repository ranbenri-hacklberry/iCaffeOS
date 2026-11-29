// Local FLUX provider adapter — calls services/menu-import (127.0.0.1:8799) with X-iCaffeOS-MenuImport: 1.
// Images only (512 px). No video support.
import { estimateCost } from './provider.mjs';

export function createLocalFluxProvider({ fetchImpl = globalThis.fetch, config, mock = false } = {}) {
  const baseUrl = String(config?.providers?.local_flux?.baseUrl || 'http://127.0.0.1:8799').replace(/\/$/, '');

  return {
    id: 'local_flux',
    kinds: ['image'],
    models: (cfg = config) => cfg.providers.local_flux.models,
    estimateCost: (req, cfg = config) => estimateCost({ ...req, provider: 'local_flux' }, cfg),

    async generate(req, { signal } = {}) {
      if (req.kind === 'video') {
        const e = new Error('אין יצירת וידאו מקומית.');
        e.code = 'VIDEO_UNSUPPORTED';
        throw e;
      }
      const model = config.providers.local_flux.models.image.id;
      if (mock) {
        return { status: 'running', providerRequestId: `flux_job_${Date.now()}`, model };
      }
      const res = await fetchImpl(`${baseUrl}/api/menu-import/image`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'X-iCaffeOS-MenuImport': '1' },
        body: JSON.stringify({ prompt: req.prompt, size: '512x512' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `FLUX_HTTP_${res.status}`);
      return { status: 'running', providerRequestId: data.id || data.jobId, model };
    },

    async poll(job, { signal } = {}) {
      if (mock) {
        return {
          status: 'done',
          bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#F3EEE6"/><text x="50%" y="50%" text-anchor="middle" fill="#8A7E70" font-size="24">Local FLUX 512px</text></svg>', 'utf8'),
          mime: 'image/svg+xml',
        };
      }
      const stRes = await fetchImpl(`${baseUrl}/api/menu-import/image/${encodeURIComponent(job.providerRequestId)}`, {
        headers: { 'X-iCaffeOS-MenuImport': '1' },
        signal,
      });
      const st = await stRes.json().catch(() => ({}));
      if (!stRes.ok) throw new Error(st?.error || `FLUX_POLL_${stRes.status}`);
      if (st.status === 'failed' || st.status === 'cancelled') {
        return { status: st.status, errorCode: st.error || 'FLUX_FAILED' };
      }
      if (st.status !== 'done') return { status: 'running' };

      const fileRes = await fetchImpl(`${baseUrl}/api/menu-import/image/${encodeURIComponent(job.providerRequestId)}/file`, {
        headers: { 'X-iCaffeOS-MenuImport': '1' },
        signal,
      });
      if (!fileRes.ok) throw new Error(`FLUX_FILE_${fileRes.status}`);
      return { status: 'done', bytes: Buffer.from(await fileRes.arrayBuffer()), mime: 'image/png' };
    },

    async cancel(job, { signal } = {}) {
      if (mock || !job.providerRequestId) return { cancelled: true };
      await fetchImpl(`${baseUrl}/api/menu-import/image/${encodeURIComponent(job.providerRequestId)}/cancel`, {
        method: 'POST',
        headers: { 'X-iCaffeOS-MenuImport': '1' },
        signal,
      }).catch(() => {});
      return { cancelled: true };
    },
  };
}
