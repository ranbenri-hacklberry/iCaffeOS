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
- `p_order_type` is always `dine_in` (what the POS uses), so kiosk orders are regular orders on the KDS. Take-away is flagged only in the customer name: "<name> · קיוסק · לקחת".
- Not done (POS-only extras): client-side stock decrement, loyalty, discounts, offline queue (kiosk shows "please order at the counter" when offline).

## Setup on a device
Log in as the business on the tablet, then open `/kiosk` (exempt from device-mode redirects).

## Translations of menu content
Migration `supabase/migrations/20261128140000_menu_translations_ar_en.sql` (down: `supabase/migrations_down/…down.sql`):
- `item_category.name_en`, `item_category.name_ar` (new, nullable)
- `menu_items.name_ar` (already added by `20261128090000_menu_items_ar_sku_vat`; created here only if missing)
- item English name = existing `menu_items.english_name`; modifier names = `name_en` / `name_ar` keys in the `modifiers` JSONB.

Applied LOCALLY on scarlet-zodiac (:54322) on 2026-11-28 after a full `pg_dump -Fc` (verified by restore into a scratch DB; row counts and a menu_items md5 matched). Not applied to the cloud project.
The kiosk shows the translation when present and falls back to the Hebrew name.

Cloud parity (later, with approval): apply the same migration to cloud BEFORE row sync resumes. `tr_sync_menu_items` (`push_to_remote_worker`) upserts `to_jsonb(NEW)` of menu_items to the remote REST API, so every menu_items column (name_ar, and sku/vat_rate from the earlier migration) must exist remotely first. The migration only adds columns (no row triggers fire, nothing was queued: `sync_queue` count unchanged at 487).
Registered in `supabase_migrations.schema_migrations`? No (applied with psql, same as 20261128090000); register when promoting.

## Screenshots
Mock backend (Playwright request interception, nothing forwarded to 127.0.0.1:54321):
`~/b2b-demos/kiosk-shoot.cjs` against a build served by `~/b2b-demos/static-server.cjs` on 127.0.0.1:4193.

## Menu editor translations
EN + AR fields were added to the menu editor (`/menu-editor` category modal and item edit in `ModifierModal`; also CategoryManager, MenuEditModal, and the iPad EditPanel).

- Item English is stored in `menu_items.english_name` (there is no `menu_items.name_en`).
- Item Arabic is `menu_items.name_ar`. Category English/Arabic are `item_category.name_en` / `name_ar`.
- Empty fields are saved as NULL and the kiosk falls back to the Hebrew name.
- Arabic inputs are `dir=rtl`, English `dir=ltr`.
- No new migration in this change. Saving writes to local scarlet-zodiac through the existing Supabase client.
- `tr_sync_menu_items` is still active (`is_sync_active=true`). A live save on a real menu_item will enqueue a sync row; do not test-write to live items while the queue/cloud must stay untouched.
