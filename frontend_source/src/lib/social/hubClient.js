import { getContacts, getMessages, clearUnreadCount } from '@/db/smsDatabase';
import { tr } from '@/lib/i18n/tr';

const BASE = '/api/social/hub/inbox';

export const INBOX_CHANNEL_META = {
  all: { id: 'all', labelHe: 'הכל', providerId: null, maxChars: 2000 },
  sms: { id: 'sms', labelHe: 'SMS', providerId: 'sms_itnewsletter', maxChars: 670 },
  whatsapp: { id: 'whatsapp', labelHe: 'WhatsApp', providerId: 'whatsapp_waha', maxChars: 4096 },
  messenger: { id: 'messenger', labelHe: 'Messenger', providerId: 'meta_messenger', maxChars: 2000 },
  instagram_dm: { id: 'instagram_dm', labelHe: 'Instagram DM', providerId: 'meta_instagram', maxChars: 1000 },
  facebook_comment: { id: 'facebook_comment', labelHe: 'תגובות פייסבוק', providerId: 'meta_facebook_page', maxChars: 2000 },
  instagram_comment: { id: 'instagram_comment', labelHe: 'תגובות אינסטגרם', providerId: 'meta_instagram', maxChars: 2200 },
  tiktok_comment: { id: 'tiktok_comment', labelHe: 'תגובות טיקטוק', providerId: 'tiktok', maxChars: 150 },
  youtube_comment: { id: 'youtube_comment', labelHe: 'תגובות YouTube', providerId: 'youtube', maxChars: 1000 },
  google_review: { id: 'google_review', labelHe: 'ביקורות Google', providerId: 'google_business_profile', maxChars: 4096 },
  telegram: { id: 'telegram', labelHe: 'Telegram', providerId: 'telegram', maxChars: 4096 },
  email: { id: 'email', labelHe: 'דוא״ל', providerId: 'email_imap_smtp', maxChars: 10000 },
};

export const MESSAGE_STATUS_LABELS = {
  draft: 'טיוטה',
  queued: 'בתור',
  dry_run: 'הדמיה',
  accepted: 'התקבל אצל הספק',
  sent: 'נשלח',
  delivered: 'נמסר',
  read: 'נקרא',
  failed: 'נכשל',
  received: 'התקבל',
};

export function messageStatusLabel(status) {
  return tr(MESSAGE_STATUS_LABELS[status] || status || '');
}

async function req(path, { businessId, method = 'GET', body } = {}) {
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

export const getSummary = (businessId) => req('/summary', { businessId });
export const getQuickReplies = (businessId) => req('/quick-replies', { businessId });
export const getTemplates = (businessId) => req('/templates', { businessId });
export const getStaff = (businessId) => req('/staff', { businessId });

export async function listConversations(businessId, { channel = 'all', status = 'all', assigneeId = 'all', q = '' } = {}) {
  const qs = new URLSearchParams({ channel, status, assigneeId, q }).toString();
  const res = await req(`/conversations?${qs}`, { businessId });
  const hubList = res.ok && Array.isArray(res.data?.conversations) ? res.data.conversations : [];

  // Read SMS Dexie DB as local offline mirror (until Module A migration is applied)
  let smsList = [];
  if (channel === 'all' || channel === 'sms') {
    try {
      const contacts = await getContacts();
      smsList = contacts.map((c) => ({
        id: `dexie-sms-${c.phone}`,
        channel: 'sms',
        status: 'open',
        assignee: null,
        contact: { displayName: c.name || c.phone, phoneMasked: c.phone },
        unreadCount: c.unreadCount || 0,
        lastMessageAt: c.lastMessageAt || new Date().toISOString(),
        lastMessagePreview: '',
        lastDirection: 'out',
        source: 'dexie_sms',
        rawPhone: c.phone,
      }));
    } catch {
      smsList = [];
    }
  }

  const merged = [...hubList, ...smsList]
    .filter((c) => {
      if (!q) return true;
      const needle = q.toLowerCase();
      return [c.contact?.displayName, c.contact?.phoneMasked, c.lastMessagePreview]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle));
    })
    .sort((a, b) => Date.parse(b.lastMessageAt || 0) - Date.parse(a.lastMessageAt || 0));

  return { ok: res.ok, status: res.status, conversations: merged, summaryError: res.ok ? null : res.data?.code || res.data?.error };
}

export async function getConversation(businessId, id, rawPhone = null) {
  if (String(id).startsWith('dexie-sms-')) {
    const phone = rawPhone || String(id).replace('dexie-sms-', '');
    const msgs = await getMessages(phone);
    await clearUnreadCount(phone);
    return {
      ok: true,
      conversation: {
        id,
        channel: 'sms',
        status: 'open',
        contact: { displayName: phone, phoneMasked: phone },
        unreadCount: 0,
        source: 'dexie_sms',
        rawPhone: phone,
      },
      messages: msgs.map((m) => ({
        id: String(m.id),
        direction: m.type === 'incoming' ? 'in' : 'out',
        kind: 'message',
        text: m.content,
        at: m.timestamp,
        status: m.status === 'success' ? 'accepted' : m.status || 'dry_run',
      })),
    };
  }
  const res = await req(`/conversations/${encodeURIComponent(id)}`, { businessId });
  return {
    ok: res.ok,
    status: res.status,
    conversation: res.data?.conversation || null,
    messages: res.data?.messages || [],
  };
}

export const sendReply = (businessId, id, { text, templateId, attachments = [], confirm = true }) =>
  req(`/conversations/${encodeURIComponent(id)}/reply`, {
    businessId,
    method: 'POST',
    body: { text, templateId, attachments, confirm },
  });

export const setConversationStatus = (businessId, id, status) =>
  req(`/conversations/${encodeURIComponent(id)}/status`, {
    businessId,
    method: 'POST',
    body: { status },
  });

export const assignConversation = (businessId, id, assigneeId) =>
  req(`/conversations/${encodeURIComponent(id)}/assign`, {
    businessId,
    method: 'POST',
    body: { assigneeId },
  });

export const suggestDraftReply = (businessId, id) =>
  req(`/conversations/${encodeURIComponent(id)}/suggest`, {
    businessId,
    method: 'POST',
    body: {},
  });
