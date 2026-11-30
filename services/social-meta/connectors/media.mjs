// Cloud & local media generation connectors: xAI Grok (default), OpenAI, Google Gemini (Imagen/Veo), local FLUX.
import { makeConnector, httpError } from './common.mjs';

export function createMediaConnectors({ store, now = () => Date.now(), env = {} } = {}) {
  const xai = makeConnector({
    id: 'media_xai',
    labelHe: 'xAI Grok (ברירת מחדל — תמונות + וידאו)',
    group: 'media',
    authType: 'api_key',
    capabilities: { inbox: 'none', publish: { image: true, video: true } },
    limitsHe: [
      'ברירת המחדל ליצירת תמונות וסרטונים בענן (grok-imagine-image / grok-imagine-video).',
      'מפתח ה-API נשמר מוצפן בשרת המקומי בלבד ואינו נשלח לדפדפן.',
      'קישורי תוצאה של xAI זמניים — השרת מוריד ושומר מיד מקומית.',
    ],
    formFields: [{ name: 'apiKey', labelHe: 'מפתח xAI API (xai-...)', type: 'password', required: true }],
    async status(businessId) {
      return store.getConnection(businessId, 'media_xai') || {
        provider: 'media_xai',
        businessId,
        status: env.XAI_API_KEY ? 'connected' : 'not_connected',
        isDefault: store.getDefaults(businessId).media === 'media_xai',
        capabilities: this.capabilities,
      };
    },
    async startConnect() {
      return { authType: 'api_key', formFields: this.formFields };
    },
    async submitCredentials(businessId, body = {}) {
      const apiKey = String(body.apiKey || '').trim();
      if (!apiKey) throw httpError(400, 'VALIDATION_ERROR', 'יש להזין מפתח xAI.');
      return store.upsertConnection(
        businessId,
        'media_xai',
        { status: 'connected', accountId: 'xai', accountName: 'xAI Grok API', lastCheckedAt: new Date(now()).toISOString(), capabilities: this.capabilities },
        { apiKey },
      );
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'media_xai');
      if (!conn) return { provider: 'media_xai', status: 'not_connected' };
      return store.upsertConnection(businessId, 'media_xai', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'media_xai');
    },
  });

  const openai = makeConnector({
    id: 'media_openai',
    labelHe: 'OpenAI (תמונות)',
    group: 'media',
    authType: 'api_key',
    capabilities: { inbox: 'none', publish: { image: true, video: false } },
    limitsHe: [
      'יצירת תמונות דרך OpenAI Images API; וידאו זמין רק אם לחשבון יש הרשאת Video API.',
      'המפתח מוצפן בשרת בלבד וכפוף לתקרות העלות ($3/יום, $30/חודש).',
    ],
    formFields: [
      { name: 'apiKey', labelHe: 'מפתח OpenAI API (sk-...)', type: 'password', required: true },
      { name: 'videoEnabled', labelHe: 'לחשבון יש גישת Video API', type: 'checkbox', required: false },
    ],
    async status(businessId) {
      return store.getConnection(businessId, 'media_openai') || {
        provider: 'media_openai',
        businessId,
        status: env.OPENAI_API_KEY ? 'connected' : 'not_connected',
        isDefault: store.getDefaults(businessId).media === 'media_openai',
        capabilities: this.capabilities,
      };
    },
    async startConnect() {
      return { authType: 'api_key', formFields: this.formFields };
    },
    async submitCredentials(businessId, body = {}) {
      const apiKey = String(body.apiKey || '').trim();
      if (!apiKey) throw httpError(400, 'VALIDATION_ERROR', 'יש להזין מפתח OpenAI.');
      const videoEnabled = Boolean(body.videoEnabled);
      return store.upsertConnection(
        businessId,
        'media_openai',
        {
          status: 'connected',
          accountId: 'openai',
          accountName: 'OpenAI API',
          lastCheckedAt: new Date(now()).toISOString(),
          capabilities: { ...this.capabilities, publish: { image: true, video: videoEnabled } },
          metadata: { videoEnabled },
        },
        { apiKey },
      );
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'media_openai');
      if (!conn) return { provider: 'media_openai', status: 'not_connected' };
      return store.upsertConnection(businessId, 'media_openai', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'media_openai');
    },
  });

  const google = makeConnector({
    id: 'media_google',
    labelHe: 'Google Gemini (Imagen + Veo)',
    group: 'media',
    authType: 'api_key',
    capabilities: { inbox: 'none', publish: { image: true, video: true } },
    limitsHe: [
      'תמונות דרך Imagen ווידאו דרך Veo (פעולה אסינכרונית עם פולינג).',
      'מפתח Gemini נשמר מוצפן בשרת המקומי בלבד (ללא VITE_GEMINI_API_KEY בדפדפן).',
    ],
    formFields: [{ name: 'apiKey', labelHe: 'מפתח Google Gemini API', type: 'password', required: true }],
    async status(businessId) {
      return store.getConnection(businessId, 'media_google') || {
        provider: 'media_google',
        businessId,
        status: env.GEMINI_API_KEY ? 'connected' : 'not_connected',
        isDefault: store.getDefaults(businessId).media === 'media_google',
        capabilities: this.capabilities,
      };
    },
    async startConnect() {
      return { authType: 'api_key', formFields: this.formFields };
    },
    async submitCredentials(businessId, body = {}) {
      const apiKey = String(body.apiKey || '').trim();
      if (!apiKey) throw httpError(400, 'VALIDATION_ERROR', 'יש להזין מפתח Gemini API.');
      return store.upsertConnection(
        businessId,
        'media_google',
        { status: 'connected', accountId: 'google', accountName: 'Google Imagen + Veo', lastCheckedAt: new Date(now()).toISOString(), capabilities: this.capabilities },
        { apiKey },
      );
    },
    async check(businessId) {
      const conn = store.getConnection(businessId, 'media_google');
      if (!conn) return { provider: 'media_google', status: 'not_connected' };
      return store.upsertConnection(businessId, 'media_google', { lastCheckedAt: new Date(now()).toISOString() });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'media_google');
    },
  });

  const localFlux = makeConnector({
    id: 'media_local_flux',
    labelHe: 'FLUX מקומי (גיבוי אופליין — תמונות בלבד)',
    group: 'media',
    authType: 'local',
    capabilities: { inbox: 'none', publish: { image: true, video: false } },
    limitsHe: [
      'מריץ תמונות 512px דרך services/menu-import (:8799) ו-ComfyUI המקומי ללא עלות ענן.',
      'תמונות בלבד — אין יצירת וידאו מקומית.',
    ],
    async status(businessId) {
      return store.getConnection(businessId, 'media_local_flux') || {
        provider: 'media_local_flux',
        businessId,
        status: 'connected',
        accountId: 'local_flux',
        accountName: 'ComfyUI FLUX.2 (מקומי)',
        isDefault: store.getDefaults(businessId).media === 'media_local_flux',
        capabilities: this.capabilities,
      };
    },
    async startConnect(businessId) {
      const conn = store.upsertConnection(businessId, 'media_local_flux', {
        status: 'connected',
        accountId: 'local_flux',
        accountName: 'ComfyUI FLUX.2 (מקומי)',
        lastCheckedAt: new Date(now()).toISOString(),
        capabilities: this.capabilities,
      });
      return { authType: 'local', connection: conn };
    },
    async check(businessId) {
      return store.upsertConnection(businessId, 'media_local_flux', {
        status: 'connected',
        accountId: 'local_flux',
        accountName: 'ComfyUI FLUX.2 (מקומי)',
        lastCheckedAt: new Date(now()).toISOString(),
        capabilities: this.capabilities,
      });
    },
    async disconnect(businessId) {
      return store.deleteConnection(businessId, 'media_local_flux');
    },
  });

  return [xai, openai, google, localFlux];
}
