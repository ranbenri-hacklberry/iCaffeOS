import { createClient } from '@supabase/supabase-js';

/**
 * createClient() throws when the URL or key is missing, and these clients are created at
 * import time, so a missing env var used to stop the whole backend from starting. Without
 * configuration this returns a stand-in whose every use throws a clear error, which the
 * route handlers already turn into error responses.
 */
export function createClientOrUnconfigured(url, key, options, label) {
    if (url && key) return createClient(url, key, options);
    console.warn(`⚠️ [${label}] Supabase URL/key not configured; its database calls will fail until it is.`);
    return new Proxy({}, {
        get(_target, property) {
            if (property === 'then' || typeof property === 'symbol') return undefined;
            throw new Error(`${label}: Supabase is not configured (set SUPABASE_URL and a key)`);
        },
    });
}
