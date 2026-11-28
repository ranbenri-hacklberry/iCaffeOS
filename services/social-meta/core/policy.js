// Server-side publishing rules. The UI mirrors them, but only these checks are authoritative.
export class PolicyError extends Error {
  constructor(code, message, field = '') {
    super(message);
    this.name = 'PolicyError';
    this.code = code;
    this.field = field;
    this.status = 400;
  }
}

/** Facebook Groups publishing is not supported (Groups API was removed in Graph v19) and is blocked by policy. */
export const GROUP_BLOCK_RE = /(facebook\.com|fb\.com|fb\.me)\/groups?\/|(^|[^a-z])groups?\s*[:/]|קבוצ(ה|ות)|\bgroup_id\b/i;

/**
 * Photos must be the owner's own uploads. Images from listing / booking marketplaces are blocked
 * (their photos are licensed to the marketplace, not to the business).
 */
export const BLOCKED_IMAGE_HOSTS = Object.freeze([
  'booking.com',
  'bstatic.com',
  'airbnb.com',
  'airbnb.co.il',
  'muscache.com',
  'expedia.com',
  'expedia.co.il',
  'hotels.com',
  'agoda.com',
  'agoda.net',
  'tripadvisor.com',
  'tacdn.com',
  'vrbo.com',
  'trvl-media.com',
]);

export function hostOf(rawUrl) {
  try {
    return new URL(String(rawUrl)).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

export function isBlockedImageUrl(rawUrl) {
  const host = hostOf(rawUrl);
  if (!host) return /booking|bstatic|airbnb|muscache|expedia|agoda/i.test(String(rawUrl || ''));
  return BLOCKED_IMAGE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

export const FB_GROUP_URL_RE = /(^|\.|\/\/)(facebook\.com|fb\.com|fb\.me)\/groups?\//i;

export function assertNotGroupDestination(value, field = 'destination') {
  const s = String(value ?? '');
  if (s && GROUP_BLOCK_RE.test(s)) {
    throw new PolicyError('GROUP_POST_BLOCKED', 'פרסום לקבוצות פייסבוק חסום. אפשר לפרסם רק לדף העסקי שחובר.', field);
  }
}

export const LIMITS = Object.freeze({
  igCaptionMax: 2200,
  igHashtagsMax: 30,
  igMentionsMax: 20,
  fbMessageMax: 63206,
  fbScheduleMinMs: 10 * 60 * 1000,
  fbScheduleMaxMs: 30 * 24 * 60 * 60 * 1000,
  igScheduleMinMs: 60 * 1000,
  igScheduleMaxMs: 30 * 24 * 60 * 60 * 1000,
  scheduleSafetyMs: 60 * 1000, // network latency margin on the 10-minute Facebook minimum
  igQuotaSoftStop: 90, // official limit is 100 per rolling 24h; stop early on purpose
  igImageMaxBytes: 8 * 1024 * 1024,
  igMinRatio: 4 / 5,
  igMaxRatio: 1.91,
  igMinWidth: 320,
  igMaxWidth: 1440,
});

export const TARGETS = Object.freeze(['facebook', 'instagram']);

function countMatches(text, re) {
  return (String(text).match(re) || []).length;
}

export function validateCaption(text, targets) {
  const t = String(text ?? '');
  if (targets.includes('instagram')) {
    if (t.length > LIMITS.igCaptionMax) throw new PolicyError('CAPTION_TOO_LONG', `באינסטגרם הכיתוב מוגבל ל-${LIMITS.igCaptionMax} תווים.`, 'message');
    if (countMatches(t, /(^|\s)#[^\s#]+/gu) > LIMITS.igHashtagsMax) throw new PolicyError('TOO_MANY_HASHTAGS', `באינסטגרם אפשר עד ${LIMITS.igHashtagsMax} האשטגים.`, 'message');
    if (countMatches(t, /(^|\s)@[A-Za-z0-9._]+/g) > LIMITS.igMentionsMax) throw new PolicyError('TOO_MANY_MENTIONS', `באינסטגרם אפשר עד ${LIMITS.igMentionsMax} תיוגים.`, 'message');
  }
  if (t.length > LIMITS.fbMessageMax) throw new PolicyError('CAPTION_TOO_LONG', 'הטקסט ארוך מדי.', 'message');
  return t;
}

/** Returns Date|null. Throws for windows Meta would reject. */
export function validateSchedule(rawWhen, targets, now = Date.now()) {
  if (rawWhen === undefined || rawWhen === null || rawWhen === '') return null;
  const when = new Date(rawWhen);
  if (Number.isNaN(when.getTime())) throw new PolicyError('INVALID_SCHEDULE', 'מועד הפרסום לא תקין.', 'scheduledAt');
  const delta = when.getTime() - now;
  if (targets.includes('facebook')) {
    if (delta < LIMITS.fbScheduleMinMs + LIMITS.scheduleSafetyMs) throw new PolicyError('SCHEDULE_TOO_SOON', 'בפייסבוק אפשר לתזמן לפחות 11 דקות קדימה.', 'scheduledAt');
    if (delta > LIMITS.fbScheduleMaxMs) throw new PolicyError('SCHEDULE_TOO_FAR', 'בפייסבוק אפשר לתזמן עד 30 יום קדימה.', 'scheduledAt');
  }
  if (targets.includes('instagram')) {
    if (delta < LIMITS.igScheduleMinMs) throw new PolicyError('SCHEDULE_TOO_SOON', 'מועד התזמון כבר עבר.', 'scheduledAt');
    if (delta > LIMITS.igScheduleMaxMs) throw new PolicyError('SCHEDULE_TOO_FAR', 'אפשר לתזמן עד 30 יום קדימה.', 'scheduledAt');
  }
  return when;
}

export function normalizeLink(rawLink) {
  if (!rawLink) return '';
  let u;
  try {
    u = new URL(String(rawLink).trim());
  } catch {
    throw new PolicyError('INVALID_LINK', 'הקישור לא תקין.', 'link');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new PolicyError('INVALID_LINK', 'מותר רק קישור http/https.', 'link');
  if (FB_GROUP_URL_RE.test(u.toString())) {
    throw new PolicyError('GROUP_POST_BLOCKED', 'קישור לקבוצת פייסבוק לא נתמך: מפרסמים רק לדף העסקי שחובר.', 'link');
  }
  return u.toString();
}

/** utm_source=<platform>, utm_medium=social, utm_campaign=post-<id> (existing utm_* values are kept). */
export function tagLink(link, platform, postId) {
  if (!link) return '';
  const u = new URL(link);
  if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', platform);
  if (!u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', 'social');
  if (!u.searchParams.has('utm_campaign')) u.searchParams.set('utm_campaign', `post-${postId}`);
  return u.toString();
}

/**
 * Validates a composer request. Images must be ids of media the owner uploaded through the
 * studio (source 'owner_upload'); remote image URLs are refused, marketplace photos with a specific code.
 */
export function validatePostRequest(input = {}, { now = Date.now(), resolveMedia } = {}) {
  const targets = [...new Set((Array.isArray(input.targets) ? input.targets : []).map((t) => String(t).toLowerCase()))];
  if (!targets.length) throw new PolicyError('NO_TARGET', 'בחרו לפחות יעד אחד: פייסבוק או אינסטגרם.', 'targets');
  for (const t of targets) {
    if (!TARGETS.includes(t)) {
      if (/group/i.test(t)) throw new PolicyError('GROUP_POST_BLOCKED', 'פרסום לקבוצות פייסבוק חסום.', 'targets');
      throw new PolicyError('INVALID_TARGET', `יעד לא נתמך: ${t}`, 'targets');
    }
  }
  for (const key of ['destination', 'groupId', 'group_id', 'pageUrl']) {
    if (input[key]) assertNotGroupDestination(input[key], key);
    if ((key === 'groupId' || key === 'group_id') && input[key]) throw new PolicyError('GROUP_POST_BLOCKED', 'פרסום לקבוצות פייסבוק חסום.', key);
  }
  for (const u of [input.imageUrl, ...(Array.isArray(input.imageUrls) ? input.imageUrls : [])].filter(Boolean)) {
    if (isBlockedImageUrl(u)) throw new PolicyError('MARKETPLACE_PHOTO_BLOCKED', 'אי אפשר לפרסם תמונות מאתרי הזמנות או מרקטפלייס (Booking, Airbnb וכו׳). העלו תמונה שלכם.', 'imageUrl');
    throw new PolicyError('EXTERNAL_IMAGE_NOT_ALLOWED', 'אפשר לפרסם רק תמונות שהעליתם בעצמכם בסטודיו.', 'imageUrl');
  }
  const message = validateCaption(input.message, targets);
  const link = normalizeLink(input.link);
  const mediaIds = (Array.isArray(input.mediaIds) ? input.mediaIds : input.mediaId ? [input.mediaId] : []).map(String).filter(Boolean);
  if (mediaIds.length > 1) throw new PolicyError('ONE_IMAGE_ONLY', 'בשלב זה אפשר לפרסם תמונה אחת לפוסט.', 'mediaIds');
  let media = null;
  if (mediaIds.length) {
    media = typeof resolveMedia === 'function' ? resolveMedia(mediaIds[0]) : null;
    if (!media) throw new PolicyError('MEDIA_NOT_FOUND', 'התמונה לא נמצאה או שפג תוקפה. העלו אותה שוב.', 'mediaIds');
    if (media.source !== 'owner_upload') throw new PolicyError('MARKETPLACE_PHOTO_BLOCKED', 'אפשר לפרסם רק תמונות שהעליתם בעצמכם.', 'mediaIds');
    if (media.originUrl && isBlockedImageUrl(media.originUrl)) throw new PolicyError('MARKETPLACE_PHOTO_BLOCKED', 'אי אפשר לפרסם תמונות מאתרי הזמנות או מרקטפלייס.', 'mediaIds');
  }
  if (targets.includes('instagram') && !media) throw new PolicyError('IMAGE_REQUIRED', 'פוסט לאינסטגרם חייב תמונה.', 'mediaIds');
  if (targets.includes('instagram') && media && media.instagramCompatible === false) {
    throw new PolicyError('IMAGE_RATIO_INSTAGRAM', 'יחס התמונה לא מתאים לאינסטגרם (4:5 עד 1.91:1). העלו שוב עם חיתוך.', 'mediaIds');
  }
  const facebookFormat = ['auto', 'photo', 'feed'].includes(input.facebookFormat || 'auto') ? input.facebookFormat || 'auto' : null;
  if (!facebookFormat) throw new PolicyError('INVALID_FACEBOOK_FORMAT', 'facebookFormat must be auto, photo or feed', 'facebookFormat');
  if (facebookFormat === 'photo' && !media) throw new PolicyError('IMAGE_REQUIRED', 'פוסט תמונה בפייסבוק חייב תמונה.', 'mediaIds');
  if (!message.trim() && !media && !link) throw new PolicyError('EMPTY_POST', 'הפוסט ריק.', 'message');
  const altText = String(input.altText || '').slice(0, 1000);
  const scheduledAt = validateSchedule(input.scheduledAt, targets, now);
  return { targets, message, link, media, altText, scheduledAt, facebookFormat, utm: input.utm !== false, igIncludeLink: input.igIncludeLink !== false };
}
