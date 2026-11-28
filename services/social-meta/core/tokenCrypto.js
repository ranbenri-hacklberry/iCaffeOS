// AES-256-GCM encryption for Meta tokens at rest.
// Key material: META_TOKEN_KEK (preferred), else derived from DATA_ENCRYPTION_KEY with a distinct HKDF label.
// Plain tokens never leave the server process: not in API responses, logs, or git.
import crypto from 'node:crypto';

const PREFIX = 'mt1';
const PREFIX_OWNED = 'mt2';

export function resolveTokenKeyMaterial(env = process.env) {
  const kek = String(env.META_TOKEN_KEK || '').trim();
  if (kek.length >= 32) return { material: kek, source: 'META_TOKEN_KEK' };
  const shared = String(env.DATA_ENCRYPTION_KEY || '').trim();
  if (shared.length >= 16) return { material: shared, source: 'DATA_ENCRYPTION_KEY' };
  return null;
}

export function createTokenCipher(keyMaterial) {
  if (!keyMaterial || String(keyMaterial).length < 16) throw new Error('Token encryption key is not configured');
  const key = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(String(keyMaterial)), Buffer.from('kehi-meta-publishing'), Buffer.from('meta-token-kek-v1'), 32));
  return {
    // KEHI: optional `owner` (the user id) is bound as AES-GCM associated data ("mt2"), so a token record copied into
    // another user's connection cannot be decrypted. "mt1" (no owner) still decrypts for older records.
    encrypt(plain, owner = '') {
      if (plain === undefined || plain === null || plain === '') return '';
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      if (owner) c.setAAD(Buffer.from(`owner:${owner}`));
      const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
      return `${owner ? PREFIX_OWNED : PREFIX}.${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${ct.toString('base64url')}`;
    },
    decrypt(enc, owner = '') {
      const parts = String(enc || '').split('.');
      if (parts.length !== 4 || (parts[0] !== PREFIX && parts[0] !== PREFIX_OWNED)) throw new Error('Invalid token ciphertext');
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'));
      if (parts[0] === PREFIX_OWNED) {
        if (!owner) throw new Error('Token owner required');
        d.setAAD(Buffer.from(`owner:${owner}`));
      }
      d.setAuthTag(Buffer.from(parts[2], 'base64url'));
      return Buffer.concat([d.update(Buffer.from(parts[3], 'base64url')), d.final()]).toString('utf8');
    },
  };
}

export function maskId(id) {
  const s = String(id || '');
  return s.length <= 4 ? s : `…${s.slice(-4)}`;
}
