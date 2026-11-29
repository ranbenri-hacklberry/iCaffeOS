const BASE = '/api/social/hub/media';

async function mediaReq(path, { businessId, method = 'GET', body } = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const url = `${BASE}${path}${businessId ? `${sep}businessId=${encodeURIComponent(businessId)}` : ''}`;
  try {
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-iCaffeOS-Social': '1',
      },
      body: body !== undefined ? JSON.stringify({ ...body, businessId }) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'UNREACHABLE' } };
  }
}

export const estimateMedia = (businessId, req) =>
  mediaReq('/estimate', { businessId, method: 'POST', body: req });

export const generateMedia = (businessId, req) =>
  mediaReq('/generate', { businessId, method: 'POST', body: req });

export const pollMediaJob = (businessId, jobId) =>
  mediaReq(`/jobs/${encodeURIComponent(jobId)}`, { businessId });

export const cancelMediaJob = (businessId, jobId) =>
  mediaReq(`/jobs/${encodeURIComponent(jobId)}/cancel`, { businessId, method: 'POST', body: {} });

export const listMediaAssets = (businessId, { source = 'all', provider = 'all', kind = 'all' } = {}) => {
  const qs = new URLSearchParams({ source, provider, kind }).toString();
  return mediaReq(`/assets?${qs}`, { businessId });
};

export const getMediaUsage = (businessId) =>
  mediaReq('/usage', { businessId });

export const updateMediaLimits = (businessId, patch) =>
  mediaReq('/limits', { businessId, method: 'POST', body: patch });

export const translateMediaPrompt = (businessId, prompt) =>
  mediaReq('/translate-prompt', { businessId, method: 'POST', body: { prompt } });
