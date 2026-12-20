import { describe, it, expect, vi } from 'vitest';
import { buildCrashOverlay } from './crashOverlay';

describe('buildCrashOverlay', () => {
    it('shows error text without interpreting it as HTML', () => {
        const payload = '<img src=x onerror="window.__pwned = true">';
        const overlay = buildCrashOverlay(payload, `Error\n    at <script>alert(1)</script>`);

        expect(overlay.querySelector('img')).toBeNull();
        expect(overlay.querySelector('script')).toBeNull();
        expect(overlay.querySelector('p').textContent).toBe(payload);
        expect(overlay.querySelector('pre').textContent).toContain('<script>alert(1)</script>');
    });

    it('reloads through a listener on a black button', () => {
        const onReload = vi.fn();
        const overlay = buildCrashOverlay('boom', '', onReload);
        const button = overlay.querySelector('button');

        expect(overlay.querySelector('pre')).toBeNull();
        expect(button.getAttribute('onclick')).toBeNull();
        expect(button.style.background).toMatch(/#000000|rgb\(0, 0, 0\)/);
        button.click();
        expect(onReload).toHaveBeenCalledTimes(1);
    });
});
