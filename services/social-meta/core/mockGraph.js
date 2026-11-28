// In-memory fake of the Graph API endpoints this module uses. Used by the tests and by the
// local-only demo mode (META_GRAPH_MOCK=1, never when NODE_ENV=production). It never touches
// the network and holds only fake tokens.
import { appSecretProof } from './graphClient.js';

function jsonResponse(status, body, headers = {}) {
  const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n) => h.get(String(n).toLowerCase()) ?? null },
    json: async () => body,
  };
}

const graphError = (status, code, message, extra = {}, headers = {}) => jsonResponse(status, { error: { message, type: 'OAuthException', code, fbtrace_id: 'MOCKTRACE', ...extra } }, headers);

export function createMockGraph({
  appSecret = 'mock-app-secret',
  pages = [
    { id: '1000000000000001', name: 'דף בדיקה (הדמיה)', tasks: ['ANALYZE', 'ADVERTISE', 'MODERATE', 'CREATE_CONTENT', 'MANAGE'], igUserId: '17840000000000001', igUsername: 'demo.business' },
    { id: '1000000000000002', name: 'דף לקריאה בלבד (הדמיה)', tasks: ['ANALYZE'], igUserId: '', igUsername: '' },
  ],
  igQuotaUsed = 3,
  containerStatuses = ['IN_PROGRESS', 'FINISHED'],
  requireProof = true,
  failNext = null, // { match: RegExp on "METHOD path", status, code, subcode, message, headers }
} = {}) {
  const state = {
    calls: [],
    igQuotaUsed,
    posts: new Map(),
    containers: new Map(),
    seq: 1,
    failNext: failNext ? [].concat(failNext) : [],
    revoked: new Set(),
  };
  const userShort = 'mock-short-user-token';
  const userLong = 'mock-long-user-token';
  const pageToken = (id) => `mock-page-token-${id}`;
  const tokenOwner = (t) => {
    if (t === userShort || t === userLong) return { kind: 'user' };
    const m = /^mock-page-token-(\d+)$/.exec(String(t || ''));
    return m ? { kind: 'page', pageId: m[1] } : null;
  };
  const igOwner = (igId) => pages.find((p) => p.igUserId === igId);

  async function fetchImpl(rawUrl, init = {}) {
    const url = new URL(rawUrl);
    const method = (init.method || 'GET').toUpperCase();
    const params = new URLSearchParams(method === 'GET' || method === 'DELETE' ? url.search : init.body || '');
    const pathName = url.pathname.replace(/^\/v\d+\.\d+\//, '');
    const key = `${method} ${pathName}`;
    const token = params.get('access_token') || '';
    state.calls.push({ method, path: pathName, params: Object.fromEntries([...params].filter(([k]) => !['access_token', 'client_secret', 'fb_exchange_token', 'code'].includes(k))), hasToken: Boolean(token), hasProof: params.has('appsecret_proof') });

    const fi = state.failNext.findIndex((f) => f.match.test(key));
    if (fi >= 0) {
      const f = state.failNext.splice(fi, 1)[0];
      return graphError(f.status || 400, f.code ?? 100, f.message || 'Mock failure', { error_subcode: f.subcode, is_transient: f.transient }, f.headers);
    }

    if (pathName === 'oauth/access_token') {
      if (params.get('client_secret') !== appSecret) return graphError(400, 1, 'Error validating client secret.');
      if (params.get('grant_type') === 'fb_exchange_token') {
        if (params.get('fb_exchange_token') !== userShort) return graphError(400, 190, 'Invalid OAuth access token.');
        return jsonResponse(200, { access_token: userLong, token_type: 'bearer', expires_in: 5183944 });
      }
      if (!params.get('code')) return graphError(400, 100, 'Missing code');
      if (params.get('code') === 'bad-code') return graphError(400, 100, 'This authorization code has expired.', { error_subcode: 36007 });
      return jsonResponse(200, { access_token: userShort, token_type: 'bearer', expires_in: 3600 });
    }

    const owner = tokenOwner(token);
    if (!owner || state.revoked.has(token)) return graphError(400, 190, 'Error validating access token: The session has been invalidated.', { error_subcode: 460 });
    if (requireProof && params.get('appsecret_proof') !== appSecretProof(token, appSecret)) {
      return graphError(400, 100, 'Invalid appsecret_proof provided in the API argument');
    }

    if (pathName === 'me' && method === 'GET') return jsonResponse(200, { id: '900000000000001', name: 'Demo Owner' });
    if (pathName === 'me/permissions') {
      return jsonResponse(200, { data: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'].map((permission) => ({ permission, status: 'granted' })) });
    }
    if (pathName === 'me/accounts') {
      if (owner.kind !== 'user') return graphError(400, 100, 'User token required');
      return jsonResponse(200, {
        data: pages.map((p) => ({ id: p.id, name: p.name, tasks: p.tasks, access_token: pageToken(p.id), ...(p.igUserId ? { instagram_business_account: { id: p.igUserId, username: p.igUsername } } : {}) })),
      });
    }

    const segs = pathName.split('/');
    const page = pages.find((p) => p.id === segs[0]);
    if (page && segs.length === 1 && method === 'GET') {
      if (owner.pageId !== page.id) return graphError(400, 190, 'Page token mismatch');
      return jsonResponse(200, { id: page.id, name: page.name, ...(page.igUserId ? { instagram_business_account: { id: page.igUserId, username: page.igUsername } } : {}) });
    }
    if (page && (segs[1] === 'feed' || segs[1] === 'photos') && method === 'POST') {
      if (owner.pageId !== page.id) return graphError(403, 200, 'Requires pages_manage_posts');
      if (!page.tasks.includes('CREATE_CONTENT') && !page.tasks.includes('MANAGE')) return graphError(403, 200, 'User cannot create content on this Page');
      if (segs[1] === 'photos' && !/^https?:\/\//.test(params.get('url') || '')) return graphError(400, 324, 'Missing or invalid image file');
      const id = `${page.id}_${7000 + state.seq++}`;
      const sched = params.get('scheduled_publish_time');
      state.posts.set(id, { id, published: params.get('published') !== 'false', scheduled_publish_time: sched ? Number(sched) : null, kind: segs[1] });
      return jsonResponse(200, segs[1] === 'photos' ? { id: String(8000 + state.seq), post_id: id } : { id });
    }
    if (state.posts.has(segs[0]) && segs.length === 1) {
      const p = state.posts.get(segs[0]);
      if (p.ig) return jsonResponse(200, { id: p.id, permalink: `https://www.instagram.com/p/MOCK${p.id.slice(-4)}/` });
      if (method === 'DELETE') {
        state.posts.delete(segs[0]);
        return jsonResponse(200, { success: true });
      }
      return jsonResponse(200, { id: p.id, is_published: p.published, scheduled_publish_time: p.scheduled_publish_time, permalink_url: `https://www.facebook.com/${p.id}` });
    }

    const ig = igOwner(segs[0]);
    if (ig && segs[1] === 'content_publishing_limit') {
      return jsonResponse(200, { data: [{ quota_usage: state.igQuotaUsed, config: { quota_total: 100, quota_duration: 86400 } }] });
    }
    if (ig && segs[1] === 'media' && method === 'POST') {
      const imageUrl = params.get('image_url') || '';
      if (!/^https?:\/\//.test(imageUrl)) return graphError(400, 9004, 'Only photo or video can be accepted as media type.', { error_subcode: 2207052 });
      const id = `1790000000${state.seq++}`;
      state.containers.set(id, { id, polls: 0, published: false, caption: params.get('caption') || '' });
      return jsonResponse(200, { id });
    }
    if (state.containers.has(segs[0]) && method === 'GET') {
      const c = state.containers.get(segs[0]);
      const status = containerStatuses[Math.min(c.polls, containerStatuses.length - 1)];
      c.polls += 1;
      return jsonResponse(200, { id: c.id, status_code: c.published ? 'PUBLISHED' : status });
    }
    if (ig && segs[1] === 'media_publish' && method === 'POST') {
      const c = state.containers.get(params.get('creation_id') || '');
      if (!c) return graphError(400, 100, 'Invalid creation_id');
      if (state.igQuotaUsed >= 100) return graphError(400, 9, 'Application request limit reached', { error_subcode: 2207042 });
      c.published = true;
      state.igQuotaUsed += 1;
      const mediaId = `1791000000${state.seq++}`;
      state.posts.set(mediaId, { id: mediaId, ig: true });
      return jsonResponse(200, { id: mediaId });
    }

    return graphError(400, 100, `Mock: unsupported ${key}`);
  }

  return { fetchImpl, state, tokens: { userShort, userLong, pageToken }, appSecret };
}
