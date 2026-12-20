// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createRateLimiter } from './rateLimit.js';

describe('createRateLimiter', () => {
    it('allows up to max hits per key inside the window', () => {
        const limiter = createRateLimiter({ max: 3, windowMs: 1000 });
        expect([0, 1, 2, 3].map((t) => limiter.allow('0501234567', t))).toEqual([true, true, true, false]);
        expect(limiter.allow('0509999999', 3)).toBe(true);
    });

    it('frees capacity once old hits leave the window', () => {
        const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
        expect(limiter.allow('k', 0)).toBe(true);
        expect(limiter.allow('k', 500)).toBe(false);
        expect(limiter.allow('k', 1001)).toBe(true);
    });

    it('does not limit requests without a key', () => {
        const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
        expect(limiter.allow(null)).toBe(true);
        expect(limiter.allow(null)).toBe(true);
    });
});
