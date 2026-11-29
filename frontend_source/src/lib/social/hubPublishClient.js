const BASE = '/api/social/hub/posts';

async function pubReq(path, { businessId, method = 'GET', body } = {}) {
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

export const listHubPosts = (businessId) => pubReq('/', { businessId });

export const createHubPost = (businessId, payload) =>
  pubReq('/', { businessId, method: 'POST', body: payload });

export const approveHubPost = (businessId, postId) =>
  pubReq(`/${encodeURIComponent(postId)}/approve`, { businessId, method: 'POST', body: { confirm: true } });

export const publishHubPost = (businessId, postId) =>
  pubReq(`/${encodeURIComponent(postId)}/publish`, { businessId, method: 'POST', body: { confirm: true } });

export const cancelHubPost = (businessId, postId) =>
  pubReq(`/${encodeURIComponent(postId)}/cancel`, { businessId, method: 'POST', body: { confirm: true } });

export const retryHubPost = (businessId, postId, patch = {}) =>
  pubReq(`/${encodeURIComponent(postId)}/retry`, { businessId, method: 'POST', body: patch });
