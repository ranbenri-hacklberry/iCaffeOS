import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Clock, AlertTriangle, ChevronRight, ChevronLeft, CheckSquare, Square } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { formatQtyHe } from '@/lib/bom/units';
import DeconstructedDishView from '@/components/chef/DeconstructedDishView';
import useIsPhone from '@/hooks/useIsPhone';
import TabletOnlyBlock from '@/components/common/TabletOnlyBlock';

function formatMinutesAgo(iso) {
  if (!iso) return null;
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return `${tr('עודכן לפני')} ${diffMin} ${tr('דק׳')}`;
}

export default function VisualAssemblyCard({
  isOpen,
  onClose,
  cardRecord,
  variant = 'kds', // 'kds' (line cook) | 'compact' (checker)
  dishNameFallback = '',
  deductedBomVersion = null,
}) {
  const isPhone = useIsPhone();
  const [stepIdx, setStepIdx] = useState(0);
  const [checkedIds, setCheckedIds] = useState(() => new Set());
  const [changedIds, setChangedIds] = useState(() => new Set());
  const prevQtysRef = useRef(new Map());
  const prevFocusRef = useRef(null);
  const closeBtnRef = useRef(null);
  const wasOpenRef = useRef(false);

  const payload = cardRecord?.card || null;
  const steps = payload?.steps || [];
  const ingredients = payload?.ingredients || [];
  const bomVersion = payload?.bom_version ?? cardRecord?.version_no ?? null;

  // Detect live updates while the sheet is open -> 2-second highlight on changed quantities
  useEffect(() => {
    if (!isOpen || !ingredients.length) return;
    const prev = prevQtysRef.current;
    const nextChanged = new Set();

    if (prev.size > 0) {
      for (const ing of ingredients) {
        const key = String(ing.recipe_ingredient_id ?? ing.inventory_item_id ?? ing.canonical_key);
        const qty = Number(ing.qty_base ?? ing.quantity_grams ?? ing.quantity_used ?? 0);
        if (prev.has(key) && prev.get(key) !== qty) {
          nextChanged.add(key);
        }
      }
    }

    const updatedMap = new Map();
    for (const ing of ingredients) {
      const key = String(ing.recipe_ingredient_id ?? ing.inventory_item_id ?? ing.canonical_key);
      updatedMap.set(key, Number(ing.qty_base ?? ing.quantity_grams ?? ing.quantity_used ?? 0));
    }
    prevQtysRef.current = updatedMap;

    if (nextChanged.size > 0) {
      setChangedIds(nextChanged);
      const timer = setTimeout(() => setChangedIds(new Set()), 2000);
      return () => clearTimeout(timer);
    }
  }, [isOpen, ingredients]);

  useEffect(() => {
    setStepIdx(0);
    setCheckedIds(new Set());
  }, [cardRecord?.menu_item_id, isOpen]);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      prevFocusRef.current = document.activeElement;
      setTimeout(() => closeBtnRef.current?.focus?.(), 0);
    } else if (!isOpen && wasOpenRef.current) {
      const target = prevFocusRef.current;
      prevFocusRef.current = null;
      if (target && typeof target.focus === 'function' && target.isConnected !== false) {
        setTimeout(() => target.focus(), 0);
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const currentStep = steps[stepIdx] || null;
  const updatedAgoLabel = useMemo(() => formatMinutesAgo(cardRecord?.updated_at), [cardRecord?.updated_at]);

  if (!isOpen) return null;

  if (isPhone) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 font-heebo"
        dir={uiDir()}
        data-testid="visual-assembly-blocked"
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm">
          <TabletOnlyBlock
            title={tr('זמין רק באייפד או במחשב')}
            explanation={tr('כרטיס הרכבת המנה זמין רק באייפד או במחשב.')}
            onBack={onClose}
            backLabel={tr('חזרה')}
          />
        </div>
      </div>
    );
  }

  const knolling = payload?.visuals?.knolling || null;
  const plated = payload?.visuals?.plated || null;
  const imageUrl = knolling?.image_url || plated?.image_url || cardRecord?.plating_media_url || null;
  const platedUrl = plated?.image_url || cardRecord?.plating_media_url || null;

  const viewIngredients = ingredients.map((ing, i) => ({
    recipe_ingredient_id: ing.recipe_ingredient_id ?? ing.inventory_item_id ?? i + 1,
    inventory_item_id: ing.inventory_item_id ?? null,
    display_name_he: ing.display_name_he || ing.canonical_name,
    qty_base: Number(ing.qty_base ?? ing.quantity_grams ?? ing.quantity_used ?? 0),
    base_unit: ing.base_unit || 'g',
    is_optional: Boolean(ing.is_optional),
    sort_order: ing.sort_order ?? i,
    pan_image_url: ing.pan_image_url || null,
    station_type: ing.station_type || null,
  }));

  const toggleCheck = (id) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      const k = String(id);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3 font-heebo"
      dir={uiDir()}
      data-testid="visual-assembly-card"
      onClick={onClose}
    >
      <div
        className="rounded-2xl bg-white border border-slate-200 shadow-facelift-lg max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* High-contrast Header */}
        <header className="px-5 py-4 bg-[#1C1917] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold truncate">
                {payload?.recipe_name || dishNameFallback || tr('כרטיס הרכבת מנה')}
              </h2>
              {bomVersion != null && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/15 text-white">
                  v{bomVersion}
                </span>
              )}
              {updatedAgoLabel && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-200">
                  {updatedAgoLabel}
                </span>
              )}
              {deductedBomVersion != null && bomVersion != null && Number(deductedBomVersion) !== Number(bomVersion) && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/30 text-amber-200">
                  {tr('נוכה לפי')} v{deductedBomVersion} · {tr('עדכני')} v{bomVersion}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-300">
              {payload?.target_prep_seconds != null && (
                <span className="inline-flex items-center gap-1">
                  <Clock size={13} />
                  {payload.target_prep_seconds} {tr('שניות יעד')}
                </span>
              )}
              {payload?.allergen_tags?.length > 0 && (
                <span>
                  {tr('אלרגנים')}: {payload.allergen_tags.join(', ')}
                </span>
              )}
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            aria-label={tr('סגור')}
            onClick={onClose}
            className="min-w-touch min-h-touch rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
          >
            <X size={20} />
          </button>
        </header>

        <div className="p-3 sm:p-3 overflow-y-auto space-y-4">
          {!payload ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-8 text-center text-sm font-bold text-slate-600">
              {tr('טרם הוגדר כרטיס הרכבה למנה זו בפאנל השף.')}
            </div>
          ) : (
            <>
              {payload.complete === false && (
                <div
                  data-testid="partial-bom-banner"
                  className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs font-bold text-amber-900 flex items-center gap-2"
                >
                  <AlertTriangle size={16} />
                  <span>{tr('מתכון חלקי — חלק מהמרכיבים אינם מוגדרים עם המרת מלאי מלאה')}</span>
                </div>
              )}

              {/* Step / Phase & Largest-type grams */}
              {steps.length > 0 && currentStep && (
                <div className="rounded-2xl bg-[#F3EEE6] border border-[#E8DFD2] p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-[#1C1917] text-white">
                        {currentStep.phase === 'assembly' ? tr('הרכבה') : tr('הכנה')}
                      </span>
                      <span className="text-xs font-bold text-slate-600">
                        {tr('שלב')} {stepIdx + 1}/{steps.length}
                      </span>
                      {currentStep.title && (
                        <span className="text-sm font-extrabold text-[#1C1917]">{currentStep.title}</span>
                      )}
                    </div>
                    <p className="text-base font-bold text-[#1C1917]">{currentStep.instruction}</p>
                  </div>

                  <div className="flex items-center gap-3">
                    {currentStep.quantity_grams != null && (
                      <div className="text-3xl font-black text-[#C26A4E] tabular-nums">
                        {formatQtyHe(currentStep.quantity_grams, 'g')}
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={stepIdx === 0}
                        onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                        className="min-w-touch min-h-touch rounded-xl bg-white border border-slate-200 flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronRight size={18} />
                      </button>
                      <button
                        type="button"
                        disabled={stepIdx >= steps.length - 1}
                        onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                        className="min-w-touch min-h-touch rounded-xl bg-white border border-slate-200 flex items-center justify-center disabled:opacity-40"
                      >
                        <ChevronLeft size={18} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Visual Deconstructed / Plated View */}
              <DeconstructedDishView
                imageUrl={imageUrl}
                platedImageUrl={platedUrl}
                width={knolling?.width || 512}
                height={knolling?.height || 384}
                dishName={payload.recipe_name}
                ingredients={viewIngredients}
                anchors={knolling?.anchors || []}
                mode="view"
                variant={variant}
                changedIds={changedIds}
                steps={steps}
                onSelect={(_rid, nextStepIdx) => {
                  if (nextStepIdx != null && nextStepIdx >= 0 && nextStepIdx < steps.length) {
                    setStepIdx(nextStepIdx);
                  }
                }}
              />

              {/* Checker QA Checklist (compact mode) OR large tabular grams table (kds mode) */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-extrabold text-[#1C1917] mb-3">
                  {variant === 'compact' ? tr('צ׳ק-ליסט בקרת יציאה (Checker QA)') : tr('פירוט כמויות למנה')}
                </h3>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {viewIngredients.map((ing) => {
                    const key = String(ing.recipe_ingredient_id);
                    const checked = checkedIds.has(key);
                    const isChanged = changedIds.has(key);
                    return (
                      <li
                        key={key}
                        data-testid={`assembly-ing-${key}`}
                        onClick={() => variant === 'compact' && toggleCheck(key)}
                        className={`min-h-touch px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition ${
                          variant === 'compact' ? 'cursor-pointer' : ''
                        } ${isChanged ? 'ring-2 ring-[#F97316] bg-amber-50 border-amber-300' : 'border-slate-200 bg-slate-50/70'} ${
                          checked ? 'opacity-60 line-through' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {variant === 'compact' && (
                            checked ? <CheckSquare size={18} className="text-[#4F7A6A] shrink-0" /> : <Square size={18} className="text-slate-400 shrink-0" />
                          )}
                          <span className="font-bold text-sm text-[#1C1917] truncate">
                            {ing.display_name_he}
                            {ing.is_optional ? ` (${tr('אופציונלי')})` : ''}
                          </span>
                        </div>
                        <span className="text-lg font-black text-[#1C1917] tabular-nums shrink-0">
                          {formatQtyHe(ing.qty_base, ing.base_unit)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
