import { useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { tr } from '@/lib/i18n/tr';
import { inferItemBaseUnit, costOfLine } from '@/lib/bom/units';
import { readStoredElevation } from '@/lib/managerElevation';
import { getDeviceId } from '@/lib/deviceId';

export const useRecipe = (businessId) => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [inventoryOptions, setInventoryOptions] = useState([]);
    const [recipeId, setRecipeId] = useState(null);
    const [bomVersion, setBomVersion] = useState(0);

    // Fetch Inventory Options (Reference Data)
    const fetchInventoryOptions = useCallback(async () => {
        if (!businessId) return [];
        try {
            let { data, error: err } = await supabase
                .from('inventory_items')
                .select('id, name, category, unit, base_unit, display_unit, bom_base_unit, base_per_stock_unit, weight_per_unit, units_per_kg, cost_per_unit')
                .eq('business_id', businessId)
                .order('name');

            // Fallback if bom_base_unit / base_per_stock_unit migration is not applied yet
            if (err) {
                const legacy = await supabase
                    .from('inventory_items')
                    .select('id, name, category, unit, base_unit, display_unit, weight_per_unit, units_per_kg, cost_per_unit')
                    .eq('business_id', businessId)
                    .order('name');
                if (legacy.error) throw legacy.error;
                data = legacy.data;
            }

            const mapped = (data || []).map(item => ({
                ...item,
                cost: Number(item.cost_per_unit || item.price || 0),
                inferred_base_unit: inferItemBaseUnit(item),
                displayUnit: item.display_unit || item.unit || item.base_unit,
            }));

            setInventoryOptions(mapped);
            return mapped;
        } catch (err) {
            console.error('Error fetching inventory:', err);
            return [];
        }
    }, [businessId]);

    // Load Recipe for an Item
    const loadRecipe = useCallback(async (menuItemId, existingInventory = []) => {
        if (!menuItemId) return [];
        setLoading(true);
        setError(null);
        try {
            let query = supabase
                .from('recipes')
                .select('*')
                .eq('menu_item_id', menuItemId)
                .order('id', { ascending: false })
                .limit(1);

            if (businessId) {
                query = query.eq('business_id', businessId);
            }

            const { data: recipeRows } = await query;
            const recipeRow = recipeRows?.[0];

            if (!recipeRow?.id) {
                setRecipeId(null);
                setBomVersion(0);
                setLoading(false);
                return [];
            }

            setRecipeId(recipeRow.id);
            setBomVersion(Number(recipeRow.bom_version || 1));

            const { data: ingredients } = await supabase
                .from('recipe_ingredients')
                .select('*')
                .eq('recipe_id', recipeRow.id)
                .order('sort_order', { ascending: true })
                .order('id', { ascending: true });

            const lookupList = existingInventory.length ? existingInventory : inventoryOptions;
            const invMap = new Map(lookupList.map(i => [String(i.id), i]));

            const mappedComponents = (ingredients || []).map((row, idx) => {
                const invItem = invMap.get(String(row.inventory_item_id));
                const price = Number(invItem?.cost_per_unit || invItem?.price || 0);
                const inferredUnit = row.base_unit || inferItemBaseUnit(invItem) || 'g';
                const qtyBase = row.qty_base != null ? Number(row.qty_base) : Number(row.quantity_used || 0);
                const computedCost = row.qty_base != null
                    ? costOfLine(qtyBase, inferredUnit, invItem, {
                        yieldPercent: row.yield_percent,
                        wastePercent: row.waste_percent,
                    })
                    : price * Number(row.quantity_used || 0);

                return {
                    id: row.id,
                    inventory_item_id: row.inventory_item_id,
                    name: invItem?.name || row.display_name_he || tr('פריט לא ידוע'),
                    display_name_he: row.display_name_he || invItem?.name || '',
                    quantity: qtyBase,
                    qty_base: qtyBase,
                    base_unit: inferredUnit,
                    unit: row.unit_of_measure || invItem?.unit || invItem?.base_unit || inferredUnit,
                    yield_percent: row.yield_percent != null ? Number(row.yield_percent) : 100,
                    waste_percent: row.waste_percent != null ? Number(row.waste_percent) : 0,
                    is_optional: Boolean(row.is_optional),
                    sort_order: row.sort_order ?? idx,
                    prep_note: row.prep_note || '',
                    price,
                    subtotal: computedCost ?? 0,
                    isNew: false
                };
            });

            return mappedComponents;
        } catch (err) {
            console.error('Error loading recipe:', err);
            setError(tr('שגיאה בטעינת מתכון'));
            return [];
        } finally {
            setLoading(false);
        }
    }, [businessId, inventoryOptions]);

    // Calculate Single Ingredient
    const calculateIngredient = (invId, quantityStr, unitStr) => {
        const invItem = inventoryOptions.find(i => String(i.id) === String(invId));
        if (!invItem) return null;

        const baseUnit = unitStr && ['g', 'ml', 'unit'].includes(unitStr)
            ? unitStr
            : (inferItemBaseUnit(invItem) || 'g');
        const quantity = Number(quantityStr) || 0;
        const cost = invItem.cost_per_unit || invItem.price || 0;
        const subtotal = costOfLine(quantity, baseUnit, invItem) ?? (cost * quantity);

        return {
            id: `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            inventory_item_id: Number(invId),
            name: invItem.name,
            display_name_he: invItem.name,
            quantity,
            qty_base: quantity,
            base_unit: baseUnit,
            unit: invItem.unit || invItem.base_unit || baseUnit,
            yield_percent: 100,
            waste_percent: 0,
            is_optional: false,
            sort_order: 0,
            prep_note: '',
            price: cost,
            subtotal,
            isNew: true
        };
    };

    // Save Logic: prefers save_dish_bom RPC, falls back to direct writes pre-migration
    const saveRecipe = async (menuItemId, components, deletedIds, extra = {}) => {
        const elevation = readStoredElevation();
        const payload = {
            instructions: extra.instructions ?? null,
            yield_percent: extra.yield_percent ?? null,
            visual_prompt_en: extra.visual_prompt_en ?? null,
            source: extra.source ?? 'manual',
            ingredients: (components || []).map((comp, idx) => ({
                id: typeof comp.id === 'number' ? comp.id : null,
                inventory_item_id: Number(comp.inventory_item_id),
                qty_base: Number(comp.qty_base ?? comp.quantity ?? 0),
                base_unit: comp.base_unit || inferItemBaseUnit(comp) || 'g',
                yield_percent: comp.yield_percent != null ? Number(comp.yield_percent) : null,
                waste_percent: comp.waste_percent != null ? Number(comp.waste_percent) : null,
                is_optional: Boolean(comp.is_optional),
                sort_order: comp.sort_order ?? idx,
                display_name_he: comp.display_name_he || comp.name || null,
                prep_note: comp.prep_note || null,
            })),
            steps: extra.steps ?? [],
        };

        if (businessId) {
            const { data, error: rpcError } = await supabase.rpc('save_dish_bom', {
                p_business_id: businessId,
                p_menu_item_id: Number(menuItemId),
                p_payload: payload,
                p_expected_bom_version: extra.expectedBomVersion ?? bomVersion,
                p_elevation_token: elevation?.token || null,
                p_device_id: getDeviceId(),
            });

            if (!rpcError && data) {
                setRecipeId(data.recipe_id);
                setBomVersion(Number(data.bom_version || 1));
                return data;
            }

            if (rpcError && String(rpcError.message || '').includes('stale_bom')) {
                const staleErr = new Error('stale_bom');
                staleErr.code = 'stale_bom';
                throw staleErr;
            }

            const msg = String(rpcError?.message || '');
            const missingRpc = rpcError?.code === 'PGRST202' || rpcError?.code === '42883' || msg.includes('save_dish_bom');
            if (!missingRpc && rpcError) {
                throw rpcError;
            }
        }

        // Legacy fallback when save_dish_bom is not deployed yet
        let currentRecipeId = recipeId;
        if (!currentRecipeId) {
            const { data: existing } = await supabase
                .from('recipes')
                .select('id')
                .eq('menu_item_id', menuItemId)
                .maybeSingle();
            if (existing) {
                currentRecipeId = existing.id;
            } else {
                const { data: newRec } = await supabase
                    .from('recipes')
                    .insert({
                        menu_item_id: menuItemId,
                        business_id: businessId || null,
                        preparation_quantity: 1,
                    })
                    .select()
                    .single();
                if (!newRec) throw new Error('Failed to create recipe record');
                currentRecipeId = newRec.id;
            }
            setRecipeId(currentRecipeId);
        }

        if (deletedIds && deletedIds.size > 0) {
            const idsList = Array.from(deletedIds).filter(id => typeof id === 'number');
            if (idsList.length) {
                await supabase.from('recipe_ingredients').delete().in('id', idsList);
            }
        }

        const attempts = components.map((comp) => {
            const row = {
                recipe_id: currentRecipeId,
                inventory_item_id: comp.inventory_item_id,
                quantity_used: comp.quantity,
                unit_of_measure: comp.unit || comp.base_unit || 'kg',
            };
            if (comp.isNew || typeof comp.id === 'string') {
                return supabase.from('recipe_ingredients').insert(row);
            }
            return supabase.from('recipe_ingredients').update(row).eq('id', comp.id);
        });

        await Promise.all(attempts);
        return true;
    };

    return {
        recipeId,
        bomVersion,
        loading,
        error,
        inventoryOptions,
        fetchInventoryOptions,
        loadRecipe,
        calculateIngredient,
        saveRecipe
    };
};
