import React, { useMemo, useState } from 'react';
import { GripVertical, Plus, Trash2, AlertTriangle, ArrowUp, ArrowDown, Check } from 'lucide-react';
import Select from '@/components/ui/Select';
import SmartStepper from '@/components/ui/SmartStepper';
import { Checkbox } from '@/components/ui/Checkbox';
import { tr } from '@/lib/i18n/tr';
import { inferItemBaseUnit, toStock, costOfLine, formatQtyHe } from '@/lib/bom/units';

const UNIT_OPTIONS = [
  { value: 'g', label: 'גרם (g)' },
  { value: 'ml', label: 'מ״ל (ml)' },
  { value: 'unit', label: 'יח׳ (unit)' },
];

export default function BomTable({
  ingredients = [],
  inventoryItems = [],
  menuPrice = 0,
  onChange,
  onSaveConversion,
}) {
  const [dragIdx, setDragIdx] = useState(null);
  const [conversionOpenId, setConversionOpenId] = useState(null);
  const [conversionFactor, setConversionFactor] = useState('');
  const [savingConversion, setSavingConversion] = useState(false);

  const invMap = useMemo(
    () => new Map((inventoryItems || []).map((it) => [Number(it.id), it])),
    [inventoryItems]
  );

  const selectOptions = useMemo(
    () =>
      (inventoryItems || []).map((it) => ({
        value: String(it.id),
        label: `${it.name} (${it.unit || it.base_unit || 'גרם'})`,
      })),
    [inventoryItems]
  );

  const updateLine = (index, patch) => {
    const next = ingredients.map((line, i) => (i === index ? { ...line, ...patch } : line));
    onChange(next);
  };

  const handleSelectInventory = (index, invIdStr) => {
    const invId = Number(invIdStr);
    const inv = invMap.get(invId);
    if (!inv) return;
    const defaultUnit = inferItemBaseUnit(inv) || 'g';
    updateLine(index, {
      inventory_item_id: invId,
      name: inv.name,
      display_name_he: inv.name,
      base_unit: defaultUnit,
    });
  };

  const handleAddRow = () => {
    const firstInv = inventoryItems[0];
    if (!firstInv) return;
    const defaultUnit = inferItemBaseUnit(firstInv) || 'g';
    onChange([
      ...ingredients,
      {
        id: `temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        inventory_item_id: Number(firstInv.id),
        name: firstInv.name,
        display_name_he: firstInv.name,
        qty_base: 10,
        base_unit: defaultUnit,
        yield_percent: 100,
        waste_percent: 0,
        is_optional: false,
        sort_order: ingredients.length,
        prep_note: '',
        isNew: true,
      },
    ]);
  };

  const handleRemoveRow = (index) => {
    onChange(ingredients.filter((_, i) => i !== index).map((l, idx) => ({ ...l, sort_order: idx })));
  };

  const moveRow = (from, to) => {
    if (to < 0 || to >= ingredients.length || from === to) return;
    const copy = [...ingredients];
    const [item] = copy.splice(from, 1);
    copy.splice(to, 0, item);
    onChange(copy.map((l, idx) => ({ ...l, sort_order: idx })));
  };

  const handleSaveConv = async (invId, baseUnit) => {
    const factor = Number(conversionFactor);
    if (!Number.isFinite(factor) || factor <= 0 || !onSaveConversion) return;
    setSavingConversion(true);
    try {
      await onSaveConversion(invId, baseUnit, factor);
      setConversionOpenId(null);
      setConversionFactor('');
    } finally {
      setSavingConversion(false);
    }
  };

  const totals = useMemo(() => {
    let totalGrams = 0;
    let totalMl = 0;
    let totalCost = 0;
    let unresolvedCount = 0;

    for (const line of ingredients) {
      const inv = invMap.get(Number(line.inventory_item_id));
      const qty = Number(line.qty_base ?? line.quantity ?? 0);
      const unit = line.base_unit || 'g';
      if (unit === 'g') totalGrams += qty;
      if (unit === 'ml') totalMl += qty;
      const stock = toStock(qty, unit, inv);
      if (stock === null) {
        unresolvedCount += 1;
      } else {
        const c = costOfLine(qty, unit, inv, {
          yieldPercent: line.yield_percent,
          wastePercent: line.waste_percent,
        });
        if (c != null) totalCost += c;
      }
    }

    const price = Number(menuPrice || 0);
    const foodCostPct = price > 0 ? (totalCost / price) * 100 : null;
    return { totalGrams, totalMl, totalCost, foodCostPct, unresolvedCount };
  }, [ingredients, invMap, menuPrice]);

  return (
    <section className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-extrabold text-[#1C1917]">{tr('עץ מוצר ומרכיבים (BOM)')}</h3>
          <p className="text-xs text-slate-500">
            {tr('דיוק במיליגרם · הזנת כמויות הגשה בגרם / מ״ל / יחידה')}
          </p>
        </div>
        <button
          type="button"
          onClick={handleAddRow}
          disabled={!inventoryItems.length}
          className="min-h-touch px-4 py-2 rounded-xl bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] hover:bg-[#E7EEE9] font-bold text-sm inline-flex items-center gap-2 transition active:scale-95 disabled:opacity-50"
        >
          <Plus size={16} />
          <span>{tr('הוסף רכיב')}</span>
        </button>
      </div>

      {ingredients.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-sm text-slate-500">
          {tr('אין עדיין רכיבים למנה זו. הוסף רכיב או טען מתכון מ־JSON.')}
        </div>
      ) : (
        <div className="space-y-3">
          {ingredients.map((line, index) => {
            const inv = invMap.get(Number(line.inventory_item_id));
            const qty = Number(line.qty_base ?? line.quantity ?? 0);
            const baseUnit = line.base_unit || 'g';
            const stockNeeded = toStock(qty, baseUnit, inv);
            const isUnresolved = stockNeeded === null;
            const lineCost = costOfLine(qty, baseUnit, inv, {
              yieldPercent: line.yield_percent,
              wastePercent: line.waste_percent,
            });
            const rowKey = line.id || `${line.inventory_item_id}-${index}`;

            return (
              <div
                key={rowKey}
                draggable
                onDragStart={() => setDragIdx(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) moveRow(dragIdx, index);
                  setDragIdx(null);
                }}
                className={`rounded-xl border p-3 transition ${
                  isUnresolved
                    ? 'border-amber-300 bg-amber-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="grid grid-cols-1 lg:grid-cols-[auto_minmax(150px,1fr)_auto_90px_68px_68px_auto_auto] gap-2 items-center">
                  {/* Drag / reorder */}
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="cursor-grab text-slate-400 p-1" title={tr('גרור לשינוי סדר')}>
                      <GripVertical size={18} />
                    </span>
                    <div className="flex lg:flex-col gap-1">
                      <button
                        type="button"
                        aria-label={tr('הזז למעלה')}
                        onClick={() => moveRow(index, index - 1)}
                        disabled={index === 0}
                        className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={tr('הזז למטה')}
                        onClick={() => moveRow(index, index + 1)}
                        disabled={index === ingredients.length - 1}
                        className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                      >
                        <ArrowDown size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Ingredient select */}
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {tr('רכיב מלאי')}
                    </label>
                    <Select
                      searchable
                      options={selectOptions}
                      value={String(line.inventory_item_id)}
                      onChange={(val) => handleSelectInventory(index, val)}
                      placeholder={tr('בחר רכיב...')}
                    />
                  </div>

                  {/* Quantity input + stepper */}
                  <div className="shrink-0">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {tr('כמות')} ({formatQtyHe(qty, baseUnit)})
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.1"
                        min="0"
                        aria-label={`${tr('כמות')} ${line.display_name_he || line.name}`}
                        value={qty}
                        onChange={(e) => {
                          const v = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value));
                          updateLine(index, { qty_base: Number.isFinite(v) ? v : 0, quantity: Number.isFinite(v) ? v : 0 });
                        }}
                        className="w-20 min-h-touch px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#1C1917] tabular-nums focus:outline-none focus:border-[#F97316]"
                      />
                      <SmartStepper
                        size="mini"
                        step={baseUnit === 'unit' ? 1 : 5}
                        min={0}
                        value={qty}
                        onChange={(nextVal) => updateLine(index, { qty_base: nextVal, quantity: nextVal })}
                      />
                    </div>
                  </div>

                  {/* Unit */}
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {tr('יחידה')}
                    </label>
                    <select
                      aria-label={`${tr('יחידה')} ${line.display_name_he || line.name}`}
                      value={baseUnit}
                      onChange={(e) => updateLine(index, { base_unit: e.target.value })}
                      className="w-full min-h-touch px-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#1C1917]"
                    >
                      {UNIT_OPTIONS.map((u) => (
                        <option key={u.value} value={u.value}>
                          {tr(u.label)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Yield */}
                  <div className="min-w-[68px]" data-testid={`bom-yield-cell-${index}`}>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5 whitespace-nowrap">{tr('תפוקה %')}</label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      aria-label={`${tr('תפוקה %')} ${line.display_name_he || line.name}`}
                      value={line.yield_percent ?? 100}
                      onChange={(e) => updateLine(index, { yield_percent: Math.min(100, Math.max(1, Number(e.target.value) || 100)) })}
                      className="w-full min-w-[68px] h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-bold tabular-nums text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>

                  {/* Waste */}
                  <div className="min-w-[68px]" data-testid={`bom-waste-cell-${index}`}>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5 whitespace-nowrap">{tr('פחת %')}</label>
                    <input
                      type="number"
                      min="0"
                      max="99"
                      aria-label={`${tr('פחת %')} ${line.display_name_he || line.name}`}
                      value={line.waste_percent ?? 0}
                      onChange={(e) => updateLine(index, { waste_percent: Math.min(99, Math.max(0, Number(e.target.value) || 0)) })}
                      className="w-full min-w-[68px] h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs font-bold tabular-nums text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>

                  {/* Optional checkbox in dedicated non-overlapping cell */}
                  <div className="pt-3 flex items-center justify-start lg:justify-center shrink-0 min-w-[70px] px-1 whitespace-nowrap" data-testid={`bom-optional-cell-${index}`}>
                    <Checkbox
                      checked={Boolean(line.is_optional)}
                      onChange={(e) => updateLine(index, { is_optional: e.target.checked })}
                      label={tr('אופצ׳')}
                    />
                  </div>

                  {/* Line cost & delete */}
                  <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0 min-w-[92px]" data-testid={`bom-cost-cell-${index}`}>
                    <span className="text-xs font-extrabold text-slate-700 tabular-nums">
                      {lineCost != null ? `₪${lineCost.toFixed(2)}` : '—'}
                    </span>
                    <button
                      type="button"
                      aria-label={tr('מחק רכיב')}
                      onClick={() => handleRemoveRow(index)}
                      className="min-w-touch min-h-touch flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>

                {/* Unresolved unit inline error + conversion mini-form */}
                {isUnresolved && (
                  <div className="mt-2 pt-2 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-amber-800 font-bold">
                      <AlertTriangle size={14} className="shrink-0" />
                      <span>
                        {tr('יחידה לא מזוהה')} ({inv?.unit || tr('לא מוגדר')} ← {baseUnit})
                      </span>
                    </div>
                    {conversionOpenId === rowKey ? (
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600">
                          1 {inv?.unit || tr('יחידת מלאי')} =
                        </span>
                        <input
                          type="number"
                          step="0.1"
                          min="0.01"
                          placeholder="למשל 300"
                          value={conversionFactor}
                          onChange={(e) => setConversionFactor(e.target.value)}
                          className="w-24 h-9 px-2 rounded-lg border border-amber-300 bg-white text-xs font-bold"
                        />
                        <span className="text-slate-600">{baseUnit}</span>
                        <button
                          type="button"
                          disabled={savingConversion}
                          onClick={() => handleSaveConv(inv.id, baseUnit)}
                          className="h-9 px-3 rounded-lg bg-[#4F7A6A] text-white font-bold inline-flex items-center gap-1"
                        >
                          <Check size={13} />
                          <span>{tr('שמור המרה')}</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConversionOpenId(rowKey);
                          setConversionFactor(inv?.base_per_stock_unit || '');
                        }}
                        className="h-9 px-3 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100"
                      >
                        {tr('הגדר המרה')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Totals footer */}
      <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-4 font-bold text-slate-700 tabular-nums">
          <span>
            {tr('סה״כ משקל')}: {totals.totalGrams.toFixed(1).replace(/\.0$/, '')} {tr('גרם')}
            {totals.totalMl > 0 ? ` + ${totals.totalMl.toFixed(1).replace(/\.0$/, '')} ${tr('מ״ל')}` : ''}
          </span>
          <span>
            {tr('עלות מנה')}: ₪{totals.totalCost.toFixed(2)}
          </span>
          {totals.foodCostPct !== null && (
            <span className={totals.foodCostPct > 35 ? 'text-[#C26A4E]' : 'text-[#4F7A6A]'}>
              Food Cost: {totals.foodCostPct.toFixed(1)}%
            </span>
          )}
        </div>
        {totals.unresolvedCount > 0 && (
          <span className="text-xs font-bold text-amber-800 bg-amber-100 px-3 py-1 rounded-full">
            {tr('יש להסדיר יחידות המרה לפני שמירה')}
          </span>
        )}
      </div>
    </section>
  );
}
