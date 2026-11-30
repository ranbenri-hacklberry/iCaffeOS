import { tr } from '@/lib/i18n/tr';

export const IG_CAPTION_MAX = 2200;
export const IG_HASHTAG_MAX = 30;
export const TIKTOK_CAPTION_MAX = 2200;
export const YOUTUBE_TITLE_MAX = 100;
export const GBP_CAPTION_MAX = 1500;
export const X_CAPTION_MAX = 280;

export const NETWORK_SPECS = {
  facebook: { id: 'facebook', labelHe: 'Facebook Page', providerId: 'meta_facebook_page', maxChars: 63206, requiresMedia: false, requiresVideo: false },
  instagram: { id: 'instagram', labelHe: 'Instagram', providerId: 'meta_instagram', maxChars: IG_CAPTION_MAX, requiresMedia: true, requiresVideo: false },
  tiktok: { id: 'tiktok', labelHe: 'TikTok', providerId: 'tiktok', maxChars: TIKTOK_CAPTION_MAX, requiresMedia: true, requiresVideo: true },
  youtube_shorts: { id: 'youtube_shorts', labelHe: 'YouTube Shorts', providerId: 'youtube', maxChars: 5000, requiresMedia: true, requiresVideo: true },
  google_business_profile: { id: 'google_business_profile', labelHe: 'Google Business Profile', providerId: 'google_business_profile', maxChars: GBP_CAPTION_MAX, requiresMedia: false, requiresVideo: false },
  x: { id: 'x', labelHe: 'X', providerId: 'x', maxChars: X_CAPTION_MAX, requiresMedia: false, requiresVideo: false },
};

/** Legacy helper preserved for backwards compatibility. */
export function composerProblems({ targets = [], message = '', link = '', hasImage = false, scheduleMode = 'now', scheduledAt = '', now = Date.now() }) {
  const out = [];
  if (!targets.length) out.push(tr('בחרו לפחות רשת אחת לפרסום.'));
  if (targets.includes('instagram') && !hasImage) out.push(tr('באינסטגרם חובה לצרף תמונה.'));
  if (targets.includes('instagram') && message.length > IG_CAPTION_MAX) out.push(tr('באינסטגרם עד {0} תווים.', IG_CAPTION_MAX));
  if (targets.includes('instagram') && (message.match(/#[^\s#]+/g) || []).length > IG_HASHTAG_MAX) out.push(tr('באינסטגרם עד {0} האשטגים.', IG_HASHTAG_MAX));
  if (!message.trim() && !hasImage) out.push(tr('הפוסט ריק.'));
  if (/facebook\.com\/groups\//i.test(link) || /facebook\.com\/groups\//i.test(message)) out.push(tr('פרסום לקבוצות פייסבוק חסום.'));
  if (scheduleMode === 'later') {
    const t = Date.parse(scheduledAt);
    if (!scheduledAt || Number.isNaN(t)) out.push(tr('בחרו מועד לתזמון.'));
    else if (targets.includes('facebook') && t - now < 11 * 60 * 1000) out.push(tr('בפייסבוק מתזמנים לפחות 11 דקות קדימה.'));
    else if (t - now > 30 * 24 * 60 * 60 * 1000) out.push(tr('אפשר לתזמן עד 30 יום קדימה.'));
  }
  return out;
}

/**
 * Per-target validation returning { valid, errorsByTarget, globalErrors }.
 */
export function validatePublishTargets({
  targets = [],
  body = '',
  link = '',
  mediaAssets = [],
  variants = {},
  scheduleMode = 'now',
  scheduledAt = '',
  xPaidTier = false,
  now = Date.now(),
}) {
  const globalErrors = [];
  const errorsByTarget = {};

  if (!targets.length) {
    globalErrors.push(tr('בחרו לפחות רשת אחת לפרסום.'));
  }
  if (/facebook\.com\/groups\//i.test(link) || /facebook\.com\/groups\//i.test(body)) {
    globalErrors.push(tr('פרסום לקבוצות פייסבוק חסום.'));
  }

  const hasImage = mediaAssets.some((a) => a.kind === 'image');
  const hasVideo = mediaAssets.some((a) => a.kind === 'video');
  const hasAnyMedia = hasImage || hasVideo;

  if (scheduleMode === 'later') {
    const t = Date.parse(scheduledAt);
    if (!scheduledAt || Number.isNaN(t)) {
      globalErrors.push(tr('בחרו מועד לתזמון.'));
    } else if (t <= now + 30_000) {
      globalErrors.push(tr('מועד התזמון חייב להיות בעתיד.'));
    } else if (targets.includes('facebook') && t - now < 11 * 60 * 1000) {
      globalErrors.push(tr('בפייסבוק מתזמנים לפחות 11 דקות קדימה.'));
    } else if (t - now > 30 * 24 * 60 * 60 * 1000) {
      globalErrors.push(tr('אפשר לתזמן עד 30 יום קדימה.'));
    }
  }

  for (const net of targets) {
    const errs = [];
    const variant = variants[net] || {};
    const text = String(variant.captionOverride ?? body ?? '').trim();

    if (net === 'facebook') {
      if (!text && !hasAnyMedia) errs.push(tr('הפוסט לפייסבוק ריק.'));
    } else if (net === 'instagram') {
      if (!hasAnyMedia) errs.push(tr('באינסטגרם חובה לצרף תמונה או וידאו.'));
      if (text.length > IG_CAPTION_MAX) errs.push(tr('באינסטגרם עד {0} תווים.', IG_CAPTION_MAX));
      if ((text.match(/#[^\s#]+/g) || []).length > IG_HASHTAG_MAX) errs.push(tr('באינסטגרם עד {0} האשטגים.', IG_HASHTAG_MAX));
    } else if (net === 'tiktok') {
      if (!hasVideo) errs.push(tr('בטיקטוק חובה לצרף סרטון.'));
      if (text.length > TIKTOK_CAPTION_MAX) errs.push(tr('בטיקטוק עד {0} תווים.', TIKTOK_CAPTION_MAX));
      if (!variant.privacyLevel) errs.push(tr('בחרו רמת פרטיות לטיקטוק.'));
      if (!variant.tiktokCreatorInfoAck || !variant.tiktokConsentAccepted) {
        errs.push(tr('יש לאשר את תנאי הפרסום של TikTok.'));
      }
    } else if (net === 'youtube_shorts') {
      if (!hasVideo) errs.push(tr('ל-YouTube Shorts חובה לצרף סרטון אנכי (עד 3 דקות).'));
      const title = String(variant.title || '').trim();
      if (!title) errs.push(tr('הזינו כותרת ל-YouTube Shorts.'));
      else if (title.length > YOUTUBE_TITLE_MAX) errs.push(tr('כותרת YouTube מוגבלת ל-{0} תווים.', YOUTUBE_TITLE_MAX));
    } else if (net === 'google_business_profile') {
      if (!text && !hasImage) errs.push(tr('לעדכון ב-Google נדרש טקסט או תמונה.'));
      if (text.length > GBP_CAPTION_MAX) errs.push(tr('בפרופיל העסק ב-Google עד {0} תווים.', GBP_CAPTION_MAX));
    } else if (net === 'x') {
      if (!xPaidTier) errs.push(tr('פרסום ל-X דורש מנוי API בתשלום.'));
      if (!text && !hasAnyMedia) errs.push(tr('הפוסט ל-X ריק.'));
      if (text.length > X_CAPTION_MAX) errs.push(tr('ב-X עד {0} תווים.', X_CAPTION_MAX));
    }

    if (errs.length > 0) errorsByTarget[net] = errs;
  }

  const valid = globalErrors.length === 0 && Object.keys(errorsByTarget).length === 0;
  return { valid, globalErrors, errorsByTarget };
}

export const resultLabel = (status) => tr({
  draft: 'טיוטה',
  pending_approval: 'ממתין לאישור מנהל',
  approved: 'מאושר',
  published: 'פורסם',
  partially_published: 'פורסם חלקית',
  scheduled: 'מתוזמן',
  failed: 'נכשל',
  cancelled: 'בוטל',
  queued: 'בתור',
}[status] || status || '');
