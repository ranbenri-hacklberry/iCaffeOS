// Messaging connectors: SMS (GlobalSMS/itnewsletter), WhatsApp (WAHA local), Meta Messenger,
// Telegram Bot, and Email (IMAP/SMTP, Gmail OAuth, Outlook OAuth).
import crypto from 'node:crypto';
import { makeConnector, makePkcePair, httpError } from './common.mjs';
import { createMockOAuthProvider, mapWahaChatsToThreads, processTelegramUpdates, parseImapMessageFixture } from './mockProviders.mjs';

export function buildOAuthLifecycle({ id, store, mockProvider, defaultScopes, now, refreshThresholdMs = 5 * 60 * 1000 }) {
  return {
    async status(businessId) {
      const conn = store.getConnection(businessId, id);
      return conn || { provider: id, businessId, status: 'not_connected', scopes: [], capabilities: this.capabilities };
    },
    async startConnect(businessId, { appOrigin = '' } = {}) {
      const { codeVerifier, codeChallenge, method } = makePkcePair();
      const state = store.createOAuthState({ businessId, provider: id, codeVerifier });
      const base = appOrigin || '';
      const authUrl = `${base}/api/social/hub/connect/${encodeURIComponent(id)}/mock-consent?state=${encodeURIComponent(state)}&businessId=${encodeURIComponent(businessId)}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=${method}`;
      return { authType: 'oauth2', authUrl, state };
    },
    async handleCallback(businessId, { state, code }) {
      const entry = store.consumeOAuthState(state, { businessId, provider: id });
      if (!entry) throw httpError(400, 'INVALID_STATE', 'מזהה החיבור (OAuth state) אינו תקף או פג תוקף.');
      const exchanged = await mockProvider.exchangeCode({ code: code || 'mock_code', codeVerifier: entry.codeVerifier });
      const expiresAt = new Date(now() + (exchanged.expiresInSec || 3600) * 1000).toISOString();
      return store.upsertConnection(
        businessId,
        id,
        {
          status: 'connected',
          accountId: exchanged.accountId,
          accountName: exchanged.accountName,
          scopes: exchanged.scopes?.length ? exchanged.scopes : defaultScopes,
          expiresAt,
          lastCheckedAt: new Date(now()).toISOString(),
          errorCode: null,
          capabilities: this.capabilities,
        },
        { accessToken: exchanged.accessToken, refreshToken: exchanged.refreshToken },
      );
    },
    async refresh(businessId) {
      const secrets = store.getSecrets(businessId, id);
      if (!secrets?.refreshToken) {
        return store.upsertConnection(businessId, id, { status: 'reauth_required', errorCode: 'MISSING_REFRESH_TOKEN' });
      }
      try {
        const next = await mockProvider.refreshToken({ refreshToken: secrets.refreshToken });
        const expiresAt = new Date(now() + (next.expiresInSec || 3600) * 1000).toISOString();
        return store.upsertConnection(
          businessId,
          id,
          { status: 'connected', expiresAt, lastCheckedAt: new Date(now()).toISOString(), errorCode: null },
          { accessToken: next.accessToken, refreshToken: next.refreshToken },
        );
      } catch (e) {
        return store.upsertConnection(businessId, id, { status: 'reauth_required', errorCode: e.code || 'REAUTH_REQUIRED' });
      }
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, id);
      if (!conn || conn.status === 'not_connected') return { provider: id, status: 'not_connected' };
      const exp = conn.expiresAt ? Date.parse(conn.expiresAt) : 0;
      if (exp && exp - now() <= refreshThresholdMs) {
        return this.refresh(businessId);
      }
      return store.upsertConnection(businessId, id, { lastCheckedAt: new Date(now()).toISOString(), errorCode: null });
    },
    async disconnect(businessId) {
      const secrets = store.getSecrets(businessId, id);
      if (secrets) await mockProvider.revokeToken(secrets);
      return store.deleteConnection(businessId, id);
    },
  };
}

export function createMessagingConnectors({ store, now = () => Date.now(), env = {} } = {}) {
  const messengerOAuth = createMockOAuthProvider({
    provider: 'meta_messenger',
    defaultAccountId: 'page_101',
    defaultAccountName: 'קפה שקד (Messenger)',
    scopes: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
  });
  const gmailOAuth = createMockOAuthProvider({
    provider: 'email_gmail',
    defaultAccountId: 'gmail_cafe',
    defaultAccountName: 'cafe@shaked.example',
    scopes: ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.readonly'],
  });
  const outlookOAuth = createMockOAuthProvider({
    provider: 'email_outlook',
    defaultAccountId: 'outlook_cafe',
    defaultAccountName: 'orders@shaked.example',
    scopes: ['Mail.Read', 'Mail.Send', 'offline_access'],
  });

  const smsConnector = makeConnector({
    id: 'sms_itnewsletter',
    labelHe: 'SMS (GlobalSMS / itnewsletter)',
    group: 'messaging',
    authType: 'api_key',
    capabilities: { inbox: 'limited', reply: true, dm: false },
    limitsHe: [
      'שליחה יוצאת בלבד דרך מפתח שרת (ללא חשיפת מפתחות לדפדפן).',
      'סטטוס "נמסר" מוצג רק אם קיים דוח מסירה (DLR) מהספק — אחרת "התקבל אצל הספק".',
      'כפוף לחוק הספאם הישראלי: הודעות שיווקיות דורשות הסכמה מראש ואפשרות הסרה.',
    ],
    formFields: [
      { name: 'apiKey', labelHe: 'מפתח API (GlobalSMS)', type: 'password', required: true },
      { name: 'originator', labelHe: 'מספר שולח / Originator', type: 'text', required: true },
    ],
    async status(businessId) {
      return store.getConnection(businessId, 'sms_itnewsletter') || {
        provider: 'sms_itnewsletter',
        businessId,
        status: env.GLOBAL_SMS_API_KEY ? 'connected' : 'not_connected',
        accountName: env.GLOBAL_SMS_ORIGINATOR ? `שולח ${env.GLOBAL_SMS_ORIGINATOR}` : null,
        capabilities: this.capabilities,
      };
    },
    async startConnect() {
      return { authType: 'api_key', formFields: this.formFields };
    },
    async submitCredentials(businessId, body = {}) {
      const apiKey = String(body.apiKey || '').trim();
      const originator = String(body.originator || '').trim();
      if (!apiKey || !originator) throw httpError(400, 'VALIDATION_ERROR', 'יש להזין מפתח API ומספר שולח.');
      return store.upsertConnection(
        businessId,
        'sms_itnewsletter',
        {
          status: 'connected',
          accountId: originator,
          accountName: `שולח ${originator}`,
          lastCheckedAt: new Date(now()).toISOString(),
          capabilities: this.capabilities,
        },
        { apiKey },
      );
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'sms_itnewsletter');
      if (!conn) return { provider: 'sms_itnewsletter', status: 'not_connected' };
      return store.upsertConnection(businessId, 'sms_itnewsletter', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'sms_itnewsletter');
    },
  });

  const wahaConnector = makeConnector({
    id: 'whatsapp_waha',
    labelHe: 'WhatsApp (WAHA מקומי)',
    group: 'messaging',
    authType: 'qr_session',
    capabilities: { inbox: 'full', reply: true, dm: true },
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    limitsHe: [
      'מבוסס על אוטומציית WhatsApp Web (לא רשמי) — קיים סיכון חסימה בהפצת המוניות או ספאם.',
      'חיבור אחד לכל מספר טלפון; מוגבל לקצב מינימלי של הודעה כל 1.2 שניות.',
      'חלון מענה 24 שעות ב-WhatsApp Cloud הרשמי; ב-WAHA מקומי נכנס דרך רשת מקומית בלבד.',
    ],
    async status(businessId) {
      return store.getConnection(businessId, 'whatsapp_waha') || {
        provider: 'whatsapp_waha',
        businessId,
        status: 'not_connected',
        capabilities: this.capabilities,
      };
    },
    async startConnect(businessId) {
      const nonce = crypto.randomBytes(8).toString('hex');
      const qrText = `icaffeos-waha-mock://pair?b=${encodeURIComponent(businessId)}&n=${nonce}`;
      const pairingCode = `${String(1000 + (nonce.charCodeAt(0) % 9000))}-${String(1000 + (nonce.charCodeAt(1) % 9000))}`;
      store.upsertConnection(businessId, 'whatsapp_waha', {
        status: 'connecting',
        metadata: { instanceName: 'default', pairingCode },
        capabilities: this.capabilities,
      });
      return { authType: 'qr_session', qrText, pairingCode, instanceName: 'default' };
    },
    async submitCredentials(businessId, body = {}) {
      if (body.mockConfirm !== true && !body.phoneNumber) {
        throw httpError(400, 'CONFIRM_REQUIRED', 'נדרש אישור סריקת QR או הזנת מספר מאומת.');
      }
      const phone = String(body.phoneNumber || '050-000-1234');
      return store.upsertConnection(businessId, 'whatsapp_waha', {
        status: 'connected',
        accountId: phone,
        accountName: `WhatsApp (${phone})`,
        lastCheckedAt: new Date(now()).toISOString(),
        capabilities: this.capabilities,
        metadata: { instanceName: body.instanceName || 'default', transport: 'waha_mock' },
      });
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'whatsapp_waha');
      if (!conn) return { provider: 'whatsapp_waha', status: 'not_connected' };
      return store.upsertConnection(businessId, 'whatsapp_waha', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'whatsapp_waha');
    },
    mapWahaChatsToThreads,
  });

  const messengerConnector = makeConnector({
    id: 'meta_messenger',
    labelHe: 'Facebook Messenger',
    group: 'messaging',
    authType: 'oauth2',
    requiredScopes: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
    needsPublicWebhook: true,
    fallbackIngest: 'polling',
    capabilities: { inbox: 'full', reply: true, dm: true },
    limitsHe: [
      'חלון מענה סטנדרטי של 24 שעות מההודעה האחרונה של הלקוח.',
      'מעבר ל-24 שעות נדרשת תגית מאושרת (כגון HUMAN_AGENT עד 7 ימים).',
      'זמן אמת דורש Webhook ציבורי ב-HTTPS; ללא Webhook הסינכרון הוא בפולינג ("בעיכוב").',
    ],
    ...buildOAuthLifecycle({
      id: 'meta_messenger',
      store,
      mockProvider: messengerOAuth,
      defaultScopes: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
      now,
    }),
  });

  const telegramConnector = makeConnector({
    id: 'telegram',
    labelHe: 'Telegram Bot',
    group: 'messaging',
    authType: 'bot_token',
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: { inbox: 'full', reply: true, dm: true },
    limitsHe: [
      'חיבור באמצעות בוט (BotFather) — ללא גישה לצ׳אטים האישיים של בעל העסק.',
      'הבוט לא יכול ליזום הודעה ראשונה ללקוח; רק להשיב למשתמשים שפתחו שיחה עם הבוט.',
      'קבלת הודעות עובדת בפולינג (getUpdates) מהשרת המקומי גם בלי כתובת ציבורית.',
    ],
    formFields: [
      { name: 'botToken', labelHe: 'טוקן בוט מ-BotFather', type: 'password', required: true },
      { name: 'botUsername', labelHe: 'שם משתמש של הבוט (@...)', type: 'text', required: false },
    ],
    async status(businessId) {
      return store.getConnection(businessId, 'telegram') || { provider: 'telegram', businessId, status: 'not_connected', capabilities: this.capabilities };
    },
    async startConnect() {
      return { authType: 'bot_token', formFields: this.formFields };
    },
    async submitCredentials(businessId, body = {}) {
      const botToken = String(body.botToken || '').trim();
      if (!botToken || !botToken.includes(':')) {
        throw httpError(400, 'INVALID_BOT_TOKEN', 'טוקן הבוט של טלגרם אינו תקין (צריך להכיל נקודתיים).');
      }
      const handle = String(body.botUsername || '@icaffeos_demo_bot').replace(/^@?/, '@');
      return store.upsertConnection(
        businessId,
        'telegram',
        {
          status: 'connected',
          accountId: handle,
          accountName: `טלגרם ${handle}`,
          lastCheckedAt: new Date(now()).toISOString(),
          capabilities: this.capabilities,
        },
        { botToken },
      );
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'telegram');
      if (!conn) return { provider: 'telegram', status: 'not_connected' };
      return store.upsertConnection(businessId, 'telegram', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'telegram');
    },
    ingestUpdates(businessId, updates = []) {
      const cur = store.getOffset(businessId, 'telegram');
      const res = processTelegramUpdates(updates, cur);
      store.setOffset(businessId, 'telegram', res.nextOffset);
      return res;
    },
  });

  const emailImapConnector = makeConnector({
    id: 'email_imap_smtp',
    labelHe: 'דוא״ל (IMAP / SMTP)',
    group: 'messaging',
    authType: 'imap_smtp',
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: { inbox: 'full', reply: true, dm: true },
    limitsHe: [
      'סיסמת אפליקציה מוצפנת בשרת המקומי בלבד — מומלץ לעסק יחיד במקום הרשאות Gmail מורכבות.',
      'קבלת מיילים דרך IMAP IDLE / פולינג (ללא צורך בכתובת ציבורית).',
      'הגדרות SPF/DKIM בדומיין השולח הן באחריות הדומיין של העסק.',
    ],
    formFields: [
      { name: 'imapHost', labelHe: 'שרת IMAP', type: 'text', required: true },
      { name: 'smtpHost', labelHe: 'שרת SMTP', type: 'text', required: true },
      { name: 'email', labelHe: 'כתובת אימייל', type: 'email', required: true },
      { name: 'appPassword', labelHe: 'סיסמת אפליקציה', type: 'password', required: true },
    ],
    async status(businessId) {
      return store.getConnection(businessId, 'email_imap_smtp') || { provider: 'email_imap_smtp', businessId, status: 'not_connected', capabilities: this.capabilities };
    },
    async startConnect() {
      return { authType: 'imap_smtp', formFields: this.formFields };
    },
    async submitCredentials(businessId, body = {}) {
      const email = String(body.email || '').trim();
      const imapHost = String(body.imapHost || '').trim();
      const smtpHost = String(body.smtpHost || '').trim();
      const appPassword = String(body.appPassword || '').trim();
      if (!email || !imapHost || !smtpHost || !appPassword) {
        throw httpError(400, 'VALIDATION_ERROR', 'יש למלא שרת IMAP, שרת SMTP, כתובת מייל וסיסמת אפליקציה.');
      }
      return store.upsertConnection(
        businessId,
        'email_imap_smtp',
        {
          status: 'connected',
          accountId: email,
          accountName: email,
          lastCheckedAt: new Date(now()).toISOString(),
          metadata: { imapHost, smtpHost },
          capabilities: this.capabilities,
        },
        { imapPassword: appPassword, smtpPassword: appPassword },
      );
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'email_imap_smtp');
      if (!conn) return { provider: 'email_imap_smtp', status: 'not_connected' };
      return store.upsertConnection(businessId, 'email_imap_smtp', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'email_imap_smtp');
    },
    parseImapMessageFixture,
  });

  const gmailConnector = makeConnector({
    id: 'email_gmail',
    labelHe: 'Gmail (Google OAuth)',
    group: 'messaging',
    authType: 'oauth2',
    requiredScopes: ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.readonly'],
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: { inbox: 'limited', reply: true, dm: true },
    limitsHe: [
      'הרשאות קריאת Gmail הן Restricted ודורשות אימות ובדיקת אבטחה של Google.',
      'לעסק יחיד מומלץ לחבר דרך IMAP/SMTP עם סיסמת אפליקציה.',
    ],
    ...buildOAuthLifecycle({
      id: 'email_gmail',
      store,
      mockProvider: gmailOAuth,
      defaultScopes: ['gmail.send', 'gmail.readonly'],
      now,
    }),
  });

  const outlookConnector = makeConnector({
    id: 'email_outlook',
    labelHe: 'Outlook / Microsoft 365',
    group: 'messaging',
    authType: 'oauth2',
    requiredScopes: ['Mail.Read', 'Mail.Send', 'offline_access'],
    needsPublicWebhook: false,
    fallbackIngest: 'polling',
    capabilities: { inbox: 'full', reply: true, dm: true },
    limitsHe: [
      'דורש אפליקציית Microsoft Entra מאושרת בחיבור חי.',
      'סינכרון דואר נכנס בפולינג Graph API עם חידוש טוקן אוטומטי.',
    ],
    ...buildOAuthLifecycle({
      id: 'email_outlook',
      store,
      mockProvider: outlookOAuth,
      defaultScopes: ['Mail.Read', 'Mail.Send', 'offline_access'],
      now,
    }),
  });

  return [
    smsConnector,
    wahaConnector,
    messengerConnector,
    telegramConnector,
    emailImapConnector,
    gmailConnector,
    outlookConnector,
  ];
}
