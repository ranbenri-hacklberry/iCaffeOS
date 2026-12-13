import { describe, it, expect } from 'vitest';
import { escapeHtml, safeUrl } from './safeHtml';

describe('escapeHtml', () => {
    it('escapes markup', () => {
        expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
        expect(escapeHtml(null)).toBe('');
    });
});

describe('safeUrl', () => {
    it('allows normal urls', () => {
        expect(safeUrl('https://x.supabase.co/a.png')).toBe('https://x.supabase.co/a.png');
        expect(safeUrl('/images/a.png')).toBe('/images/a.png');
        expect(safeUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA');
        expect(safeUrl('blob:http://localhost/1')).toBe('blob:http://localhost/1');
    });
    it('blocks script urls', () => {
        for (const u of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'vbscript:x', 'data:text/html,<script>', '', null]) {
            expect(safeUrl(u)).toBeUndefined();
        }
    });
});
