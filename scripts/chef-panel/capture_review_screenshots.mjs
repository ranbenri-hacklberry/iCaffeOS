import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/rani/icr-tmp/pw/node_modules/playwright-core');

const BASE_URL = 'http://127.0.0.1:4199';
const OUT_DIR = '/Users/rani/Projects/icaffeos-ag-chef-panel/docs/antigravity/screenshots/chef-panel-fixes';
fs.mkdirSync(OUT_DIR, { recursive: true });

const BIZ_ID = '11111111-1111-1111-1111-111111111111';
const AUTH_UID = 'aaaaaaaa-0000-0000-0000-000000000001';
const MENU_ID = 9001;
const RECIPE_ID = 7001;
const VISUAL_ID = 'vis-sabich-1';

const MENU_ITEMS = [
  { id: MENU_ID, name: 'קערת סביח מפורקת', category: 'ארוחות בוקר', price: 54, image_url: null, business_id: BIZ_ID, is_active: true, kds_routing_logic: 'Kitchen' },
  { id: 9002, name: 'טוסט גאודה כמהין', category: 'טוסטים', price: 46, image_url: null, business_id: BIZ_ID, is_active: true, kds_routing_logic: 'Kitchen' },
  { id: 9003, name: 'קפוצ׳ינו גדול', category: 'קפה', price: 18, image_url: null, business_id: BIZ_ID, is_active: true, kds_routing_logic: 'Bar' },
];

const INVENTORY_ITEMS = [
  { id: 501, business_id: BIZ_ID, name: 'חציל קלוי', category: 'ירקות', unit: 'ק"ג', bom_base_unit: 'g', base_per_stock_unit: 1000, cost_per_unit: 18, current_stock: 10 },
  { id: 502, business_id: BIZ_ID, name: 'תפוח אדמה מאודה', category: 'ירקות', unit: 'ק"ג', bom_base_unit: 'g', base_per_stock_unit: 1000, cost_per_unit: 10, current_stock: 15 },
  { id: 503, business_id: BIZ_ID, name: 'ביצה קשה חומה', category: 'מקרר', unit: 'יח׳', bom_base_unit: 'unit', base_per_stock_unit: 1, cost_per_unit: 1.4, current_stock: 90 },
  { id: 504, business_id: BIZ_ID, name: 'טחינה גולמית', category: 'מזווה', unit: 'ק"ג', bom_base_unit: 'g', base_per_stock_unit: 1000, cost_per_unit: 38, current_stock: 12 },
  { id: 505, business_id: BIZ_ID, name: 'עמבה מנגו', category: 'רטבים', unit: 'ליטר', bom_base_unit: 'ml', base_per_stock_unit: 1000, cost_per_unit: 28, current_stock: 4 },
  { id: 506, business_id: BIZ_ID, name: 'סלט ישראלי קצוץ', category: 'ירקות', unit: 'גרם', bom_base_unit: 'g', base_per_stock_unit: 1, cost_per_unit: 0.03, current_stock: 2000 },
  { id: 507, business_id: BIZ_ID, name: 'מלפפון חמוץ פרוס', category: 'שימורים', unit: 'גרם', bom_base_unit: 'g', base_per_stock_unit: 1, cost_per_unit: 0.025, current_stock: 1500 },
  { id: 508, business_id: BIZ_ID, name: 'גרגירי חומוס רכים', category: 'קטניות', unit: 'ק"ג', bom_base_unit: 'g', base_per_stock_unit: 1000, cost_per_unit: 16, current_stock: 8 },
  { id: 509, business_id: BIZ_ID, name: 'פיתה חרוכה ועלי רוקט', category: 'מאפים', unit: 'יח׳', bom_base_unit: 'unit', base_per_stock_unit: 1, cost_per_unit: 2.2, current_stock: 60 },
];

const RECIPE_INGREDIENTS = [
  { id: 7101, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 501, qty_base: 120, base_unit: 'g', quantity_used: 0.12, unit_of_measure: 'ק"ג', yield_percent: 100, waste_percent: 5, is_optional: true, sort_order: 0, display_name_he: 'חציל קלוי' },
  { id: 7102, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 502, qty_base: 90, base_unit: 'g', quantity_used: 0.09, unit_of_measure: 'ק"ג', yield_percent: 85, waste_percent: 0, is_optional: false, sort_order: 1, display_name_he: 'תפוח אדמה מאודה' },
  { id: 7103, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 503, qty_base: 1, base_unit: 'unit', quantity_used: 1, unit_of_measure: 'יח׳', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 2, display_name_he: 'ביצה קשה חומה' },
  { id: 7104, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 504, qty_base: 60, base_unit: 'g', quantity_used: 0.06, unit_of_measure: 'ק"ג', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 3, display_name_he: 'טחינה גולמית' },
  { id: 7105, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 505, qty_base: 25, base_unit: 'ml', quantity_used: 0.025, unit_of_measure: 'ליטר', yield_percent: 100, waste_percent: 0, is_optional: true, sort_order: 4, display_name_he: 'עמבה מנגו' },
  { id: 7106, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 506, qty_base: 80, base_unit: 'g', quantity_used: 80, unit_of_measure: 'גרם', yield_percent: 95, waste_percent: 5, is_optional: false, sort_order: 5, display_name_he: 'סלט ישראלי קצוץ' },
  { id: 7107, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 507, qty_base: 30, base_unit: 'g', quantity_used: 30, unit_of_measure: 'גרם', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 6, display_name_he: 'מלפפון חמוץ פרוס' },
  { id: 7108, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 508, qty_base: 45, base_unit: 'g', quantity_used: 0.045, unit_of_measure: 'ק"ג', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 7, display_name_he: 'גרגירי חומוס רכים' },
  { id: 7109, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 509, qty_base: 1, base_unit: 'unit', quantity_used: 1, unit_of_measure: 'יח׳', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 8, display_name_he: 'פיתה חרוכה ועלי רוקט' },
];

const ANCHORS = [
  { recipe_ingredient_id: 7101, instance_no: 1, show_label: true, x: 0.18, y: 0.2, label_side: 'end', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  // M11 secondary instance (no duplicate label / no duplicate legend row)
  { recipe_ingredient_id: 7101, instance_no: 2, show_label: false, x: 0.24, y: 0.3, label_side: 'end', placement: 'manual', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7102, instance_no: 1, show_label: true, x: 0.5, y: 0.2, label_side: 'end', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7103, instance_no: 1, show_label: true, x: 0.82, y: 0.2, label_side: 'start', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7104, instance_no: 1, show_label: true, x: 0.18, y: 0.5, label_side: 'end', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7105, instance_no: 1, show_label: true, x: 0.5, y: 0.5, label_side: 'end', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7106, instance_no: 1, show_label: true, x: 0.82, y: 0.5, label_side: 'start', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7107, instance_no: 1, show_label: true, x: 0.18, y: 0.8, label_side: 'end', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7108, instance_no: 1, show_label: true, x: 0.5, y: 0.8, label_side: 'end', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
  { recipe_ingredient_id: 7109, instance_no: 1, show_label: true, x: 0.82, y: 0.8, label_side: 'start', placement: 'grid', hidden: false, visual_id: VISUAL_ID },
];

const STEPS = [
  { id: 'st-1', recipe_id: RECIPE_ID, phase: 'prep', step_order: 1, title: 'קליית חצילים', instruction: 'לפרוס חצילים בעובי 1 ס"מ ולקלות עד הזהבה', quantity_grams: 120, duration_seconds: 40 },
  { id: 'st-2', recipe_id: RECIPE_ID, phase: 'assembly', step_order: 2, title: 'סידור הקערה והזילוף', instruction: 'לסדר קערה מפורקת ולזלף טחינה ועמבה', quantity_grams: 85, duration_seconds: 35 },
];

const SABICH_BYO_JSON = JSON.stringify({
  schema: 'icaffeos.chef_dish.v1',
  dish_name_he: 'קערת סביח מפורקת',
  dish_name_en: 'Deconstructed Sabich Bowl',
  category: 'ארוחות בוקר',
  yield_portions: 1,
  ingredients: [
    { name_he: 'חציל קלוי', name_en: 'roasted eggplant', quantity: 120, unit: 'g', yield_percent: 100, is_optional: true, prep_note: 'קלוי', visual_hint_en: 'small group of golden roasted eggplant slices' },
    { name_he: 'תפוח אדמה מאודה', name_en: 'steamed potato', quantity: 90, unit: 'g', yield_percent: 85, is_optional: false, visual_hint_en: 'single pile of diced steamed yellow potatoes' },
    { name_he: 'ביצה קשה חומה', name_en: 'brown boiled egg', quantity: 1, unit: 'unit', yield_percent: 100, is_optional: false, visual_hint_en: 'halved brown-shell hard-boiled egg' },
    { name_he: 'טחינה גולמית', name_en: 'tahini', quantity: 60, unit: 'g', yield_percent: 100, is_optional: false, visual_hint_en: 'small bowl of creamy tahini' },
    { name_he: 'עמבה מנגו', name_en: 'amba', quantity: 25, unit: 'ml', yield_percent: 100, is_optional: true, visual_hint_en: 'small ramekin of golden amba mango sauce' },
  ],
  prep_steps: [
    { phase: 'prep', order: 1, title: 'קלייה', instruction: 'לקלות חצילים בעובי 1 ס"מ', quantity_grams: 120, duration_seconds: 40 },
    { phase: 'assembly', order: 2, title: 'זילוף', instruction: 'לזלף טחינה ועמבה מעל הקערה', quantity_grams: 85, duration_seconds: 30 },
  ],
  allergens: ['שומשום', 'ביצים'],
  visual_prompt_en: {
    knolling: 'Top-down knolling photograph of Sabich bowl ingredients in a 3x2 grid on brushed steel',
    plated: 'Plated deconstructed sabich bowl overhead restaurant photo'
  },
}, null, 2);

async function makeKnollingPng(page) {
  return page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 384;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(0, 0, 512, 384);
    // Brushed stainless texture lines
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    for (let y = 0; y < 384; y += 3) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    const colors = ['#78350F', '#FDE047', '#FEF3C7', '#E7E5E4', '#F59E0B', '#22C55E', '#15803D', '#D97706', '#EA580C'];
    let idx = 0;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const cx = ((col + 0.5) / 3) * 512;
        const cy = ((row + 0.5) / 3) * 384;
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath(); ctx.arc(cx, cy, 44, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = colors[idx++ % colors.length];
        ctx.beginPath(); ctx.arc(cx, cy, 32, 0, Math.PI * 2); ctx.fill();
      }
    }
    return c.toDataURL('image/png');
  });
}

function buildAssemblyCardRecord(knollingDataUrl) {
  return {
    id: 'card-9001',
    business_id: BIZ_ID,
    menu_item_id: MENU_ID,
    version_no: 2,
    updated_at: new Date().toISOString(),
    plating_media_url: knollingDataUrl,
    card: {
      recipe_name: 'קערת סביח מפורקת',
      bom_version: 2,
      complete: true,
      target_prep_seconds: 75,
      allergen_tags: ['שומשום', 'ביצים', 'גלוטן'],
      steps: STEPS,
      ingredients: RECIPE_INGREDIENTS,
      visuals: {
        knolling: {
          id: VISUAL_ID,
          image_url: knollingDataUrl,
          width: 512,
          height: 384,
          layout: 'grid',
          grid_cols: 3,
          grid_rows: 3,
          surface: 'stainless',
          anchors: ANCHORS,
        },
      },
    },
  };
}

async function setupContext(browser, viewport, userObj, knollingUrlRef, kioskMode = null) {
  const ctx = await browser.newContext({ viewport, locale: 'he-IL' });
  await ctx.addInitScript(({ user, bizId, authUid, mode }) => {
    localStorage.setItem('kiosk_user', JSON.stringify(user));
    if (mode) localStorage.setItem('kiosk_mode', mode); else localStorage.removeItem('kiosk_mode');
    localStorage.setItem('kiosk_auth_time', String(Date.now()));
    localStorage.setItem('business_id', bizId);
    localStorage.setItem('businessId', bizId);
    const b64u = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const mockJwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: authUid, role: 'authenticated', exp: 9999999999, iat: 1700000000 })}.mocksig`;
    localStorage.setItem('supabase.auth.token', JSON.stringify({
      access_token: mockJwt,
      token_type: 'bearer',
      expires_in: 36000,
      expires_at: 9999999999,
      refresh_token: 'mock-refresh-token',
      user: { id: authUid, email: 'chef@icaffe.local', role: 'authenticated', aud: 'authenticated' },
    }));
  }, { user: userObj, bizId: BIZ_ID, authUid: AUTH_UID, mode: kioskMode });

  await ctx.route('**/*', async (route) => {
    const url = route.request().url();
    if (!url.startsWith(BASE_URL)) {
      if (url.includes('/auth/v1/user')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: AUTH_UID, email: 'chef@icaffe.local' }) });
      }
      if (url.includes('/auth/v1/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
      }
      if (url.includes('/rest/v1/rpc/get_assembly_cards_for_sync')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([buildAssemblyCardRecord(knollingUrlRef.current)]) });
      }
      if (url.includes('/rest/v1/rpc/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      }
      const accept = route.request().headers()['accept'] || '';
      const fulfillRest = (rows) => {
        if (accept.includes('application/vnd.pgrst.object+json')) {
          return route.fulfill({ status: 200, contentType: 'application/vnd.pgrst.object+json', body: JSON.stringify(rows[0] ?? null) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
      };
      if (url.includes('/rest/v1/businesses')) {
        return fulfillRest([{ id: BIZ_ID, name: 'iCaffe Tel Aviv', settings: {} }]);
      }
      if (url.includes('/rest/v1/employees')) {
        return fulfillRest([userObj]);
      }
      if (url.includes('/rest/v1/menu_items')) {
        return fulfillRest(MENU_ITEMS);
      }
      if (url.includes('/rest/v1/inventory_items')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INVENTORY_ITEMS) });
      }
      if (url.includes('/rest/v1/recipes')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: RECIPE_ID, business_id: BIZ_ID, menu_item_id: MENU_ID, bom_version: 2, yield_percent: 100, instructions: 'Prep then plate', visual_prompt_en: 'knolling sabich', source: 'manual' }]) });
      }
      if (url.includes('/rest/v1/recipe_ingredients')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RECIPE_INGREDIENTS) });
      }
      if (url.includes('/rest/v1/recipe_steps')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(STEPS) });
      }
      if (url.includes('/rest/v1/dish_visuals')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ id: VISUAL_ID, business_id: BIZ_ID, menu_item_id: MENU_ID, kind: 'knolling', image_url: knollingUrlRef.current, width: 512, height: 384, layout: 'grid', grid_cols: 3, grid_rows: 3, surface: 'stainless', is_current: true }]),
        });
      }
      if (url.includes('/rest/v1/dish_visual_anchors')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ANCHORS) });
      }
      if (url.includes('/rest/v1/orders')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      if (url.includes('/rest/v1/order_items')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      if (url.includes('/rest/v1/')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      // Block everything else external / network
      return route.abort();
    }
    return route.continue();
  });

  return ctx;
}

async function seedKdsDexie(page, knollingUrl) {
  await page.evaluate(async ({ bizId, menuItems, cardRecord }) => {
    const req = indexedDB.open('KDSDatabase');
    await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    // Wait a moment if Dexie hasn't initialized yet; better: open via page's window or wait for load
  }, { bizId: BIZ_ID, menuItems: MENU_ITEMS, cardRecord: buildAssemblyCardRecord(knollingUrl) });
}

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const knollingUrlRef = { current: '' };
    const blankPage = await browser.newPage();
    knollingUrlRef.current = await makeKnollingPng(blankPage);
    await blankPage.close();

    const adminUser = {
      id: '11111111-0000-0000-0000-000000000001',
      name: 'דני שף',
      business_id: BIZ_ID,
      business_name: 'iCaffe',
      access_level: 'Admin',
      is_admin: true,
    };
    const workerUser = {
      id: '11111111-0000-0000-0000-000000000002',
      name: 'עובד מטבח',
      business_id: BIZ_ID,
      business_name: 'iCaffe',
      access_level: 'Worker',
      is_admin: false,
    };

    // --- 1. HOME TILE (1280x800 & 390x844) ---
    for (const [label, vp] of [['1280x800', { width: 1280, height: 800 }], ['390x844', { width: 390, height: 844 }]]) {
      const ctx = await setupContext(browser, vp, adminUser, knollingUrlRef, null);
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/mode-selection`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(800);
      const tile = page.getByText('פאנל שף').first();
      if (await tile.isVisible().catch(() => false)) {
        await tile.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
      }
      await page.screenshot({ path: path.join(OUT_DIR, `01-home-tile-${label}.png`) });
      await ctx.close();
    }

    // --- 2. PIN GATE (1280x800 & 390x844) ---
    for (const [label, vp] of [['1280x800', { width: 1280, height: 800 }], ['390x844', { width: 390, height: 844 }]]) {
      const ctx = await setupContext(browser, vp, workerUser, knollingUrlRef, 'manager');
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/chef-panel`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(OUT_DIR, `02-pin-gate-${label}.png`) });
      await ctx.close();
    }

    // --- 3, 4, 5. BOM EDITOR, BYO-AI MODAL & DECONSTRUCTED VIEW (1280x800 & 390x844) ---
    for (const [label, vp] of [['1280x800', { width: 1280, height: 800 }], ['390x844', { width: 390, height: 844 }]]) {
      const ctx = await setupContext(browser, vp, adminUser, knollingUrlRef, 'manager');
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/chef-panel/${MENU_ID}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="bom-yield-cell-0"]', { timeout: 10000 });
      await page.waitForTimeout(600);

      // Assert L3 on desktop 1280x800
      if (label === '1280x800') {
        const l3Check = await page.evaluate(() => {
          const openBadges = Array.from(document.querySelectorAll('span, div, button')).filter(
            (el) => el.childElementCount === 0 && el.textContent?.trim() === 'פתוח' && el.getBoundingClientRect().width > 0
          );
          const yInput = document.querySelector('[aria-label^="תפוקה %"]');
          const wInput = document.querySelector('[aria-label^="פחת %"]');
          const optBox = document.querySelector('[data-testid="bom-optional-cell-0"]')?.getBoundingClientRect();
          const costBox = document.querySelector('[data-testid="bom-cost-cell-0"]')?.getBoundingClientRect();
          const overlap = optBox && costBox && !(optBox.right <= costBox.left || costBox.right <= optBox.left || optBox.bottom <= costBox.top || costBox.bottom <= optBox.top);
          return {
            openBadgesCount: openBadges.length,
            yieldWidth: yInput?.getBoundingClientRect().width || 0,
            wasteWidth: wInput?.getBoundingClientRect().width || 0,
            overlap,
          };
        });
        console.log('L3 desktop check:', l3Check);
        if (l3Check.openBadgesCount > 1) throw new Error(`Duplicate פתוח badge: ${l3Check.openBadgesCount}`);
        if (l3Check.yieldWidth < 68 || l3Check.wasteWidth < 68) throw new Error(`Input too narrow: ${JSON.stringify(l3Check)}`);
        if (l3Check.overlap) throw new Error('Optional cell overlaps cost cell');
      }

      await page.screenshot({ path: path.join(OUT_DIR, `03-bom-editor-${label}.png`) });

      // 5. Scroll down to DeconstructedDishView with 9 Sabich ingredients + M11 secondary spot
      const stage = page.locator('[data-testid="deconstructed-stage"]');
      await stage.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);

      if (label === '1280x800') {
        const m10Desk = await page.evaluate(() => {
          const stageEl = document.querySelector('[data-testid="deconstructed-stage"]');
          const sr = stageEl.getBoundingClientRect();
          const pills = Array.from(document.querySelectorAll('[data-testid^="callout-"]'));
          const rects = pills.map((p) => ({ id: p.getAttribute('data-testid'), r: p.getBoundingClientRect() }));
          let outOfBounds = [];
          let collisions = [];
          for (const item of rects) {
            if (item.r.left < sr.left - 1 || item.r.right > sr.right + 1 || item.r.top < sr.top - 1 || item.r.bottom > sr.bottom + 1) {
              outOfBounds.push(item.id);
            }
          }
          for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
              const a = rects[i].r, b = rects[j].r;
              if (!(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)) {
                collisions.push([rects[i].id, rects[j].id]);
              }
            }
          }
          const secDot = document.querySelector('[data-testid="dot-7101-2"]');
          const secCallout = document.querySelector('[data-testid="callout-7101-2"]');
          return { pillCount: pills.length, outOfBounds, collisions, hasSecDot: !!secDot, hasSecCallout: !!secCallout };
        });
        console.log('M10/M11 deconstructed desktop check:', m10Desk);
        if (m10Desk.pillCount !== 9 || m10Desk.outOfBounds.length || m10Desk.collisions.length || !m10Desk.hasSecDot || m10Desk.hasSecCallout) {
          throw new Error(`Deconstructed desktop assertion failed: ${JSON.stringify(m10Desk)}`);
        }
      } else {
        const m10Mob = await page.evaluate(() => {
          const modeEl = document.querySelector('[data-mobile-mode="true"]');
          const pills = document.querySelectorAll('[data-testid^="callout-"]').length;
          const legend = document.querySelector('[data-testid="deconstructed-legend"]');
          const legendRows = legend ? legend.querySelectorAll('li').length : 0;
          const dot = document.querySelector('[data-testid="dot-7101"]')?.getBoundingClientRect();
          const secDot = document.querySelector('[data-testid="dot-7101-2"]');
          return {
            mobileMode: !!modeEl,
            pills,
            legendRows,
            dotW: dot?.width || 0,
            dotH: dot?.height || 0,
            hasSecDot: !!secDot,
          };
        });
        console.log('M10/M11 deconstructed mobile check:', m10Mob);
        if (!m10Mob.mobileMode || m10Mob.pills !== 0 || m10Mob.legendRows !== 9 || m10Mob.dotW < 28 || m10Mob.dotH < 28 || !m10Mob.hasSecDot) {
          throw new Error(`Deconstructed mobile assertion failed: ${JSON.stringify(m10Mob)}`);
        }
        // Scroll legend slightly into frame alongside stage for screenshot
        await page.locator('[data-testid="deconstructed-legend"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
      }

      await page.screenshot({ path: path.join(OUT_DIR, `05-deconstructed-9ing-${label}.png`) });

      // 4. BYO-AI modal with Sabich fixture
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      const byoBtn = page.getByRole('button', { name: /הדבק JSON וטען מנה/i }).first();
      await byoBtn.click();
      await page.waitForSelector('textarea', { timeout: 5000 });
      await page.locator('textarea').first().fill(SABICH_BYO_JSON);
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(OUT_DIR, `04-byo-ai-sabich-${label}.png`) });

      await ctx.close();
    }

    // --- 6 & 7. KDS DESKTOP LANES + MOBILE ABOVE SHEET ---
    // Seed KDSDatabase Dexie cleanly via visiting /mode-selection first so Dexie creates schema, then seeding orders & assembly_cards
    for (const [label, vp] of [['1280x800', { width: 1280, height: 800 }], ['390x844', { width: 390, height: 844 }]]) {
      const ctx = await setupContext(browser, vp, adminUser, knollingUrlRef, 'kds');
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/kds`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(800);

      // Seed orders + order_items + menu_items + assembly_cards into KDSDatabase Dexie & reload
      await page.evaluate(async ({ bizId, menuItems, cardRec }) => {
        const nowIso = new Date().toISOString();
        const dbOpen = indexedDB.open('KDSDatabase');
        const db = await new Promise((res, rej) => { dbOpen.onsuccess = () => res(dbOpen.result); dbOpen.onerror = () => rej(dbOpen.error); });
        const storeNames = Array.from(db.objectStoreNames);
        const putAll = (storeName, rows) => new Promise((res, rej) => {
          if (!storeNames.includes(storeName)) return res();
          const tx = db.transaction(storeName, 'readwrite');
          const st = tx.objectStore(storeName);
          for (const r of rows) st.put(r);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });

        await putAll('menu_items', menuItems);
        await putAll('catalog_items', menuItems);
        await putAll('assembly_cards', [cardRec]);
        await putAll('orders', [
          {
            id: '11111111-aaaa-4444-8888-000000000101',
            business_id: bizId,
            order_number: '142',
            customer_name: 'דנה',
            order_status: 'in_progress',
            is_paid: true,
            total_amount: 54,
            order_type: 'dine_in',
            created_at: nowIso,
            updated_at: nowIso,
          },
          {
            id: '11111111-aaaa-4444-8888-000000000102',
            business_id: bizId,
            order_number: '140',
            customer_name: 'אורי',
            order_status: 'ready',
            is_paid: true,
            total_amount: 54,
            order_type: 'takeaway',
            created_at: nowIso,
            updated_at: nowIso,
          },
        ]);
        await putAll('order_items', [
          {
            id: '22222222-aaaa-4444-8888-000000000101',
            order_id: '11111111-aaaa-4444-8888-000000000101',
            menu_item_id: 9001,
            quantity: 1,
            price: 54,
            item_status: 'in_progress',
            course_stage: 1,
            mods: [],
            business_id: bizId,
            created_at: nowIso,
          },
          {
            id: '22222222-aaaa-4444-8888-000000000102',
            order_id: '11111111-aaaa-4444-8888-000000000102',
            menu_item_id: 9001,
            quantity: 1,
            price: 54,
            item_status: 'ready',
            course_stage: 1,
            mods: [],
            business_id: bizId,
            created_at: nowIso,
          },
        ]);
      }, { bizId: BIZ_ID, menuItems: MENU_ITEMS, cardRec: buildAssemblyCardRecord(knollingUrlRef.current) });

      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(1000);

      if (label === '1280x800') {
        const btnCount = await page.locator('[data-testid="kds-open-assembly-btn"]').count();
        console.log('KDS desktop open-assembly button count:', btnCount);
        await page.screenshot({ path: path.join(OUT_DIR, '06a-kds-desktop-lanes-1280x800.png') });
        if (btnCount > 0) {
          await page.locator('[data-testid="kds-open-assembly-btn"]').first().click();
          await page.waitForSelector('[data-testid="visual-assembly-card"]', { timeout: 5000 });
          await page.waitForTimeout(400);
          await page.screenshot({ path: path.join(OUT_DIR, '06b-kds-desktop-assembly-1280x800.png') });
        }
      } else {
        // Mobile KDS: open OrderBottomSheet, then tap item to open VisualAssemblyCard above it
        const pillBtn = page.getByText(/דנה|#142|142/).first();
        if (await pillBtn.isVisible().catch(() => false)) {
          await pillBtn.click();
          await page.waitForTimeout(400);
        }
        const itemBtn = page.getByText('קערת סביח מפורקת').first();
        if (await itemBtn.isVisible().catch(() => false)) {
          await itemBtn.click();
          await page.waitForSelector('[data-testid="visual-assembly-card"]', { timeout: 5000 });
          await page.waitForTimeout(400);
        }
        const zCheck = await page.evaluate(() => {
          const vac = document.querySelector('[data-testid="visual-assembly-card"]');
          const vacZ = vac ? Number(getComputedStyle(vac).zIndex || 0) : 0;
          const sheet = document.querySelector('.z-\\[80\\]');
          const sheetZ = sheet ? Number(getComputedStyle(sheet).zIndex || 0) : 80;
          return { vacPresent: !!vac, vacZ, sheetPresent: !!sheet, sheetZ };
        });
        console.log('M8 mobile z-index check:', zCheck);
        await page.screenshot({ path: path.join(OUT_DIR, '07-kds-mobile-above-sheet-390x844.png') });
      }
      await ctx.close();
    }

    console.log('ALL SCREENSHOTS CAPTURED SUCCESSFULLY IN', OUT_DIR);
  } finally {
    await browser.close();
  }
})();
