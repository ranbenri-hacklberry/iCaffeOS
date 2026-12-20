import { describe, it, expect, vi, afterEach } from 'vitest';
import { safeExternalUrl, openExternalUrl } from './safeUrl';

describe('safeExternalUrl', () => {
    it('keeps http(s), blob and relative URLs', () => {
        expect(safeExternalUrl('https://cdn.example.com/proof.jpg')).toBe('https://cdn.example.com/proof.jpg');
        expect(safeExternalUrl('http://192.168.1.5:8081/uploads/a.png')).toBe('http://192.168.1.5:8081/uploads/a.png');
        expect(safeExternalUrl('/uploads/a.png')).toBe(`${window.location.origin}/uploads/a.png`);
        expect(safeExternalUrl('blob:https://example.com/123')).toBe('blob:https://example.com/123');
    });

    it('drops script and other schemes', () => {
        expect(safeExternalUrl('javascript:alert(document.cookie)')).toBeNull();
        expect(safeExternalUrl('  JaVaScRiPt:alert(1)')).toBeNull();
        expect(safeExternalUrl('java\tscript:alert(1)')).toBeNull();
        expect(safeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
        expect(safeExternalUrl('vbscript:msgbox(1)')).toBeNull();
        expect(safeExternalUrl('')).toBeNull();
        expect(safeExternalUrl(null)).toBeNull();
        expect(safeExternalUrl({ href: 'https://x' })).toBeNull();
    });
});

describe('openExternalUrl', () => {
    afterEach(() => vi.restoreAllMocks());

    it('opens only safe URLs, without giving the new tab access to this one', () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null);
        openExternalUrl('javascript:alert(1)');
        expect(open).not.toHaveBeenCalled();
        openExternalUrl('https://cdn.example.com/proof.jpg');
        expect(open).toHaveBeenCalledWith('https://cdn.example.com/proof.jpg', '_blank', 'noopener,noreferrer');
    });
});
