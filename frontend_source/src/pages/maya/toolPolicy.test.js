import { describe, it, expect } from 'vitest';
import { isReadOnlySql, reviewMayaToolCall } from './toolPolicy';

describe('isReadOnlySql', () => {
    it('accepts single read-only queries', () => {
        expect(isReadOnlySql('SELECT id, name FROM menu_items WHERE business_id = \'x\'')).toBe(true);
        expect(isReadOnlySql('select count(*), sum(total_amount) from orders;')).toBe(true);
        expect(isReadOnlySql('WITH t AS (SELECT date_trunc(\'day\', created_at) d FROM orders) SELECT d, count(*) FROM t GROUP BY d')).toBe(true);
        expect(isReadOnlySql("SELECT name FROM customers WHERE notes = 'please delete; drop'")).toBe(true);
    });

    it('rejects writes, multiple statements and side-effecting calls', () => {
        expect(isReadOnlySql('DELETE FROM orders')).toBe(false);
        expect(isReadOnlySql('SELECT 1; DROP TABLE orders')).toBe(false);
        expect(isReadOnlySql('WITH x AS (DELETE FROM orders RETURNING *) SELECT * FROM x')).toBe(false);
        expect(isReadOnlySql('SELECT * INTO backup FROM orders')).toBe(false);
        expect(isReadOnlySql('SELECT * FROM orders FOR UPDATE')).toBe(false);
        expect(isReadOnlySql("SELECT submit_order_v3('050', 'x')")).toBe(false);
        expect(isReadOnlySql('SELECT public.purge_everything()')).toBe(false);
        expect(isReadOnlySql('SELECT "submit_order_v3"()')).toBe(false);
        expect(isReadOnlySql('SELECT $$x$$')).toBe(false);
        expect(isReadOnlySql('SELECT 1 -- comment')).toBe(false);
        expect(isReadOnlySql('')).toBe(false);
        expect(isReadOnlySql(undefined)).toBe(false);
    });
});

describe('reviewMayaToolCall', () => {
    it('refuses unknown tools and write SQL', () => {
        expect(reviewMayaToolCall({ tool: 'run_shell', args: {} }, 'b1').allowed).toBe(false);
        expect(reviewMayaToolCall({ tool: 'query_supa', args: { sql: 'UPDATE orders SET is_paid = true' } }, 'b1').allowed).toBe(false);
    });

    it('pins list_inventory to the signed-in business', () => {
        const review = reviewMayaToolCall({ tool: 'list_inventory', args: { business_id: 'someone-else' } }, 'b1');
        expect(review).toMatchObject({ allowed: true, tool: 'list_inventory', args: { business_id: 'b1' } });
        expect(reviewMayaToolCall({ tool: 'list_inventory', args: {} }, null).allowed).toBe(false);
    });

    it('shows the exact SQL in the confirmation text', () => {
        const review = reviewMayaToolCall({ tool: 'query_supa', args: { sql: 'SELECT count(*) FROM orders' } }, 'b1');
        expect(review.allowed).toBe(true);
        expect(review.confirmText).toContain('SELECT count(*) FROM orders');
    });
});
