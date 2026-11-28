# Customer self-service kiosk (`/kiosk`)

Status: local branch `feature/customer-kiosk-2026-11` only. No deploy, no DB changes.

## Flow
attract (dine-in / take-away + language) → menu (categories, square-image cards) → item sheet (modifiers / add-ons, qty)
→ cart (side panel in landscape, bottom bar in portrait) → order summary (optional name, "pay at the counter") → confirmation (order number, auto reset 20s).

- Languages: he / en / ar, RTL/LTR per customer session (kiosk-local strings in `src/pages/customer-kiosk/kioskI18n.js`; does not change the staff UI language). Resets to Hebrew on each new session.
- Idle: 40s with an empty cart on the menu → attract. 60s without a touch → "Still there?" with a 15s countdown → reset.
- Staff exit: long-press the business name (2s) → admin PIN (`PinCodeModal`) → `/mode-selection`.
- Dish names: 16px, two lines reserved, wrap freely, never ellipsized.

## Orders
Same RPC as the POS: `submit_order_v3`, payload built like the POS `prepareItemForBackend` for a new order
(see `kioskOrder.js`, covered by `__tests__/kioskOrder.test.js`).
- `p_is_paid=false`, `p_payment_method=null` → the order appears on the KDS as unpaid and the cashier takes payment there.
- `p_customer_name` = "<name> · קיוסק" (or "קיוסק") so staff can tell kiosk orders apart.
- `p_order_type` = `dine_in` or `takeaway` (free-text column, no constraint).
- Not done (POS-only extras): client-side stock decrement, loyalty, discounts, offline queue (kiosk shows "please order at the counter" when offline).

## Setup on a device
Log in as the business on the tablet, then open `/kiosk` (exempt from device-mode redirects).

## Translations of menu content (needs a migration — NOT applied)
Supported now without schema changes:
- item English name: existing `menu_items.english_name`
- modifier group/value names: `name_en` / `name_ar` keys inside the `menu_items.modifiers` JSONB

Needs columns (proposed, for approval):
```sql
-- restore point first (pg_dump of public.item_category, public.menu_items)
ALTER TABLE public.item_category ADD COLUMN IF NOT EXISTS name_en text;
ALTER TABLE public.item_category ADD COLUMN IF NOT EXISTS name_ar text;
ALTER TABLE public.menu_items    ADD COLUMN IF NOT EXISTS name_ar text;
```
The kiosk already reads `name_en` / `name_ar` when present and falls back to the Hebrew name.
Note: `useMenuItems` and other selects would not need changes (kiosk uses `select('*')`).

## Screenshots
Mock backend (Playwright request interception, nothing forwarded to 127.0.0.1:54321):
`~/b2b-demos/kiosk-shoot.cjs` against a build served by `~/b2b-demos/static-server.cjs` on 127.0.0.1:4193.
