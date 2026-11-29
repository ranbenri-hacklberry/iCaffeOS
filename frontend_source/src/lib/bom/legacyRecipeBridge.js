import { supabase } from '@/lib/supabase';

/**
 * Reads recipe ingredient lines for a menu item via the SECURITY DEFINER RPC
 * `get_recipe_lines_for_menu_item` (safe under RLS for POS cashiers and anon kiosks).
 * Falls back to direct table reads if the migration has not been applied yet.
 */
export async function fetchRecipeLinesSafe(businessId, menuItemId) {
  if (!menuItemId) return [];

  if (businessId) {
    const { data, error } = await supabase.rpc('get_recipe_lines_for_menu_item', {
      p_business_id: businessId,
      p_menu_item_id: Number(menuItemId),
    });
    if (!error && Array.isArray(data)) {
      return data;
    }
  }

  // Fallback for unmigrated databases
  const { data: recipeRows } = await supabase
    .from('recipes')
    .select('id')
    .eq('menu_item_id', menuItemId)
    .order('id', { ascending: false })
    .limit(1);

  const recipeId = recipeRows?.[0]?.id;
  if (!recipeId) return [];

  const { data: lines } = await supabase
    .from('recipe_ingredients')
    .select('inventory_item_id, qty_base, base_unit, quantity_used, unit_of_measure')
    .eq('recipe_id', recipeId);

  return lines || [];
}
