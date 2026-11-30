import { supabase } from '@/lib/supabase';
import { readStoredElevation } from '@/lib/managerElevation';
import { getDeviceId } from '@/lib/deviceId';
import { inferItemBaseUnit } from '@/lib/bom/units';

const DEMO_STORAGE_KEY = 'icaffeos_chef_panel_demo_v1';

export function isMissingMigrationError(err) {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('Could not find the function') ||
    /relation\s+"?[\w.]+"?\s+does not exist/i.test(msg)
  );
}

function defaultDemoState(businessId) {
  return {
    businessId: businessId || 'demo-business',
    menuItems: [
      { id: 9001, name: 'קערת סביח מפורקת', category: 'ארוחות בוקר', price: 54, image_url: null, business_id: businessId || 'demo-business' },
      { id: 9002, name: 'טוסט גאודה כמהין', category: 'טוסטים', price: 46, image_url: null, business_id: businessId || 'demo-business' },
      { id: 9003, name: 'קפוצ׳ינו גדול', category: 'קפה', price: 18, image_url: null, business_id: businessId || 'demo-business' },
    ],
    inventoryItems: [
      { id: 501, name: 'טחינה גולמית', category: 'מזווה', unit: 'ק"ג', bom_base_unit: 'g', base_per_stock_unit: 1000, cost_per_unit: 38, current_stock: 12 },
      { id: 502, name: 'עלי רוקט', category: 'ירקות', unit: 'גרם', bom_base_unit: 'g', base_per_stock_unit: 1, cost_per_unit: 0.08, current_stock: 1500 },
      { id: 503, name: 'חציל קלוי', category: 'ירקות', unit: 'ק"ג', bom_base_unit: 'g', base_per_stock_unit: 1000, cost_per_unit: 14, current_stock: 8 },
      { id: 504, name: 'ביצה קשה', category: 'מקרר', unit: 'יח׳', bom_base_unit: 'unit', base_per_stock_unit: 1, cost_per_unit: 1.4, current_stock: 90 },
      { id: 505, name: 'עמבה', category: 'רטבים', unit: 'ליטר', bom_base_unit: 'ml', base_per_stock_unit: 1000, cost_per_unit: 28, current_stock: 4 },
      { id: 506, name: 'כוסות טייק אווי', category: 'אריזה', unit: 'קרטון 300', bom_base_unit: null, base_per_stock_unit: null, cost_per_unit: 45, current_stock: 3 },
    ],
    boms: {
      9001: {
        recipeId: 7001,
        bomVersion: 1,
        instructions: '',
        yieldPercent: 100,
        visualPromptEn: 'Top-down knolling flat lay of deconstructed sabich bowl components',
        source: 'manual',
        ingredients: [
          { id: 8001, inventory_item_id: 501, name: 'טחינה גולמית', display_name_he: 'טחינה גולמית', qty_base: 60, base_unit: 'g', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 0, prep_note: 'זילוף מעל' },
          { id: 8002, inventory_item_id: 502, name: 'עלי רוקט', display_name_he: 'עלי רוקט', qty_base: 25, base_unit: 'g', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 1, prep_note: '' },
          { id: 8003, inventory_item_id: 503, name: 'חציל קלוי', display_name_he: 'חציל קלוי', qty_base: 110, base_unit: 'g', yield_percent: 85, waste_percent: 5, is_optional: false, sort_order: 2, prep_note: '' },
          { id: 8004, inventory_item_id: 504, name: 'ביצה קשה', display_name_he: 'ביצה קשה', qty_base: 1, base_unit: 'unit', yield_percent: 100, waste_percent: 0, is_optional: false, sort_order: 3, prep_note: '' },
        ],
        steps: [
          { id: 'step-1', phase: 'prep', step_order: 1, title: 'קליית חציל', instruction: 'לפרוס חציל ולקלות בתנור עד השחמה', quantity_grams: 110, duration_seconds: 90 },
          { id: 'step-2', phase: 'assembly', step_order: 1, title: 'הרכבת קערה', instruction: 'להניח רוקט, חציל, ביצה ולזלף טחינה גולמית', quantity_grams: 60, duration_seconds: 45 },
        ],
        visuals: {},
      },
    },
    nextId: 9100,
  };
}

let inMemoryDemo = null;

function getDemoStore(businessId) {
  if (!inMemoryDemo) {
    try {
      const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(DEMO_STORAGE_KEY) : null;
      inMemoryDemo = saved ? JSON.parse(saved) : defaultDemoState(businessId);
    } catch {
      inMemoryDemo = defaultDemoState(businessId);
    }
  }
  return inMemoryDemo;
}

function persistDemoStore() {
  try {
    if (typeof sessionStorage !== 'undefined' && inMemoryDemo) {
      sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(inMemoryDemo));
    }
  } catch {
    // ignore storage limits
  }
}

export function resetDemoStore() {
  inMemoryDemo = null;
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(DEMO_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function authMeta() {
  const elevation = readStoredElevation();
  return {
    p_elevation_token: elevation?.token || null,
    p_device_id: getDeviceId(),
  };
}

export async function loadChefWorkspace(businessId) {
  if (!businessId) {
    const demo = getDemoStore('demo-business');
    return {
      demoMode: true,
      menuItems: demo.menuItems,
      inventoryItems: demo.inventoryItems,
      recipeSummaries: Object.fromEntries(
        Object.entries(demo.boms).map(([mid, b]) => [
          Number(mid),
          {
            recipeId: b.recipeId,
            bomVersion: b.bomVersion,
            ingredientCount: b.ingredients.length,
            hasKnolling: !!b.visuals?.knolling,
            hasUnresolved: false,
          },
        ])
      ),
    };
  }

  try {
    const [menuRes, invRes, recRes, visRes] = await Promise.all([
      supabase.from('menu_items').select('id, name, category, price, image_url, business_id').eq('business_id', businessId).order('category').order('name'),
      supabase.from('inventory_items').select('id, name, category, unit, base_unit, display_unit, bom_base_unit, base_per_stock_unit, weight_per_unit, units_per_kg, cost_per_unit, current_stock, pan_image_url').eq('business_id', businessId).order('name'),
      supabase.from('recipes').select('id, menu_item_id, bom_version').eq('business_id', businessId),
      supabase.from('dish_visuals').select('id, menu_item_id, kind, is_current').eq('business_id', businessId).eq('is_current', true),
    ]);

    const firstErr = menuRes.error || invRes.error || recRes.error || visRes.error;
    if (firstErr) {
      throw firstErr;
    }

    const menuItems = menuRes.data || [];
    const inventoryItems = invRes.data || [];
    const recipes = recRes.data || [];
    const visuals = visRes.data || [];

    const recipeIds = recipes.map((r) => r.id);
    let riList = [];
    if (recipeIds.length > 0) {
      const { data: riData, error: riError } = await supabase
        .from('recipe_ingredients')
        .select('id, recipe_id, inventory_item_id, qty_base, base_unit')
        .in('recipe_id', recipeIds);
      if (riError) throw riError;
      riList = riData || [];
    }

    const knollingByMenu = new Set(visuals.filter((v) => v.kind === 'knolling').map((v) => v.menu_item_id));
    const recipeSummaries = {};
    for (const r of recipes) {
      const lines = riList.filter((ri) => ri.recipe_id === r.id);
      recipeSummaries[r.menu_item_id] = {
        recipeId: r.id,
        bomVersion: r.bom_version || 1,
        ingredientCount: lines.length,
        hasKnolling: knollingByMenu.has(r.menu_item_id),
        hasUnresolved: false,
      };
    }

    return { demoMode: false, menuItems, inventoryItems, recipeSummaries };
  } catch (err) {
    if (!isMissingMigrationError(err)) {
      throw err;
    }
    const demo = getDemoStore(businessId);
    // Keep real menu/inventory items if they loaded before missing migration error
    try {
      const [m, i] = await Promise.all([
        supabase.from('menu_items').select('id, name, category, price, image_url, business_id').eq('business_id', businessId).order('name'),
        supabase.from('inventory_items').select('id, name, category, unit, base_unit, display_unit, weight_per_unit, units_per_kg, cost_per_unit, current_stock, pan_image_url').eq('business_id', businessId).order('name'),
      ]);
      if (m.data?.length) demo.menuItems = m.data;
      if (i.data?.length) demo.inventoryItems = i.data;
    } catch {
      // keep pre-seeded demo items
    }

    return {
      demoMode: true,
      menuItems: demo.menuItems,
      inventoryItems: demo.inventoryItems,
      recipeSummaries: Object.fromEntries(
        Object.entries(demo.boms).map(([mid, b]) => [
          Number(mid),
          {
            recipeId: b.recipeId,
            bomVersion: b.bomVersion,
            ingredientCount: b.ingredients.length,
            hasKnolling: !!b.visuals?.knolling,
            hasUnresolved: false,
          },
        ])
      ),
    };
  }
}

function normalizeAnchorPayload(anchors = []) {
  return (anchors || []).map((a) => {
    const inst = Number(a.instance_no || 1);
    return {
      ...a,
      instance_no: inst,
      show_label: typeof a.show_label === 'boolean' ? a.show_label : inst === 1,
    };
  });
}

export async function loadDishDetails(businessId, menuItemId, inventoryItems = [], demoMode = false) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const bom = demo.boms[menuItemId];
    if (!bom) {
      return {
        recipeId: null,
        bomVersion: 0,
        instructions: '',
        yieldPercent: 100,
        visualPromptEn: '',
        source: 'manual',
        ingredients: [],
        steps: [],
        visuals: {},
      };
    }
    return JSON.parse(JSON.stringify(bom));
  }

  const invMap = new Map((inventoryItems || []).map((i) => [Number(i.id), i]));

  const [recRes, visRes] = await Promise.all([
    supabase
      .from('recipes')
      .select('*')
      .eq('business_id', businessId)
      .eq('menu_item_id', menuItemId)
      .order('id', { ascending: false })
      .limit(1),
    supabase
      .from('dish_visuals')
      .select('*')
      .eq('business_id', businessId)
      .eq('menu_item_id', menuItemId)
      .eq('is_current', true),
  ]);

  const recipe = recRes.data?.[0] || null;
  let ingredients = [];
  let steps = [];

  if (recipe) {
    const [riRes, stRes] = await Promise.all([
      supabase.from('recipe_ingredients').select('*').eq('recipe_id', recipe.id).order('sort_order').order('id'),
      supabase.from('recipe_steps').select('*').eq('recipe_id', recipe.id).order('step_order'),
    ]);

    ingredients = (riRes.data || []).map((row, idx) => {
      const inv = invMap.get(Number(row.inventory_item_id));
      const baseUnit = row.base_unit || inferItemBaseUnit(inv) || 'g';
      return {
        id: row.id,
        inventory_item_id: row.inventory_item_id,
        name: inv?.name || row.display_name_he || 'פריט לא ידוע',
        display_name_he: row.display_name_he || inv?.name || '',
        qty_base: row.qty_base != null ? Number(row.qty_base) : Number(row.quantity_used || 0),
        base_unit: baseUnit,
        yield_percent: row.yield_percent != null ? Number(row.yield_percent) : 100,
        waste_percent: row.waste_percent != null ? Number(row.waste_percent) : 0,
        is_optional: Boolean(row.is_optional),
        sort_order: row.sort_order ?? idx,
        prep_note: row.prep_note || '',
        pan_image_url: inv?.pan_image_url || null,
      };
    });

    steps = (stRes.data || []).map((s) => ({
      id: s.id,
      phase: s.phase,
      step_order: s.step_order,
      title: s.title || '',
      instruction: s.instruction,
      quantity_grams: s.quantity_grams != null ? Number(s.quantity_grams) : null,
      duration_seconds: s.duration_seconds != null ? Number(s.duration_seconds) : null,
    }));
  }

  const visuals = {};
  const visList = visRes.data || [];
  if (visList.length > 0) {
    const { data: anchors } = await supabase
      .from('dish_visual_anchors')
      .select('*')
      .in('visual_id', visList.map((v) => v.id));

    for (const v of visList) {
      visuals[v.kind] = {
        ...v,
        anchors: normalizeAnchorPayload(
          (anchors || []).filter((a) => a.visual_id === v.id).map((a) => ({
            ...a,
            x: Number(a.x),
            y: Number(a.y),
          }))
        ),
      };
    }
  }

  return {
    recipeId: recipe?.id || null,
    bomVersion: recipe ? Number(recipe.bom_version || 1) : 0,
    instructions: recipe?.instructions || '',
    yieldPercent: recipe?.yield_percent != null ? Number(recipe.yield_percent) : 100,
    visualPromptEn: recipe?.visual_prompt_en || '',
    source: recipe?.source || 'manual',
    ingredients,
    steps,
    visuals,
  };
}

export async function saveDishBom({ businessId, menuItemId, payload, expectedBomVersion, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const cur = demo.boms[menuItemId];
    const curVer = cur ? cur.bomVersion : 0;
    if (expectedBomVersion != null && curVer !== expectedBomVersion) {
      const err = new Error('stale_bom');
      err.code = 'stale_bom';
      throw err;
    }
    const nextVer = curVer + 1;
    const ingredients = (payload.ingredients || []).map((ing, idx) => ({
      ...ing,
      id: typeof ing.id === 'number' ? ing.id : ++demo.nextId,
      sort_order: idx,
    }));
    const steps = (payload.steps || []).map((s, idx) => ({
      ...s,
      id: s.id || `step-${++demo.nextId}`,
      step_order: s.step_order || s.order || idx + 1,
    }));
    demo.boms[menuItemId] = {
      recipeId: cur?.recipeId || ++demo.nextId,
      bomVersion: nextVer,
      instructions: payload.instructions || '',
      yieldPercent: payload.yield_percent ?? 100,
      visualPromptEn: payload.visual_prompt_en || '',
      source: payload.source || 'manual',
      ingredients,
      steps,
      visuals: cur?.visuals || {},
    };
    persistDemoStore();
    return { recipe_id: demo.boms[menuItemId].recipeId, bom_version: nextVer, card: null, ingredients };
  }

  const { data, error } = await supabase.rpc('save_dish_bom', {
    p_business_id: businessId,
    p_menu_item_id: Number(menuItemId),
    p_payload: payload,
    p_expected_bom_version: expectedBomVersion,
    ...authMeta(),
  });

  if (error) {
    if (String(error.message || '').includes('stale_bom')) {
      const stale = new Error('stale_bom');
      stale.code = 'stale_bom';
      throw stale;
    }
    throw error;
  }
  return data;
}

export async function saveDishVisual({ businessId, menuItemId, kind, imageUrl, meta, anchors, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const cur = demo.boms[menuItemId] || (demo.boms[menuItemId] = {
      recipeId: ++demo.nextId,
      bomVersion: 1,
      instructions: '',
      yieldPercent: 100,
      visualPromptEn: '',
      source: 'manual',
      ingredients: [],
      steps: [],
      visuals: {},
    });
    const visualId = `vis-${++demo.nextId}`;
    cur.visuals[kind] = {
      id: visualId,
      menu_item_id: menuItemId,
      kind,
      image_url: imageUrl,
      ...meta,
      is_current: true,
      anchors: normalizeAnchorPayload(anchors).map((a) => ({ ...a, visual_id: visualId })),
    };
    persistDemoStore();
    return { visual_id: visualId, card: null };
  }

  const { data, error } = await supabase.rpc('save_dish_visual', {
    p_business_id: businessId,
    p_menu_item_id: Number(menuItemId),
    p_kind: kind,
    p_image_url: imageUrl,
    p_meta: meta || {},
    p_anchors: normalizeAnchorPayload(anchors),
    ...authMeta(),
  });
  if (error) throw error;
  return data;
}

export async function saveDishAnchors({ businessId, menuItemId, kind = 'knolling', visualId, anchors, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const cur = demo.boms[menuItemId];
    if (cur?.visuals?.[kind]) {
      cur.visuals[kind].anchors = normalizeAnchorPayload(anchors);
      persistDemoStore();
    }
    return { ok: true };
  }

  const { data, error } = await supabase.rpc('save_dish_anchors', {
    p_visual_id: visualId,
    p_anchors: normalizeAnchorPayload(anchors),
    ...authMeta(),
  });
  if (error) throw error;
  return data;
}

export async function setInventoryUnitConversion({ businessId, inventoryItemId, bomBaseUnit, basePerStockUnit, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const item = demo.inventoryItems.find((i) => Number(i.id) === Number(inventoryItemId));
    if (item) {
      item.bom_base_unit = bomBaseUnit;
      item.base_per_stock_unit = Number(basePerStockUnit);
      persistDemoStore();
    }
    return { ok: true, inventory_item_id: inventoryItemId };
  }

  const { data, error } = await supabase.rpc('set_inventory_unit_conversion', {
    p_business_id: businessId,
    p_inventory_item_id: Number(inventoryItemId),
    p_bom_base_unit: bomBaseUnit,
    p_base_per_stock_unit: Number(basePerStockUnit),
    ...authMeta(),
  });
  if (error) throw error;
  return data;
}

export async function createInventoryItemForBom({ businessId, name, category, unit, bomBaseUnit, basePerStockUnit, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const item = {
      id: ++demo.nextId,
      business_id: businessId || 'demo-business',
      name,
      category: category || 'כללי',
      unit: unit || 'גרם',
      bom_base_unit: bomBaseUnit || null,
      base_per_stock_unit: basePerStockUnit ? Number(basePerStockUnit) : null,
      cost_per_unit: 0,
      current_stock: 0,
    };
    demo.inventoryItems.push(item);
    persistDemoStore();
    return item;
  }

  const { data, error } = await supabase.rpc('create_inventory_item_for_bom', {
    p_business_id: businessId,
    p_name: name,
    p_category: category || 'כללי',
    p_unit: unit || 'גרם',
    p_bom_base_unit: bomBaseUnit || null,
    p_base_per_stock_unit: basePerStockUnit ? Number(basePerStockUnit) : null,
    ...authMeta(),
  });
  if (error) throw error;
  return data;
}


export async function updateMenuItemPhoto({ businessId, menuItemId, imageUrl, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const m = demo.menuItems.find((x) => Number(x.id) === Number(menuItemId));
    if (m) {
      m.image_url = imageUrl;
      persistDemoStore();
    }
    return { ok: true };
  }
  const { error } = await supabase
    .from("menu_items")
    .update({ image_url: imageUrl })
    .eq("id", menuItemId)
    .eq("business_id", businessId);
  if (error) throw error;
  return { ok: true };
}


export async function saveInventoryPanImage({ businessId, inventoryItemId, panImageUrl, demoMode }) {
  if (demoMode || !businessId) {
    const demo = getDemoStore(businessId);
    const inv = demo.inventoryItems.find((x) => Number(x.id) === Number(inventoryItemId));
    if (inv) {
      inv.pan_image_url = panImageUrl;
      persistDemoStore();
    }
    return { ok: true, pan_image_url: panImageUrl };
  }
  const { error } = await supabase
    .from('inventory_items')
    .update({ pan_image_url: panImageUrl })
    .eq('id', inventoryItemId)
    .eq('business_id', businessId);
  if (error) throw error;
  return { ok: true, pan_image_url: panImageUrl };
}
