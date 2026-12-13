/**
 * Decide whether a submit_order_v3 call actually saved the order.
 *
 * The RPC wraps its body in `EXCEPTION WHEN OTHERS` and returns
 * `{ success: false, error }` as a normal (HTTP 200) payload, so the absence
 * of a transport error does not mean the order exists.
 *
 * @param {object | null | undefined} result - `data` returned by supabase.rpc
 * @param {object | null | undefined} error - `error` returned by supabase.rpc
 * @returns {{ message: string, details?: string } | null} null when the order was saved
 */
export function getSubmitOrderFailure(result, error) {
    if (error) return error;
    if (!result || result.success === false || !result.order_id) {
        return {
            message: result?.error || 'השרת לא אישר את שמירת ההזמנה',
            details: result?.hint,
        };
    }
    return null;
}
