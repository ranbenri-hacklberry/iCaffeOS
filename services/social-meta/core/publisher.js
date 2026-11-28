// Publishing engine: Facebook Page posts (native scheduling) and Instagram feed images
// (container -> status -> media_publish; scheduling through a local queue + cron tick).
import { GRAPH_ERROR_KINDS, MetaGraphError } from './graphClient.js';
import { LIMITS, tagLink } from './policy.js';

const sleepDefault = (ms) => new Promise((r) => setTimeout(r, ms));

/** Facebook: /{page}/photos when there is an image, else /{page}/feed. Optional native scheduling. */
export async function publishToFacebook(graph, { pageId, pageToken, message, link, imageUrl, altText = '', scheduledAt = null, format = 'auto' }) {
  const scheduled = scheduledAt ? { published: 'false', scheduled_publish_time: Math.floor(new Date(scheduledAt).getTime() / 1000) } : {};
  let body;
  const usePhoto = format === 'photo' || (format !== 'feed' && Boolean(imageUrl));
  if (usePhoto && !imageUrl) throw new MetaGraphError({ message: 'facebook_format "photo" needs an image', kind: GRAPH_ERROR_KINDS.INVALID });
  if (usePhoto) {
    const caption = link ? `${message || ''}\n\n${link}`.trim() : message;
    body = await graph.post(`${pageId}/photos`, { url: imageUrl, caption, alt_text_custom: altText || undefined, ...scheduled }, { token: pageToken });
  } else {
    body = await graph.post(`${pageId}/feed`, { message, link, ...scheduled }, { token: pageToken });
  }
  const postId = String(body.post_id || body.id || '');
  const result = { status: scheduledAt ? 'scheduled' : 'published', postId, objectId: String(body.id || ''), scheduledPublishTime: scheduled.scheduled_publish_time || null };
  if (scheduledAt && postId) {
    // Read back what Meta stored, as the docs recommend.
    try {
      const check = await graph.get(postId, { fields: 'is_published,scheduled_publish_time' }, { token: pageToken });
      if (check.scheduled_publish_time) result.scheduledPublishTime = Number(check.scheduled_publish_time) || check.scheduled_publish_time;
      if (check.is_published === true) result.status = 'published';
    } catch {
      // read-back is best effort
    }
  } else if (postId) {
    try {
      const check = await graph.get(postId, { fields: 'permalink_url' }, { token: pageToken });
      if (check.permalink_url) result.permalink = check.permalink_url;
    } catch {
      // optional
    }
  }
  if (body.__throttled) result.throttled = body.__throttled;
  return result;
}

export async function cancelFacebookScheduled(graph, { postId, pageToken }) {
  return graph.del(postId, {}, { token: pageToken });
}

/** GET /{ig}/content_publishing_limit -> { used, total, softLimit, remaining } */
export async function getInstagramQuota(graph, { igUserId, pageToken }) {
  const body = await graph.get(`${igUserId}/content_publishing_limit`, { fields: 'quota_usage,config' }, { token: pageToken });
  const row = Array.isArray(body.data) ? body.data[0] || {} : body;
  const used = Number(row.quota_usage) || 0;
  const total = Number(row.config?.quota_total) || 100;
  const softLimit = Math.min(LIMITS.igQuotaSoftStop, total);
  return { used, total, softLimit, remaining: Math.max(0, softLimit - used), checkedAt: new Date().toISOString() };
}

export async function publishToInstagram(graph, { igUserId, pageToken, imageUrl, caption, altText = '', pollIntervalMs = 2000, maxPolls = 30, sleep = sleepDefault }) {
  const quota = await getInstagramQuota(graph, { igUserId, pageToken });
  if (quota.used >= quota.softLimit) {
    throw new MetaGraphError({ message: `Instagram daily publishing limit reached (${quota.used}/${quota.total})`, kind: GRAPH_ERROR_KINDS.QUOTA });
  }
  const container = await graph.post(`${igUserId}/media`, { image_url: imageUrl, caption, alt_text: altText || undefined }, { token: pageToken });
  const containerId = String(container.id || '');
  if (!containerId) throw new MetaGraphError({ message: 'Instagram did not return a media container', kind: GRAPH_ERROR_KINDS.UNKNOWN });

  let status = 'IN_PROGRESS';
  for (let i = 0; i < maxPolls; i += 1) {
    const s = await graph.get(containerId, { fields: 'status_code,status' }, { token: pageToken });
    status = String(s.status_code || '');
    if (status === 'FINISHED' || status === 'PUBLISHED') break;
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new MetaGraphError({ message: `Instagram could not process the image (${status}${s.status ? `: ${s.status}` : ''})`, kind: GRAPH_ERROR_KINDS.INVALID });
    }
    await sleep(pollIntervalMs);
  }
  if (status !== 'FINISHED' && status !== 'PUBLISHED') {
    throw new MetaGraphError({ message: 'Instagram is still processing the image; will retry later', kind: GRAPH_ERROR_KINDS.TRANSIENT });
  }
  const published = await graph.post(`${igUserId}/media_publish`, { creation_id: containerId }, { token: pageToken });
  const mediaId = String(published.id || '');
  const result = { status: 'published', containerId, mediaId, quotaUsedBefore: quota.used };
  try {
    const p = await graph.get(mediaId, { fields: 'permalink' }, { token: pageToken });
    if (p.permalink) result.permalink = p.permalink;
  } catch {
    // optional
  }
  return result;
}

/** Retry policy: never loop after rate limits / quota; at most 3 tries for transient errors. */
export function nextAttemptFor(err, attempts, nowMs) {
  const kind = err?.kind || GRAPH_ERROR_KINDS.UNKNOWN;
  if (kind === 'guard') {
    // Our own caps: one deferred retry per hour, max 3 tries. Breaker / kill switch: never.
    if (['WRITE_CAP', 'PUBLISH_GLOBAL_CAP'].includes(err.code)) return attempts >= 3 ? null : new Date(nowMs + 60 * 60_000).toISOString();
    return null;
  }
  if (kind === GRAPH_ERROR_KINDS.RATE_LIMIT) {
    const mins = Math.max(60, Number(err?.usage?.regainMinutes) || 0);
    return attempts >= 3 ? null : new Date(nowMs + mins * 60_000).toISOString();
  }
  if (kind === GRAPH_ERROR_KINDS.QUOTA) return attempts >= 2 ? null : new Date(nowMs + 6 * 60 * 60_000).toISOString();
  if (kind === GRAPH_ERROR_KINDS.TRANSIENT) return attempts >= 3 ? null : new Date(nowMs + 5 * 60_000 * 2 ** (attempts - 1)).toISOString();
  return null; // auth / permission / invalid / blocked: stop and show the error
}

export function errorSummary(err) {
  if (err?.kind === 'guard') return { kind: 'guard', code: err.code, message: err.message };
  if (err instanceof MetaGraphError) return { kind: err.kind, message: err.userMessage || err.message, code: err.graphCode, subcode: err.graphSubcode };
  return { kind: err?.code || 'error', message: String(err?.message || err) };
}

/**
 * Publishes one stored post to its targets "now" (or schedules FB natively).
 * `post` shape: { id, targets, message, link, media:{id,url}, altText, scheduledAt, results }.
 */
export async function executePost(graph, creds, post, { only = null, sleep = sleepDefault } = {}) {
  const out = {};
  const targets = only ? [only] : post.targets;
  for (const target of targets) {
    try {
      if (target === 'facebook') {
        out.facebook = await publishToFacebook(graph, {
          pageId: creds.pageId,
          pageToken: creds.pageToken,
          message: post.message,
          link: post.utm === false ? post.link : tagLink(post.link, 'facebook', post.id),
          imageUrl: post.facebookFormat === 'feed' ? '' : post.media?.url || '',
          altText: post.altText,
          scheduledAt: post.scheduledAt,
          format: post.facebookFormat || 'auto',
        });
      } else if (target === 'instagram') {
        if (!creds.igUserId) throw new MetaGraphError({ message: 'No Instagram professional account is linked to this Page', kind: GRAPH_ERROR_KINDS.PERMISSION });
        const igLink = post.utm === false ? post.link : tagLink(post.link, 'instagram', post.id);
        const caption = post.link && post.igIncludeLink !== false ? `${post.message || ''}\n\n${igLink}`.trim() : post.message;
        out.instagram = await publishToInstagram(graph, { igUserId: creds.igUserId, pageToken: creds.pageToken, imageUrl: post.media?.url, caption, altText: post.altText, sleep });
      }
    } catch (err) {
      out[target] = { status: 'failed', error: errorSummary(err), errorKind: err?.kind || 'error', rawError: err };
    }
  }
  return out;
}
