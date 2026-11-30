import React, { useMemo } from 'react';
import { tr } from '@/lib/i18n/tr';
import { formatQtyHe } from '@/lib/bom/units';

const BREAD_AMBIENT_RE = /פיתה|לאפה|לחם|לחמני|בגט|ג'בטה|טורטיה|מאפה|pita|laffa|bread|bun|baguette|ciabatta|tortilla/i;
const SAUCE_GARNISH_RE = /רוטב|טחינה|עמבה|סחוג|מיונז|קטשופ|חרדל|פסטו|תבלין|מלח|פלפל|פטרוזיליה|כוסברה|שומשום|sauce|tahini|amba|schug|mayo|spice|herb|parsley|cilantro|garnish/i;

export const GN_ASPECT_RATIOS = {
  '1/3': '176 / 325',
  '1/6': '176 / 162',
  '1/9': '176 / 108',
};

/**
 * Resolves the station/container type for an ingredient: 'gn' (default), 'basket', or 'warmer'.
 */
export function resolveStationType(ingredient, stationOverrides = {}) {
  if (!ingredient) return 'gn';
  const invId = ingredient.inventory_item_id ?? ingredient.id;
  const override = invId != null ? stationOverrides[String(invId)] : null;
  if (override === 'gn' || override === 'basket' || override === 'warmer') {
    return override;
  }
  if (
    ingredient.station_type === 'gn' ||
    ingredient.station_type === 'basket' ||
    ingredient.station_type === 'warmer'
  ) {
    return ingredient.station_type;
  }
  const name = `${ingredient.display_name_he || ingredient.name || ''} ${ingredient.category || ''}`;
  if (BREAD_AMBIENT_RE.test(name)) {
    return 'basket';
  }
  return 'gn';
}

/**
 * Selects GN pan size ('1/3', '1/6', '1/9') for a refrigerated GN ingredient.
 * Returns null for non-GN items (basket / warmer).
 */
export function selectGnPanSize(ingredient, _allIngredients = [], stationOverrides = {}) {
  if (!ingredient) return '1/6';
  if (resolveStationType(ingredient, stationOverrides) !== 'gn') {
    return null;
  }
  const qty = Number(ingredient.qty_base ?? ingredient.quantity ?? 0);
  const unit = String(ingredient.base_unit || 'g').toLowerCase();
  const name = String(ingredient.display_name_he || ingredient.name || '');

  if (SAUCE_GARNISH_RE.test(name)) {
    return '1/9';
  }
  if ((unit === 'g' || unit === 'ml') && qty >= 120) {
    return '1/3';
  }
  if ((unit === 'g' || unit === 'ml') && qty > 0 && qty <= 35) {
    return '1/9';
  }
  if (ingredient.is_optional && qty <= 50) {
    return '1/9';
  }
  return '1/6';
}

function findStepOrderForIngredient(ing, steps = []) {
  if (!steps || !steps.length) return null;
  const rid = ing.recipe_ingredient_id ?? ing.id;
  const invId = ing.inventory_item_id;
  const name = String(ing.display_name_he || ing.name || '').trim().toLowerCase();

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (rid != null && s.recipe_ingredient_id != null && Number(s.recipe_ingredient_id) === Number(rid)) {
      return Number(s.step_order ?? i + 1);
    }
    if (invId != null && s.inventory_item_id != null && Number(s.inventory_item_id) === Number(invId)) {
      return Number(s.step_order ?? i + 1);
    }
    const text = `${s.title || ''} ${s.instruction || ''}`.toLowerCase();
    if (name && name.length >= 2 && text.includes(name)) {
      return Number(s.step_order ?? i + 1);
    }
  }
  return null;
}

/**
 * Orders BOM ingredients for the prep-line view:
 * 1) Basket/warmer items at the start (right end in RTL)
 * 2) GN items ordered by referenced step_order, then sort_order
 */
export function orderIngredientsForPrepLine(ingredients = [], steps = [], stationOverrides = {}) {
  const enriched = (ingredients || []).filter(Boolean).map((ing, idx) => {
    const stationType = resolveStationType(ing, stationOverrides);
    const stepOrder = findStepOrderForIngredient(ing, steps);
    const sortOrder = ing.sort_order ?? idx;
    return {
      ...ing,
      _stationType: stationType,
      _stepOrder: stepOrder,
      _sortOrder: sortOrder,
      _origIdx: idx,
      _gnSize: stationType === 'gn' ? selectGnPanSize(ing, ingredients, stationOverrides) : null,
    };
  });

  const byOrder = (a, b) => {
    const sa = a._stepOrder ?? 10000 + a._sortOrder;
    const sb = b._stepOrder ?? 10000 + b._sortOrder;
    if (sa !== sb) return sa - sb;
    if (a._sortOrder !== b._sortOrder) return a._sortOrder - b._sortOrder;
    return a._origIdx - b._origIdx;
  };

  const containerItems = enriched.filter((i) => i._stationType !== 'gn').sort(byOrder);
  const gnItems = enriched.filter((i) => i._stationType === 'gn').sort(byOrder);

  return {
    containerItems,
    gnItems,
    orderedItems: [...containerItems, ...gnItems],
  };
}

export default function PrepLineView({
  ingredients = [],
  steps = [],
  stationOverrides = {},
  selectedId = null,
  changedIds = null,
  onSelectIngredient,
}) {
  const { containerItems, gnItems, orderedItems } = useMemo(
    () => orderIngredientsForPrepLine(ingredients, steps, stationOverrides),
    [ingredients, steps, stationOverrides]
  );

  if (!orderedItems.length) {
    return (
      <div
        data-testid="prep-line-empty"
        className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-xs font-bold text-slate-500"
      >
        {tr('הוסף רכיבים לעץ המוצר כדי להציג את תצוגת הפס.')}
      </div>
    );
  }

  const hasOverflow = orderedItems.length > 9;

  const renderStationCard = (item, displayIndex) => {
    const id = item.recipe_ingredient_id ?? item.id ?? item.inventory_item_id ?? displayIndex;
    const key = String(id);
    const name = item.display_name_he || item.name || '';
    const qty = Number(item.qty_base ?? item.quantity ?? 0);
    const baseUnit = item.base_unit || 'g';
    const qtyLabel = formatQtyHe(qty, baseUnit);
    const isSelected = selectedId != null && String(selectedId) === key;
    const isChanged = Boolean(changedIds && changedIds.has(key));
    const isContainer = item._stationType !== 'gn';
    const isWarmer = item._stationType === 'warmer';
    const gnSize = item._gnSize || '1/6';
    const panImageUrl = item.pan_image_url || null;
    const stepBadge = item._stepOrder ?? displayIndex + 1;

    return (
      <button
        key={key}
        type="button"
        data-testid={`prep-line-item-${key}`}
        data-station-type={item._stationType}
        data-gn-size={gnSize || ''}
        aria-label={`${name} — ${qtyLabel}${item.is_optional ? ` (${tr('אופציונלי')})` : ''}`}
        onClick={() => onSelectIngredient?.(item, item._stepOrder != null ? item._stepOrder - 1 : null)}
        className={`snap-start group flex flex-col items-center text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] rounded-xl transition ${
          hasOverflow ? 'shrink-0 w-[92px]' : 'flex-1 min-w-[66px] max-w-[148px]'
        } ${isSelected ? 'ring-2 ring-[#F97316] bg-orange-50/40 p-1' : 'p-0.5'} ${
          isChanged ? 'ring-2 ring-[#F97316] bg-amber-50' : ''
        }`}
      >
        {/* Pan or Basket/Warmer Vessel */}
        {isContainer ? (
          <div
            className={`w-full h-[108px] rounded-2xl p-1.5 flex items-center justify-center relative overflow-hidden transition ${
              isWarmer
                ? 'bg-gradient-to-b from-amber-100 to-amber-200 border-2 border-amber-400/80 shadow-inner'
                : 'bg-gradient-to-b from-[#EFE3CE] to-[#DFC8A2] border-2 border-[#B8925A]/70 shadow-inner'
            } ${item.is_optional ? 'border-dashed' : ''}`}
          >
            <div className="w-full h-full rounded-xl overflow-hidden bg-white/60 border border-black/10 flex items-center justify-center">
              {panImageUrl ? (
                <img src={panImageUrl} alt={name} className="w-full h-full object-cover" draggable={false} />
              ) : (
                <span className="text-2xl font-black text-[#7C5C34]">
                  {isWarmer ? '🔥' : '🧺'}
                </span>
              )}
            </div>
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-white/90 text-[10px] font-extrabold text-[#6B5344] border border-[#E8D5C4]">
              {isWarmer ? tr('מחמם') : tr('סל')}
            </span>
          </div>
        ) : (
          <div className="w-full flex items-end justify-center h-[126px]">
            <div
              style={{ aspectRatio: GN_ASPECT_RATIOS[gnSize] || GN_ASPECT_RATIOS['1/6'] }}
              className={`w-full max-h-[126px] rounded-xl p-1.5 bg-gradient-to-b from-slate-200 via-slate-100 to-slate-300 border-2 shadow-inner relative overflow-hidden flex items-center justify-center ${
                item.is_optional ? 'border-dashed border-slate-500' : 'border-slate-400/85'
              }`}
            >
              <div className="w-full h-full rounded-lg overflow-hidden bg-slate-800/5 border border-slate-400/50 flex items-center justify-center">
                {panImageUrl ? (
                  <img src={panImageUrl} alt={name} className="w-full h-full object-cover" draggable={false} />
                ) : (
                  <span className="text-base font-black text-slate-600 select-none">
                    {name.slice(0, 2)}
                  </span>
                )}
              </div>
              <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-slate-900/70 text-white text-[9px] font-bold leading-none">
                {gnSize}
              </span>
            </div>
          </div>
        )}

        {/* Label under vessel: step badge, name >= 13px, live quantity */}
        <div className="mt-1.5 w-full space-y-0.5">
          <div className="flex items-center justify-center gap-1">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#1C1917] text-white text-[11px] font-extrabold shrink-0">
              {stepBadge}
            </span>
            <span className="text-[13px] font-bold text-[#1C1917] leading-tight line-clamp-2">
              {name}
            </span>
          </div>
          <div
            data-testid={`prep-line-qty-${key}`}
            className="text-[13px] font-extrabold text-[#4F7A6A] tabular-nums whitespace-nowrap"
          >
            {qtyLabel}
          </div>
          {item.is_optional && (
            <div className="text-[11px] font-bold text-slate-500">
              ({tr('אופציונלי')})
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <div
      data-testid="prep-line-view"
      dir="rtl"
      className="relative rounded-2xl border border-slate-300/90 bg-gradient-to-b from-slate-100 to-slate-200/70 p-3 shadow-inner"
    >
      <div
        data-testid="prep-line-rail"
        className={`flex flex-nowrap items-end gap-2 ${
          hasOverflow ? 'overflow-x-auto snap-x snap-mandatory pb-2' : 'overflow-x-auto pb-1'
        }`}
      >
        {/* Separate Bread/Ambient Basket or Warmer Container at the start (right end in RTL) */}
        {containerItems.length > 0 && (
          <div
            data-testid="prep-line-container-group"
            className={`flex flex-nowrap items-end gap-2 shrink-0 pl-2 ${
              gnItems.length > 0 ? 'border-l-2 border-dashed border-slate-300/90 ml-1' : ''
            }`}
          >
            {containerItems.map((item, idx) => renderStationCard(item, idx))}
          </div>
        )}

        {/* Refrigerated GN Pan Rail */}
        {gnItems.length > 0 && (
          <div
            data-testid="prep-line-gn-rail"
            className={`flex flex-nowrap items-end gap-1.5 ${hasOverflow ? 'shrink-0' : 'flex-1 min-w-0'}`}
          >
            {gnItems.map((item, idx) => renderStationCard(item, containerItems.length + idx))}
          </div>
        )}
      </div>

      {/* Edge fade hint when > 9 items */}
      {hasOverflow && (
        <div
          aria-hidden="true"
          data-testid="prep-line-overflow-fade"
          className="pointer-events-none absolute top-0 left-0 bottom-0 w-10 rounded-l-2xl bg-gradient-to-r from-slate-200/95 to-transparent"
        />
      )}
    </div>
  );
}
