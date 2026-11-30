import { supabase } from '@/lib/supabase';
import { isMissingMigrationError } from '@/lib/chefPanel/api';

/**
 * Reads recipe ingredient lines for a menu item via the SECURITY DEFINER RPC
 * `get_recipe_lines_for_menu_item` (safe under RLS for POS cashiers and anon kiosks).
 * When no BOM recipe rows exist yet, falls back to `get_legacy_recipe_links` (L2) so
 * single-ingredient ModifierModal stock display remains functional.
 * Falls back to direct table reads ONLY when the migration RPCs do not exist yet.
 */
export async function fetchRecipeLinesSafe(businessId, menuItemId) {
  if (!menuItemId) return [];

  if (businessId) {
    const { data, error } = await supabase.rpc('get_recipe_lines_for_menu_item', {
      p_business_id: businessId,
      p_menu_item_id: Number(menuItemId),
    });

    if (!error && Array.isArray(data)) {
      if (data.length > 0) {
        return data;
      }
      const { data: legacyLinks, error: legacyError } = await supabase.rpc('get_legacy_recipe_links', {
        p_business_id: businessId,
        p_menu_item_id: Number(menuItemId),
      });
      if (!legacyError && Array.isArray(legacyLinks)) {
        return legacyLinks;
      }
      return [];
    }

    if (error && !isMissingMigrationError(error)) {
      return [];
    }
  }

  // Fallback ONLY for unmigrated databases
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
