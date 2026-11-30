// xAI Grok Imagine provider adapter (DEFAULT for images + video).
// Image: POST /v1/images/generations (or /v1/images/edits)
// Video: POST /v1/videos/generations -> poll GET /v1/videos/{request_id} until done|failed|expired
// Temporary URLs are downloaded immediately by the gateway.
import { estimateCost } from './provider.mjs';

const ASPECT_MAP = { '1:1': '1:1', '4:5': '4:5', '9:16': '9:16', '16:9': '16:9' };

export function createXaiProvider({ fetchImpl = globalThis.fetch, apiKey = '', config, mock = false } = {}) {
  const baseUrl = String(config?.providers?.xai?.baseUrl || 'https://api.x.ai/v1').replace(/\/$/, '');

  return {
    id: 'xai',
    kinds: ['image', 'video'],
    models: (cfg = config) => cfg.providers.xai.models,
    estimateCost: (req, cfg = config) => estimateCost({ ...req, provider: 'xai' }, cfg),

    async generate(req, { signal } = {}) {
      if (mock) {
        return {
          status: 'running',
          providerRequestId: `xai_req_${Date.now()}`,
          model: req.model || config.providers.xai.models[req.kind === 'video' ? 'video' : 'image'].id,
        };
      }
      if (!apiKey) throw new Error('XAI_API_KEY_MISSING');

      const aspect = ASPECT_MAP[req.aspectRatio] || '1:1';
      if (req.kind === 'video') {
        const model = req.model || config.providers.xai.models.video.id;
        const body = {
          model,
          prompt: req.prompt,
          duration: Number(req.durationSec || 5),
          aspect_ratio: aspect,
          ...(req.referenceImageUrl ? { image_url: req.referenceImageUrl } : {}),
        };
        const res = await fetchImpl(`${baseUrl}/videos/generations`, {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || `XAI_HTTP_${res.status}`);
        return {
          status: 'running',
          providerRequestId: data.request_id || data.id,
          model,
        };
      }

      const model = req.model || config.providers.xai.models.image.id;
      const endpoint = req.referenceImageUrl ? '/images/edits' : '/images/generations';
      const res = await fetchImpl(`${baseUrl}${endpoint}`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          prompt: req.prompt,
          aspect_ratio: aspect,
          response_format: 'url',
          ...(req.referenceImageUrl ? { image_url: req.referenceImageUrl } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `XAI_HTTP_${res.status}`);
      const first = Array.isArray(data.data) ? data.data[0] : null;
      return {
        status: first?.url || first?.b64_json ? 'done' : 'running',
        providerRequestId: data.request_id || data.id || `xai_img_${Date.now()}`,
        url: first?.url || null,
        b64: first?.b64_json || null,
        model,
      };
    },

    async poll(job, { signal } = {}) {
      if (mock) {
        return {
          status: 'done',
          bytes: Buffer.from(
            job.kind === 'video'
              ? 'MOCK_XAI_MP4_STREAM'
              : '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#FAF8F5"/><text x="50%" y="50%" text-anchor="middle" fill="#1C1917" font-size="24">xAI Grok Mock</text></svg>',
            'utf8',
          ),
          mime: job.kind === 'video' ? 'video/mp4' : 'image/svg+xml',
        };
      }
      if (!apiKey) throw new Error('XAI_API_KEY_MISSING');

      if (job.tempUrl) {
        const dl = await fetchImpl(job.tempUrl, { signal });
        if (!dl.ok) throw new Error(`XAI_DOWNLOAD_${dl.status}`);
        const buf = Buffer.from(await dl.arrayBuffer());
        return { status: 'done', bytes: buf, mime: dl.headers?.get?.('content-type') || 'image/png' };
      }

      const res = await fetchImpl(`${baseUrl}/videos/${encodeURIComponent(job.providerRequestId)}`, {
        method: 'GET',
        signal,
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `XAI_POLL_${res.status}`);

      if (data.status === 'done' || data.status === 'completed') {
        const videoUrl = data.video?.url || data.url;
        if (!videoUrl) throw new Error('XAI_MISSING_VIDEO_URL');
        const dl = await fetchImpl(videoUrl, { signal });
        if (!dl.ok) throw new Error(`XAI_DOWNLOAD_${dl.status}`);
        const buf = Buffer.from(await dl.arrayBuffer());
        return { status: 'done', bytes: buf, mime: 'video/mp4', durationMs: (Number(job.params?.durationSec || 5)) * 1000 };
      }
      if (data.status === 'failed' || data.status === 'expired') {
        return { status: data.status, errorCode: data.error?.code || `XAI_${data.status.toUpperCase()}` };
      }
      return { status: 'running' };
    },

    async cancel(job) {
      return { cancelled: true, id: job.id };
    },
  };
}
