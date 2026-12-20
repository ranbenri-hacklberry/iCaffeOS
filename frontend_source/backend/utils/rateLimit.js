/**
 * Minimal in-memory sliding-window limiter (per process). Good enough for a single
 * backend node; it resets on restart.
 * @param {{ max: number, windowMs: number, maxKeys?: number }} options
 */
export function createRateLimiter({ max, windowMs, maxKeys = 10_000 }) {
    const hits = new Map();

    return {
        /** Records an attempt and reports whether it is within the limit. */
        allow(key, now = Date.now()) {
            if (!key) return true;
            const recent = (hits.get(key) || []).filter((time) => time > now - windowMs);
            if (recent.length >= max) {
                hits.set(key, recent);
                return false;
            }
            recent.push(now);
            if (!hits.has(key) && hits.size >= maxKeys) hits.delete(hits.keys().next().value);
            hits.set(key, recent);
            return true;
        },
    };
}
