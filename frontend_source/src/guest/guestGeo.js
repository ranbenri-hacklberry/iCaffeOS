/**
 * Geofence for phone ordering (guest_ordering.geofence = { enabled, lat, lng, radius_m }).
 * Flow: explain first (our own card) → only on tap ask the browser for location → inside the radius = ordering on;
 * denied / unavailable / outside / timeout = the page stays a view-only menu (bill & pay via the waiter's QR still work).
 *
 * HONEST LIMITS: indoor GPS/Wi-Fi location is often ±20–100 m (we add the reported accuracy, capped, to the radius);
 * location is client-reported and can be spoofed (devtools / mock-location apps). This is a deterrent against
 * casual remote "ghost" orders, NOT a security boundary. The real control is the per-visit token (waiter's bill QR,
 * rotates every table session, dies when the check closes) + waiter approval of every draft.
 */
const R = 6371000;
export function distanceM(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const MAX_ACCURACY_BONUS_M = 75;
/** 'inside' | 'outside' for one reading. Accuracy (m) widens the circle a little, never more than 75 m. */
export function judge(fence, pos) {
  const d = distanceM({ lat: fence.lat, lng: fence.lng }, pos);
  const slack = Math.min(MAX_ACCURACY_BONUS_M, Math.max(0, Number(pos.accuracy) || 0));
  return { verdict: d <= fence.radius_m + slack ? 'inside' : 'outside', distance: Math.round(d), accuracy: Math.round(Number(pos.accuracy) || 0) };
}

const CACHE = (token) => `icaffeos.guest.geo.v1.${token || 'none'}`;
const TTL = 10 * 60 * 1000;
export function cachedVerdict(token, { storage = (typeof sessionStorage !== 'undefined' ? sessionStorage : null), now = Date.now() } = {}) {
  try { const v = JSON.parse(storage?.getItem(CACHE(token)) || 'null'); return v && now - v.at < TTL ? v : null; } catch { return null; }
}
export function saveVerdict(token, v, { storage = (typeof sessionStorage !== 'undefined' ? sessionStorage : null), now = Date.now() } = {}) {
  try { storage?.setItem(CACHE(token), JSON.stringify({ ...v, at: now })); } catch { /* private mode */ }
}

/** Ask the browser once. Resolves { state: 'inside'|'outside'|'denied'|'unavailable', distance?, accuracy? }. */
export function checkLocation(fence, { geo = (typeof navigator !== 'undefined' ? navigator.geolocation : null), timeoutMs = 12000 } = {}) {
  return new Promise((resolve) => {
    if (!geo?.getCurrentPosition) { resolve({ state: 'unavailable' }); return; }
    geo.getCurrentPosition(
      (p) => { const j = judge(fence, { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); resolve({ state: j.verdict, distance: j.distance, accuracy: j.accuracy }); },
      (e) => resolve({ state: e?.code === 1 ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}
