import { useCallback, useEffect, useRef, useState } from 'react';
import { nfcSupport, startNfcScan } from './nfc';

/**
 * Feature-detected NFC table reader. `state`: 'unsupported' | 'idle' | 'active' | 'denied' | 'error'.
 * Starts automatically only when the browser already granted NFC permission; otherwise `start()`
 * (from a button tap) triggers Chrome's prompt.
 */
export function useNfcTable({ onText, enabled = true, win = globalThis } = {}) {
  const support = nfcSupport(win);
  const [state, setState] = useState(support.supported ? 'idle' : 'unsupported');
  const stopRef = useRef(null);
  const cb = useRef(onText);
  cb.current = onText;

  const stop = useCallback(() => { try { stopRef.current?.(); } catch { /* already stopped */ } stopRef.current = null; setState((s) => (s === 'active' ? 'idle' : s)); }, []);

  const start = useCallback(async () => {
    if (!nfcSupport(win).supported || stopRef.current) return;
    try {
      stopRef.current = await startNfcScan({ onText: (t) => cb.current?.(t), onError: () => setState('error'), win });
      setState('active');
    } catch (e) {
      setState(e.code === 'denied' ? 'denied' : e.code === 'unsupported' ? 'unsupported' : 'error');
    }
  }, [win]);

  useEffect(() => {
    if (!enabled || !support.supported) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const st = await win.navigator?.permissions?.query?.({ name: 'nfc' });
        if (!cancelled && st?.state === 'granted') start();
      } catch { /* permission query not supported: wait for a tap */ }
    })();
    return () => { cancelled = true; stop(); };
  }, [enabled, support.supported, start, stop, win]);

  return { state, supported: support.supported, kind: support.kind, start, stop };
}
export default useNfcTable;
