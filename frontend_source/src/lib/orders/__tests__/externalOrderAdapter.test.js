import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildExternalOrderPayload, submitExternalOrder, clearExternalOrderCache } from '../externalOrderAdapter';
import { buildKioskOrderPayload } from '@/pages/customer-kiosk/kioskOrder';

describe('externalOrderAdapter.js', () => {
  beforeEach(() => {
    clearExternalOrderCache();
  });

  it('builds the same submit_order_v3 payload keys as kioskOrder.js plus p_metadata', () => {
    const kioskPayload = buildKioskOrderPayload({
      lines: [{ item: { id: 10, name: 'אספרסו', price: 12 }, selectedOptions: [], quantity: 1, unitPrice: 12 }],
      businessId: 'biz-1',
      customerName: 'רני',
      orderType: 'dine_in',
    });

    const extPayload = buildExternalOrderPayload({
      source: 'edge_ocr',
      externalRef: 'ocr-123',
      businessId: 'biz-1',
      lines: [{ item: { id: 10, name: 'אספרסו', price: 12 }, selectedOptions: [], quantity: 1, unitPrice: 12 }],
      customerName: 'רני',
    });

    for (const key of Object.keys(kioskPayload)) {
      expect(extPayload).toHaveProperty(key);
    }
    expect(extPayload.p_metadata).toEqual(
      expect.objectContaining({ source: 'edge_ocr', external_ref: 'ocr-123' })
    );
  });

  it('submits via submit_order_v3 and dedupes repeated externalRef calls', async () => {
    const rpc = vi.fn(async () => ({ data: { success: true, order_id: 'ord-99', order_number: 55 }, error: null }));
    const client = { rpc };

    const first = await submitExternalOrder({
      source: 'edge_ocr',
      externalRef: 'ocr-dup-1',
      businessId: 'biz-1',
      items: [{ menuItemId: 10, name: 'סביח', price: 45, quantity: 1 }],
      supabaseClient: client,
    });
    const second = await submitExternalOrder({
      source: 'edge_ocr',
      externalRef: 'ocr-dup-1',
      businessId: 'biz-1',
      items: [{ menuItemId: 10, name: 'סביח', price: 45, quantity: 1 }],
      supabaseClient: client,
    });

    expect(first.ok).toBe(true);
    expect(first.deduped).toBe(false);
    expect(second.ok).toBe(true);
    expect(second.deduped).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('submit_order_v3', expect.objectContaining({
      p_business_id: 'biz-1',
      p_metadata: expect.objectContaining({ source: 'edge_ocr', external_ref: 'ocr-dup-1' }),
    }));
  });
});
