// OpenAI Images provider adapter (video unsupported unless account videoEnabled).
import { estimateCost } from './provider.mjs';

const SIZE_MAP = { '1:1': '1024x1024', '4:5': '1024x1536', '9:16': '1024x1536', '16:9': '1536x1024' };

export function createOpenAiProvider({ fetchImpl = globalThis.fetch, apiKey = '', config, mock = false, videoEnabled = false } = {}) {
  const baseUrl = String(config?.providers?.openai?.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');

  return {
    id: 'openai',
    kinds: videoEnabled ? ['image', 'video'] : ['image'],
    models: (cfg = config) => cfg.providers.openai.models,
    estimateCost: (req, cfg = config) => estimateCost({ ...req, provider: 'openai' }, cfg),

    async generate(req, { signal } = {}) {
      if (req.kind === 'video' && !videoEnabled) {
        const e = new Error('יצירת וידאו ב-OpenAI אינה זמינה לחשבון זה.');
        e.code = 'VIDEO_UNSUPPORTED';
        throw e;
      }
      const model = req.model || config.providers.openai.models.image.id;
      if (mock) {
        return { status: 'running', providerRequestId: `oai_req_${Date.now()}`, model };
      }
      if (!apiKey) throw new Error('OPENAI_API_KEY_MISSING');

      const res = await fetchImpl(`${baseUrl}/images/generations`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          prompt: req.prompt,
          size: SIZE_MAP[req.aspectRatio] || '1024x1024',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `OPENAI_HTTP_${res.status}`);
      const first = Array.isArray(data.data) ? data.data[0] : null;
      return {
        status: first?.b64_json || first?.url ? 'done' : 'running',
        providerRequestId: `oai_${Date.now()}`,
        b64: first?.b64_json || null,
        url: first?.url || null,
        model,
      };
    },

    async poll(job, { signal } = {}) {
      if (mock) {
        return {
          status: 'done',
          bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#F3F7F4"/><text x="50%" y="50%" text-anchor="middle" fill="#4F7A6A" font-size="24">OpenAI Mock</text></svg>', 'utf8'),
          mime: 'image/svg+xml',
        };
      }
      if (job.b64) return { status: 'done', bytes: Buffer.from(job.b64, 'base64'), mime: 'image/png' };
      if (job.tempUrl) {
        const dl = await fetchImpl(job.tempUrl, { signal });
        if (!dl.ok) throw new Error(`OPENAI_DOWNLOAD_${dl.status}`);
        return { status: 'done', bytes: Buffer.from(await dl.arrayBuffer()), mime: 'image/png' };
      }
      return { status: 'failed', errorCode: 'OPENAI_NO_DATA' };
    },

    async cancel(job) {
      return { cancelled: true, id: job.id };
    },
  };
}
