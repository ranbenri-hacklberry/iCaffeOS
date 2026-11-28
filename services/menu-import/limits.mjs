// Small in-memory limiters for the public-demo-safe endpoint.
export function createLimiter({ now = () => Date.now() } = {}) {
  const buckets = new Map();
  return {
    /** Allow `max` events per `windowMs` for `key`. Returns {ok, retryAfterSec}. */
    hit(key, max, windowMs) {
      const t = now();
      const arr = (buckets.get(key) || []).filter((x) => t - x < windowMs);
      if (arr.length >= max) { buckets.set(key, arr); return { ok: false, retryAfterSec: Math.ceil((windowMs - (t - arr[0])) / 1000) }; }
      arr.push(t);
      buckets.set(key, arr);
      return { ok: true, retryAfterSec: 0 };
    },
    count(key, windowMs) { const t = now(); return (buckets.get(key) || []).filter((x) => t - x < windowMs).length; },
    sweep(maxAgeMs = 3600_000) { const t = now(); for (const [k, v] of buckets) { const f = v.filter((x) => t - x < maxAgeMs); if (f.length) buckets.set(k, f); else buckets.delete(k); } },
  };
}
