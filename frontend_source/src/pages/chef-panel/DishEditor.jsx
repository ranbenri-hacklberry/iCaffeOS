import React, { useMemo } from 'react';
import { Save, RotateCcw, ChefHat, AlertTriangle } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { toStock, costOfLine } from '@/lib/bom/units';
import BomTable from './BomTable';
import PrepSteps from './PrepSteps';
import ByoAiImport from './ByoAiImport';

export default function DishEditor({
  businessId,
  menuItem,
  draft,
  inventoryItems,
  demoMode,
  dirty,
  saving,
  errorMsg,
  onChangeDraft,
  onSave,
  onCancel,
  onReload,
  onSaveConversion,
  onInventoryCreated,
  visualsSection = null,
}) {
  const invMap = useMemo(
    () => new Map((inventoryItems || []).map((i) => [Number(i.id), i])),
    [inventoryItems]
  );

  const hasUnresolved = useMemo(() => {
    return (draft.ingredients || []).some((line) => {
      const inv = invMap.get(Number(line.inventory_item_id));
      return toStock(Number(line.qty_base ?? 0), line.base_unit || 'g', inv) === null;
    });
  }, [draft.ingredients, invMap]);

  const foodCostStats = useMemo(() => {
    let cost = 0;
    for (const line of draft.ingredients || []) {
      const inv = invMap.get(Number(line.inventory_item_id));
      const c = costOfLine(Number(line.qty_base ?? 0), line.base_unit || 'g', inv, {
        yieldPercent: line.yield_percent,
        wastePercent: line.waste_percent,
      });
      if (c != null) cost += c;
    }
    const price = Number(menuItem?.price || 0);
    return {
      cost,
      pct: price > 0 ? (cost / price) * 100 : null,
    };
  }, [draft.ingredients, invMap, menuItem]);

  if (!menuItem) {
    return (
      <div className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-8 text-center text-slate-500">
        {tr('בחר מנה מהרשימה כדי לערוך עץ מוצר והמחשה.')}
      </div>
    );
  }

  const handleApplyAiDraft = (imported) => {
    onChangeDraft((prev) => ({
      ...prev,
      ingredients: imported.ingredients,
      steps: imported.steps,
      visualPromptEn: imported.visual_prompt_en?.knolling || prev.visualPromptEn,
      visualPrompts: imported.visual_prompt_en,
      source: 'byo_ai',
    }));
  };

  return (
    <div className="space-y-4 pb-24">
      {/* 1. Dish header card */}
      <section className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {menuItem.image_url ? (
            <img
              src={menuItem.image_url}
              alt={menuItem.name}
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-[#F7F1E8] border border-[#E8D5C4] text-[#6B5344] flex items-center justify-center shrink-0">
              <ChefHat size={26} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-[#1C1917] truncate">{menuItem.name}</h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white border border-[#E8D5C4] text-[#6B5344]">
                {draft.bomVersion > 0 ? `v${draft.bomVersion}` : tr('אין עץ מוצר')}
              </span>
              {foodCostStats.pct !== null && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F3F7F4] border border-[#C9DBD3] text-[#3F5C52]">
                  Food Cost {foodCostStats.pct.toFixed(1)}% (₪{foodCostStats.cost.toFixed(2)})
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {menuItem.category} · ₪{Number(menuItem.price || 0).toFixed(2)}
            </p>
          </div>
        </div>

        <ByoAiImport
          businessId={businessId}
          dishName={menuItem.name}
          category={menuItem.category}
          inventoryItems={inventoryItems}
          demoMode={demoMode}
          onInventoryCreated={onInventoryCreated}
          onApplyDraft={handleApplyAiDraft}
        />
      </section>

      {errorMsg && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 flex items-center justify-between gap-3 text-sm text-red-800 font-bold">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{errorMsg}</span>
          </div>
          {errorMsg.includes('עודכן') && (
            <button
              type="button"
              onClick={onReload}
              className="px-3 py-1.5 rounded-xl bg-white border border-red-300 text-xs font-bold"
            >
              {tr('טען מחדש')}
            </button>
          )}
        </div>
      )}

      {/* 2. BOM Table */}
      <BomTable
        ingredients={draft.ingredients}
        inventoryItems={inventoryItems}
        menuPrice={menuItem.price}
        onChange={(nextIngs) => onChangeDraft((prev) => ({ ...prev, ingredients: nextIngs }))}
        onSaveConversion={onSaveConversion}
      />

      {/* 3. Prep & Assembly Steps */}
      <PrepSteps
        steps={draft.steps}
        onChange={(nextSteps) => onChangeDraft((prev) => ({ ...prev, steps: nextSteps }))}
      />

      {/* 4. Visuals & Deconstructed View (Modules C & D) */}
      {visualsSection}

      {/* 5. Sticky Save Bar */}
      <div className="sticky bottom-3 z-20 rounded-2xl bg-white/95 backdrop-blur border border-slate-200/90 shadow-facelift-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-bold">
          {dirty ? (
            <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
              {tr('שונה, לא נשמר')}
            </span>
          ) : (
            <span className="text-slate-500">{tr('כל השינויים שמורים')}</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={onCancel}
            className="min-h-touch px-4 py-2 rounded-xl bg-white border border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8] text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <RotateCcw size={15} />
            <span>{tr('בטל')}</span>
          </button>
          <button
            type="button"
            disabled={!dirty || saving || hasUnresolved}
            onClick={onSave}
            className="min-h-touch px-5 py-2 rounded-xl bg-[#F97316] text-white hover:bg-[#ea580c] text-sm font-extrabold inline-flex items-center gap-2 transition active:scale-95 disabled:opacity-40"
          >
            <Save size={16} />
            <span>{saving ? tr('שומר...') : tr('שמור')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
