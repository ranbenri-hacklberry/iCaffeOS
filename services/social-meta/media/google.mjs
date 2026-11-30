// Google Gemini API provider adapter (Imagen for images, Veo long-running polling for video).
import { estimateCost } from './provider.mjs';

export function createGoogleMediaProvider({ fetchImpl = globalThis.fetch, apiKey = '', config, mock = false } = {}) {
  const baseUrl = String(config?.providers?.google?.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');

  return {
    id: 'google',
    kinds: ['image', 'video'],
    models: (cfg = config) => cfg.providers.google.models,
    estimateCost: (req, cfg = config) => estimateCost({ ...req, provider: 'google' }, cfg),

    async generate(req, { signal } = {}) {
      const model = req.model || config.providers.google.models[req.kind === 'video' ? 'video' : 'image'].id;
      if (mock) {
        return { status: 'running', providerRequestId: `google_op_${Date.now()}`, model };
      }
      if (!apiKey) throw new Error('GEMINI_API_KEY_MISSING');

      if (req.kind === 'video') {
        const res = await fetchImpl(`${baseUrl}/models/${encodeURIComponent(model)}:predictLongRunning`, {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            instances: [{ prompt: req.prompt }],
            parameters: { aspectRatio: req.aspectRatio || '9:16', durationSeconds: Number(req.durationSec || 5) },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || `GOOGLE_HTTP_${res.status}`);
        return { status: 'running', providerRequestId: data.name || `op_${Date.now()}`, model };
      }

      const res = await fetchImpl(`${baseUrl}/models/${encodeURIComponent(model)}:predict`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          instances: [{ prompt: req.prompt }],
          parameters: { sampleCount: 1, aspectRatio: req.aspectRatio || '1:1' },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `GOOGLE_HTTP_${res.status}`);
      const pred = Array.isArray(data.predictions) ? data.predictions[0] : null;
      return {
        status: pred?.bytesBase64Encoded ? 'done' : 'running',
        providerRequestId: `img_${Date.now()}`,
        b64: pred?.bytesBase64Encoded || null,
        model,
      };
    },

    async poll(job, { signal } = {}) {
      if (mock) {
        return {
          status: 'done',
          bytes: Buffer.from(
            job.kind === 'video'
              ? 'MOCK_GOOGLE_VEO_MP4'
              : '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#FFF7ED"/><text x="50%" y="50%" text-anchor="middle" fill="#C26A4E" font-size="24">Google Imagen Mock</text></svg>',
            'utf8',
          ),
          mime: job.kind === 'video' ? 'video/mp4' : 'image/svg+xml',
        };
      }
      if (job.b64) return { status: 'done', bytes: Buffer.from(job.b64, 'base64'), mime: 'image/png' };
      if (!apiKey) throw new Error('GEMINI_API_KEY_MISSING');

      const res = await fetchImpl(`${baseUrl}/${job.providerRequestId}`, {
        method: 'GET',
        signal,
        headers: { 'x-goog-api-key': apiKey },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `GOOGLE_POLL_${res.status}`);
      if (!data.done) return { status: 'running' };
      if (data.error) return { status: 'failed', errorCode: data.error.message || 'GOOGLE_FAILED' };

      const videoUri = data.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
      if (!videoUri) return { status: 'failed', errorCode: 'GOOGLE_MISSING_URI' };
      const dl = await fetchImpl(videoUri, { signal, headers: { 'x-goog-api-key': apiKey } });
      if (!dl.ok) throw new Error(`GOOGLE_DOWNLOAD_${dl.status}`);
      return { status: 'done', bytes: Buffer.from(await dl.arrayBuffer()), mime: 'video/mp4' };
    },

    async cancel(job) {
      return { cancelled: true, id: job.id };
    },
  };
}
