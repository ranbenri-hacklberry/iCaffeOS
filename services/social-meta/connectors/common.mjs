// Shared connector builders, PKCE helper, webhook signature verifiers, and log scrubbing.
import crypto from 'node:crypto';

export function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export function makePkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge, method: 'S256' };
}

export function scrubSecretsFromText(text) {
  return String(text || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(xai-|sk-|AIza|ghp_|bot\d+:)[A-Za-z0-9._:-]{6,}/g, '$1[REDACTED]');
}

export function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret || !signatureHeader) return false;
  const header = String(signatureHeader);
  if (!header.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', String(appSecret)).update(rawBody || '').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyWahaSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true; // optional when WAHA_WEBHOOK_SECRET is unset
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', String(secret)).update(rawBody || '').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signatureHeader).replace(/^sha256=/, ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyTelegramSecret(headerValue, expectedSecret) {
  if (!expectedSecret) return false;
  const a = Buffer.from(String(headerValue || ''));
  const b = Buffer.from(String(expectedSecret));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyTiktokSignature(rawBody, headerValue, clientSecret) {
  if (!clientSecret || !headerValue) return false;
  const parts = Object.fromEntries(
    String(headerValue).split(',').map((p) => p.split('=').map((x) => x.trim())).filter((p) => p.length === 2),
  );
  if (!parts.t || !parts.s) return false;
  const expected = crypto.createHmac('sha256', String(clientSecret)).update(`${parts.t}.${rawBody || ''}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.s);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function defaultCapabilities(overrides = {}) {
  return {
    inbox: 'none',
    reply: false,
    comments: false,
    reviews: false,
    publish: { image: false, video: false, text: false, schedule: false, ...(overrides.publish || {}) },
    dm: false,
    ...overrides,
    publish: { image: false, video: false, text: false, schedule: false, ...(overrides.publish || {}) },
  };
}

/**
 * Creates a connector conforming to the Social Hub registry contract.
 * Secret credentials are never exposed in status() or any serialized output.
 */
export function makeConnector(def) {
  return {
    requiredScopes: [],
    needsPublicWebhook: false,
    fallbackIngest: 'none',
    formFields: [],
    ...def,
    capabilities: defaultCapabilities(def.capabilities),
  };
}
