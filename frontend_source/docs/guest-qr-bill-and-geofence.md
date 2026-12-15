# Customer page (table QR) — order, bill & pay, safety

Status: implemented in the LAN demo (client + demo mock). Server parts listed at the end are **proposed**, not applied.

## (a) Static table QR → menu, order, waiter approves (already agreed)
`<base_url>/t/<table code>` (printed sticker, never rotates). Phone = menu. Ordering only while the table has an open
visit (`table_sessions`, opened when the host seats / waiter opens). The order is a DRAFT: it goes to the waiter
(live alert), she approves and it becomes a normal POS order → KDS.

## (b) Waiter's per-visit bill QR → bill + pay; token dies with the check
* When the table is open, the host/waiter bar has **`QR לחשבון`**: `<base_url>/t/<code>?s=<session_token>`
  (`src/guest/billLink.js`, token from staff-only RPC `staff_table_guest_link`).
* Scanning it: `TableLanding` stores the token in the browser (`saveGuestToken`) and removes it from the address bar.
  The phone now sees the live bill (`החשבון של השולחן`), pays (full / equal split / by items / tip), and can order.
* When the check closes (paid in full / staff releases / customer leaves) the server stops accepting that token: the
  next poll gets `closed`, the page drops the token and **reverts to the regular view-only menu** (no ordering, no pay).
  A new visit at the same table gets a new token (rotates per table session), so an old photo of the QR is useless.
* Setting `guest_ordering.require_staff_qr = true`: the static sticker never hands out the token (menu only); only the
  waiter's QR unlocks the phone. Default `false` keeps today's behaviour.

## (c) Location check before ordering
Setting `guest_ordering.geofence = { enabled, lat, lng, radius_m }` (radius clamped 20 m – 5 km).
* The page first shows **our own card** ("כדי להזמין מהטלפון צריך לאשר מיקום"); the native browser prompt appears only
  after the guest taps `אישור מיקום` (better acceptance, and no prompt for people only browsing the menu).
* inside (distance ≤ radius + min(accuracy, 75 m)) → ordering on; verdict cached per visit for 10 min.
* denied / unavailable / timeout / outside → the page stays a **view-only menu** with a clear line "אפשר להזמין אצל
  המלצר" and a retry link. Viewing the bill/paying is not blocked by location (paying from the street is harmless).

### Honest limitations
* **Indoor accuracy**: phones indoors often report ±20–100 m (Wi-Fi/cell), sometimes worse; a tight radius produces false
  "outside". Recommend radius 80–150 m around the venue centre; we add the reported accuracy (capped at 75 m).
* **Spoofing**: location is reported by the browser; devtools sensors or mock-location apps fake it trivially. It is a
  deterrent for casual remote ordering, **not** a security boundary. Server-side re-check (proposed) only logs/blocks
  naive abuse.
* **Permissions UX**: some guests deny location; they can still order through the waiter.
* **Real controls** (complementary, already in place): per-visit token that rotates every table session and expires
  when the check closes; optional `require_staff_qr`; every phone order is a draft the waiter must approve; rate limit
  (5 drafts/min/table); one open draft per table.

## Proposed server changes (for Ran's approval — NOT applied)
* `staff_table_guest_link(p_table_id) → { session_token }` — SECURITY DEFINER, staff of the business only.
* `guest_join_table`: if `settings.guest_ordering.require_staff_qr` → never return the token (state `closed`, `needs_staff_qr`).
* `guest_table_state`: include `geofence` from settings (lat/lng/radius only).
* `guest_submit_draft(..., p_lat, p_lng, p_accuracy)`: when a geofence is enabled, reject outside the radius (+ log in
  `guest_rate_events`). Still spoofable; for audit + naive abuse.
* No new tables needed for (b)/(c): `table_sessions.guest_token` already exists in the proposed migration.

## Demo
LAN mock (`scratch/waiter-devices-shoot/mock-supabase.cjs`) implements `staff_table_guest_link`, `require_staff_qr`,
and returns `geofence` in `guest_table_state`.
