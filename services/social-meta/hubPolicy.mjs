// Multi-network publishing validation rules (wraps core/policy.js for FB/IG and adds TikTok, YouTube Shorts, GBP, X).
import { PolicyError, assertNotGroupDestination, validateCaption, validateSchedule, normalizeLink, LIMITS } from './core/policy.js';

export const NETWORKS = Object.freeze([
  'facebook',
  'instagram',
  'tiktok',
  'youtube_shorts',
  'google_business_profile',
  'x',
]);

export const NETWORK_LIMITS = Object.freeze({
  facebook: { maxChars: LIMITS.fbMessageMax, requireMedia: false },
  instagram: { maxChars: LIMITS.igCaptionMax, maxHashtags: LIMITS.igHashtagsMax, requireMedia: true },
  tiktok: { maxChars: 2200, requireVideo: true, requireConsent: true },
  youtube_shorts: { maxTitle: 100, maxChars: 5000, requireVideo: true, maxDurationSec: 180 },
  google_business_profile: { maxChars: 1500, requireMedia: false },
  x: { maxChars: 280, requirePaidTier: true },
});

export function validatePostTarget({
  network,
  body = '',
  link = '',
  variant = {},
  mediaAssets = [],
  scheduledAt = null,
  xPaidTier = false,
  now = Date.now(),
}) {
  if (!NETWORKS.includes(network)) {
    throw new PolicyError('UNKNOWN_NETWORK', `רשת לא נתמכת: ${network}`, 'network');
  }

  const text = String(variant?.captionOverride ?? body ?? '').trim();
  assertNotGroupDestination(link, 'link');
  assertNotGroupDestination(text, 'body');
  if (link) normalizeLink(link);

  const hasImage = mediaAssets.some((a) => a.kind === 'image');
  const hasVideo = mediaAssets.some((a) => a.kind === 'video');
  const hasAnyMedia = hasImage || hasVideo;

  if (network === 'facebook' || network === 'instagram') {
    validateCaption(text, [network]);
    if (network === 'instagram' && !hasAnyMedia) {
      throw new PolicyError('MEDIA_REQUIRED', 'באינסטגרם חובה לצרף תמונה או סרטון.', 'media');
    }
    if (!text && !hasAnyMedia) {
      throw new PolicyError('EMPTY_POST', 'הפוסט ריק.', 'body');
    }
    if (scheduledAt) validateSchedule(scheduledAt, [network], now);
    return { text };
  }

  if (network === 'tiktok') {
    if (!hasVideo) {
      throw new PolicyError('VIDEO_REQUIRED', 'בטיקטוק חובה לצרף סרטון.', 'media');
    }
    if (text.length > NETWORK_LIMITS.tiktok.maxChars) {
      throw new PolicyError('CAPTION_TOO_LONG', `בטיקטוק עד ${NETWORK_LIMITS.tiktok.maxChars} תווים.`, 'body');
    }
    if (!variant?.tiktokCreatorInfoAck || !variant?.tiktokConsentAccepted || !variant?.privacyLevel) {
      throw new PolicyError('TIKTOK_CONSENT_REQUIRED', 'נדרשים פרטי יוצר, רמת פרטיות ואישור פרסום מפורש לטיקטוק.', 'variant');
    }
  }

  if (network === 'youtube_shorts') {
    if (!hasVideo) {
      throw new PolicyError('VIDEO_REQUIRED', 'ל-YouTube Shorts חובה לצרף סרטון אנכי (עד 3 דקות).', 'media');
    }
    const title = String(variant?.title || '').trim();
    if (!title) {
      throw new PolicyError('TITLE_REQUIRED', 'ל-YouTube Shorts נדרשת כותרת לסרטון.', 'variant');
    }
    if (title.length > NETWORK_LIMITS.youtube_shorts.maxTitle) {
      throw new PolicyError('TITLE_TOO_LONG', `כותרת YouTube מוגבלת ל-${NETWORK_LIMITS.youtube_shorts.maxTitle} תווים.`, 'variant');
    }
    const video = mediaAssets.find((a) => a.kind === 'video');
    if (video?.durationMs && video.durationMs > NETWORK_LIMITS.youtube_shorts.maxDurationSec * 1000) {
      throw new PolicyError('VIDEO_TOO_LONG', 'YouTube Shorts מוגבל ל-3 דקות.', 'media');
    }
  }

  if (network === 'google_business_profile') {
    if (!text && !hasImage) {
      throw new PolicyError('EMPTY_POST', 'לעדכון ב-Google Business Profile נדרש טקסט או תמונה.', 'body');
    }
    if (text.length > NETWORK_LIMITS.google_business_profile.maxChars) {
      throw new PolicyError('CAPTION_TOO_LONG', `בפרופיל העסק ב-Google עד ${NETWORK_LIMITS.google_business_profile.maxChars} תווים.`, 'body');
    }
  }

  if (network === 'x') {
    if (!xPaidTier) {
      throw new PolicyError('X_PAID_TIER_REQUIRED', 'פרסום ל-X דורש מנוי API בתשלום.', 'network');
    }
    if (!text && !hasAnyMedia) {
      throw new PolicyError('EMPTY_POST', 'ב-X נדרש טקסט או מדיה.', 'body');
    }
    if (text.length > NETWORK_LIMITS.x.maxChars) {
      throw new PolicyError('CAPTION_TOO_LONG', `ב-X עד ${NETWORK_LIMITS.x.maxChars} תווים.`, 'body');
    }
  }

  if (scheduledAt) {
    const when = new Date(scheduledAt).getTime();
    if (Number.isNaN(when) || when <= now + 30_000) {
      throw new PolicyError('INVALID_SCHEDULE', 'מועד התזמון חייב להיות בעתיד.', 'scheduledAt');
    }
  }

  return { text };
}
