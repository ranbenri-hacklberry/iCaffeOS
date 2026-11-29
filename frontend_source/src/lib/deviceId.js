const DEVICE_KEY = 'icaffeos_device_id';

export function getDeviceId() {
    try {
        let id = localStorage.getItem(DEVICE_KEY);
        if (!id) {
            id = (typeof crypto !== 'undefined' && crypto.randomUUID)
                ? crypto.randomUUID()
                : `dev-${Date.now()}-${Math.random().toString(16).slice(2)}`;
            localStorage.setItem(DEVICE_KEY, id);
        }
        return id;
    } catch {
        return 'unknown';
    }
}

export function getDeviceLabel() {
    try {
        const platform = navigator.platform || 'station';
        const host = (typeof window !== 'undefined' && window.location?.hostname) || '';
        return host ? `${platform} · ${host}` : platform;
    } catch {
        return 'station';
    }
}

export function isRpcMissing(error) {
    if (!error) return false;
    const code = String(error.code || '');
    const msg = String(error.message || error.details || '');
    return code === '42883' || /does not exist|could not find the function|schema cache/i.test(msg);
}

export function parseRpcPayload(result) {
    if (!result) return { data: null, error: { message: 'empty' } };
    const { data, error } = result;
    if (error) return { data: null, error };
    // Some PostgREST versions wrap a jsonb RPC in a single-element array.
    const payload = Array.isArray(data) ? data[0] : data;
    return { data: payload ?? null, error: null };
}
