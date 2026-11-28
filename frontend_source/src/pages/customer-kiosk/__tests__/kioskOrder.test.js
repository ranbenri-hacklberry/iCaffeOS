import { describe, it, expect, vi } from 'vitest';
import {
  normalizeModifierGroups, defaultSelections, toggleSelection, missingRequired,
  toSelectedOptions, addLine, cartTotal, cartCount, buildKioskOrderPayload, submitKioskOrder, kioskCustomerName,
} from '../kioskOrder';
import { localName } from '../kioskI18n';

const burger = {
  id: 1, name: 'סמאש סטיישן', price: 66, kds_routing_logic: 'MADE_TO_ORDER',
  modifiers: [
    { id: 'g-add', name: 'תוספות', type: 'additive', logic: 'A', requirement: 'O', maxSelection: 2,
      items: [{ id: 'egg', name: 'ביצת עין', price: 5 }, { id: 'cheese', name: 'גבינה נוספת', price: 4 }, { id: 'patty', name: 'קציצה', price: 18 }] },
    { id: 'g-done', name: 'מידת עשייה', type: 'replacement', logic: 'R', requirement: 'M', maxSelection: 1,
      items: [{ id: 'mr', name: 'M', price: 0 }, { id: 'wd', name: 'WD', price: 0 }] },
    { id: 'g-sauce', name: 'רוטב', type: 'replacement', logic: 'R', requirement: 'O', maxSelection: 1,
      items: [{ id: 'reg', name: 'רגיל', price: 0, isDefault: true }, { id: 'house', name: 'רוטב הבית', price: 0 }] },
  ],
};

describe('kiosk modifiers', () => {
  const groups = normalizeModifierGroups(burger);
  it('normalizes like the POS modal', () => {
    expect(groups.map((g) => [g.multi, g.required, g.max])).toEqual([[true, false, 2], [false, true, 1], [false, false, 1]]);
  });
  it('applies defaults, enforces max and required', () => {
    let sel = defaultSelections(groups);
    expect(sel['g-sauce']).toEqual(['reg']);
    expect(missingRequired(groups, sel).map((g) => g.id)).toEqual(['g-done']);
    sel = toggleSelection(groups, sel, 'g-add', 'egg');
    sel = toggleSelection(groups, sel, 'g-add', 'cheese');
    sel = toggleSelection(groups, sel, 'g-add', 'patty'); // over max → ignored
    expect(sel['g-add']).toEqual(['egg', 'cheese']);
    sel = toggleSelection(groups, sel, 'g-done', 'wd');
    expect(missingRequired(groups, sel)).toEqual([]);
    const opts = toSelectedOptions(groups, sel);
    // zero-priced "רגיל" is dropped like in the POS
    expect(opts.map((o) => o.valueName)).toEqual(['ביצת עין', 'גבינה נוספת', 'WD']);
  });
});

describe('kiosk cart + payload', () => {
  const groups = normalizeModifierGroups(burger);
  const opts = toSelectedOptions(groups, { 'g-add': ['egg'], 'g-done': ['wd'], 'g-sauce': [] });
  let lines = addLine([], burger, opts, 1);
  lines = addLine(lines, burger, opts, 1); // merges
  lines = addLine(lines, { id: 2, name: 'צ׳יפס', price: 19, kds_routing_logic: 'GRAB_AND_GO' }, [], 1);

  it('merges identical lines and totals', () => {
    expect(lines).toHaveLength(2);
    expect(cartCount(lines)).toBe(3);
    expect(cartTotal(lines)).toBe(71 * 2 + 19);
  });

  it('builds an unpaid pay-at-counter submit_order_v3 payload', () => {
    const p = buildKioskOrderPayload({ lines, businessId: 'biz', customerName: ' דנה ', orderType: 'takeaway', now: 1, rand: () => 0.5 });
    expect(p.p_is_paid).toBe(false);
    expect(p.p_payment_method).toBeNull();
    expect(p.p_edit_mode).toBe(false);
    expect(p.p_business_id).toBe('biz');
    expect(p.p_order_type).toBe('dine_in'); // regular order on the KDS
    expect(p.p_customer_name).toBe('דנה · קיוסק · לקחת');
    expect(p.p_customer_phone.startsWith('GUEST_1_')).toBe(true);
    expect(p.p_final_total).toBe(161);
    const [b, c] = p.p_items;
    expect(b).toMatchObject({ item_id: 1, quantity: 2, price: 71, item_status: 'in_progress', course_stage: 1, order_item_id: null });
    expect(b.mods).toContain('__KDS_OVERRIDE__');
    expect(b.selected_options).toEqual(['ביצת עין', 'WD']);
    expect(c).toMatchObject({ item_id: 2, item_status: 'completed', price: 19 });
  });

  it('submits via the same RPC as the POS', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { order_id: 'o1', order_number: 42 }, error: null });
    const res = await submitKioskOrder({ rpc }, { lines, businessId: 'biz', orderType: 'dine_in' });
    expect(rpc).toHaveBeenCalledWith('submit_order_v3', expect.objectContaining({ p_is_paid: false, p_order_type: 'dine_in' }));
    expect(res).toEqual({ ok: true, orderId: 'o1', orderNumber: 42 });
  });

  it('refuses an empty cart', async () => {
    const rpc = vi.fn();
    expect(await submitKioskOrder({ rpc }, { lines: [] })).toEqual({ ok: false, error: 'empty' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('kiosk naming + translations', () => {
  it('flags take-away only in the customer name', () => {
    expect(kioskCustomerName('', 'dine_in')).toBe('קיוסק');
    expect(kioskCustomerName('', 'takeaway')).toBe('קיוסק · לקחת');
  });
  it('uses translations when present and falls back to Hebrew', () => {
    const cat = { name: 'סמאש', name_he: 'סמאש', name_en: 'Smash', name_ar: 'سماش' };
    expect([localName(cat, 'he'), localName(cat, 'en'), localName(cat, 'ar')]).toEqual(['סמאש', 'Smash', 'سماش']);
    const plain = { name: 'ספיישלים' };
    expect([localName(plain, 'en'), localName(plain, 'ar')]).toEqual(['ספיישלים', 'ספיישלים']);
    expect(localName({ name: 'קלאסי', english_name: 'Classic', name_ar: 'كلاسيك' }, 'en')).toBe('Classic');
    expect(localName({ name: 'קלאסי', english_name: 'Classic', name_ar: 'كلاسيك' }, 'ar')).toBe('كلاسيك');
  });
});
