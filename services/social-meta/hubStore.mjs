// Encrypted per-business connector & secret store for /api/social/hub.
// Uses AES-256-GCM (core/tokenCrypto.js) with owner AAD bound to businessId.
// Disk file (connections.json) has mode 0o600 and NEVER stores plaintext secrets.
// Public DTOs returned to callers NEVER include secret fields.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createTokenCipher, resolveTokenKeyMaterial } from './core/tokenCrypto.js';

const SECRET_KEYS = new Set([
  'accessToken', 'refreshToken', 'apiKey', 'botToken', 'imapPassword', 'smtpPassword', 'clientSecret',
]);

export function redactSecrets(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redactSecrets);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEYS.has(k)) continue;
    out[k] = typeof v === 'object' ? redactSecrets(v) : v;
  }
  return out;
}

export function createHubStore({ dir, env = process.env, tokenKeyMaterial, now = () => Date.now() } = {}) {
  if (!dir) throw new Error('hubStore dir required');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'connections.json');

  const resolved = tokenKeyMaterial
    ? { material: tokenKeyMaterial }
    : resolveTokenKeyMaterial(env);
  const cipher = resolved ? createTokenCipher(resolved.material) : null;

  const requireCipher = () => {
    if (!cipher) {
      const err = new Error('META_TOKEN_KEK is required to store or read encrypted connector secrets.');
      err.code = 'TOKEN_KEK_MISSING';
      err.status = 500;
      throw err;
    }
    return cipher;
  };

  const oauthStates = new Map(); // state -> { businessId, provider, codeVerifier, createdAt, expiresAt }

  const load = () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return { v: 1, businesses: {} };
    }
  };

  const save = (data) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };

  const ensureBiz = (data, businessId) => {
    const bid = String(businessId || '').toLowerCase();
    if (!data.businesses[bid]) {
      data.businesses[bid] = { connections: {}, offsets: {}, defaults: { media: 'media_xai' } };
    }
    return data.businesses[bid];
  };

  const encryptSecrets = (secrets = {}, businessId) => {
    const enc = {};
    for (const [k, v] of Object.entries(secrets || {})) {
      if (v !== undefined && v !== null && String(v) !== '') {
        enc[k] = requireCipher().encrypt(String(v), businessId);
      }
    }
    return enc;
  };

  const decryptSecrets = (enc = {}, businessId) => {
    const plain = {};
    for (const [k, v] of Object.entries(enc || {})) {
      if (v) plain[k] = requireCipher().decrypt(v, businessId);
    }
    return plain;
  };

  const toPublic = (rec) => {
    if (!rec) return null;
    const { encryptedSecrets, ...rest } = rec;
    return redactSecrets({
      ...rest,
      hasCredentials: Boolean(encryptedSecrets && Object.keys(encryptedSecrets).length > 0),
    });
  };

  return {
    getConnection(businessId, provider) {
      const data = load();
      const b = ensureBiz(data, businessId);
      return toPublic(b.connections[provider] || null);
    },

    listConnections(businessId) {
      const data = load();
      const b = ensureBiz(data, businessId);
      return Object.values(b.connections).map(toPublic);
    },

    getSecrets(businessId, provider) {
      const data = load();
      const bid = String(businessId || '').toLowerCase();
      const rec = data.businesses[bid]?.connections?.[provider];
      if (!rec?.encryptedSecrets) return null;
      return decryptSecrets(rec.encryptedSecrets, bid);
    },

    upsertConnection(businessId, provider, patch = {}, secrets = null) {
      const data = load();
      const bid = String(businessId || '').toLowerCase();
      const b = ensureBiz(data, bid);
      const prev = b.connections[provider] || {
        id: `${bid}:${provider}`,
        businessId: bid,
        provider,
        status: 'not_connected',
        accountId: null,
        accountName: null,
        scopes: [],
        expiresAt: null,
        lastCheckedAt: null,
        errorCode: null,
        capabilities: {},
        isDefault: b.defaults?.media === provider,
        metadata: {},
        createdAt: new Date(now()).toISOString(),
      };
      const cleanPatch = redactSecrets(patch);
      const next = {
        ...prev,
        ...cleanPatch,
        businessId: bid,
        provider,
        updatedAt: new Date(now()).toISOString(),
      };
      if (secrets && Object.keys(secrets).length > 0) {
        next.encryptedSecrets = {
          ...(prev.encryptedSecrets || {}),
          ...encryptSecrets(secrets, bid),
        };
      }
      b.connections[provider] = next;
      save(data);
      return toPublic(next);
    },

    deleteConnection(businessId, provider) {
      const data = load();
      const bid = String(businessId || '').toLowerCase();
      const b = ensureBiz(data, bid);
      const existed = Boolean(b.connections[provider]);
      delete b.connections[provider];
      save(data);
      return { removed: existed };
    },

    setDefault(businessId, provider, group, groupProviders = []) {
      const data = load();
      const bid = String(businessId || '').toLowerCase();
      const b = ensureBiz(data, bid);
      b.defaults = b.defaults || {};
      b.defaults[group] = provider;
      for (const p of groupProviders) {
        if (b.connections[p]) {
          b.connections[p].isDefault = p === provider;
        }
      }
      save(data);
      return { group, defaultProvider: provider };
    },

    getDefaults(businessId) {
      const data = load();
      const b = ensureBiz(data, businessId);
      return { ...(b.defaults || { media: 'media_xai' }) };
    },

    getOffset(businessId, provider) {
      const data = load();
      const b = ensureBiz(data, businessId);
      return b.offsets?.[provider] ?? 0;
    },

    setOffset(businessId, provider, offset) {
      const data = load();
      const b = ensureBiz(data, businessId);
      b.offsets = b.offsets || {};
      b.offsets[provider] = offset;
      save(data);
      return offset;
    },

    createOAuthState({ businessId, provider, codeVerifier, ttlMs = 10 * 60 * 1000 }) {
      const state = crypto.randomBytes(24).toString('base64url');
      oauthStates.set(state, {
        businessId: String(businessId).toLowerCase(),
        provider,
        codeVerifier,
        createdAt: now(),
        expiresAt: now() + ttlMs,
      });
      return state;
    },

    consumeOAuthState(state, { businessId, provider } = {}) {
      const entry = oauthStates.get(String(state || ''));
      if (!entry) return null;
      oauthStates.delete(String(state));
      if (entry.expiresAt < now()) return null;
      if (businessId && entry.businessId !== String(businessId).toLowerCase()) return null;
      if (provider && entry.provider !== provider) return null;
      return entry;
    },
  };
}
