// Facebook Login for Business: login URL, code exchange, long-lived token, managed pages.
import crypto from 'node:crypto';
import { DEFAULT_GRAPH_VERSION, MetaGraphError, GRAPH_ERROR_KINDS } from './graphClient.js';

/** Phase 1 scopes: publish to a Page + to the Instagram professional account linked to it. Nothing else. */
export const META_PUBLISH_SCOPES = Object.freeze([
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
]);
// Note: pages owned by a business portfolio may additionally need `business_management`;
// add it via META_EXTRA_SCOPES (or the Login for Business configuration) only if listing pages fails.

/** Page tasks that allow publishing as the Page. */
export const PUBLISH_TASKS = Object.freeze(['CREATE_CONTENT', 'MANAGE']);

export function pageCanPublish(tasks) {
  const list = Array.isArray(tasks) ? tasks.map((t) => String(t).toUpperCase()) : [];
  return PUBLISH_TASKS.some((t) => list.includes(t));
}

export function newOAuthState() {
  return crypto.randomBytes(24).toString('base64url');
}

export function buildLoginUrl({ appId, redirectUri, state, configId = '', scopes = META_PUBLISH_SCOPES, version = DEFAULT_GRAPH_VERSION }) {
  if (!appId || !redirectUri || !state) throw new Error('appId, redirectUri and state are required');
  const params = new URLSearchParams({ client_id: String(appId), redirect_uri: String(redirectUri), state: String(state), response_type: 'code' });
  if (configId) {
    // Facebook Login for Business: permissions come from the configuration in the App Dashboard.
    params.set('config_id', String(configId));
    params.set('override_default_response_type', 'true');
  } else {
    params.set('scope', scopes.join(','));
  }
  return `https://www.facebook.com/${version}/dialog/oauth?${params.toString()}`;
}

/** code -> short-lived user token. Must run server-side only (uses the App Secret). */
export async function exchangeCode(graph, { appId, appSecret, code, redirectUri }) {
  const body = await graph.get('oauth/access_token', { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code });
  if (!body.access_token) throw new MetaGraphError({ message: 'Meta did not return an access token', kind: GRAPH_ERROR_KINDS.AUTH });
  return { accessToken: body.access_token, expiresIn: Number(body.expires_in) || 0 };
}

/** short-lived -> long-lived (~60 day) user token. Page tokens fetched with it carry no expiry. */
export async function exchangeLongLived(graph, { appId, appSecret, shortToken }) {
  const body = await graph.get('oauth/access_token', {
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortToken,
  });
  if (!body.access_token) throw new MetaGraphError({ message: 'Meta did not return a long-lived token', kind: GRAPH_ERROR_KINDS.AUTH });
  return { accessToken: body.access_token, expiresIn: Number(body.expires_in) || 0 };
}

export async function getMe(graph, userToken) {
  return graph.get('me', { fields: 'id,name' }, { token: userToken });
}

export async function getGrantedScopes(graph, userToken) {
  const body = await graph.get('me/permissions', {}, { token: userToken });
  return (Array.isArray(body.data) ? body.data : []).filter((p) => p.status === 'granted').map((p) => String(p.permission));
}

/**
 * Pages the user manages, with their page tokens and linked Instagram professional account.
 * Returns [{ id, name, tasks, canPublish, accessToken, igUserId, igUsername }].
 */
export async function listManagedPages(graph, userToken, { limit = 50 } = {}) {
  const body = await graph.get(
    'me/accounts',
    { fields: 'id,name,tasks,access_token,instagram_business_account{id,username}', limit },
    { token: userToken }
  );
  const rows = Array.isArray(body.data) ? body.data : [];
  return rows.map((p) => ({
    id: String(p.id),
    name: String(p.name || ''),
    tasks: Array.isArray(p.tasks) ? p.tasks.map(String) : [],
    canPublish: pageCanPublish(p.tasks),
    accessToken: String(p.access_token || ''),
    igUserId: p.instagram_business_account?.id ? String(p.instagram_business_account.id) : '',
    igUsername: p.instagram_business_account?.username ? String(p.instagram_business_account.username) : '',
  }));
}

/** Health check with the page token itself (also used right before selecting a page). */
export async function verifyPageToken(graph, pageId, pageToken) {
  return graph.get(String(pageId), { fields: 'id,name,instagram_business_account{id,username}' }, { token: pageToken });
}

/**
 * Verifies a Meta signed_request (deauthorize / data-deletion callbacks).
 * Returns the decoded payload or null.
 */
export function parseSignedRequest(signedRequest, appSecret) {
  const raw = String(signedRequest || '');
  const [sig, payload] = raw.split('.');
  if (!sig || !payload || !appSecret) return null;
  const expected = crypto.createHmac('sha256', String(appSecret)).update(payload).digest();
  let given;
  try {
    given = Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (String(data.algorithm || '').toUpperCase() !== 'HMAC-SHA256') return null;
    return data;
  } catch {
    return null;
  }
}
