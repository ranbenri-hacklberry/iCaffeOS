// Client-side mirror of the server rules (services/social-meta/core/policy.js) for fast feedback.
import { tr } from '@/lib/i18n/tr';

export const IG_CAPTION_MAX = 2200;
export const IG_HASHTAG_MAX = 30;

export function composerProblems({ targets = [], message = '', hasImage = false, link = '', scheduleMode = 'now', scheduledAt = '', now = Date.now() }) {
  const out = [];
  if (!targets.length) out.push(tr("בחרו לפחות רשת אחת."));
  if (targets.includes('instagram') && !hasImage) out.push(tr("לאינסטגרם צריך תמונה."));
  if (targets.includes('instagram') && message.length > IG_CAPTION_MAX) out.push(tr("באינסטגרם עד {0} תווים.", IG_CAPTION_MAX));
  if (targets.includes('instagram') && (message.match(/#[^\s#]+/g) || []).length > IG_HASHTAG_MAX) out.push(tr("באינסטגרם עד {0} האשטגים.", IG_HASHTAG_MAX));
  if (!message.trim() && !hasImage) out.push(tr("הפוסט ריק."));
  if (/facebook\.com\/groups\//i.test(link) || /facebook\.com\/groups\//i.test(message)) out.push(tr("פרסום לקבוצות פייסבוק חסום."));
  if (scheduleMode === 'later') {
    const t = Date.parse(scheduledAt);
    if (!scheduledAt || Number.isNaN(t)) out.push(tr("בחרו מועד לתזמון."));
    else if (targets.includes('facebook') && t - now < 11 * 60 * 1000) out.push(tr("בפייסבוק מתזמנים לפחות 11 דקות קדימה."));
    else if (t - now > 30 * 24 * 60 * 60 * 1000) out.push(tr("אפשר לתזמן עד 30 יום קדימה."));
  }
  return out;
}

export const resultLabel = (status) => ({
  published: tr("פורסם"), scheduled: tr("מתוזמן"), failed: tr("נכשל"), cancelled: tr("בוטל"), queued: tr("בתור"),
}[status] || status || '');
