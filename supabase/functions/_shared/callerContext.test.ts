// Run with: deno test supabase/functions/_shared/callerContext.test.ts
import { isServiceCaller, resolveActingBusiness, safeEqual } from './callerContext.ts';

function assertEquals(actual: unknown, expected: unknown) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

const request = (headers: Record<string, string>) => new Request('https://example.test', { headers });

Deno.test('a verified user acts for their own business only', () => {
    assertEquals(resolveActingBusiness({ verifiedBusinessId: 'b1', bodyBusinessId: null, trustBodyBusiness: false }), { businessId: 'b1' });
    assertEquals(resolveActingBusiness({ verifiedBusinessId: 'b1', bodyBusinessId: 'b1', trustBodyBusiness: false }), { businessId: 'b1' });
    assertEquals(
        resolveActingBusiness({ verifiedBusinessId: 'b1', bodyBusinessId: 'b2', trustBodyBusiness: true }),
        { status: 403, error: 'business_id does not match the signed-in user' }
    );
});

Deno.test('the body business_id is ignored unless legacy mode is on', () => {
    const strict = resolveActingBusiness({ verifiedBusinessId: null, bodyBusinessId: 'b2', trustBodyBusiness: false });
    assertEquals('status' in strict && strict.status, 401);
    assertEquals(resolveActingBusiness({ verifiedBusinessId: null, bodyBusinessId: 'b2', trustBodyBusiness: true }), { businessId: 'b2' });
    const missing = resolveActingBusiness({ verifiedBusinessId: null, bodyBusinessId: null, trustBodyBusiness: true });
    assertEquals('status' in missing && missing.status, 401);
});

Deno.test('service callers need the service key or the cron secret', () => {
    assertEquals(isServiceCaller(request({ Authorization: 'Bearer service-key' }), 'service-key', undefined), true);
    assertEquals(isServiceCaller(request({ 'x-cron-secret': 'cron' }), 'service-key', 'cron'), true);
    assertEquals(isServiceCaller(request({ Authorization: 'Bearer anon-key' }), 'service-key', 'cron'), false);
    assertEquals(isServiceCaller(request({ 'x-cron-secret': 'wrong' }), 'service-key', 'cron'), false);
    assertEquals(isServiceCaller(request({ 'x-cron-secret': '' }), 'service-key', ''), false);
    assertEquals(isServiceCaller(request({}), undefined, undefined), false);
});

Deno.test('safeEqual compares exactly', () => {
    assertEquals(safeEqual('abc', 'abc'), true);
    assertEquals(safeEqual('abc', 'abd'), false);
    assertEquals(safeEqual('abc', 'abcd'), false);
});
