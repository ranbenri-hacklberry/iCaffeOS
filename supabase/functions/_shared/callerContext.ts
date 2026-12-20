// Caller checks shared by Edge Functions. No imports, so it can be unit tested with `deno test`.

export function safeEqual(a: string, b: string): boolean {
    const left = new TextEncoder().encode(a);
    const right = new TextEncoder().encode(b);
    if (left.length !== right.length) return false;
    let diff = 0;
    for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
    return diff === 0;
}

export function bearerToken(req: Request): string {
    return (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
}

export type BusinessDecision =
    | { businessId: string }
    | { status: 401 | 403; error: string };

/**
 * The business a request acts for. Only a verified Supabase Auth user's employee record is
 * trusted; the body's business_id is used only when legacy mode is switched on explicitly.
 */
export function resolveActingBusiness(options: {
    verifiedBusinessId: string | null;
    bodyBusinessId?: string | null;
    trustBodyBusiness: boolean;
}): BusinessDecision {
    const { verifiedBusinessId, bodyBusinessId, trustBodyBusiness } = options;
    if (verifiedBusinessId) {
        if (bodyBusinessId && bodyBusinessId !== verifiedBusinessId) {
            return { status: 403, error: 'business_id does not match the signed-in user' };
        }
        return { businessId: verifiedBusinessId };
    }
    if (trustBodyBusiness && bodyBusinessId) return { businessId: bodyBusinessId };
    return { status: 401, error: 'Unauthorized: a signed-in Supabase user linked to an employee is required' };
}

/** Scheduled/internal callers: the service-role key as bearer token, or the shared x-cron-secret header. */
export function isServiceCaller(req: Request, serviceRoleKey?: string, sharedSecret?: string): boolean {
    const token = bearerToken(req);
    if (serviceRoleKey && token && safeEqual(token, serviceRoleKey)) return true;
    const secret = req.headers.get('x-cron-secret') ?? '';
    return Boolean(sharedSecret && secret && safeEqual(secret, sharedSecret));
}
