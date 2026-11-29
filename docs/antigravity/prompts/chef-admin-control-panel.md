# 16 — פאנל שליטה לשף ולמנהל (Chef & Admin Control Panel)

**יעד:** Antigravity (Gemini) · **עדיפות:** P1 · **סיכון:** גבוה (מיגרציה + ניכוי מלאי + KDS). המיגרציה מוכנה בלבד ולא מורצת.

**מה זה:** פאנל נעול ב־PIN לשף/מנהל: עץ מוצר (BOM) בגרמים לכל מנה, ייבוא JSON משף AI חיצוני, תמונת מנה מפורקת (knolling) ותמונת הגשה מ־ComfyUI/FLUX המקומי עם תגיות כמויות חיות, וסנכרון מיידי ל־KDS ולניכוי המלאי.

**לפני הדבקה:** הפרומפט מבוסס על בדיקת הקוד והמסד המקומי ב־29/11/2026 (branch `preview/2026-11-29`, commit `62a7dc3e`). החלטות D1–D5 התקבלו מרני ב־29/11/2026 ומוטמעות בפרומפט (סעיף RESOLVED DECISIONS) — Antigravity לא אמור לעצור עליהן.

---

## Prompt (English, paste into Antigravity)

````
You are working on iCaffeOS (React 18 + Vite + Tailwind + Dexie 4 + Supabase), a Hebrew-first,
RTL, iPad-first café operating system. Build the "Chef & Admin Control Panel" (פאנל שף ומנהל).

Read first, in this order:
1. docs/antigravity/HARD_RULES.md            (non-negotiable; also pasted at the end of this prompt)
2. GUIDELINES_FOR_AI.md                      (do not restyle existing UI)
3. docs/REMOTE_CHEF_ARCHITECTURE.md          (existing, UNAPPLIED chef architecture — align with it, do not fork it)
4. supabase/migrations/20261117120000_remote_chef_architecture.sql   (UNAPPLIED; defines assembly_cards,
   master_recipe_*, tenant_ingredient_maps, inventory_usage_events, staff_can_admin_business, ...)
5. frontend_source/src/types/remoteChef.ts   (AssemblyCardPayload, AssemblyCard — reuse these contracts)
6. frontend_source/src/pages/kds/kds.md      (local-first KDS engine; optimistic UI rules)

Deliver the work as five modules (A–E) in the phase order at the bottom. Each module has acceptance
criteria and tests. Finish each module green before starting the next one. Ran has already answered
decisions D1–D5 (see "RESOLVED DECISIONS" near the end) — implement them as written; do NOT stop to ask
about them again. Stop only for the "Stop conditions".

=====================================================================================================
0. GROUND TRUTH — what exists today (verified on the Studio, 2026-11-29). Do not re-invent these.
=====================================================================================================

Repo layout
- Frontend: frontend_source/ (Vite, tests: `cd frontend_source && npm run test:run` → vitest 4).
- Local Supabase project "scarlet-zodiac": frontend_source/supabase/config.toml.
  Migrations the local CLI uses: frontend_source/supabase/migrations/ (+ migrations_down/ with *.down.sql).
  A second, older folder exists at repo-root supabase/migrations/ (holds the unapplied remote-chef SQL).
  Put NEW migrations in frontend_source/supabase/migrations/ with a matching .down.sql in migrations_down/.
- zod is NOT a dependency yet. Add it to frontend_source/package.json (`npm i zod` inside your worktree only).

Menu / BOM / inventory (Supabase, base schema in supabase/migrations/00000000000000_schema.sql)
- public.menu_items (id integer PK, name, price, category, image_url, kds_routing_logic, business_id uuid, ...)
- public.recipes (id integer PK, menu_item_id integer, instructions text, preparation_quantity real NOT NULL,
  quantity_unit text, task_id integer, business_id uuid)
- public.recipe_ingredients (id integer PK, recipe_id integer NOT NULL, inventory_item_id integer NOT NULL,
  quantity_used numeric NOT NULL, unit_of_measure text NOT NULL, cost_per_unit numeric, created_at)
  → THIS is the BOM that inventory deduction reads today. There is no business_id column on it.
- public.inventory_items (id integer PK, name, category, unit text NOT NULL, current_stock numeric,
  cost_per_unit, low_stock_alert, weight_per_unit numeric, units_per_kg numeric, secondary_unit,
  measurement_note, multiplier_small/medium/large, business_id uuid, last_updated)
- public.optionvalues (inventory_item_id integer, quantity numeric, is_replacement) — modifier stock.
- Order line modifiers live in order_items.mods jsonb; keys used by deduction:
  inventory_item_id, quantity, inhibits_ingredient_id.

Local DB facts (read-only inspection of scarlet-zodiac; re-verify, do not trust blindly)
- recipes: 0 rows. recipe_ingredients: 106 rows across 36 recipe_ids — ALL orphaned (no recipes row),
  so today they never deduct anything.
- recipe_ingredients.unit_of_measure values: 'unit', 'kg', 'גרם', 'יח׳', 'liter', 'מ"ל'.
- inventory_items.unit values: 'יח׳'(260), 'גרם'(114), 'מ"ל'(31), 'ק"ג'(11), 'חבילה', 'קרטון 2',
  'קרטון 300', 'מארז', ...  → units are mixed Hebrew/English and some are packages.
- RLS: ON for menu_items, inventory_items, orders, order_items; OFF for recipes, recipe_ingredients.
- Realtime publication supabase_realtime currently contains `orders` but NOT `order_items` / `menu_items`.
- The remote-chef migration is NOT applied (no master_recipes, no assembly_cards).
- The DEPLOYED local submit_order_v3 does NOT call deduct_inventory_for_order at all (drift vs repo).

Inventory deduction (today)
- public.deduct_inventory_for_order(p_order_id uuid, p_business_id uuid) — latest body in
  frontend_source/supabase/migrations/20260301202901_inventory_jsonb_debug.sql.
  It loops order_items (item_status != 'cancelled'), deducts modifier stock from mods[].inventory_item_id,
  collects inhibits_ingredient_id, then deducts recipe_ingredients.quantity_used × oi.quantity via
  `JOIN recipes r ON r.menu_item_id = oi.menu_item_id`. No unit conversion. NOT idempotent.
- Callers: submit_order_v3 in
  20260215180000_fix_inventory_decrement.sql (only when NOT p_edit_mode),
  20260316181000_fix_order_update_logic.sql,
  20260621083000_fix_submit_order_v3_inventory_deduction.sql,
  20260712200500_fundamental_auto_complete_logic.sql (latest repo version; calls it UNCONDITIONALLY,
  so an edit re-deducts every line → double deduction).
- The remote-chef SQL warns that a file "99999999_all_functions_sync.sql" redefines deduct; that file is
  not in the repo. Treat the deployed function body as the source of truth: read it with
  `select pg_get_functiondef('public.submit_order_v3'::regproc)` (read-only) before you write SQL.

Order creation paths (all go through the same RPC)
- POS: frontend_source/src/pages/menu-ordering-interface/index.jsx (~L2301 builds payload,
  ~L2399 `supabase.rpc('submit_order_v3', orderPayload)`; comment at ~L2544 says DB deducts atomically).
- Offline replay: frontend_source/src/services/offlineQueue.js (~L345) → submit_order_v3.
- Store helper: frontend_source/src/core/store.js (~L281).
- Customer kiosk: frontend_source/src/pages/customer-kiosk/kioskOrder.js (~L197) (+ __tests__/kioskOrder.test.js).
- Edge OCR ORDER path: DOES NOT EXIST. OCR today is invoice-only:
  src/services/ocrService.js (processInvoiceOCR → backend /api/ocr/process-upload),
  src/hooks/useInvoiceOCR.js, src/pages/ipad_inventory/hooks/useInvoiceOCR.ts.
  Visual product recognition exists separately: frontend_source/supabase/migrations/20260523180000_product_recognition.sql
  (product_vectors, pgvector). Module E defines the adapter an Edge OCR order source must use.

KDS
- Board: frontend_source/src/pages/kds/index.jsx (also mounted at /kds and /mobile-kds in src/Routes.jsx ~L304/L321).
- Card: src/pages/kds/components/OrderCard.jsx (memo; items keyed by item.menuItemId ~L286). DO NOT RESTYLE.
- Mobile manager overview: src/pages/kds/components/KdsMobileManagerOverview.jsx (+ .test.jsx),
  previews: src/pages/kds/KdsDesktopPreview.jsx, KdsMobileOverviewPreview.jsx, src/kds-mobile-preview-entry.jsx.
- Manager KDS: src/components/manager/ManagerKDS.jsx (realtime channel `kds-manager-${business_id}` ~L505).
- Engine: src/pages/kds/hooks/useKDSDataLocal.js (channel `kds-local-sync-${businessId}` ~L108 on
  orders/order_items/menu_items, writes into Dexie), useIsMobileKds.js.
- Home live preview: src/hooks/useKdsLiveOrders.js (channel `home-kds-live-${businessId}`).
- Sync service: src/services/syncService.js (SYNC_CONFIG L20, syncTable L134 bulkPut no wipe,
  subscribeToAllChanges L1028 — default tables include a legacy 'ingredients').

Dexie
- src/db/database.js: `new Dexie('KDSDatabase')`, last declared version is 27 (L533). Stores include
  menu_items, inventory_items ('id, business_id, item_name, current_stock, updated_at'), cached_images
  ('url, cached_at'), offline_queue_v3, recurring_tasks, prepared_items_inventory. No recipes/BOM stores.
- REMOTE_CHEF_ARCHITECTURE.md reserves version 28 for assembly_cards / prep_* stores.

Manager gate (PIN / sudo)
- Home: src/pages/login/HierarchicalDashboard.jsx — strings t.menu 'עריכת תפריט', t.advanced 'מידע מתקדם';
  `adminLock = !isAdmin && !isElevated ? <Lock size={12}/> : null` (~L313);
  `handleAdminFeature(route, featureName, modeName)` (~L263) opens PinCodeModal when not admin/elevated;
  `handlePinSuccess` (~L272) calls `beginElevation({ elevationToken, elevationExpiresAt, employee })`.
  Tiles: HomeActionCard / HomeAdminRow from src/components/HomeStationTile.jsx (prop `lock`).
- src/components/PinCodeModal.jsx ({ isOpen, onClose, onSuccess, featureName }; PIN, passkey, face, QR).
- src/context/ManagerElevationContext.jsx → useManagerElevation(): { isElevated, employee, beginElevation,
  endElevation, refreshElevation }  (+ ManagerElevationContext.test.jsx).
- src/lib/managerElevation.js (validateElevationToken → RPC validate_manager_elevation(p_token, p_device_id)),
  src/lib/managerStepUp.js, src/lib/managerApproval.js, src/lib/pinAuth.js (verifyManagerPinSecure).
- SQL: frontend_source/supabase/migrations/20261129060000_pin_security_qr_and_elevation.sql
  (manager_elevation_sessions, validate_manager_elevation, _is_manager_access_level → admin|manager|owner).
- src/lib/appVisibility.js: isOwnerOrAdmin, isManagerEmployee, isAppVisibleForUser.
- GAP: /menu-editor and /data-manager-interface are only <ProtectedRoute> in src/Routes.jsx (~L398, ~L445);
  the PIN lock is enforced on the home tile, not on the route. Your new route must be guarded on the route.
- Main manager menu: src/pages/data-manager-interface/index.jsx (tabs: 'orders', 'reports', 'settings';
  ?tab= query param) with src/components/manager/ManagerHeader.jsx.

Existing recipe editor (reuse, don't duplicate)
- src/components/manager/menu-editor/hooks/useRecipe.js (loads recipes→recipe_ingredients, maps to
  { inventory_item_id, name, quantity, unit, price, subtotal }; saveRecipe(menuItemId, components, deletedIds)).
- src/components/manager/menu-editor/sections/RecipeSection.jsx (213 lines; currently not mounted anywhere).
- Menu editor route /menu-editor → src/pages/mobile-menu-editor/index.jsx; iPad editor: src/pages/ipad-menu-editor/.
- Inventory UI using weight_per_unit: src/components/manager/InventoryScreen.jsx.

Local image generation (ComfyUI / FLUX) — the ONLY path you may use
- ComfyUI listens on 127.0.0.1:8188 (loopback only, shared with other tools).
- Gateway: services/menu-import (node server.mjs → 127.0.0.1:8799; README.md; tests: node --test test/*.test.mjs).
  - services/menu-import/images.mjs: buildWorkflow({prompt,width,height,steps=4,seed}) — FLUX.2 klein 9B Q8 GGUF
    (UnetLoaderGGUF flux-2-klein-9b-Q8_0.gguf, CLIPLoader qwen3-8b-heretic_fp8_e4m3fn type flux2, VAELoader
    flux2-vae, EmptyFlux2LatentImage, Flux2Scheduler, KSamplerSelect euler, BasicGuider,
    SamplerCustomAdvanced, VAEDecode, PreviewImage); IMAGE_SIZES {'1:1':512², '4:3':512×384, '3:4':384×512,
    '1:1-small':384²}; buildImagePrompt({phrase, style:'studio'|'plain'|'rustic', extra});
    createImageQueue(...) single-job queue, per-job timeout, own-prompt_id cancel, waits when ComfyUI is busy,
    POST /free after idle.
  - Routes: POST /api/menu-import/image → GET /image/:id, GET /image/:id/file (PNG), POST /image/:id/cancel.
    POST requires header `X-iCaffeOS-MenuImport: 1`. Server refuses ports 4028/4177/3001/8797/8798.
  - Frontend client: src/lib/menuImport/aiClient.js (BASE '/api/menu-import', health, startImage,
    imageStatus, cancelImage, imageUrl, generateImage({...},{onStatus,signal,pollMs,maxWaitMs})).
  - Vite proxy: frontend_source/vite.config.mjs (~L226) '/api/menu-import' → 127.0.0.1:8799.
- How menu images are stored today: src/pages/mobile-menu-editor/index.jsx saveItemImage (~L59) writes the
  ImageEditor's low-res export (src/components/menu-image-editor/ImageEditor.jsx, exportLowRes(...,512))
  as a data URL into menu_items.image_url. Legacy upload path: src/components/manager/MenuEditModal.jsx
  (~L1409) supabase.storage.from('menu-images'). Old bridge in frontend_source/backend_server.js (~L6339,
  COMFYUI_URL) and root generate_menu_images.py are legacy — do NOT use them.

Design language (reuse; do not invent new styles)
- Tailwind: frontend_source/tailwind.config.js (tailwind.config.cjs is a duplicate — keep both in sync if you
  touch one; prefer not to touch). Tokens: colors primary/accent = var(--color-primary) (#F97316,
  src/styles/tailwind.css L25), accent-soft/strong/line, kds.ontime/delayed/late/ready; font Heebo;
  radius kiosk 8px, facelift 12px, facelift-lg 16px, facelift-xl 24px; shadows facelift
  (0 1px 2px rgba(15,23,42,.05), 0 1px 3px rgba(15,23,42,.07)) and facelift-lg; min-h/min-w touch 44px.
- Card style used on the home screen (HomeStationTile.jsx ~L240): `rounded-2xl bg-white border
  border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,.05)]`; STATION_TONES palettes pos/kds/music/cockpit
  (e.g. kds iconBg bg-[#D5E5DE] iconFg text-[#4F7A6A] chip `bg-white text-[#3F5C52] border-[#C9DBD3]`;
  pos chip `text-[#6B5344] border-[#E8D5C4]`); cream button `bg-white border-[#E8DFD2] text-[#8A7E70]
  hover:bg-[#F7F1E8]`, mint button `bg-[#F3F7F4] border-[#C9DBD3] text-[#4F7A6A]`; accent badge #C26A4E.
- Shared primitives: src/components/ui/{Button,Input,Select,Checkbox,ConfirmationModal,SmartStepper}.jsx,
  icons lucide-react, motion framer-motion (whileTap scale 0.95 pattern).
- i18n: wrap every new UI string in tr() from '@/lib/i18n/tr' (uiDir() for direction). Hebrew is the source.

=====================================================================================================
REQUIREMENTS FROM RAN (all mandatory, verbatim in meaning)
=====================================================================================================
R1 Permissions/entry: connect the panel to the main manager menu under manager/chef permission, locked with
   PIN/sudo exactly like the lock icon on the home screen tiles ('עריכת תפריט' / 'מידע מתקדם').
R2 Product tree / ingredients / quantities (BOM — Micro-Gram Architecture): an edit UI per menu dish to add,
   edit or remove raw ingredients and set exact quantities in grams/units, connected to the existing
   Dexie.js / Supabase inventory schema. BYO-AI smart import: button 'העתק תבנית לשף AI' copies a structured
   prompt to the clipboard; button 'הדבק JSON וטען מנה' ingests the JSON from the chef's external model
   (dish name, ingredients + grams, prep steps, English visual prompt).
R3 Deconstructed plating visualization: connect to the local ComfyUI/FLUX server to generate a deconstructed
   flat-lay knolling image (every component laid out separately, aesthetically and clearly, on a clean
   stainless-steel or wood surface) plus a final plated image. Interactive quantity callouts overlay: next to
   each component a label with the ingredient name and exact quantity (e.g. 'טחינה גולמית — 60 גרם',
   'עלי רוקט — 25 גרם') pulled live from the BOM, so editing a quantity in the table updates the label
   without regenerating the image.
R4 Instant KDS sync: saving in the chef panel updates, in real time, the KDS prep/visual card for the line
   cook and the checker, and the automatic inventory deduction on every new order, whether it comes from
   the POS or from Edge OCR.
R5 Keep the existing clean iCaffeOS design language (tokens/components listed above).

=====================================================================================================
MODULE A — Data schema
=====================================================================================================
Files
- frontend_source/supabase/migrations/20261130090000_chef_panel_bom.sql            (NEW, UNAPPLIED)
- frontend_source/supabase/migrations_down/20261130090000_chef_panel_bom.down.sql  (NEW)
- frontend_source/src/db/database.js  (Dexie version 28)
- frontend_source/src/types/chefPanel.ts (NEW) + extend src/types/remoteChef.ts (additive only)
- docs/antigravity/chef-panel-schema.md (NEW: ERD, decisions, "UNAPPLIED" banner, apply/rollback steps)

Principles
- Extend the tenant BOM that deduction already reads (recipes + recipe_ingredients). Do NOT create a
  parallel BOM. Stay compatible with the unapplied remote-chef layer: when master_* is applied later,
  push_master_recipe_to_tenant writes into the same recipe_ingredients rows.
- Micro-gram architecture: store every line in a base unit with milligram precision:
  `qty_base numeric(12,3)` + `base_unit text CHECK (base_unit IN ('g','ml','unit'))`.
  The legacy `quantity_used` stays as the STOCK-unit amount (what deduction subtracts) and is derived by a
  trigger from qty_base, so old readers keep working.
- Idempotent everything (CREATE … IF NOT EXISTS, ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE,
  DROP TRIGGER IF EXISTS). The down file reverses every object you add and nothing else.
- No UPDATE/DELETE of existing rows in the migration (no backfill, no orphan cleanup). Per D2 the 106
  orphaned recipe_ingredients rows stay exactly as they are (no script touches them); recipes are rebuilt
  from scratch in the new editor. Do not write a backfill script.

Schema changes
1. public.recipe_ingredients — add:
   business_id uuid REFERENCES businesses(id); qty_base numeric(12,3) CHECK (qty_base >= 0);
   base_unit text CHECK (base_unit IN ('g','ml','unit')); yield_percent numeric(5,2) CHECK (NULL OR 0<x<=100);
   waste_percent numeric(5,2) CHECK (NULL OR 0<=x<100); is_optional boolean NOT NULL DEFAULT false;
   sort_order integer NOT NULL DEFAULT 0; display_name_he text; prep_note text;
   updated_at timestamptz NOT NULL DEFAULT now(); updated_by uuid REFERENCES employees(id).
   Index (recipe_id, sort_order). Unique (recipe_id, inventory_item_id) only if no duplicates exist — check
   read-only first; if duplicates exist, skip the unique index and document it.
2. public.inventory_items — add: base_unit text CHECK (IN ('g','ml','unit')); base_per_stock_unit numeric(14,4)
   (how many g/ml/units one current_stock unit is; e.g. 'ק"ג' → 1000 g, 'קרטון 300' → 300 unit).
   Nullable; the UI asks for it when it cannot be inferred.
3. public.recipes — add: updated_at timestamptz DEFAULT now(); bom_version integer NOT NULL DEFAULT 1;
   yield_percent numeric(5,2); visual_prompt_en text; source text CHECK (source IN ('manual','byo_ai','master_push'))
   DEFAULT 'manual'. Note preparation_quantity is NOT NULL → inserts must set 1.
4. NEW public.recipe_steps (id uuid PK, business_id uuid NOT NULL, recipe_id integer NOT NULL REFERENCES
   recipes(id) ON DELETE CASCADE, phase text CHECK IN ('prep','assembly'), step_order int, title text,
   instruction text NOT NULL, quantity_grams numeric(12,3), duration_seconds int, UNIQUE(recipe_id, phase, step_order)).
   Same shape as master_sop_steps so a later push maps 1:1.
5. NEW public.dish_visuals (id uuid PK, business_id uuid NOT NULL, menu_item_id integer NOT NULL REFERENCES
   menu_items(id) ON DELETE CASCADE, kind text CHECK IN ('knolling','plated'), image_url text NOT NULL,
   width int, height int, prompt text, seed bigint, workflow_hash text, layout text CHECK IN ('grid','free'),
   grid_cols int, grid_rows int, surface text CHECK IN ('stainless','wood'), is_current boolean DEFAULT true,
   created_by uuid, created_at timestamptz DEFAULT now()). Partial unique index
   (menu_item_id, kind) WHERE is_current.
6. NEW public.dish_visual_anchors (id uuid PK, visual_id uuid NOT NULL REFERENCES dish_visuals(id) ON DELETE
   CASCADE, recipe_ingredient_id integer NOT NULL REFERENCES recipe_ingredients(id) ON DELETE CASCADE,
   x numeric(6,5) CHECK (x BETWEEN 0 AND 1), y numeric(6,5) CHECK (y BETWEEN 0 AND 1),
   label_side text CHECK IN ('start','end','top','bottom') DEFAULT 'end',
   placement text CHECK IN ('manual','grid','auto') DEFAULT 'grid', hidden boolean DEFAULT false,
   updated_at timestamptz DEFAULT now(), UNIQUE (visual_id, recipe_ingredient_id)).
   Anchors are per visual (a new image = new positions) and reference the BOM line, never a copy of its
   quantity — that is what makes labels live.
7. assembly_cards — CREATE TABLE IF NOT EXISTS with EXACTLY the column set of
   supabase/migrations/20261117120000_remote_chef_architecture.sql (id, business_id, menu_item_id UNIQUE,
   master_recipe_id, master_version_id, version_no, target_prep_seconds, plating_media_url, card jsonb,
   updated_at). If master_* tables do not exist yet, create the two FK columns WITHOUT the FK constraint and
   add the constraints in the remote-chef migration later (document this). Add to supabase_realtime
   publication with the same DO-block guard the remote-chef migration uses.
8. NEW public.inventory_deductions (net ledger for idempotent deduction, see Module E): id bigserial,
   business_id uuid NOT NULL, order_id uuid NOT NULL, order_item_id uuid NOT NULL, inventory_item_id integer
   NOT NULL, source text CHECK IN ('recipe','modifier'), qty_stock_net numeric NOT NULL, qty_base numeric(12,3),
   base_unit text, bom_version int, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
   UNIQUE (order_item_id, inventory_item_id, source).
   NEW public.inventory_deduction_events (append-only audit): id bigserial, business_id uuid, order_id uuid,
   order_item_id uuid, inventory_item_id integer, source text, delta_stock numeric NOT NULL,
   reason text CHECK IN ('new','edit','cancel','bom_unresolved'), created_at timestamptz DEFAULT now().
9. Helpers:
   - public.to_stock_units(p_qty_base numeric, p_base_unit text, p_inventory_item_id integer) RETURNS numeric
     STABLE: uses inventory_items.base_per_stock_unit, else infers from unit text:
     'גרם'|'g'|'gr' → 1 g; 'ק"ג'|'קג'|'kg' → 1000 g; 'מ"ל'|'ml' → 1 ml; 'ליטר'|'liter'|'l' → 1000 ml;
     'יח׳'|'יח'|'unit'|'units' → 1 unit; else weight_per_unit (g) / units_per_kg; else NULL.
     Never converts ml↔g. NULL means "unresolved" — the save RPC must reject it.
   - BEFORE INSERT/UPDATE trigger on recipe_ingredients: when qty_base IS NOT NULL set
     quantity_used = to_stock_units(...) and unit_of_measure = inventory_items.unit; bump recipes.bom_version
     and updated_at (statement-level or via the RPC — choose one, document why).
   - public.can_edit_bom(p_business_id uuid) RETURNS boolean SECURITY DEFINER: true for super admin or an
     employee of that business whose `_is_manager_access_level(access_level)` OR is_admin. Per D1 there is
     NO chef role: do not add a 'chef' access_level and do not change _is_manager_access_level.
     Do NOT use current_user_business_id() (falls back to a pilot UUID).
10. RLS by business_id from the start (D4) — on the recipe tables AND the new tables:
   recipes, recipe_ingredients, recipe_steps, dish_visuals, dish_visual_anchors, inventory_deductions,
   inventory_deduction_events, assembly_cards. ENABLE ROW LEVEL SECURITY on each.
   - recipe_ingredients gets its own business_id (added above). A BEFORE INSERT/UPDATE trigger sets
     NEW.business_id from recipes.business_id and rejects a mismatch. Existing rows are NOT updated (D2):
     the 106 orphans keep business_id NULL and so become invisible to every non-service caller.
   - Define public.chef_panel_is_member(p_business_id uuid) (SECURITY DEFINER, employees.auth_user_id =
     auth.uid() AND business_id = p_business_id, or super admin) if staff_is_member does not exist yet.
   - SELECT policy (authenticated): chef_panel_is_member(business_id). Write policies
     (INSERT/UPDATE/DELETE, authenticated): can_edit_bom(business_id) with WITH CHECK on business_id.
     The new editor still writes only through the save_dish_* RPCs; the write policies exist so the
     legacy editors keep working for a signed-in manager.
   - Deduction (deduct_inventory_for_order_v2) and rebuild_assembly_card are SECURITY DEFINER, so they are
     not blocked by RLS. KDS tablets read cards via get_assembly_cards_for_sync (anon rule as documented).
   - Legacy direct readers/writers that must keep working under RLS — audit and fix each, with a test:
       src/pages/menu-ordering-interface/index.jsx (~L2440 reads recipe_ingredients in the POS),
       src/pages/menu-ordering-interface/components/ModifierModal.jsx (~L1177, L1391 reads; L1422–L1573
         reads/writes recipes + recipe_ingredients),
       src/components/manager/MenuEditModal.jsx (~L568–L575 reads; L1111–L1287 writes),
       src/components/manager/menu-editor/hooks/useRecipe.js (reads/writes).
     POS/kiosk read sites (which may run without a user JWT) switch to a new SECURITY DEFINER RPC
     get_recipe_lines_for_menu_item(p_business_id uuid, p_menu_item_id integer) — same anon rule as
     get_assembly_cards_for_sync (if auth.uid() is present require membership), returning only
     inventory_item_id, qty_base, base_unit, quantity_used, unit_of_measure (no costs). Manager write sites
     switch to save_dish_bom where practical; otherwise they rely on the manager write policy.
   - Do NOT change RLS on orders/order_items/menu_items/inventory_items in this migration.
11. RPCs (SECURITY DEFINER, SET search_path = public, GRANT to authenticated; anon only where stated):
   - save_dish_bom(p_business_id uuid, p_menu_item_id integer, p_payload jsonb, p_expected_bom_version int,
     p_elevation_token text DEFAULT NULL) RETURNS jsonb
     Auth: can_edit_bom(p_business_id) OR validate_manager_elevation(p_elevation_token, device) is valid for
     that business. Optimistic concurrency: reject with code 'stale_bom' if recipes.bom_version <>
     p_expected_bom_version. Upserts recipes (preparation_quantity = 1 on insert), replaces
     recipe_ingredients/recipe_steps for that recipe in ONE transaction, rebuilds the assembly_cards row,
     returns { recipe_id, bom_version, card }.
   - save_dish_visual(p_business_id, p_menu_item_id, p_kind, p_image_url, p_meta jsonb, p_anchors jsonb,
     p_elevation_token) and save_dish_anchors(p_visual_id, p_anchors jsonb, p_elevation_token): same auth;
     both rebuild assembly_cards.
   - rebuild_assembly_card(p_menu_item_id integer) internal: builds card jsonb = AssemblyCardPayload
     (+ new optional fields below) from recipes/recipe_ingredients/recipe_steps/dish_visuals/anchors.
   - get_assembly_cards_for_sync(p_business_id uuid): same contract and anon grant rule as in
     REMOTE_CHEF_ARCHITECTURE.md (if auth.uid() is present require membership). CREATE OR REPLACE with the
     identical signature so the remote-chef migration can replace it later without breaking callers.
12. Card payload additions (additive, optional, typed in src/types/chefPanel.ts and remoteChef.ts):
   AssemblyCardIngredient += { recipe_ingredient_id, inventory_item_id, display_name_he, qty_base, base_unit,
   is_optional, sort_order, prep_note }
   AssemblyCardPayload += { bom_version, visuals: { knolling?: VisualRef, plated?: VisualRef } }
   VisualRef = { id, image_url, width, height, layout, grid_cols, grid_rows,
                 anchors: Array<{ recipe_ingredient_id, x, y, label_side, hidden }> }
   (plating_media_url keeps pointing to the plated image for old readers.)

Dexie (src/db/database.js)
- db.version(28): copy EVERY store line from version 27 verbatim, then add
  assembly_cards: 'id, business_id, menu_item_id, updated_at'
  (exactly the key path REMOTE_CHEF_ARCHITECTURE.md reserves; prep_* stores are NOT part of this task —
  if you add them, use the doc's exact definitions). Export the new table in the destructuring export.
- Do not drop offline_queue_v3. Do not add recipes/recipe_ingredients to Dexie (KDS reads cards only).
  The editor reads/writes Supabase directly; it may cache the last loaded BOM in memory only.

Units module (frontend, mirrors SQL)
- src/lib/bom/units.ts: normalizeUnit(text) → 'g'|'ml'|'unit'|null (same table as to_stock_units),
  toStock(qtyBase, baseUnit, inventoryItem) → number|null, formatQtyHe(qty, unit) → '60 גרם' | '250 מ״ל' |
  '2 יח׳' (≤3 decimals, trailing zeros stripped, no kg auto-conversion in labels unless qty ≥ 1000 and
  setting enabled), costOfLine(...).

Acceptance criteria (A)
- Migration file + down file exist, are idempotent, and were syntax-checked WITHOUT applying:
  run them inside a throwaway DB only (e.g. `docker run --rm postgres:15` on a random 127.0.0.1 port with
  the base schema loaded) — never against scarlet-zodiac, never cloud. Attach the dry-run log.
- docs/antigravity/chef-panel-schema.md starts with "UNAPPLIED — needs Ran's approval + backup".
- Dexie v28 opens on a v27 database without data loss (test).
- No change to existing rows. RLS is ON for recipes, recipe_ingredients and every new table, scoped by
  business_id; RLS on orders/order_items/menu_items/inventory_items is unchanged.
- The POS still opens ModifierModal and submits orders for a signed-in cashier AND for an anon kiosk
  session after the migration (recipe reads go through get_recipe_lines_for_menu_item).
Tests (A)
- src/lib/bom/__tests__/units.test.ts: every unit string listed in "Local DB facts", package units → null
  without base_per_stock_unit, ml↔g never converts, formatting/rounding.
- src/db/__tests__/dexieV28.test.js (fake-indexeddb): open v27 → seed → upgrade to v28 → data intact,
  assembly_cards store exists.
- SQL tests in the throwaway DB (scripts/chef-panel/sql-tests/*.sql, plain asserts with DO $$ … RAISE):
  to_stock_units table, trigger derives quantity_used, save_dish_bom stale_bom; RLS: business A cannot
  read or write business B's recipes / recipe_ingredients / dish_visuals; a non-manager member can read
  but not write; orphan rows (business_id NULL) are invisible; get_recipe_lines_for_menu_item works for
  anon and rejects a signed-in user of another business.

=====================================================================================================
MODULE B — BOM editor UI + BYO-AI JSON import
=====================================================================================================
Entry & permissions (R1)
- New route `/chef-panel` (and `/chef-panel/:menuItemId`) in src/Routes.jsx wrapped by a NEW
  `<RequireManagerElevation featureName={tr('פאנל שף')}>` guard (src/components/RequireManagerElevation.jsx):
  renders children if isOwnerOrAdmin(currentUser) || useManagerElevation().isElevated — the same rule as
  HierarchicalDashboard's `isAdmin || isElevated` (D1: admin/manager/owner only, no chef role; the guard is on the
  ROUTE itself, so typing /chef-panel or /chef-panel/:id directly is also locked);
  otherwise renders PinCodeModal and on success calls beginElevation exactly like
  HierarchicalDashboard.handlePinSuccess (reuse the logic; extract a small shared hook
  `useAdminFeatureGate()` if needed — do not change HierarchicalDashboard behaviour).
- Home entry: add a HomeActionCard/HomeAdminRow "פאנל שף" (subtitle "עץ מוצר, כמויות והמחשה") with
  `lock={adminLock}` and `onClick={() => handleAdminFeature('/chef-panel', t.chef, 'chef-panel')}`, icon
  lucide `ChefHat`, tone 'pos'. Visibility via isAppVisible('chef-panel') → add the id where app ids are
  listed in appVisibility / owner settings. HierarchicalDashboard.jsx / HomeStationTile.jsx change often
  (latest home fixes are in commit 62a7dc3e); keep your diff to them minimal and additive so Ran can merge.
- Main manager menu: add tab id 'chef' ("פאנל שף") to src/pages/data-manager-interface/index.jsx /
  ManagerHeader.jsx that renders the same panel (lazy import). Same guard.
- Server side, every write goes through save_dish_* RPCs, passing the elevation token from
  readStoredElevation() when the user is not a full admin.

Screens (iPad-first, RTL, existing card style)
- src/pages/chef-panel/index.jsx — two-pane on ≥ md (768): start pane = dish list (search, category chips
  using STATION_TONES chip style, badges: "אין עץ מוצר", "יחידה לא מזוהה", "חסרה תמונה מפורקת");
  end pane = DishEditor. On phones (<768) list → editor drill-down with a back button. Touch targets ≥ 44px.
- src/pages/chef-panel/DishEditor.jsx — sections (each a `rounded-2xl bg-white border border-slate-200/90
  shadow-facelift` card): 1) header (dish name, image_url thumb, bom_version, food cost %),
  2) BomTable, 3) PrepSteps, 4) Visuals (Module C/D), 5) sticky save bar (שמור / בטל / "שונה, לא נשמר").
- src/pages/chef-panel/BomTable.jsx — reuse/extend useRecipe.js (do not fork it; add qty_base/base_unit/
  yield/waste/optional/sort_order support and switch the save path to save_dish_bom). Columns: drag handle,
  ingredient (searchable Select over inventory_items of this business), quantity (numeric keypad,
  step 0.1 g; SmartStepper ±1/±5/±10), unit (g/ml/unit, defaulted from inventory base unit), yield %,
  waste %, optional toggle, line cost, delete. Inline errors for unresolved units with an
  "הגדר המרה" mini-form that writes inventory_items.base_per_stock_unit (via an RPC, same auth).
  Totals row: total grams, total cost, cost % of menu price.
- Live preview: every quantity change updates the overlay labels in the Visuals section immediately from
  local state (no network), and from the saved card for KDS after save (Module E).
- Unsaved-changes guard on route leave.

BYO-AI import (R2) — src/lib/chefPanel/byoAi.ts + src/pages/chef-panel/ByoAiImport.jsx
- Button 'העתק תבנית לשף AI': navigator.clipboard.writeText(buildChefAiTemplate(context)) with fallback
  (hidden textarea + execCommand('copy')) and a toast "התבנית הועתקה". context = dish name (if editing),
  category, the business's inventory names (max 300, names only — no prices, no stock, no supplier data),
  allowed units.
- Button 'הדבק JSON וטען מנה': opens a sheet with a textarea (+ "הדבק מהלוח" using clipboard.readText when
  permitted). Parse → extract the first JSON object even if wrapped in ```json fences or prose → zod
  validate → show errors in Hebrew with the JSON path → matching review step → apply to the editor as an
  UNSAVED draft (never auto-saves).
- JSON contract v1 (export the zod schema as ChefDishImportV1; also emit JSON Schema in
  docs/antigravity/chef-dish-import.schema.json via zod-to-json-schema or by hand):
  {
    "schema": "icaffeos.chef_dish.v1",
    "dish_name_he": "string, 1..80",
    "dish_name_en": "string, 1..80",
    "category": "string, optional",
    "yield_portions": 1,
    "ingredients": [
      { "name_he": "טחינה גולמית", "name_en": "raw tahini",
        "quantity": 60, "unit": "g" | "ml" | "unit",
        "yield_percent": 100, "is_optional": false, "prep_note": "optional string ≤ 120",
        "visual_hint_en": "a small bowl of raw tahini" }
    ],                                   // 1..30 items, quantity > 0 and ≤ 5000
    "prep_steps": [ { "phase": "prep" | "assembly", "order": 1, "title": "≤ 60", "instruction": "≤ 400",
                      "quantity_grams": 60, "duration_seconds": 30 } ],     // 0..30
    "allergens": ["sesame", "gluten", ...],                                 // optional
    "visual_prompt_en": {
      "knolling": "English description of every component laid out separately",
      "plated":   "English description of the final plated dish"
    }
  }
  zod rules: .strict() at every level (unknown keys rejected with a readable message), trim strings,
  coerce numeric strings like "60" or "60g" ONLY through an explicit preprocess that strips a trailing unit
  and checks it matches `unit`; reject NaN/negative; max total payload 64 KB; strip control chars;
  treat every string as data (never as HTML; render with React text nodes only).
- Ingredient matching (src/lib/chefPanel/matchIngredients.ts, pure function, tested):
  normalize Hebrew (strip niqqud, geresh/gershayim variants ׳ ' ״ ", final letters ך→כ ם→מ ן→נ ף→פ ץ→צ,
  whitespace, punctuation) and English (lowercase); score: exact name → 1.0; exact after normalization →
  0.95; a saved alias (localStorage per business in phase 1; DB alias table later) → 0.95; token Jaccard /
  Dice on bigrams ≥ 0.6 → candidate. Unit compatibility with inventory base unit is required for an auto
  match (g↔g, ml↔ml, unit↔unit). Result per line: 'matched' (≥ 0.9 and unique), 'ambiguous' (top-3
  candidates), 'unmatched'.
- Review/confirm step (mandatory when any line is not 'matched'): a table with the imported line, the
  proposed inventory item (Select), confidence chip, and actions: "התאם לפריט קיים", "צור פריט מלאי חדש"
  (opens a minimal create form: name, category, unit, base_per_stock_unit — creation goes through an RPC and
  is part of the same save), "השמט שורה". The "טען למנה" button stays disabled until every line is resolved
  or skipped. Show a summary: N matched, N new, N skipped.
- Template prompt text — buildChefAiTemplate() must return exactly this (with {placeholders} filled):

  ---------------------------------------------------------------------------------------------------
  You are a professional chef assistant for a café kitchen. Return ONE JSON object and nothing else —
  no markdown, no comments, no explanations.

  Dish: {dish_name_or_"(new dish)"}   Category: {category_or_"-"}   Portions: 1

  Rules:
  - "schema" must be "icaffeos.chef_dish.v1".
  - Quantities are for ONE portion, as served (after cooking), in "g" for solids, "ml" for liquids,
    "unit" only for countable items (egg, bun, slice). Use numbers, not strings. Up to 1 decimal place.
  - Use Hebrew ingredient names a café cook would recognise. Prefer names from this list when the
    ingredient exists in our inventory (exact spelling): {inventory_names_comma_separated}
  - If a raw-to-cooked loss matters, set "yield_percent" (e.g. 85 for onions sautéed), else 100.
  - prep_steps: short imperative Hebrew instructions; phase "prep" for mise en place, "assembly" for
    plating at the pass. Put the grams in "quantity_grams" when a step uses one ingredient.
  - visual_prompt_en.knolling: an English description for a top-down knolling photo where EVERY
    ingredient from the list appears once, separately, in its own spot, in the same order as the
    ingredients array, each in a small neutral bowl or directly on the surface, nothing overlapping.
  - visual_prompt_en.plated: an English description of the finished plated dish.
  - Do not invent brand names, prices, nutrition values or allergens you are not sure about.

  JSON shape:
  {"schema":"icaffeos.chef_dish.v1","dish_name_he":"","dish_name_en":"","category":"",
   "yield_portions":1,
   "ingredients":[{"name_he":"","name_en":"","quantity":0,"unit":"g","yield_percent":100,
                   "is_optional":false,"prep_note":"","visual_hint_en":""}],
   "prep_steps":[{"phase":"prep","order":1,"title":"","instruction":"","quantity_grams":0,
                  "duration_seconds":0}],
   "allergens":[],
   "visual_prompt_en":{"knolling":"","plated":""}}
  ---------------------------------------------------------------------------------------------------

Acceptance criteria (B)
- Without elevation, /chef-panel shows the PIN modal; after PIN success the panel opens and the home tile
  shows the same lock icon state as 'עריכת תפריט'. Direct URL navigation is also gated.
- A manager can add/edit/remove/reorder ingredient lines, set g/ml/unit with 0.1 precision, set yield/waste,
  and save; reopening shows the same values; bom_version increments; a second tab with an older version
  gets the 'stale_bom' message "המתכון עודכן במקום אחר — טען מחדש".
- Copy template → paste a valid JSON → review → load → save works end to end; invalid JSON shows the zod
  path in Hebrew; unknown keys are rejected; no auto-save before the user presses שמור.
- Visual check: matches the existing card style; RTL; at 768×1024 and 1024×1366 (iPad) and 390×844.
Tests (B)
- byoAi.test.ts: schema accepts the fixture, rejects: missing fields, extra keys, negative/NaN qty,
  "60g" with unit "ml", > 30 ingredients, > 64 KB; fence/prose extraction; template contains all
  placeholders filled and no inventory prices.
- matchIngredients.test.ts: niqqud/geresh/final-letter normalization, ambiguous vs matched, unit-mismatch
  blocks auto-match, aliases.
- RequireManagerElevation.test.jsx: locked → PinCodeModal; elevated → children; admin → children.
- BomTable.test.jsx: quantity edit updates totals and fires onChange with qty_base; unresolved unit
  disables save.
- Fixtures: src/lib/chefPanel/__fixtures__/sabich-bowl.json (tahini 60 g, rocket 25 g, ...).

=====================================================================================================
MODULE C — ComfyUI connector (local only)
=====================================================================================================
- Do NOT call ComfyUI (127.0.0.1:8188) from the browser and do not add a new server. Extend the existing
  services/menu-import gateway (127.0.0.1:8799) and its single-job queue. Never interleave with other
  ComfyUI work (the queue already waits), never global /interrupt, never bind anything but 127.0.0.1.
- services/menu-import/dishVisuals.mjs (NEW, imported by server.mjs):
  - buildKnollingPrompt({ dishEn, ingredients:[{nameEn, visualHintEn}], surface:'stainless'|'wood',
    cols, rows, extra }) →
    "Top-down overhead knolling flat lay photograph of the deconstructed components of {dishEn}, every
     component placed separately in its own cell of an invisible {cols}x{rows} grid with generous even
     spacing, read in order left-to-right then top-to-bottom: {1. hint; 2. hint; …}. Each component in a
     small plain neutral bowl or directly on the surface, nothing overlapping, nothing touching the edges,
     {surface: 'on a clean brushed stainless-steel kitchen counter' | 'on a clean light oak wood board'},
     soft even diffused daylight, no harsh shadows, sharp focus, high detail, food styling, no text,
     no labels, no people, no hands, no logos"
    (clip every user string like buildImagePrompt does; ≤ 12 components per image — if more, the UI asks
     the chef to mark some as hidden or to accept a free layout).
  - buildPlatedPrompt({ dishEn, platedEn, style }) → reuse buildImagePrompt({ phrase, style, extra }) with the
    descriptive English dish name + key ingredients (the tip in images.mjs that made demo photos good).
  - gridFor(n) → {cols, rows}: 1→1x1, 2→2x1, 3→3x1, 4→2x2, 5–6→3x2, 7–9→3x3, 10–12→4x3.
  - Route: POST /api/menu-import/dish-visual { kind:'knolling'|'plated', size:'4:3'|'1:1', seed?, ... } →
    enqueues on the SAME queue, returns { id }; status/file/cancel reuse the existing /image/:id routes.
    Same header (X-iCaffeOS-MenuImport: 1), rate limits, body caps, owner checks, kill switch.
  - Knolling default size '4:3' (512×384); plated '1:1' (512×512). Do not raise resolution caps.
- Frontend: src/lib/chefPanel/visualClient.js wraps aiClient.js (startDishVisual, reuse imageStatus /
  cancelImage / imageUrl / generateImage polling with onStatus for queue position). Health via
  aiClient.health(); hide generate buttons with an explanation when imageGen is false.
- Saving images "the way menu images are stored now": fetch the PNG from imageUrl(id), downscale/encode
  with the same exportLowRes approach as ImageEditor.jsx (WebP or JPEG, longest side 512, target ≤ 120 KB),
  then call save_dish_visual with the data URL (dish_visuals.image_url) — exactly like
  mobile-menu-editor saveItemImage stores menu photos today (D5: same storage as menu images; do NOT add a
  Storage bucket or a new upload path). The plated image may optionally also be offered as the menu photo
  ("השתמש כתמונת התפריט") which writes menu_items.image_url through the existing path. Keep prompt + seed +
  workflow_hash (sha256 of the buildWorkflow JSON) for reproducibility. Never store images in git.
- UI states: idle → queued (position) → generating (elapsed / ~1 min typical, cold load ≤ ~100 s) →
  preview (accept / regenerate with new seed / cancel) → saved. Cancel calls cancelImage.
Acceptance criteria (C)
- With ComfyUI up, a knolling and a plated image can be generated, previewed, accepted and saved; with it
  down, the UI says "שרת התמונות המקומי לא זמין" and nothing else breaks.
- No request leaves 127.0.0.1; no new listening port; queue/kill switch still work.
Tests (C)
- services/menu-import/test/dishVisuals.test.mjs (node --test): prompt builders (ordering, clipping,
  surface variants, ≤ 12), gridFor table, route validation (bad kind/size, missing header, oversize body),
  enqueues on the shared queue with a mocked fetchImpl (no real ComfyUI).
- Existing services/menu-import tests stay green.
- visualClient.test.js with mocked fetch: polling, cancel, health false.

=====================================================================================================
MODULE D — Deconstructed view component with live quantity overlay
=====================================================================================================
- src/components/chef/DeconstructedDishView.jsx (+ .css only if Tailwind can't express it):
  props { imageUrl, width, height, ingredients: [{ recipe_ingredient_id, display_name_he, qty_base,
  base_unit, is_optional }], anchors: [{ recipe_ingredient_id, x, y, label_side, hidden }],
  mode: 'view'|'edit', variant: 'editor'|'kds'|'compact', onAnchorsChange, highlightId, onSelect }.
- Rendering: the image in an aspect-ratio box (object-contain, never cropped, so normalized x/y stay
  valid); each label absolutely positioned at (x·100%, y·100%) with a small dot at the anchor and a leader
  line (SVG overlay, pointer-events none) to a pill label:
  `rounded-full bg-white/95 border border-slate-200 shadow-facelift text-[#1C1917] font-bold` with the
  quantity in tabular-nums; text "{display_name_he} — {formatQtyHe(qty_base, base_unit)}", e.g.
  'טחינה גולמית — 60 גרם', 'עלי רוקט — 25 גרם'. Optional lines get a dashed border + "(אופציונלי)".
  dir="rtl" on labels; label_side 'start'/'end' are logical (RTL aware).
- LIVE: labels derive from the `ingredients` prop on every render — never baked into the image, never
  cached text. Changing a quantity in BomTable re-renders the label instantly; no regeneration.
- Anchor placement:
  1. Default (placement 'grid'): when an image is generated with gridFor(n), anchors = cell centers in the
     same order as the prompt (ingredient sort_order, hidden lines excluded): x = (col + 0.5)/cols,
     y = (row + 0.5)/rows, with RTL note: the prompt says left-to-right, so anchors must also go
     left-to-right in image space regardless of UI direction (test this).
  2. Manual (placement 'manual'): in mode 'edit' each dot is draggable (pointer events + setPointerCapture,
     clamp 0..1, snap 0.005, arrow keys move 1% / Shift 5%, Enter/Escape), "אפס למיקום רשת" resets.
     Saved via save_dish_anchors (debounced 600 ms, optimistic, revert on error).
  3. Later enhancement (NOT in this task; leave a typed hook `autoPlaceAnchors(image, ingredients)` that
     returns null): local vision/segmentation (e.g. a local model behind services/menu-import) to detect
     component blobs and assign them; placement 'auto'.
- Collision handling: if two pills overlap, nudge the later one along its label_side by its height; cap at
  3 nudges; in 'compact' variant show numbered dots + a legend list instead of pills.
- Responsive / iPad-first: pills scale with container width (clamp(11px, 1.6cqw, 16px) via container
  queries or a ResizeObserver fallback); minimum touch target 44px for drag handles in edit mode.
- Toggle "תמונה מפורקת / מנה מוגשת" (segmented control in the mint button style) when both exist; the
  plated view shows no callouts by default (toggle "הצג כמויות").
- Accessibility: every label is also in a visually-hidden ordered list; image alt = dish name.
- Reuse: the same component renders in DishEditor (editor/edit), KDS VisualAssemblyCard (kds/view) and the
  checker view (compact).
Acceptance criteria (D)
- Editing 60 → 65 g in the table updates the pill text to '… — 65 גרם' within one frame, without any
  network call and without changing the image src.
- Dragging a dot and reloading keeps its position; positions stay correct at 390, 768, 1024, 1366 widths.
- Labels are RTL Hebrew, readable on the stainless and wood backgrounds.
Tests (D)
- DeconstructedDishView.test.jsx: labels reflect props; quantity change re-renders text with same img src;
  hidden anchors not rendered; grid placement math for n = 1..12 (left-to-right); drag clamps to 0..1;
  keyboard nudging; compact variant legend.

=====================================================================================================
MODULE E — KDS + inventory sync
=====================================================================================================
Realtime card sync (R4)
- On save, save_dish_bom / save_dish_visual / save_dish_anchors rebuild assembly_cards in the same
  transaction; assembly_cards is in supabase_realtime (Module A).
- syncService.js: add assembly_cards to the downlink using get_assembly_cards_for_sync(p_business_id)
  with bulkPut (never clear()); add 'assembly_cards' to subscribeToAllChanges for the open business
  (filter business_id=eq.<id>) writing into Dexie. Loss of realtime is not a stall: the next pull repairs.
  Pre-fetch card images through the existing cached_images store / imageSyncService.
- src/pages/kds/hooks/useAssemblyCard.js: useLiveQuery(() => db.assembly_cards.where('menu_item_id')
  .equals(id).first()).
- src/pages/kds/components/VisualAssemblyCard.jsx (as specified in REMOTE_CHEF_ARCHITECTURE.md Module 3):
  full-screen high-contrast sheet; recipe name, step n/N, phase (הכנה/הרכבה), grams in the largest type,
  DeconstructedDishView variant 'kds' (knolling + plated toggle), target seconds, allergens as text,
  partial-BOM banner when card.complete is false, and a bom_version + "עודכן לפני X דק׳" chip.
  If the card updates while open, show a 2-second highlight on changed quantities.
- OrderCard.jsx: the ONLY change is an item tap/long-press → onOpenAssembly(menuItemId) (prop, optional).
  No restyle; status/payment/SMS handlers untouched. Wire it in pages/kds/index.jsx (line cook) and in
  KdsMobileManagerOverview.jsx / ManagerKDS.jsx (checker) — checker gets variant 'compact' with a
  per-ingredient checklist for plating QA (local state only).
- Order tickets keep showing the card as of NOW (live), and show the bom_version that was deducted for that
  line (from inventory_deductions) so the checker can see when a recipe changed mid-service.

Idempotent inventory deduction (R4, D3)
D3: automatic deduction is ENABLED by this task, but only together with (1) idempotency per order/item,
(2) edits applied as deltas and (3) unit conversion — all three in the same unapplied migration, with tests.
The migration is prepared only; Ran applies it after approval and a backup.
- Ledger = public.inventory_deductions (Module A item 8) holds the CURRENT net amount already deducted per
  key (order_item_id, inventory_item_id, source); public.inventory_deduction_events is the append-only audit.
- New public.deduct_inventory_for_order_v2(p_order_id uuid, p_business_id uuid) RETURNS jsonb,
  SECURITY DEFINER, SET search_path = public:
  1. SELECT … FROM orders WHERE id = p_order_id FOR UPDATE (serializes retries/replays/edits).
  2. Build the DESIRED set for the whole order: for each order_item (item_status <> 'cancelled'):
     - modifier lines: mods[].inventory_item_id × COALESCE(quantity, price, 1.0) × oi.quantity
       (same rule as today), source 'modifier';
     - recipe lines: recipe_ingredients of the latest recipes row for oi.menu_item_id and the same
       business_id, skipping inhibits_ingredient_id; per line
       stock = to_stock_units(qty_base / (COALESCE(yield_percent,100)/100) × (1 + COALESCE(waste_percent,0)/100),
       base_unit, inventory_item_id) × oi.quantity; if qty_base IS NULL use quantity_used (legacy, already in
       stock units). If to_stock_units returns NULL → do NOT deduct that line; record an event with reason
       'bom_unresolved' and return it in `unresolved`. Never deduct a guessed amount.
     Cancelled items have desired = 0.
  3. DELTA = desired − ledger.qty_stock_net per key (keys present in either side). For each non-zero delta:
     UPDATE inventory_items SET current_stock = current_stock − delta, last_updated = now(); upsert the
     ledger (qty_stock_net = desired); insert an event (reason 'new' when no ledger row existed, 'cancel'
     when desired = 0, else 'edit'). Zero delta → nothing happens (this is what makes a second call,
     an offline replay, or an unchanged edit a no-op).
  4. Return { applied: [...], unchanged_count, unresolved: [...] }.
  Edits as deltas: quantity 1→3 deducts 2 more; 3→1 returns 2; removing a modifier returns its stock;
  cancelling a line returns exactly what was deducted for it. A BOM change mid-service does NOT
  retro-adjust already-deducted lines unless that order is edited (then the delta uses the current BOM —
  document this choice in chef-panel-schema.md).
- Keep the old deduct_inventory_for_order(p_order_id, p_business_id) signature; redefine it as a thin
  wrapper that PERFORMs v2 (so every existing or future caller is idempotent).
- submit_order_v3: produce a CREATE OR REPLACE based on the DEPLOYED body (pg_get_functiondef, read-only)
  — not on an older repo file — keeping the 24-param signature identical (see
  20260712200500_fundamental_auto_complete_logic.sql) and every other behaviour unchanged, adding
  `PERFORM public.deduct_inventory_for_order_v2(v_order_id, v_business_id);` after the items are written,
  for BOTH new orders and edits (p_edit_mode). The deployed body today does not deduct at all and the
  repo's latest deducts unconditionally (double deduction on edit); v2 fixes both. Put the diff vs the
  deployed body in docs/antigravity/chef-panel-schema.md. If the deployed body differs from the repo in
  other ways, keep the deployed behaviour and list the differences in the report — do not stop.
- Down migration restores the deployed submit_order_v3 body and the previous deduct_inventory_for_order
  body verbatim, and drops v2, the ledger and the events table.
- Edge OCR orders: there is no such path yet. Add src/lib/orders/externalOrderAdapter.js:
  submitExternalOrder({ source: 'edge_ocr' | 'pos' | 'kiosk', externalRef, businessId, items, ... }) that
  builds the SAME submit_order_v3 payload as kioskOrder.js (reuse its builder), sets
  p_metadata = { source, external_ref, captured_at }, and dedupes by external_ref (client: Dexie/
  offline_queue_v3 key; server: document a partial unique index on orders ((metadata->>'external_ref'))
  WHERE metadata ? 'external_ref' — include it in the migration only if orders has a metadata column;
  check read-only). Any future Edge OCR producer must call this adapter — never write orders/order_items
  directly — so deduction and KDS behave exactly like POS.
- Offline: offlineQueue.js replays submit_order_v3; the ledger makes a double replay safe. Add a test.
Acceptance criteria (E)
- Save in the chef panel → an open KDS (another browser tab, same business) shows the new quantity in
  VisualAssemblyCard in ≤ 2 s via realtime, and after a reload/offline-then-online via sync.
- A new POS order of a dish with BOM deducts each ingredient exactly once, converted to stock units
  (e.g. 60 g against a 'ק"ג' item → 0.06; 250 ml against 'ליטר' → 0.25; package units only with
  base_per_stock_unit); calling deduct twice, replaying the offline queue, or re-submitting an unchanged
  edit changes nothing; an edit applies only the delta; cancelling a line restores exactly what it took;
  unresolved units are reported, never guessed; an externalOrderAdapter order with source 'edge_ocr'
  deducts identically to POS.
- OrderCard looks pixel-identical except for the tap affordance (before/after screenshots).
Tests (E)
- SQL (throwaway DB, scripts/chef-panel/sql-tests/deduction_*.sql): new order with 2 items → ledger +
  exact stock deltas; second call → no change; edit qty 1→3 → +2 only; edit 3→1 → −2 returned; add an
  item in edit → only that line; remove a modifier → its stock returned; cancel → one reversal and a
  second cancel call is a no-op; inhibits_ingredient_id respected; yield/waste math; unit conversion table
  (g→ק"ג, ml→ליטר, unit→יח׳, package with/without base_per_stock_unit, ml vs g never converted);
  unresolved unit → skipped + reported; concurrency: two sessions calling v2 on the same order → total
  deducted once; submit_order_v3 new + edit paths call v2; down migration restores the old bodies.
- vitest: syncService assembly_cards bulkPut + realtime handler (mock supabase channel);
  useAssemblyCard; VisualAssemblyCard renders partial banner + live update highlight; OrderCard
  onOpenAssembly called with menuItemId and existing OrderCard.timer.test.js still green;
  externalOrderAdapter builds the same payload as kioskOrder.js and dedupes by externalRef;
  offlineQueue double replay.

=====================================================================================================
PHASED PLAN & ROLLOUT ORDER
=====================================================================================================
Phase 0 (read-only, ~0.5 day): create the worktree; confirm every "Ground truth" item; dump (read-only)
  pg_get_functiondef for submit_order_v3 and deduct_inventory_for_order from scarlet-zodiac into
  docs/antigravity/chef-panel-schema.md. D1–D5 are already resolved (see below). No code.
Phase 1: Module A files (migration + down + SQL tests in throwaway DB) + units.ts + Dexie v28 + types.
  STOP: report to Ran for migration approval. Nothing is applied.
Phase 2: Module B behind the guard, working against a mocked RPC layer (src/lib/chefPanel/api.js with an
  in-memory adapter for tests and for the preview when the migration is not applied — show a banner
  "מצב הדגמה: המיגרציה עוד לא הוחלה").
Phase 3: Module C (gateway route + client) — works without the migration (images can be previewed; saving
  needs the migration, otherwise keep in memory).
Phase 4: Module D component + editor integration.
Phase 5: Module E (KDS card, sync, adapter, deduction v2 SQL inside the same unapplied migration).
Phase 6: Report: screenshots (vite preview on 127.0.0.1:<free port>, never 4028) at 390/768/1024/1366,
  test output, the migration dry-run log, and any deployed-vs-repo SQL differences found.
Rollout (by Ran, after approval, NOT by you): backup/restore point → apply 20261130090000 on local
  scarlet-zodiac → run SQL tests against it → enable the home tile for managers → one dish end-to-end
  (BOM → visual → KDS → POS order → stock) → then more dishes → only later, separately, any cloud apply.

=====================================================================================================
RESOLVED DECISIONS (answered by Ran on 2026-11-29 — implement, do not ask again)
=====================================================================================================
D1 No chef role. Only admin/manager/owner via the existing PIN elevation (PinCodeModal →
   validate_manager_elevation, _is_manager_access_level unchanged). The guard is enforced on the
   /chef-panel route itself (RequireManagerElevation), not only on the home tile, plus server-side in
   every save_dish_* RPC.
D2 Leave the 106 orphaned recipe_ingredients rows untouched (no UPDATE/DELETE/backfill). Recipes are rebuilt
   from scratch in the new editor; the editor shows "אין עץ מוצר" for dishes without a recipes row.
D3 Enable automatic inventory deduction ONLY together with the double-deduction fix (idempotent per
   order/item, edits applied as deltas) and unit conversion, with the tests listed in Module E. The
   migration is prepared and dry-run only; Ran runs it after approval plus a verified backup.
D4 RLS by business_id on the recipe tables (recipes, recipe_ingredients, recipe_steps) and on all new tables
   from the start, with the legacy readers/writers fixed as described in Module A item 10.
D5 Store dish images the same way menu images are stored today (low-res export as a data URL, like
   mobile-menu-editor saveItemImage → image_url). No new bucket or upload path.

=====================================================================================================
STOP CONDITIONS
=====================================================================================================
Stop and write a short report if: a change could take the POS, KDS, player or the live preview down; you
need to apply a migration, a secret, a deploy, a new port, or internet access; ComfyUI is busy for > 10 min;
or applying/running anything against scarlet-zodiac or cloud would be required. (D1–D5 are resolved —
not a stop reason. Deployed-vs-repo SQL differences are reported, not a stop reason.)

=====================================================================================================
HARD RULES (non-negotiable) — copied from docs/antigravity/HARD_RULES.md
=====================================================================================================
1. Work in a NEW git worktree and a NEW local branch, created from `preview/2026-11-29`:
     cd /Users/rani/Projects/icaffeos
     git worktree add /Users/rani/Projects/icaffeos-ag-chef-panel -b ag/chef-panel preview/2026-11-29
   Then do all work inside that worktree. Do NOT work in /Users/rani/Projects/icaffeos itself (often dirty
   with unrelated in-progress UI; the live preview is served from this checkout).
2. No git push. No force-push. No deploy to production, Vercel, Cloudflare, or icaffeos.com. No PR against
   production.
3. No production / cloud Supabase writes. Do not use the cloud project `gxzsxvbercpkgxraiaex`. Do not touch
   the Supabase projects Crypto, Delivery, or ResortOS. Local read-only inspection of scarlet-zodiac (local
   Supabase on :54322) is allowed; writes and migrations are not, unless Ran has approved a migration and a
   verified restore point exists.
4. Do not apply any database migration without Ran's explicit approval AND a verified backup / restore point
   taken immediately before apply. You MAY add unapplied migration files and matching down files under
   `frontend_source/supabase/migrations/` and `frontend_source/supabase/migrations_down/`. Mark them clearly
   as unapplied in the docs.
5. Never start the Vite dev server (`npm run dev`, `vite --port`, etc.). Never bind 0.0.0.0. Never use port
   4028 (the Studio preview already runs there). Never touch ports 3001 or 4028, and never touch processes
   with PIDs 15637, 21157, or 749. If you need a local preview, use
   `npx vite preview --host 127.0.0.1 --port <free-port>` where the port is NOT 4028, 3001, 4177, or other
   ports already in use. Do not run `vite build` inside the main checkout — build only inside your worktree.
6. Never put secrets, passwords, API keys, tokens, PINs, OTPs, or credentials in git, logs, screenshots,
   commit messages, or reports. Do not print them. `.env*` is gitignored and must stay that way.
7. Run the relevant tests before you finish: `cd frontend_source && npm run test:run`, plus
   `cd services/menu-import && node --test test/*.test.mjs`. Do not leave failing tests. Add or update
   tests for the behaviour you changed.
8. Follow GUIDELINES_FOR_AI.md: do not "modernize" or restyle UI unless the task explicitly asks for a layout
   change. Hebrew is the source UI language; wrap new strings in tr() from `@/lib/i18n/tr`. Product images
   in the DB (`image_url`) are the source of truth.
9. Do not mention ResortOS, Mialis, Resorty, or hospitality work in any user-facing iCaffeOS copy or the
   public landing.
10. Stop and write a short report if a change could take the player, the POS, or the live preview down, or
    if you need a migration, a secret, a deploy, or a design decision from Ran.
Extra for this task:
11. ComfyUI stays local only: 127.0.0.1:8188 behind services/menu-import on 127.0.0.1:8799. No tunnel, no
    proxy rule, no public exposure, no cloud image API. Do not kill or restart the ComfyUI process.
12. The throwaway Postgres used for SQL dry-runs binds 127.0.0.1 on a random free port and is removed
    afterwards; never point it at or restore from scarlet-zodiac data containing customer PII.
13. Commit locally in your worktree branch only, small commits per module, messages without secrets.
````
