/** WebAuthn requires a secure context (HTTPS or localhost). */

function getWin(win) {
  if (win) return win;
  if (typeof window === 'undefined') return undefined;
  return window;
}

export function isSecureAppContext(win) {
  const w = getWin(win);
  if (!w) return false;
  if (w.isSecureContext) return true;
  const host = w.location?.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function getWebAuthnRpId(win) {
  const w = getWin(win);
  const host = w?.location?.hostname;
  if (!host || host === 'localhost' || host === '127.0.0.1') return 'localhost';
  return host;
}

export function isWebAuthnAvailable(win) {
  const w = getWin(win);
  if (!isSecureAppContext(w)) return false;
  if (!w || typeof w.PublicKeyCredential === 'undefined') return false;
  return true;
}
