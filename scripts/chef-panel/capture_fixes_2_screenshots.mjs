import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/rani/icr-tmp/pw/node_modules/playwright-core');

const BASE_URL = 'http://127.0.0.1:4199';
const OUT_DIR = '/Users/rani/Projects/icaffeos-ag-chef-panel/docs/antigravity/screenshots/chef-panel-fixes-2';
fs.mkdirSync(OUT_DIR, { recursive: true });

const BIZ_ID = '11111111-1111-1111-1111-111111111111';
const AUTH_UID = 'aaaaaaaa-0000-0000-0000-000000000001';
const MENU_ID = 9001;
const RECIPE_ID = 7001;
const VISUAL_ID = 'vis-sabich-1';

const MENU_ITEMS = [
  { id: MENU_ID, name: 'קערת סביח מפורקת', category: 'ארוחות בוקר', price: 54, image_url: null, business_id: BIZ_ID, is_active: true, kds_routing_logic: 'Kitchen' },
  { id: 9002, name: 'טוסט גאודה כמהין', category: 'טוסטים', price: 46, image_url: null, business_id: BIZ_ID, is_active: true, kds_routing_logic: 'Kitchen' },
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
  { id: 509, business_id: BIZ_ID, name: 'פיתה חרוכה', category: 'מאפים', unit: 'יח׳', bom_base_unit: 'unit', base_per_stock_unit: 1, cost_per_unit: 2.2, current_stock: 60 },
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
  { id: 7109, recipe_id: RECIPE_ID, business_id: BIZ_ID, inventory_item_id: 509, qty_base: 1, base_unit: 'unit', quantity_used: 1, unit_of_measure: 'יח׳', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 8, display_name_he: 'פיתה חרוכה' },
];

const STEPS = [
  { id: 'st-1', recipe_id: RECIPE_ID, phase: 'prep', step_order: 1, title: 'פיתה', instruction: 'לחמם פיתה חרוכה ולהניח על צלחת', quantity_grams: null, duration_seconds: 20 },
  { id: 'st-2', recipe_id: RECIPE_ID, phase: 'prep', step_order: 2, title: 'קליית חצילים', instruction: 'לפרוס חציל קלוי בעובי 1 ס"מ', quantity_grams: 120, duration_seconds: 40 },
  { id: 'st-3', recipe_id: RECIPE_ID, phase: 'assembly', step_order: 3, title: 'זילוף טחינה', instruction: 'לזלף טחינה גולמית ועמבה', quantity_grams: 85, duration_seconds: 35 },
];

function buildAssemblyCardRecord() {
  return {
    id: 'card-sabich-1',
    business_id: BIZ_ID,
    menu_item_id: MENU_ID,
    version_no: 2,
    updated_at: new Date().toISOString(),
    card: {
      recipe_name: 'קערת סביח מפורקת',
      bom_version: 2,
      complete: true,
      target_prep_seconds: 90,
      allergen_tags: ['שומשום', 'ביצים'],
      steps: STEPS,
      ingredients: RECIPE_INGREDIENTS.map((ri) => ({
        recipe_ingredient_id: ri.id,
        inventory_item_id: ri.inventory_item_id,
        display_name_he: ri.display_name_he,
        qty_base: ri.qty_base,
        base_unit: ri.base_unit,
        is_optional: ri.is_optional,
        sort_order: ri.sort_order,
      })),
      visuals: {},
    },
  };
}

async function setupContext(browser, viewport, userObj, kioskMode = 'manager') {
  const ctx = await browser.newContext({ viewport, locale: 'he-IL' });
  await ctx.addInitScript(({ user, bizId, authUid, mode }) => {
    localStorage.setItem('kiosk_user', JSON.stringify(user));
    if (mode) localStorage.setItem('kiosk_mode', mode);
    localStorage.setItem('kiosk_auth_time', String(Date.now()));
    localStorage.setItem('business_id', bizId);
    localStorage.setItem('businessId', bizId);
    localStorage.removeItem('chef_view_mode');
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
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([buildAssemblyCardRecord()]) });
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
      if (url.includes('/rest/v1/businesses')) return fulfillRest([{ id: BIZ_ID, name: 'iCaffe Tel Aviv', settings: {} }]);
      if (url.includes('/rest/v1/employees')) return fulfillRest([userObj]);
      if (url.includes('/rest/v1/menu_items')) return fulfillRest(MENU_ITEMS);
      if (url.includes('/rest/v1/inventory_items')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INVENTORY_ITEMS) });
      if (url.includes('/rest/v1/recipes')) return fulfillRest([{ id: RECIPE_ID, menu_item_id: MENU_ID, business_id: BIZ_ID, bom_version: 2, yield_percent: 100, instructions: '', visual_prompt_en: '', source: 'manual' }]);
      if (url.includes('/rest/v1/recipe_ingredients')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(RECIPE_INGREDIENTS) });
      if (url.includes('/rest/v1/recipe_steps')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(STEPS) });
      if (url.includes('/rest/v1/dish_visuals')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      if (url.includes('/rest/v1/dish_visual_anchors')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    }
    return route.continue();
  });
  return ctx;
}

async function seedKdsDexie(page) {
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
      { id: '11111111-aaaa-4444-8888-000000000101', business_id: bizId, order_number: '142', customer_name: 'דנה', order_status: 'in_progress', is_paid: true, total_amount: 54, order_type: 'dine_in', created_at: nowIso, updated_at: nowIso },
      { id: '11111111-aaaa-4444-8888-000000000102', business_id: bizId, order_number: '140', customer_name: 'אורי', order_status: 'ready', is_paid: true, total_amount: 54, order_type: 'takeaway', created_at: nowIso, updated_at: nowIso },
    ]);
    await putAll('order_items', [
      { id: '22222222-aaaa-4444-8888-000000000101', order_id: '11111111-aaaa-4444-8888-000000000101', menu_item_id: 9001, name: 'קערת סביח מפורקת', quantity: 1, item_status: 'in_progress', mods: [], created_at: nowIso },
      { id: '22222222-aaaa-4444-8888-000000000102', order_id: '11111111-aaaa-4444-8888-000000000102', menu_item_id: 9001, name: 'קערת סביח מפורקת', quantity: 1, item_status: 'ready', mods: [], created_at: nowIso },
    ]);
  }, { bizId: BIZ_ID, menuItems: MENU_ITEMS, cardRec: buildAssemblyCardRecord() });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
}

const adminUser = {
  id: 'emp-1',
  auth_user_id: AUTH_UID,
  name: 'רני שף',
  role: 'owner',
  access_level: 'owner',
  is_owner: true,
  is_admin: true,
  business_id: BIZ_ID,
};

const browser = await chromium.launch({ headless: true, executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });

try {
  // 1-3. Chef Panel Prep-Line at 1180x820, 1024x768, 820x1180
  for (const [label, vp] of [['1180x820', { width: 1180, height: 820 }], ['1024x768', { width: 1024, height: 768 }], ['820x1180', { width: 820, height: 1180 }]]) {
    const ctx = await setupContext(browser, vp, adminUser, 'manager');
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/chef-panel/${MENU_ID}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="prep-line-view"]', { timeout: 10000 });
    await page.locator('[data-testid="prep-line-view"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, `chef-prep-line-${label}.png`) });
    await ctx.close();
  }

  // 4. Chef Panel Blocked at 390x844
  {
    const ctx = await setupContext(browser, { width: 390, height: 844 }, adminUser, 'manager');
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/chef-panel/${MENU_ID}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="tablet-only-block"]', { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT_DIR, 'chef-panel-blocked-390x844.png') });
    await ctx.close();
  }

  // 5-7. KDS Assembly Card Prep-Line at 1180x820, 1024x768, 820x1180
  for (const [label, vp] of [['1180x820', { width: 1180, height: 820 }], ['1024x768', { width: 1024, height: 768 }], ['820x1180', { width: 820, height: 1180 }]]) {
    const ctx = await setupContext(browser, vp, adminUser, 'kds');
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/kds`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await seedKdsDexie(page);
    await page.waitForSelector('[data-testid="kds-open-assembly-btn"]', { timeout: 10000 });
    await page.locator('[data-testid="kds-open-assembly-btn"]').first().click();
    await page.waitForSelector('[data-testid="visual-assembly-card"]', { timeout: 10000 });
    await page.waitForSelector('[data-testid="prep-line-view"]', { timeout: 10000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, `kds-assembly-prep-line-${label}.png`) });
    await ctx.close();
  }

  // 8. KDS List at 390x844 (unchanged, no ChefHat button)
  {
    const ctx = await setupContext(browser, { width: 390, height: 844 }, adminUser, 'kds');
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/kds`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await seedKdsDexie(page);
    const btnCount = await page.locator('[data-testid="kds-open-assembly-btn"]').count();
    if (btnCount !== 0) throw new Error(`Expected 0 kds-open-assembly-btn on 390x844, got ${btnCount}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'kds-list-390x844.png') });
    await ctx.close();
  }

  // 9. KDS Assembly Blocked at 390x844 (open on tablet, then shrink to 390x844)
  {
    const ctx = await setupContext(browser, { width: 820, height: 1180 }, adminUser, 'kds');
    const page = await ctx.newPage();
    await page.goto(`${BASE_URL}/kds`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await seedKdsDexie(page);
    await page.waitForSelector('[data-testid="kds-open-assembly-btn"]', { timeout: 10000 });
    await page.locator('[data-testid="kds-open-assembly-btn"]').first().click();
    await page.waitForSelector('[data-testid="visual-assembly-card"]', { timeout: 10000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForSelector('[data-testid="visual-assembly-blocked"]', { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT_DIR, 'kds-assembly-blocked-390x844.png') });
    await ctx.close();
  }

  console.log('ALL 9 SCREENSHOTS CAPTURED SUCCESSFULLY');
} finally {
  await browser.close();
}
