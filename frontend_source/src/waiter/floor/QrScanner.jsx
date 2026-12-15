// COPIED from the ch10-seating worktree (feat/ch10-seating-onboarding, pages/onboarding/floor). Replace with a shared import when that branch merges.
/**
 * Camera QR scanner for the waiter's table map (iPad). Local decode with `jsqr` (already a dependency),
 * same approach as the Stampa portal. Frames stay in memory: nothing is recorded, uploaded or stored.
 * Needs a secure context (HTTPS or localhost) for camera access on iPadOS Safari.
 * iPad has no NFC reader for web apps and iOS web apps cannot scan Bluetooth, so there is no proximity
 * auto-detect; tapping the table on the map is the fallback.
 */
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { tr } from '@/lib/i18n/tr';

export default function QrScanner({ onResult, onClose, getUserMedia = (c) => navigator.mediaDevices?.getUserMedia?.(c) }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stream = null;
    let raf = 0;
    let done = false;
    const tick = () => {
      if (done) return;
      const v = videoRef.current;
      const c = canvasRef.current;
      if (v && c && v.readyState >= 2 && v.videoWidth) {
        const w = Math.min(640, v.videoWidth);
        const h = Math.round((v.videoHeight / v.videoWidth) * w);
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(v, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        const hit = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
        if (hit?.data) { done = true; onResult(hit.data); return; }
      }
      raf = requestAnimationFrame(tick);
    };
    (async () => {
      try {
        const p = getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!p) throw new Error('no_camera_api');
        stream = await p;
        if (done) return;
        const v = videoRef.current;
        v.srcObject = stream;
        await v.play?.();
        raf = requestAnimationFrame(tick);
      } catch {
        setError(tr('אין גישה למצלמה. אפשר לבחור את השולחן במפה.'));
      }
    })();
    return () => { done = true; cancelAnimationFrame(raf); stream?.getTracks?.().forEach((t) => t.stop()); };
  }, [getUserMedia, onResult]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 p-4" data-testid="qr-scanner">
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} playsInline muted className="h-auto w-full" />
        <div className="pointer-events-none absolute inset-8 rounded-xl border-4 border-white/70" />
        <canvas ref={canvasRef} className="hidden" />
      </div>
      {error && <p data-testid="qr-error" className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-red-600">{error}</p>}
      <p className="mt-3 text-sm text-white">{tr('כוונו את המצלמה למדבקת ה-QR שעל השולחן')}</p>
      <button type="button" data-testid="qr-close" onClick={onClose} className="mt-3 rounded-lg bg-white px-4 py-2 text-sm font-bold">{tr('סגירה')}</button>
    </div>
  );
}
