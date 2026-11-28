// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { CROP_PRESETS, cropRect, fitWithin, rotatedSize, filterString, clampFilter, isNeutral, isSafeBrandColor, dataUrlBytes } from '../imageEdit.js';

describe('image geometry', () => {
  it('the kiosk preset is square (same as the POS cards)', () => {
    expect(CROP_PRESETS.find((p) => p.id === 'kiosk').ratio).toBe(1);
    expect(CROP_PRESETS.map((p) => p.id)).toEqual(['1:1', '4:3', 'kiosk', 'free']);
    const r = cropRect(1000, 600, CROP_PRESETS.find((p) => p.id === 'kiosk').ratio);
    expect(r.w).toBe(r.h);
  });
  it('crop presets stay inside the image and have the right ratio', () => {
    for (const ratio of [1, 4 / 3, 4 / 5]) {
      for (const [w, h] of [[1000, 600], [600, 1000], [512, 512]]) {
        const r = cropRect(w, h, ratio);
        expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(w + 1e-6); expect(r.y + r.h).toBeLessThanOrEqual(h + 1e-6);
        expect(r.w / r.h).toBeCloseTo(ratio, 5);
      }
    }
  });
  it('free crop keeps the whole image', () => { expect(cropRect(800, 500, null)).toEqual({ x: 0, y: 0, w: 800, h: 500 }); });
  it('zoom shrinks the window and pan is clamped', () => {
    const r = cropRect(1000, 1000, 1, 2, 0, 0);
    expect(r).toEqual({ x: 0, y: 0, w: 500, h: 500 });
    const r2 = cropRect(1000, 1000, 1, 2, 1, 1);
    expect(r2).toEqual({ x: 500, y: 500, w: 500, h: 500 });
  });
  it('output is low-res: never above 512 and never upscaled', () => {
    expect(fitWithin(4000, 3000)).toEqual({ w: 512, h: 384 });
    expect(fitWithin(300, 200)).toEqual({ w: 300, h: 200 });
  });
  it('rotation swaps dimensions only for 90/270', () => {
    expect(rotatedSize(400, 300, 90)).toEqual({ w: 300, h: 400 });
    expect(rotatedSize(400, 300, 180)).toEqual({ w: 400, h: 300 });
    expect(rotatedSize(400, 300, 270)).toEqual({ w: 300, h: 400 });
  });
  it('filters are clamped and neutral detection works', () => {
    expect(filterString({ brightness: 120, contrast: 90, saturation: 300 })).toBe('brightness(120%) contrast(90%) saturate(200%)');
    expect(clampFilter('abc')).toBe(100); expect(clampFilter(-5)).toBe(0);
    expect(isNeutral({})).toBe(true); expect(isNeutral({ contrast: 101 })).toBe(false);
  });
  it('brand color must be a plain hex (no CSS injection)', () => {
    expect(isSafeBrandColor('#f97316')).toBe(true);
    expect(isSafeBrandColor('red; background:url(x)')).toBe(false);
  });
  it('data url size', () => { expect(dataUrlBytes('data:image/webp;base64,AAAA')).toBe(3); });
});
