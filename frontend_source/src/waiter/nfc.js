/**
 * Table NFC tags.
 *
 * Web NFC (`NDEFReader`) exists in Chrome on Android (secure context, user gesture to start). It does NOT
 * exist in iOS Safari, and NOT inside an Android WebView (so a Capacitor wrapper needs a native NFC plugin:
 * register it with `setNativeNfcBackend`; the rest of the waiter app stays unchanged).
 *
 * A tag holds either the plain payload text (ICAFFE-TABLE:1:<biz>:<table>:<code>) or a URL record
 * (https://host/waiter?t=<payload>); both go through extractTablePayload() upstream.
 */
let nativeBackend = null;

/** Capacitor/native wrapper registers `{ start(onText, onError) => Promise<stop()> }` here. */
export function setNativeNfcBackend(backend) { nativeBackend = backend || null; }

export function nfcSupport(win = globalThis) {
  if (nativeBackend) return { supported: true, kind: 'native' };
  const ok = typeof win.NDEFReader === 'function' && (win.isSecureContext !== false);
  return { supported: ok, kind: ok ? 'web' : 'none' };
}

const decode = (rec) => {
  try {
    if (!rec?.data) return null;
    const enc = rec.encoding || 'utf-8';
    return new TextDecoder(enc).decode(rec.data);
  } catch { return null; }
};

/** NDEFMessage -> candidate strings (text + url records), in order. */
export function recordsToTexts(message) {
  return (message?.records || [])
    .filter((r) => r.recordType === 'text' || r.recordType === 'url' || r.recordType === 'absolute-url')
    .map(decode)
    .filter(Boolean);
}

/**
 * Start scanning. Resolves to a stop() function. Rejects with an Error whose `.code` is
 * 'unsupported' | 'denied' | 'failed'. Must be called from a user gesture the first time (Chrome prompt).
 */
export async function startNfcScan({ onText, onError, win = globalThis } = {}) {
  if (nativeBackend) return nativeBackend.start(onText, onError);
  if (!nfcSupport(win).supported) throw Object.assign(new Error('nfc_unsupported'), { code: 'unsupported' });
  const ctrl = new AbortController();
  const reader = new win.NDEFReader();
  reader.onreadingerror = () => onError?.(Object.assign(new Error('nfc_read_error'), { code: 'failed' }));
  reader.onreading = (ev) => { for (const t of recordsToTexts(ev.message)) onText?.(t); };
  try {
    await reader.scan({ signal: ctrl.signal });
  } catch (e) {
    throw Object.assign(new Error(e?.name || 'nfc_failed'), { code: e?.name === 'NotAllowedError' ? 'denied' : 'failed' });
  }
  return () => ctrl.abort();
}
