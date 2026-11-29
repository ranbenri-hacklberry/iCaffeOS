// Mock provider implementations for OAuth exchange/refresh/revoke, WAHA, Telegram, IMAP, Reviews, and Social.
// Used exclusively when SOCIAL_HUB_MOCK=1 / META_GRAPH_MOCK=1. Never makes network calls.
import crypto from 'node:crypto';

export function createMockOAuthProvider({ provider, defaultAccountName, defaultAccountId, scopes = [], ttlSec = 3600 }) {
  const revokedTokens = new Set();
  return {
    async exchangeCode({ code, codeVerifier }) {
      if (!code || !codeVerifier) {
        throw new Error('Missing code or PKCE codeVerifier');
      }
      return {
        accessToken: `mock_${provider}_at_${crypto.randomBytes(6).toString('hex')}`,
        refreshToken: `mock_${provider}_rt_${crypto.randomBytes(6).toString('hex')}`,
        expiresInSec: ttlSec,
        accountId: `${provider}_${defaultAccountId}`,
        accountName: defaultAccountName,
        scopes,
      };
    },
    async refreshToken({ refreshToken }) {
      if (!refreshToken || revokedTokens.has(refreshToken)) {
        const err = new Error('Refresh token invalid or revoked');
        err.code = 'REAUTH_REQUIRED';
        throw err;
      }
      return {
        accessToken: `mock_${provider}_at_${crypto.randomBytes(6).toString('hex')}`,
        refreshToken: `mock_${provider}_rt_${crypto.randomBytes(6).toString('hex')}`,
        expiresInSec: ttlSec,
      };
    },
    async revokeToken({ accessToken, refreshToken }) {
      if (accessToken) revokedTokens.add(accessToken);
      if (refreshToken) revokedTokens.add(refreshToken);
      return { revoked: true };
    },
    isRevoked(token) {
      return revokedTokens.has(token);
    },
  };
}

/** Map WAHA /api/{session}/chats + messages into unified hub thread/message shapes. */
export function mapWahaChatsToThreads(chats = [], messagesByChat = {}) {
  return chats.map((chat) => {
    const id = String(chat.id || '');
    const msgs = Array.isArray(messagesByChat[id]) ? messagesByChat[id] : [];
    const last = msgs[msgs.length - 1];
    const phoneDigits = id.replace(/@.*/, '').replace(/\D/g, '');
    const phoneMasked = phoneDigits.length >= 4 ? `***${phoneDigits.slice(-4)}` : '***';
    return {
      externalThreadId: id,
      channel: 'whatsapp',
      displayName: chat.name || phoneMasked,
      phoneMasked,
      unreadCount: Number(chat.unreadCount || 0),
      lastMessageAt: last?.timestamp ? new Date(last.timestamp * 1000).toISOString() : new Date().toISOString(),
      lastMessagePreview: last?.body || '',
      messages: msgs.map((m) => ({
        externalMessageId: String(m.id || `${id}-${m.timestamp}`),
        direction: m.fromMe ? 'out' : 'in',
        kind: 'message',
        body: String(m.body || ''),
        status: m.fromMe ? (m.ack >= 3 ? 'read' : m.ack === 2 ? 'delivered' : 'sent') : 'received',
        createdAt: m.timestamp ? new Date(m.timestamp * 1000).toISOString() : new Date().toISOString(),
      })),
    };
  });
}

/** Telegram getUpdates offset tracking helper. */
export function processTelegramUpdates(updates = [], currentOffset = 0) {
  let nextOffset = Number(currentOffset || 0);
  const events = [];
  for (const u of updates) {
    const uid = Number(u.update_id);
    if (!Number.isFinite(uid) || uid < currentOffset) continue;
    if (uid >= nextOffset) nextOffset = uid + 1;
    const msg = u.message || u.edited_message;
    if (!msg || !msg.chat) continue;
    events.push({
      channel: 'telegram',
      externalThreadId: `tg:${msg.chat.id}`,
      externalMessageId: `tg:${uid}:${msg.message_id}`,
      externalUserId: `tg:${msg.from?.id || msg.chat.id}`,
      displayName: [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || 'משתמש טלגרם',
      handle: msg.from?.username || '',
      direction: 'in',
      kind: 'message',
      body: String(msg.text || msg.caption || ''),
      createdAt: msg.date ? new Date(msg.date * 1000).toISOString() : new Date().toISOString(),
    });
  }
  return { events, nextOffset };
}

/** Lightweight RFC-5322/MIME fixture parser for IMAP inbound emails (no external mail dependency required). */
export function parseImapMessageFixture(rawSource = '', uid = '1') {
  const raw = String(rawSource || '').replace(/\r\n/g, '\n');
  const splitIdx = raw.indexOf('\n\n');
  const headerBlock = splitIdx >= 0 ? raw.slice(0, splitIdx) : raw;
  const body = (splitIdx >= 0 ? raw.slice(splitIdx + 2) : '').trim();
  const headers = {};
  for (const line of headerBlock.split('\n')) {
    const m = line.match(/^([A-Za-z0-9-]+):\s*(.*)$/);
    if (m) headers[m[1].toLowerCase()] = m[2].trim();
  }
  const fromRaw = headers.from || 'unknown@example.com';
  const addrMatch = fromRaw.match(/<([^>]+)>/);
  const email = addrMatch ? addrMatch[1].trim() : fromRaw.trim();
  const displayName = addrMatch ? fromRaw.slice(0, fromRaw.indexOf('<')).replace(/["']/g, '').trim() || email : email;
  const messageId = (headers['message-id'] || `imap-uid-${uid}`).replace(/[<>]/g, '');
  const threadId = (headers['in-reply-to'] || headers['references'] || messageId).split(/\s+/)[0].replace(/[<>]/g, '');
  return {
    channel: 'email',
    externalThreadId: `email:${threadId}`,
    externalMessageId: `email:${messageId}`,
    externalUserId: email.toLowerCase(),
    displayName,
    subject: headers.subject || '(ללא נושא)',
    body,
    createdAt: headers.date ? new Date(headers.date).toISOString() : new Date().toISOString(),
  };
}
