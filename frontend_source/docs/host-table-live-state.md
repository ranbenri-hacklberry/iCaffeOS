# Host screen v3 — live table state, seated guests, order bar

Worktree `icaffeos-waiter-devices` · screen `/tables` · status: demo-ready, **no SQL applied, nothing committed**.

## 1. Table states and what is ON the table (exclusive, one prop set per stage)

| key (sync protocol) | label | derived from | table-top scene (Ran's restaurant flow) |
|---|---|---|---|
| `free` | פנוי | no host entry, no linked order | **empty table** – nothing on it |
| `seated` | הושבו | host seated the party; no order yet (or every item of the linked order was cancelled) | **menus only** (one per guest) |
| `ordered` | הוזמן | an order is linked and **no dish has left the kitchen yet** (`kds.done === 0`) | **set table** – cutlery, napkin, glasses per guest; no food, no menus |
| `eating` | אוכלים | the order has at least one dish out of the kitchen (KDS `ready/completed/shipped`, `kds.done > 0`) | **dishes** (with their cutlery) per guest; no menus |
| `bill` | בתשלום | host/waiter marked "מחכים לחשבון", **or** `הדפס חשבון` was pressed, **or** the KDS order is paid / part-paid | **only the small bill tray** – nothing else |
| `dirty` | פונה | waiter cleared the table (or host pressed `השולחן פונה`); `סודר · השולחן פנוי` frees it | **empty table** (same as free) |

`tableStatus(entry, link, kds)` / `stageOf(...)` in `src/host/hostState.js` decide the stage; `STAGE_PROPS` is the single stage→props
mapping (`free:null, dirty:null, seated:'menu', ordered:'set', eating:'food', bill:'bill'`) and is covered by tests.
The earlier `finished` (empty plates) stage was removed – it is not part of the agreed flow.
Keys `free/seated/bill/dirty` are unchanged so older devices on the LAN keep syncing; `ordered` now means *waiting for food* and the new
`eating` key is the food-out stage (labels: `הוזמן`, `אוכלים`). Typo `הוסבו` → `הושבו`.

**Props are never mixed and always sit on the table top.** `TableProps` (src/floor/IllustratedRoom.jsx) places each prop on the side
of its guest's seat but clamps it to the table's footprint (`propSpot`), so nothing floats beside a table (banquette seats included).
**The base hall render is cleaned** of the plates/cutlery/glasses FLUX baked into the table tops: each table-top rectangle was detected
and repainted with the render's own clean walnut texture (`scratch/waiter-devices-shoot/bar/clean-hall.py` + `fill-hall.py`;
originals kept as `hall.orig.jpg`). New table-top sprites: `public/floor-props/{menu-1,set-1,food-1..3,empty-1,bill-1}.png`.

**People sit on chairs only**: never more people than the table has chairs (a party above capacity shows the chairs that exist).

**Bar room** = a photorealistic top-down render in the same style as the hall (concrete, charcoal counter, plant, warm light), generated
locally with FLUX.2 klein through the floor-setup redraw workflow with the hall render as the style reference
(`scratch/waiter-devices-shoot/bar/gen-bar.mjs`); guests sit on the stools facing the counter.

**No pills or labels on tables.** State = the scene (people + props), legend at the top (icons = the very props). Times, the order and
the table name live in the details bar.

## 1b. One panel at a time (iPad 11" / tablet and up)

The host station is an iPad 11" landscape (~1180×820). The stage is a horizontal track `[details | map | reservations]`
inside the viewport. The map column is a fixed width (`stage − 22rem`) so opening a table does **not** shrink the map.
A 360ms ease-in-out `translate3d` glides the track (disabled under `prefers-reduced-motion`). Default view: map + right
reservations/waitlist. Opening an occupied table reveals the left details bar and hides the right panel; a small
מוזמנים tab (with the booked-reservation count) sits on the right edge and glides back to the list. Phone stays a column.

## 1c. Held tables (reservations)

`HOLD_WINDOW_MIN = 90` (src/host/hostState.js). A **free** table with a booked reservation that starts within the next
90 minutes — or is already due/late and not yet seated — gets a thin, very soft charcoal outline halo (no fill over the table top) and a small reserved tent-card prop (`reservationHoldingTable`). Selecting that reservation strengthens the halo slightly and never dims the rest of the map.
Reservations further than 90 minutes out are unmarked. Tapping a held, not-yet-opened table does **not** open the
details bar: the desk stays/glides on the reservations view and the matching card is selected and scrolled into view.
Once the party is seated, the table behaves like any other occupied table.

## 2. Seated guests on the map

One realistic top-down person per seated guest, sitting on the table's real chairs:
* positions: `floorModel.seatPositions(table)` + the owner's alignment nudge for that table (`artAlignment.hotspot`),
  rotated to face the table; capped at the number of chairs.
* sprites: `public/floor-people/person-1..6.png` — transparent PNGs rendered locally on Max with ComfyUI + FLUX.2 klein
  (same model as the floor illustrations), chroma-keyed. One SVG drop shadow (light from upper-left) is applied outside
  the per-person rotation so the light stays consistent with the room render.
* generator: `scratch/waiter-devices-shoot/people/gen-people.mjs` + `key.py` (re-run to add variations).

## 3. Selecting a party

Clicking a reservation / waiting card selects it (amber ring). If it has a table (reservation with a pre-assigned
table, or a seated reservation), the room is dimmed and **only that table** is highlighted (dashed yellow ring).
Click again, or tap any table, to clear.

## 4. Order bar (other side)

Tapping an occupied table opens `TableOrderBar` on the side opposite the persistent panel (the panel stays on its
list). Styled like the POS order panel (`SmartCart` is a locked file, so its look and the shared modifier helpers are reused):
* seated time and order time (clock time + elapsed)
* every dish: qty badge, modifiers, price, and a kitchen line: `ממתין למטבח` / `בהכנה · נשלח HH:MM` / `יצא מהמטבח HH:MM`
  / `מנה שנייה · ממתינה לשחרור`
* total, **`הדפס חשבון`** (sets the table to בתשלום + a print request every device sees: `billPrintAt`, `billPrints`)
* `QR לחשבון` (per-visit guest QR, see `docs/guest-qr-bill-and-geofence.md`), open order in POS, transfer, `השולחן פונה`, release.

### Data: real vs mocked
* **Real path:** `src/host/tableKds.js` reads the Dexie mirror the KDS writes (`orders`, `order_items`, `menu_items`)
  for the order linked to the table (`waiterTables` link). Polls every 10 s, local only.
* **Per-dish "left the kitchen"**: `order_items` has **no `ready_at`** today. We use `item.ready_at` if it ever exists,
  else `updated_at` of an item in `ready/completed/shipped` (shown with `≈`), else the order's `ready_at`.
* **Demo:** the LAN demo's orders (`o-2`, `o-4`, `o-15`, `o-b2`) are not in Dexie, so the bar falls back to a fixture in
  `localStorage icaffeos.demo.kds.v1.<biz>` seeded by the LAN overlay (tagged `נתוני דמו` in the bar).
* **Print:** `הדפס חשבון` records + syncs the request; it does **not** drive the thermal printer yet
  (`services/printer` hookup = next step, needs a print-station listener).
* Host state (seated / bill / bussed) is still localStorage + LAN broadcast, as before.

## 5. Proposed migrations (for Ran's approval — NOT applied)

1. `order_items.ready_at timestamptz`, `order_items.served_at timestamptz` — set by the KDS when an item is bumped
   ready / marked served. Gives exact per-dish times instead of the `updated_at` approximation.
2. `table_sessions` addendum (on top of `migrations-proposed/20261204190000_host_table_sessions.sql`):
   `bill_printed_at timestamptz`, `bill_print_count int default 0`, `bussed_at timestamptz`; events `bill_printed`, `bussed`.
3. `print_requests (id, business_id, table_session_id, order_id, kind text check (kind in ('bill')), requested_by,
   created_at, printed_at, printer_id)` + RLS by business — the print station consumes it.
4. RPCs (guest QR v3, see the guest doc): `staff_table_guest_link(p_table_id)`, `guest_join_table` honours
   `require_staff_qr`, `guest_table_state` returns `geofence`, `guest_submit_draft(p_lat, p_lng, p_accuracy)`.
