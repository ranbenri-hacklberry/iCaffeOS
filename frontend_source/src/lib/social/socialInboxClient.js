/**
 * Probes existing connections for the unified /social inbox.
 * Never invents credentials. Failures become a clear "not connected" state.
 */
import { SOCIAL_ENABLED, getStatus as getMetaPublishStatus } from '@/lib/social/metaSocialClient';
import { getSmsHookStatus, sendLocalSms } from '@/services/smsService';

export const CHANNELS = [
  { id: 'all', labelHe: 'הכל' },
  { id: 'sms', labelHe: 'SMS' },
  { id: 'whatsapp', labelHe: 'וואטסאפ' },
  { id: 'messenger', labelHe: 'Messenger' },
  { id: 'instagram', labelHe: 'Instagram' },
];

async function probe(url, options = {}) {
  try {
    const res = await fetch(url, { credentials: 'include', ...options, signal: AbortSignal.timeout(4000) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: 'unreachable' }, message: err.message };
  }
}

export async function getInboxConnections() {
  const [sms, wa, meta] = await Promise.all([
    getSmsHookStatus(),
    probe('/api/whatsapp/status'),
    SOCIAL_ENABLED
      ? getMetaPublishStatus().catch(() => ({ state: 'unavailable', httpStatus: 0 }))
      : Promise.resolve({ state: 'disabled' }),
  ]);

  const whatsappLive = !!(wa.ok && (wa.data?.status === 'connected' || wa.data?.status === 'WORKING'));
  const metaLive = meta?.state === 'connected';

  return {
    sms: {
      id: 'sms',
      connected: true,
      ready: sms?.ok !== false,
      dryRun: sms?.dryRun !== false,
      hookConfigured: !!sms?.hookConfigured,
      missing: sms?.ok === false || sms?.error === 'unreachable'
        ? ['הווק המקומי /api/sms/local-send לא זמין ב-preview (צריך middleware אחרי הפעלה מחדש של 4028).']
        : [],
    },
    whatsapp: {
      id: 'whatsapp',
      connected: whatsappLive,
      status: wa.data?.status || (wa.status ? `http_${wa.status}` : 'unreachable'),
      missing: whatsappLive ? [] : [
        'שרת ה-WhatsApp (/api/whatsapp, בדרך כלל דרך backend על 8081 + WAHA) לא זמין או שהסשן לא מחובר.',
        'רכיב החיבור הקיים: הגדרות המערכת / WhatsAppConnect.',
        wa.status === 0 ? 'ה-preview לא הצליח להגיע ל-API (unreachable).' : `תשובת הסטטוס: ${wa.data?.status || wa.status}.`,
      ],
    },
    messenger: describeMetaChannel('messenger', meta, 'Facebook Messenger', [
      'pages_messaging',
      'webhooks ל-messages של הדף',
      'Page access token עם הרשאות שיחה (לא רק פרסום)',
    ]),
    instagram: describeMetaChannel('instagram', meta, 'Instagram DMs', [
      'instagram_manage_messages / instagram_manage_comments לפי האפליקציה',
      'חיבור Instagram Professional לחשבון הדף',
      'webhooks ל-Instagram messaging',
    ]),
    metaPublish: meta,
    socialEnabled: SOCIAL_ENABLED,
  };
}

function describeMetaChannel(id, meta, title, extraNeeds) {
  const missing = [];
  if (!SOCIAL_ENABLED) {
    missing.push('VITE_FEATURE_SOCIAL_PUBLISHING לא דולק בבילד, ולכן מודול Meta לא נקרא מהדפדפן.');
  }
  if (!meta || meta.state === 'unavailable' || meta.httpStatus === 0) {
    missing.push('שירות services/social-meta (ברירת מחדל 127.0.0.1:8796) לא רץ, או שה-proxy /api/social/meta לא מגיע אליו.');
  }
  if (meta?.state === 'setup') {
    missing.push(`אפליקציית Meta לא מוגדרת בשרת (${(meta.missing || []).join(', ') || 'חסרים משתני סביבה'}).`);
  }
  if (meta?.state === 'not_connected' || meta?.state === 'pin' || meta?.state === 'select_page' || meta?.state === 'reauth') {
    missing.push(`חיבור הדף במצב: ${meta.state}. צריך PIN מנהל וחיבור דף בטאב הפרסום.`);
  }
  if (meta?.state === 'disabled') {
    missing.push('המודול במצב disabled.');
  }
  // Publishing connection (if any) is not enough for a DM inbox.
  missing.push(`${title} דורש הרשאות שיחה נפרדות מפרסום: ${extraNeeds.join(', ')}. בליבת social-meta שפורסמה כאן יש כרגע רק פרסום ל-Feed/IG, בלי inbox/conversations.`);
  return {
    id,
    title,
    connected: false,
    publishState: meta?.state || 'unknown',
    missing,
  };
}

export { sendLocalSms, getSmsHookStatus };
