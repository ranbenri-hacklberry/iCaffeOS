import React, { useMemo, useRef, useState } from 'react';
import { RotateCcw, Eye, EyeOff, ImageOff } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { formatQtyHe } from '@/lib/bom/units';

export function gridDimensionsForCount(n) {
  const count = Math.max(1, Math.min(12, Number(n) || 1));
  if (count === 1) return { cols: 1, rows: 1 };
  if (count === 2) return { cols: 2, rows: 1 };
  if (count === 3) return { cols: 3, rows: 1 };
  if (count === 4) return { cols: 2, rows: 2 };
  if (count <= 6) return { cols: 3, rows: 2 };
  if (count <= 9) return { cols: 3, rows: 3 };
  return { cols: 4, rows: 3 };
}

/**
 * Computes normalized (0..1) grid cell centers left-to-right, top-to-bottom in image space
 * regardless of RTL UI direction (matching the ComfyUI knolling prompt).
 */
export function computeGridAnchors(ingredients = [], cols, rows) {
  const list = (ingredients || []).filter(Boolean).slice(0, 12);
  if (!list.length) return [];
  const dims = cols && rows ? { cols, rows } : gridDimensionsForCount(list.length);
  return list.map((ing, idx) => {
    const col = idx % dims.cols;
    const row = Math.floor(idx / dims.cols);
    return {
      recipe_ingredient_id: ing.recipe_ingredient_id ?? ing.id,
      x: Number(((col + 0.5) / dims.cols).toFixed(4)),
      y: Number(((row + 0.5) / dims.rows).toFixed(4)),
      label_side: 'end',
      placement: 'grid',
      hidden: false,
    };
  });
}

/** Placeholder hook for future local vision/segmentation auto-placement. */
export async function autoPlaceAnchors(_image, _ingredients) {
  return null;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const snap005 = (v) => Math.round(clamp01(v) / 0.005) * 0.005;

export default function DeconstructedDishView({
  imageUrl,
  platedImageUrl,
  width = 512,
  height = 384,
  dishName = '',
  ingredients = [],
  anchors = [],
  mode = 'view',
  variant = 'editor',
  onAnchorsChange,
  highlightId = null,
  onSelect,
  changedIds = null,
}) {
  const hasKnolling = Boolean(imageUrl);
  const hasPlated = Boolean(platedImageUrl);
  const [activeTab, setActiveTab] = useState(hasKnolling ? 'knolling' : 'plated');
  const [showPlatedCallouts, setShowPlatedCallouts] = useState(false);
  const [selectedIngId, setSelectedIngId] = useState(null);

  const stageRef = useRef(null);
  const draggingRef = useRef(null);

  const effectiveTab = activeTab === 'plated' && hasPlated ? 'plated' : hasKnolling ? 'knolling' : hasPlated ? 'plated' : 'knolling';
  const activeImageUrl = effectiveTab === 'plated' ? platedImageUrl : imageUrl;
  const showCallouts = effectiveTab === 'knolling' || showPlatedCallouts;

  // Merge live ingredients with saved/provided anchors (auto-assign grid defaults for unanchored visible lines)
  const resolvedItems = useMemo(() => {
    const anchorMap = new Map(
      (anchors || []).map((a) => [String(a.recipe_ingredient_id), a])
    );
    const fallbackGrid = computeGridAnchors(ingredients);
    const fallbackMap = new Map(
      fallbackGrid.map((a) => [String(a.recipe_ingredient_id), a])
    );

    const items = [];
    for (let i = 0; i < (ingredients || []).length; i++) {
      const ing = ingredients[i];
      const key = String(ing.recipe_ingredient_id ?? ing.id);
      const anchor = anchorMap.get(key) || fallbackMap.get(key) || {
        recipe_ingredient_id: ing.recipe_ingredient_id ?? ing.id,
        x: 0.5,
        y: 0.5,
        label_side: 'end',
        placement: 'grid',
        hidden: false,
      };
      if (anchor.hidden) continue;

      const qty = Number(ing.qty_base ?? ing.quantity ?? 0);
      const baseUnit = ing.base_unit || 'g';
      const labelText = `${ing.display_name_he || ing.name} — ${formatQtyHe(qty, baseUnit)}${ing.is_optional ? ` (${tr('אופציונלי')})` : ''}`;

      items.push({
        index: items.length + 1,
        id: ing.recipe_ingredient_id ?? ing.id,
        ing,
        anchor,
        labelText,
        x: clamp01(Number(anchor.x ?? 0.5)),
        y: clamp01(Number(anchor.y ?? 0.5)),
        labelSide: anchor.label_side || 'end',
      });
    }

    // Simple collision nudging (up to 3 vertical nudges when pills sit too close)
    const placed = [];
    return items.map((item) => {
      let pillY = item.y;
      let pillX = item.x;
      for (let attempt = 0; attempt < 3; attempt++) {
        const collides = placed.some(
          (p) => Math.abs(p.pillX - pillX) < 0.16 && Math.abs(p.pillY - pillY) < 0.08
        );
        if (!collides) break;
        const stepDir = item.labelSide === 'top' ? -0.08 : 0.08;
        pillY = clamp01(pillY + stepDir);
      }
      placed.push({ pillX, pillY });
      return { ...item, pillX, pillY };
    });
  }, [ingredients, anchors]);

  const emitAnchorUpdate = (targetId, nx, ny) => {
    if (!onAnchorsChange) return;
    const baseList = resolvedItems.map((it) => ({
      recipe_ingredient_id: it.id,
      x: it.x,
      y: it.y,
      label_side: it.labelSide,
      placement: it.anchor.placement || 'grid',
      hidden: Boolean(it.anchor.hidden),
    }));
    const updated = baseList.map((a) =>
      String(a.recipe_ingredient_id) === String(targetId)
        ? { ...a, x: Number(snap005(nx).toFixed(4)), y: Number(snap005(ny).toFixed(4)), placement: 'manual' }
        : a
    );
    onAnchorsChange(updated);
  };

  const handlePointerDown = (e, item) => {
    if (mode !== 'edit') {
      setSelectedIngId(item.id);
      onSelect?.(item.id);
      return;
    }
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draggingRef.current = { id: item.id };
    setSelectedIngId(item.id);
    onSelect?.(item.id);
  };

  const handlePointerMove = (e) => {
    if (mode !== 'edit' || !draggingRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    emitAnchorUpdate(draggingRef.current.id, nx, ny);
  };

  const handlePointerUp = () => {
    draggingRef.current = null;
  };

  const handleKeyDown = (e, item) => {
    if (mode !== 'edit') return;
    const step = e.shiftKey ? 0.05 : 0.01;
    let nx = item.x;
    let ny = item.y;
    if (e.key === 'ArrowLeft') nx -= step;
    else if (e.key === 'ArrowRight') nx += step;
    else if (e.key === 'ArrowUp') ny -= step;
    else if (e.key === 'ArrowDown') ny += step;
    else if (e.key === 'Enter' || e.key === 'Escape') {
      setSelectedIngId(null);
      return;
    } else {
      return;
    }
    e.preventDefault();
    emitAnchorUpdate(item.id, nx, ny);
  };

  const handleResetGrid = () => {
    if (!onAnchorsChange) return;
    onAnchorsChange(computeGridAnchors(ingredients));
  };

  return (
    <div className="space-y-3">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {hasKnolling && hasPlated ? (
          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('knolling')}
              className={`min-h-touch px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                effectiveTab === 'knolling'
                  ? 'bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {tr('תמונה מפורקת')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plated')}
              className={`min-h-touch px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                effectiveTab === 'plated'
                  ? 'bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {tr('מנה מוגשת')}
            </button>
          </div>
        ) : <div />}

        <div className="flex items-center gap-2">
          {effectiveTab === 'plated' && (
            <button
              type="button"
              onClick={() => setShowPlatedCallouts((v) => !v)}
              className="min-h-touch px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
            >
              {showPlatedCallouts ? <EyeOff size={14} /> : <Eye size={14} />}
              <span>{tr('הצג כמויות')}</span>
            </button>
          )}

          {mode === 'edit' && activeImageUrl && effectiveTab === 'knolling' && onAnchorsChange && (
            <button
              type="button"
              onClick={handleResetGrid}
              className="min-h-touch px-3 py-1.5 rounded-xl bg-white border border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RotateCcw size={13} />
              <span>{tr('אפס למיקום רשת')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Aspect-ratio container with normalized overlay */}
      <div
        ref={stageRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{
          aspectRatio: width && height ? `${width} / ${height}` : '4 / 3',
          containerType: 'inline-size',
        }}
        className="relative w-full rounded-2xl border border-slate-200 bg-slate-100 overflow-hidden select-none"
      >
        {activeImageUrl ? (
          <img
            src={activeImageUrl}
            alt={dishName || tr('תמונת מנה')}
            draggable={false}
            className="w-full h-full object-contain pointer-events-none"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-6 text-center gap-2">
            <ImageOff size={28} />
            <span className="text-xs font-bold">{tr('טרם נוצרה תמונה למנה זו')}</span>
          </div>
        )}

        {/* Leader lines SVG */}
        {showCallouts && resolvedItems.length > 0 && variant !== 'compact' && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {resolvedItems.map((item) => (
              <line
                key={`line-${item.id}`}
                x1={item.x * 100}
                y1={item.y * 100}
                x2={item.pillX * 100}
                y2={Math.max(4, item.pillY * 100 - 3)}
                stroke="rgba(28, 25, 23, 0.45)"
                strokeWidth="0.4"
                strokeDasharray={item.ing.is_optional ? '1.5 1' : undefined}
              />
            ))}
          </svg>
        )}

        {/* Dots + Pill labels (editor / kds) OR numbered dots (compact) */}
        {showCallouts &&
          resolvedItems.map((item) => {
            const isHighlighted = highlightId != null && String(highlightId) === String(item.id);
            const isChanged = changedIds && changedIds.has(String(item.id));
            const isSelected = selectedIngId != null && String(selectedIngId) === String(item.id);

            return (
              <React.Fragment key={item.id}>
                {/* Anchor dot (44px touch target in edit mode) */}
                <button
                  type="button"
                  tabIndex={mode === 'edit' ? 0 : -1}
                  aria-label={item.labelText}
                  onPointerDown={(e) => handlePointerDown(e, item)}
                  onKeyDown={(e) => handleKeyDown(e, item)}
                  style={{
                    left: `${item.x * 100}%`,
                    top: `${item.y * 100}%`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full transition ${
                    mode === 'edit' ? 'min-w-touch min-h-touch cursor-grab active:cursor-grabbing' : 'w-6 h-6'
                  }`}
                >
                  <span
                    className={`flex items-center justify-center rounded-full border-2 border-white shadow-sm font-extrabold text-[10px] ${
                      variant === 'compact' ? 'w-6 h-6 bg-[#1C1917] text-white' : 'w-3.5 h-3.5 bg-[#F97316]'
                    } ${isSelected || isHighlighted ? 'ring-2 ring-[#F97316] scale-125' : ''}`}
                  >
                    {variant === 'compact' ? item.index : null}
                  </span>
                </button>

                {/* Pill callout */}
                {variant !== 'compact' && (
                  <div
                    dir="rtl"
                    data-testid={`callout-${item.id}`}
                    onClick={() => {
                      setSelectedIngId(item.id);
                      onSelect?.(item.id);
                    }}
                    style={{
                      left: `${item.pillX * 100}%`,
                      top: `${item.pillY * 100}%`,
                      fontSize: 'clamp(11px, 1.6cqw, 16px)',
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-[120%] px-2.5 py-1 rounded-full bg-white/95 shadow-facelift text-[#1C1917] font-bold tabular-nums whitespace-nowrap pointer-events-auto transition ${
                      item.ing.is_optional ? 'border border-dashed border-slate-400' : 'border border-slate-200'
                    } ${isChanged ? 'ring-2 ring-[#F97316] bg-amber-50' : ''} ${
                      isHighlighted || isSelected ? 'ring-2 ring-[#4F7A6A]' : ''
                    }`}
                  >
                    {item.labelText}
                  </div>
                )}
              </React.Fragment>
            );
          })}
      </div>

      {/* Compact variant legend */}
      {variant === 'compact' && resolvedItems.length > 0 && (
        <ol className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs" dir="rtl">
          {resolvedItems.map((item) => (
            <li
              key={`legend-${item.id}`}
              onClick={() => {
                setSelectedIngId(item.id);
                onSelect?.(item.id);
              }}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border cursor-pointer ${
                highlightId != null && String(highlightId) === String(item.id)
                  ? 'bg-amber-50 border-[#F97316]'
                  : 'bg-white border-slate-200'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-[#1C1917] text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                {item.index}
              </span>
              <span className="font-bold text-[#1C1917] tabular-nums">{item.labelText}</span>
            </li>
          ))}
        </ol>
      )}

      {/* Visually-hidden ordered accessibility list */}
      <ol className="sr-only" dir="rtl">
        {resolvedItems.map((item) => (
          <li key={`sr-${item.id}`}>{item.labelText}</li>
        ))}
      </ol>
    </div>
  );
}
