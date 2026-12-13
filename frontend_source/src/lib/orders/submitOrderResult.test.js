import { describe, it, expect } from 'vitest';
import { getSubmitOrderFailure } from './submitOrderResult';

describe('getSubmitOrderFailure', () => {
    it('accepts a saved order (current and legacy RPC payloads)', () => {
        expect(getSubmitOrderFailure({ success: true, order_id: 'o-1', order_number: 12 }, null)).toBeNull();
        expect(getSubmitOrderFailure({ order_id: 'o-1', order_number: 12 }, null)).toBeNull();
    });

    it('treats the RPC soft-failure payload as an error', () => {
        const failure = getSubmitOrderFailure(
            { success: false, error: 'invalid input syntax for type uuid', hint: 'Failed in submit_order_v3' },
            null
        );
        expect(failure).toEqual({
            message: 'invalid input syntax for type uuid',
            details: 'Failed in submit_order_v3',
        });
    });

    it('treats an empty or id-less response as an error', () => {
        expect(getSubmitOrderFailure(null, null)).not.toBeNull();
        expect(getSubmitOrderFailure({ success: true }, null)).not.toBeNull();
    });

    it('passes transport errors through unchanged', () => {
        const error = { message: 'Failed to fetch' };
        expect(getSubmitOrderFailure(null, error)).toBe(error);
    });
});
