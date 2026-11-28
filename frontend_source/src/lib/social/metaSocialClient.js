/**
 * Client for the social publishing service (Facebook Page + Instagram).
 * Same REST contract as the AbraCadabra/Kehi Meta publishing module (see services/social-meta/README.md).
 *
 * Feature flag: VITE_FEATURE_SOCIAL_PUBLISHING=1 enables server calls. When off, every call resolves to a
 * "disabled" state and nothing leaves the browser — the screen works as a draft/preview composer.
 * Publishing always needs confirm:true + an idempotency key; the server stays authoritative.
 * Access: business + manager PIN -> HttpOnly session cookie set by the service (createSession). Every request carries
 * X-iCaffeOS-Social: 1 (the service refuses POSTs without it).
 */
const BASE = '/api/social/meta';

export const SOCIAL_ENABLED = String(import.meta.env?.VITE_FEATURE_SOCIAL_PUBLISHING || '') === '1';

const qs = (businessId) => `businessId=${encodeURIComponent(businessId || '')}`;

async function call(path, { businessId, method = 'GET', body, headers } = {}) {
  if (!SOCIAL_ENABLED) return { ok: false, status: 0, data: { error: 'DISABLED' } };
  try {
    const res = await fetch(`${BASE}${path}${path.includes('?') ? '&' : '?'}${qs(businessId)}`, {
      method,
      credentials: 'include',
      headers: body instanceof Blob ? { 'X-iCaffeOS-Social': '1', ...(headers || {}) } : { 'Content-Type': 'application/json', 'X-iCaffeOS-Social': '1', ...(headers || {}) },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify({ ...body, businessId }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'UNREACHABLE' } };
  }
}

/**
 * Normalised connection state for the UI:
 *  disabled | unavailable | pin (manager PIN needed) | setup (Meta app not configured) | not_connected | reauth |
 *  select_page | connected
 */
export async function getStatus(businessId) {
  if (!SOCIAL_ENABLED) return { state: 'disabled' };
  const { ok, status, data } = await call('/status', { businessId });
  if (status === 401 && data?.code === 'PIN_REQUIRED') return { state: 'pin' };
  if (!ok || !data.connector) return { state: 'unavailable', httpStatus: status };
  const c = data.connector;
  if (!c.configured) return { state: 'setup', missing: c.missing || [], mode: c.mode };
  const conn = c.connection;
  if (!conn) return { state: 'not_connected', mode: c.mode };
  if (conn.status === 'reauth_required') return { state: 'reauth', connection: conn, mode: c.mode };
  if (conn.status === 'select_page') return { state: 'select_page', connection: conn, mode: c.mode };
  return { state: 'connected', connection: conn, mode: c.mode, mediaHostPublic: !!c.mediaHostPublic, guard: c.guard };
}

/** Manager PIN -> session for this business. accessToken: the device's own Supabase session (go-live verifier). */
export const createSession = (businessId, pin, accessToken) =>
  call('/session', { businessId, method: 'POST', body: { pin: String(pin || ''), ...(accessToken ? { accessToken } : {}) } });
export const endSession = (businessId) => call('/session/logout', { businessId, method: 'POST', body: {} });
export const getSession = (businessId) => call('/session', { businessId });

export function startConnect(businessId) {
  if (!SOCIAL_ENABLED) return null;
  return window.open(`${BASE}/start?${qs(businessId)}`, 'icaffeos-meta-connect', 'width=600,height=720');
}

export const selectPage = (businessId, pageId) => call('/select-page', { businessId, method: 'POST', body: { pageId } });
export const checkConnection = (businessId) => call('/check', { businessId, method: 'POST', body: {} });
export const disconnect = (businessId) => call('/disconnect', { businessId, method: 'POST', body: { confirm: true } });
export const listPosts = async (businessId) => {
  const r = await call('/posts', { businessId });
  return r.ok && Array.isArray(r.data.posts) ? r.data.posts : [];
};
export const uploadImage = (businessId, file, crop = 'auto') =>
  call(`/media?crop=${encodeURIComponent(crop)}`, { businessId, method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } });

export const newIdempotencyKey = () =>
  (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Only called from the approval dialog. */
export const publishPost = (businessId, { idempotencyKey, targets, message, link, altText, mediaIds, scheduledAt }) =>
  call('/posts', {
    businessId, method: 'POST', headers: { 'Idempotency-Key': idempotencyKey },
    body: { confirm: true, idempotencyKey, targets, message, link, altText, mediaIds, scheduledAt },
  });

export const cancelScheduled = (businessId, id) =>
  call(`/posts/${encodeURIComponent(id)}/cancel`, { businessId, method: 'POST', body: { confirm: true } });
