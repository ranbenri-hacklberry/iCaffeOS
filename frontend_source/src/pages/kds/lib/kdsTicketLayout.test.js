import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import {
  KDS_CARD_MAX_HEIGHT_PX,
  KDS_CARD_WIDTH_PX,
  KDS_WIDE_CARD_WIDTH_PX,
  estimateKdsCardHeight,
  planKdsTicketLayout,
} from './kdsTicketLayout';

const here = dirname(fileURLToPath(import.meta.url));

describe('planKdsTicketLayout', () => {
  it('keeps a short ticket narrow and fully visible at 368px', () => {
    const plan = planKdsTicketLayout({ itemCount: 3, cardHeight: 368 });
    expect(plan.isWide).toBe(false);
    expect(plan.cardWidth).toBe(KDS_CARD_WIDTH_PX);
    expect(plan.visibleCount).toBe(3);
    expect(plan.hiddenCount).toBe(0);
  });

  it('switches to the 1.5x two-column layout before truncating', () => {
    const plan = planKdsTicketLayout({ itemCount: 5, cardHeight: 368 });
    expect(plan.isWide).toBe(true);
    expect(plan.cardWidth).toBe(KDS_WIDE_CARD_WIDTH_PX);
    expect(plan.cardWidth).toBe(Math.round(KDS_CARD_WIDTH_PX * 1.5));
    expect(plan.columns).toBe(2);
    expect(plan.hiddenCount).toBe(0);
    expect(plan.visibleCount).toBe(5);
    expect(plan.rightCount).toBeGreaterThan(0);
    expect(plan.leftCount).toBeGreaterThan(0);
    expect(plan.rightCount + plan.leftCount).toBe(5);
  });

  it('truncates with a hidden count only after the wide layout is used', () => {
    const plan = planKdsTicketLayout({ itemCount: 8, cardHeight: 368 });
    expect(plan.isWide).toBe(true);
    expect(plan.hiddenCount).toBeGreaterThan(0);
    expect(plan.visibleCount + plan.hiddenCount).toBe(8);
  });

  it('still prefers wide tickets in a short iPad zone and keeps the footer reserved', () => {
    const ipadHeight = estimateKdsCardHeight({ viewportHeight: 768, splitZones: true });
    expect(ipadHeight).toBeLessThan(KDS_CARD_MAX_HEIGHT_PX);
    const plan = planKdsTicketLayout({ itemCount: 5, cardHeight: ipadHeight });
    expect(plan.isWide).toBe(true);
    expect(plan.cardHeight).toBe(ipadHeight);
    expect(plan.visibleCount).toBeGreaterThan(0);
  });

  it('does not widen history tickets; it truncates instead', () => {
    const plan = planKdsTicketLayout({ itemCount: 8, cardHeight: 368, isHistory: true });
    expect(plan.isWide).toBe(false);
    expect(plan.cardWidth).toBe(KDS_CARD_WIDTH_PX);
    expect(plan.hiddenCount).toBeGreaterThan(0);
  });
});

describe('estimateKdsCardHeight', () => {
  it('caps at 368px on a tall desktop and shrinks on 1024x768 iPad split zones', () => {
    expect(estimateKdsCardHeight({ viewportHeight: 1024, splitZones: true })).toBe(KDS_CARD_MAX_HEIGHT_PX);
    expect(estimateKdsCardHeight({ viewportHeight: 768, splitZones: true })).toBeLessThan(KDS_CARD_MAX_HEIGHT_PX);
    expect(estimateKdsCardHeight({ viewportHeight: 820, splitZones: true })).toBeLessThanOrEqual(KDS_CARD_MAX_HEIGHT_PX);
  });
});

describe('source contracts', () => {
  it('OrderCard restores wide two-column layout and no longer hard-locks h-[368px]', () => {
    const src = readFileSync(join(here, '../components/OrderCard.jsx'), 'utf8');
    expect(src).toContain('planKdsTicketLayout');
    expect(src).toContain('isWide');
    expect(src).toMatch(/w-\[465px\]/);
    expect(src).not.toMatch(/w-\[310px\] h-\[368px\]/);
    expect(src).toContain('פריטים נוספים');
  });

  it('desktop/iPad preview header does not use the mobile manager overview title', () => {
    const src = readFileSync(join(here, '../KdsDesktopPreview.jsx'), 'utf8');
    expect(src).not.toContain('מבט-על למנהל');
    expect(src).toContain('kds-ticket-scroll');
  });
});
