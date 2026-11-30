// Unified mock inbox store for /api/social/hub/inbox/* (JSON on disk, mode 0o600).
// Covers WhatsApp, Messenger, IG DM, FB/IG/TikTok/YouTube comments, Google reviews, Telegram, Email & SMS.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const INBOX_CHANNELS = Object.freeze([
  'sms',
  'whatsapp',
  'messenger',
  'instagram_dm',
  'facebook_comment',
  'instagram_comment',
  'tiktok_comment',
  'youtube_comment',
  'google_review',
  'telegram',
  'email',
]);

export const CONV_STATUSES = Object.freeze(['open', 'snoozed', 'closed']);
export const WINDOW_CHANNELS = new Set(['whatsapp', 'messenger', 'instagram_dm']);
export const WINDOW_MS = 24 * 60 * 60 * 1000;

export const STAFF = Object.freeze([
  { id: 'dana', name: 'דנה' },
  { id: 'yossi', name: 'יוסי' },
  { id: 'demo-manager', name: 'מנהל משמרת' },
]);

export const QUICK_REPLIES = Object.freeze([
  { id: 'thanks', text: 'תודה על הפנייה! נחזור אליכם בהקדם ☕' },
  { id: 'hours', text: 'אנחנו פתוחים היום 07:00–18:00. מחכים לכם בעגלה!' },
  { id: 'ready', text: 'ההזמנה מוכנה לאיסוף 🎉' },
  { id: 'pistachio', text: 'כן, הקרואסון פיסטוק עדיין בויטרינה — נשמור לכם אחד.' },
  { id: 'bit', text: 'אפשר לשלם במזומן, באשראי או בביט.' },
]);

export const TEMPLATES = Object.freeze([
  { id: 'greeting', title: 'פתיחת שיחה מחוץ לחלון 24 שעות', text: 'שלום {name}, תודה שפניתם לקפה שקד. איך אפשר לעזור? ☕' },
  { id: 'hours', title: 'שעות פתיחה', text: 'שלום {name}, שעות הפתיחה שלנו: א׳–ה׳ 07:00–18:00, ו׳ 07:00–14:00.' },
  { id: 'followup', title: 'המשך טיפול', text: 'שלום {name}, רצינו להתעדכן לגבי הפנייה שלכם. אנחנו כאן אם תרצו להמשיך ☕' },
]);

const id = () => crypto.randomBytes(8).toString('base64url');

function httpError(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

export function staffById(sid) {
  if (!sid) return null;
  return STAFF.find((s) => s.id === sid) || { id: sid, name: sid };
}

export function windowFor(conv, messages, nowMs) {
  if (!WINDOW_CHANNELS.has(conv.channel)) return null;
  const lastIn = [...messages].reverse().find((m) => m.direction === 'in');
  const from = lastIn ? Date.parse(lastIn.at) : Date.parse(conv.createdAt);
  const expiresAt = new Date(from + WINDOW_MS).toISOString();
  const open = nowMs - from < WINDOW_MS;
  return { open, expiresAt, templateRequired: !open, remainingMs: Math.max(0, from + WINDOW_MS - nowMs) };
}

function publicConv(conv, messages, nowMs) {
  const last = messages[messages.length - 1];
  return {
    id: conv.id,
    channel: conv.channel,
    status: conv.status,
    assignee: staffById(conv.assigneeId),
    contact: conv.contact,
    unreadCount: conv.unreadCount || 0,
    lastMessageAt: last?.at || conv.createdAt,
    lastMessagePreview: last?.text || '',
    lastDirection: last?.direction || 'in',
    post: conv.post || null,
    window: windowFor(conv, messages, nowMs),
    createdAt: conv.createdAt,
  };
}

function buildDemoSeed(nowMs) {
  const iso = (msAgo) => new Date(nowMs - msAgo).toISOString();
  const h = 3600e3;
  const m = 60e3;
  return [
    {
      id: 'wa-croissant', channel: 'whatsapp', status: 'open', assigneeId: null, unreadCount: 2,
      contact: { displayName: 'נועה כ.', handle: '', phoneMasked: '050-•••-4218' }, post: null,
      createdAt: iso(2.1 * h),
      messages: [
        { id: 'm1', direction: 'in', kind: 'message', text: 'היי, יש לכם עוד קרואסון פיסטוק היום?', at: iso(2 * h), author: 'נועה כ.', status: 'received' },
        { id: 'm2', direction: 'in', kind: 'message', text: 'ואם כן, אפשר לשמור אחד ל-16:00?', at: iso(1.9 * h), author: 'נועה כ.', status: 'received' },
      ],
    },
    {
      id: 'wa-catering-expired', channel: 'whatsapp', status: 'open', assigneeId: 'dana', unreadCount: 1,
      contact: { displayName: 'גיא ד.', handle: '', phoneMasked: '052-•••-7731' }, post: null,
      createdAt: iso(30 * h),
      messages: [
        { id: 'm10', direction: 'in', kind: 'message', text: 'היי, צריכים הצעת מחיר לעגלת קפה לאירוע משרדי, 30 איש.', at: iso(30 * h), author: 'גיא ד.', status: 'received' },
      ],
    },
    {
      id: 'ms-bit', channel: 'messenger', status: 'open', assigneeId: null, unreadCount: 1,
      contact: { displayName: 'ליאור פ.', handle: 'lior.p.demo' }, post: null,
      createdAt: iso(25 * m),
      messages: [
        { id: 'm14', direction: 'in', kind: 'message', text: 'אפשר לשלם בביט?', at: iso(25 * m), author: 'ליאור פ.', status: 'received' },
      ],
    },
    {
      id: 'ig-comment-price', channel: 'instagram_comment', status: 'open', assigneeId: 'yossi', unreadCount: 0,
      contact: { displayName: 'חובב.אספרסו', handle: '@espresso.fan.demo' },
      post: { id: 'ig-p1', caption: 'קרואסון פיסטוק טרי כל בוקר מ-7:00', kind: 'instagram_post' },
      createdAt: iso(6 * h),
      messages: [
        { id: 'm8', direction: 'in', kind: 'comment', text: 'מחיר?', at: iso(6 * h), author: 'חובב.אספרסו', status: 'received' },
        { id: 'm9', direction: 'out', kind: 'comment_reply', text: 'הקרואסון פיסטוק ב-18 ₪, ומגיע טרי כל בוקר ☕', at: iso(5.7 * h), author: 'יוסי', status: 'sent', providerCode: 'IG_OK' },
      ],
    },
    {
      id: 'gbp-review-1', channel: 'google_review', status: 'open', assigneeId: null, unreadCount: 1,
      contact: { displayName: 'דניאל ר.', handle: '★★★★★' },
      post: { id: 'gbp-loc', caption: 'ביקורת Google — 5 כוכבים', kind: 'google_review' },
      createdAt: iso(3 * h),
      messages: [
        { id: 'm18', direction: 'in', kind: 'review', text: 'קפה מעולה ושירות מהיר! הקוראסון חם וטרי.', at: iso(3 * h), author: 'דניאל ר.', status: 'received' },
      ],
    },
    {
      id: 'tg-order', channel: 'telegram', status: 'snoozed', assigneeId: 'dana', unreadCount: 0,
      contact: { displayName: 'רועי מ.', handle: '@roee_demo' }, post: null,
      createdAt: iso(7 * h),
      messages: [
        { id: 'm19', direction: 'in', kind: 'message', text: 'אפשר להזמין פולי קפה טחונים לאספרסו?', at: iso(7 * h), author: 'רועי מ.', status: 'received' },
        { id: 'm20', direction: 'out', kind: 'message', text: 'בוודאי! יש שקית 250 גרם קלייה בינונית.', at: iso(6.8 * h), author: 'דנה', status: 'delivered', providerCode: 'TG_200' },
      ],
    },
    {
      id: 'email-event', channel: 'email', status: 'open', assigneeId: null, unreadCount: 1,
      contact: { displayName: 'שירה א.', handle: 'shira@example.invalid' },
      post: { id: 'em-1', caption: 'נושא: הזמנת בוקר למשרד', kind: 'email_subject' },
      createdAt: iso(4 * h),
      messages: [
        { id: 'm21', direction: 'in', kind: 'message', text: 'שלום, נשמח להזמין מגש מאפים ו-12 הפוכים ליום רביעי בבוקר.', at: iso(4 * h), author: 'שירה א.', status: 'received' },
      ],
    },
    {
      id: 'tt-comment-recipe', channel: 'tiktok_comment', status: 'open', assigneeId: null, unreadCount: 1,
      contact: { displayName: 'מאפה.בבית', handle: 'baking.at.home.demo' },
      post: { id: 'tt-pistachio-reel', caption: 'קרואסון פיסטוק — מאחורי הקלעים בעגלה ☕', kind: 'tiktok_video' },
      createdAt: iso(90 * m),
      messages: [
        { id: 'm15', direction: 'in', kind: 'comment', text: 'איזה יפה! אפשר את המתכון לקמח? 🥐', at: iso(90 * m), author: 'מאפה.בבית', status: 'received' },
      ],
    },
    {
      id: 'sms-demo-1', channel: 'sms', status: 'closed', assigneeId: 'yossi', unreadCount: 0,
      contact: { displayName: 'תומר ק.', handle: '', phoneMasked: '054-•••-9102' }, post: null,
      createdAt: iso(12 * h),
      messages: [
        { id: 'm22', direction: 'out', kind: 'message', text: 'הזמנה #42 מוכנה לאיסוף בקפה שקד ☕', at: iso(12 * h), author: 'יוסי', status: 'accepted', providerCode: 'GLOBAL_SMS_ACCEPTED' },
      ],
    },
  ];
}

export function createHubInboxStore({ dir, now = () => Date.now() } = {}) {
  if (!dir) throw new Error('hubInboxStore dir required');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'inbox.json');

  const load = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { businesses: {} }; }
  };
  const save = (data) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const biz = (data, businessId) => {
    const bid = String(businessId || '').toLowerCase();
    if (!data.businesses[bid]) {
      const b = { conversations: [], messages: {} };
      for (const c of buildDemoSeed(now())) {
        const { messages, ...conv } = c;
        b.conversations.push(conv);
        b.messages[conv.id] = messages.map((m) => ({ ...m, conversationId: conv.id }));
      }
      data.businesses[bid] = b;
      save(data);
    }
    return data.businesses[bid];
  };

  return {
    summary(businessId) {
      const b = biz(load(), businessId);
      const byChannel = Object.fromEntries(INBOX_CHANNELS.map((c) => [c, 0]));
      let totalUnread = 0;
      for (const c of b.conversations) {
        const u = c.unreadCount || 0;
        totalUnread += u;
        if (byChannel[c.channel] != null) byChannel[c.channel] += u;
      }
      return { totalUnread, byChannel, totalConversations: b.conversations.length };
    },

    quickReplies: () => QUICK_REPLIES,
    templates: () => TEMPLATES,
    staff: () => STAFF,

    list(businessId, { channel = 'all', status = 'all', assigneeId = 'all', q = '' } = {}) {
      const b = biz(load(), businessId);
      const nowMs = now();
      const needle = String(q || '').trim().toLowerCase();
      return b.conversations
        .filter((c) => (channel && channel !== 'all' ? c.channel === channel : true))
        .filter((c) => (status && status !== 'all' ? c.status === status : true))
        .filter((c) => (assigneeId && assigneeId !== 'all' ? c.assigneeId === assigneeId : true))
        .map((c) => publicConv(c, b.messages[c.id] || [], nowMs))
        .filter((c) => {
          if (!needle) return true;
          const msgs = b.messages[c.id] || [];
          const hay = [
            c.contact?.displayName,
            c.contact?.handle,
            c.contact?.phoneMasked,
            c.lastMessagePreview,
            ...msgs.map((m) => m.text),
          ].filter(Boolean).join(' ').toLowerCase();
          return hay.includes(needle);
        })
        .sort((a, b2) => Date.parse(b2.lastMessageAt) - Date.parse(a.lastMessageAt));
    },

    get(businessId, convId) {
      const b = biz(load(), businessId);
      const conv = b.conversations.find((c) => c.id === convId);
      if (!conv) throw httpError(404, 'NOT_FOUND', 'השיחה לא נמצאה.');
      const msgs = b.messages[convId] || [];
      return { conversation: publicConv(conv, msgs, now()), messages: msgs };
    },

    markRead(businessId, convId) {
      const data = load();
      const b = biz(data, businessId);
      const conv = b.conversations.find((c) => c.id === convId);
      if (!conv) return;
      if (conv.unreadCount > 0) {
        conv.unreadCount = 0;
        save(data);
      }
    },

    setStatus(businessId, convId, status) {
      if (!CONV_STATUSES.includes(status)) throw httpError(400, 'BAD_STATUS', 'סטטוס לא תקין.');
      const data = load();
      const b = biz(data, businessId);
      const conv = b.conversations.find((c) => c.id === convId);
      if (!conv) throw httpError(404, 'NOT_FOUND', 'השיחה לא נמצאה.');
      conv.status = status;
      save(data);
      return publicConv(conv, b.messages[convId] || [], now());
    },

    assign(businessId, convId, assigneeId, actor = 'מנהל') {
      const data = load();
      const b = biz(data, businessId);
      const conv = b.conversations.find((c) => c.id === convId);
      if (!conv) throw httpError(404, 'NOT_FOUND', 'השיחה לא נמצאה.');
      conv.assigneeId = assigneeId || null;
      const targetName = assigneeId ? staffById(assigneeId).name : 'ללא שיוך';
      const sysMsg = {
        id: id(),
        conversationId: convId,
        direction: 'system',
        kind: 'system',
        text: assigneeId ? `השיחה שויכה אל ${targetName} (ע״י ${actor})` : `השיוך הוסר ע״י ${actor}`,
        at: new Date(now()).toISOString(),
        author: actor,
        status: 'sent',
      };
      b.messages[convId] = b.messages[convId] || [];
      b.messages[convId].push(sysMsg);
      save(data);
      return { conversation: publicConv(conv, b.messages[convId], now()), systemMessage: sysMsg };
    },

    reply(businessId, convId, { text, templateId, attachments = [], confirm, actor = 'מנהל', simulateStatus = 'dry_run' } = {}) {
      if (confirm !== true) throw httpError(400, 'CONFIRM_REQUIRED', 'נדרשת לחיצה מפורשת לשליחה.');
      const data = load();
      const b = biz(data, businessId);
      const conv = b.conversations.find((c) => c.id === convId);
      if (!conv) throw httpError(404, 'NOT_FOUND', 'השיחה לא נמצאה.');
      if (conv.channel === 'tiktok_comment') {
        // Organic TikTok DMs unavailable; comments allowed only as mock
      }
      const msgs = b.messages[convId] || [];
      const win = windowFor(conv, msgs, now());
      let bodyText = String(text || '').trim();
      let kind = conv.channel.endsWith('_comment') ? 'comment_reply' : conv.channel === 'google_review' ? 'review_reply' : 'message';
      if (win && !win.open) {
        if (!templateId) {
          throw httpError(409, 'WINDOW_CLOSED', 'חלון המענה של 24 שעות נסגר — יש לבחור תבנית מאושרת.');
        }
        const tpl = TEMPLATES.find((t) => t.id === templateId);
        if (!tpl) throw httpError(400, 'BAD_TEMPLATE', 'תבנית לא נמצאה.');
        bodyText = tpl.text.replace(/\{name\}/g, conv.contact?.displayName || '');
        kind = 'template';
      }
      if (!bodyText && (!attachments || attachments.length === 0)) {
        throw httpError(400, 'EMPTY_MESSAGE', 'אי אפשר לשלוח הודעה ריקה.');
      }
      const msg = {
        id: id(),
        conversationId: convId,
        direction: 'out',
        kind,
        text: bodyText,
        attachments: Array.isArray(attachments) ? attachments : [],
        at: new Date(now()).toISOString(),
        author: actor,
        status: simulateStatus === 'failed' ? 'failed' : 'dry_run',
        providerCode: simulateStatus === 'failed' ? 'MOCK_PROVIDER_ERROR' : 'MOCK_DRY_RUN',
      };
      msgs.push(msg);
      b.messages[convId] = msgs;
      conv.unreadCount = 0;
      if (conv.status === 'closed') conv.status = 'open';
      save(data);
      return { conversation: publicConv(conv, msgs, now()), message: msg };
    },

    suggestDraft(businessId, convId) {
      const b = biz(load(), businessId);
      const conv = b.conversations.find((c) => c.id === convId);
      if (!conv) throw httpError(404, 'NOT_FOUND', 'השיחה לא נמצאה.');
      const msgs = b.messages[convId] || [];
      const name = conv.contact?.displayName || '';
      const q = msgs.filter((m) => m.direction === 'in').map((m) => m.text).join(' ');
      let draft = `שלום ${name}, תודה שפניתם לקפה שקד! נשמח לעזור ☕`;
      if (/קרואסון|פיסטוק|מאפ/.test(q)) {
        draft = `היי ${name}! הקרואסון פיסטוק טרי בויטרינה — נשמור לכם בשמחה עד שתגיעו ☕🥐`;
      } else if (/ביט|תשלום|מחיר/.test(q)) {
        draft = `היי ${name}, אפשר לשלם במזומן, באשראי או בביט בעגלה ☕`;
      } else if (/ביקורת|מעולה|חם/.test(q) || conv.channel === 'google_review') {
        draft = `תודה רבה ${name} על הביקורת החמה! מחכים לכם שוב לקפה הבא ☕💛`;
      }
      return { draft, source: 'maya_draft', autoSent: false };
    },
  };
}

export function createHubInboxHandler(store) {
  const json = (code, obj) => ({ code, kind: 'json', out: obj, headers: {} });
  return async ({ method, sub, query = {}, body = {}, businessId, actor = 'מנהל' }) => {
    const ok = (extra) => json(200, { ok: true, mode: 'mock', ...extra });
    try {
      if (method === 'GET' && (sub === '/' || sub === '/summary')) return ok(store.summary(businessId));
      if (method === 'GET' && sub === '/quick-replies') return ok({ quickReplies: store.quickReplies() });
      if (method === 'GET' && sub === '/templates') return ok({ templates: store.templates() });
      if (method === 'GET' && sub === '/staff') return ok({ staff: store.staff() });
      if (method === 'GET' && sub === '/conversations') {
        return ok({
          conversations: store.list(businessId, {
            channel: query.channel || 'all',
            status: query.status || 'all',
            assigneeId: query.assigneeId || 'all',
            q: query.q || '',
          }),
        });
      }
      let m;
      if (method === 'GET' && (m = sub.match(/^\/conversations\/([A-Za-z0-9_-]{1,80})$/))) {
        store.markRead(businessId, m[1]);
        return ok(store.get(businessId, m[1]));
      }
      if (method === 'POST' && (m = sub.match(/^\/conversations\/([A-Za-z0-9_-]{1,80})\/(reply|status|assign|suggest)$/))) {
        const cid = m[1];
        const act = m[2];
        if (act === 'reply') {
          return ok(store.reply(businessId, cid, {
            text: body.text,
            templateId: body.templateId,
            attachments: body.attachments,
            confirm: body.confirm,
            actor,
          }));
        }
        if (act === 'status') return ok({ conversation: store.setStatus(businessId, cid, body.status) });
        if (act === 'assign') return ok(store.assign(businessId, cid, body.assigneeId || null, actor));
        if (act === 'suggest') return ok(store.suggestDraft(businessId, cid));
      }
      return json(404, { ok: false, error: 'Not found' });
    } catch (e) {
      if (e?.code) return json(e.status || 400, { ok: false, code: e.code, error: e.message });
      return json(500, { ok: false, error: 'Internal error' });
    }
  };
}
