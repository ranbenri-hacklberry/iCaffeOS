import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Eye, EyeOff, ImageOff, Plus, Trash2, Tag } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { formatQtyHe } from '@/lib/bom/units';
import PrepLineView from './PrepLineView';

const STAGE_PAD = 6;
const PILL_GAP = 4;
const DOT_CLEARANCE = 14;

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
      instance_no: 1,
      show_label: true,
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
const clampRange = (v, min, max) => (max <= min ? min : Math.min(max, Math.max(min, v)));
const snap005 = (v) => Math.round(clamp01(v) / 0.005) * 0.005;

function rectsOverlapArea(a, b, gap = PILL_GAP) {
  const xOverlap = Math.max(0, Math.min(a.left + a.w + gap, b.left + b.w + gap) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.top + a.h + gap, b.top + b.h + gap) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

/**
 * Deterministically resolves label pill bounding boxes inside `[STAGE_PAD, stageWidth - STAGE_PAD]`
 * and `[STAGE_PAD, stageHeight - STAGE_PAD]` without overlapping existing labels or clipping at edges.
 */
export function resolveLabelLayouts(items = [], stageWidth = 600, stageHeight = 450, measuredSizes = {}) {
  const W = stageWidth > 0 ? stageWidth : 600;
  const H = stageHeight > 0 ? stageHeight : 450;
  const maxW = Math.max(48, W - STAGE_PAD * 2);
  const labelCount = items.filter((i) => i.showLabel !== false).length;
  const multiColCap = labelCount > 5 && W < 480 ? Math.floor((maxW - PILL_GAP) / 2) : maxW;
  const fontPx = Math.min(14, Math.max(10.5, W * 0.0145));
  const placed = [];
  const layouts = {};

  for (const item of items) {
    if (item.showLabel === false) continue;
    const m = measuredSizes[item.key];
    const estW = Math.min(multiColCap, Math.max(56, Math.round((item.labelText || '').length * (fontPx * 0.56) + 18)));
    const w = Math.min(multiColCap, m?.w > 0 ? m.w : estW);
    const h = Math.min(Math.max(20, H - STAGE_PAD * 2), m?.h > 0 ? m.h : Math.round(fontPx * 2.0));

    const ax = clampRange(item.x * W, STAGE_PAD, W - STAGE_PAD);
    const ay = clampRange(item.y * H, STAGE_PAD, H - STAGE_PAD);

    const minLeft = STAGE_PAD;
    const maxLeft = Math.max(STAGE_PAD, W - STAGE_PAD - w);
    const minTop = STAGE_PAD;
    const maxTop = Math.max(STAGE_PAD, H - STAGE_PAD - h);

    const nearLeftEdge = ax < W * 0.25;
    const nearRightEdge = ax > W * 0.75;
    const preferRightSide = nearLeftEdge || (item.labelSide === 'start' && !nearRightEdge);

    const xSidePrimary = preferRightSide ? ax + DOT_CLEARANCE : ax - w - DOT_CLEARANCE;
    const xSideFlipped = preferRightSide ? ax - w - DOT_CLEARANCE : ax + DOT_CLEARANCE;
    const xCentered = ax - w / 2;

    const twoColNarrow = labelCount > 5 && W < 480;
    const allCandidates = twoColNarrow
      ? [
          { left: xSidePrimary, top: ay - h / 2 },
          { left: xSideFlipped, top: ay - h / 2 },
          { left: xSidePrimary, top: ay - h - 4 },
          { left: xSideFlipped, top: ay - h - 4 },
        ]
      : [
          ...(ay > H * 0.3
            ? [{ left: xCentered, top: ay - h - DOT_CLEARANCE }, { left: xSidePrimary, top: ay - h / 2 }]
            : [{ left: xCentered, top: ay + DOT_CLEARANCE }, { left: xSidePrimary, top: ay - h / 2 }]),
          { left: xSidePrimary, top: ay - h - 4 },
          { left: xSideFlipped, top: ay - h / 2 },
          { left: xSideFlipped, top: ay - h - 4 },
          { left: xCentered, top: ay + DOT_CLEARANCE },
          { left: xCentered, top: ay - h - DOT_CLEARANCE },
        ];

    const vStep = h + PILL_GAP;
    for (let step = 1; step <= 8; step++) {
      for (const dir of [-1, 1]) {
        const dy = dir * step * vStep;
        allCandidates.push({ left: xSidePrimary, top: ay - h / 2 + dy });
        allCandidates.push({ left: xSideFlipped, top: ay - h / 2 + dy });
        if (!twoColNarrow) {
          allCandidates.push({ left: xCentered, top: ay - h / 2 + dy });
        }
      }
    }

    // Systematic 2D sweep (4px step) guarantees non-overlapping slots across off-grid clusters
    const xCols = twoColNarrow
      ? Array.from(new Set([Math.round(minLeft), Math.round(maxLeft)]))
      : Array.from(new Set([
          Math.round(clampRange(xCentered, minLeft, maxLeft)),
          Math.round(minLeft),
          Math.round(maxLeft),
          Math.round(clampRange((minLeft + maxLeft) / 2, minLeft, maxLeft)),
        ]));
    for (let rowTop = minTop; rowTop <= maxTop; rowTop += 4) {
      for (const colLeft of xCols) {
        allCandidates.push({ left: colLeft, top: rowTop });
      }
    }

    let bestBox = null;
    let bestScore = Infinity;

    for (const c of allCandidates) {
      const cand = {
        left: Math.round(clampRange(c.left, minLeft, maxLeft)),
        top: Math.round(clampRange(c.top, minTop, maxTop)),
        w,
        h,
      };
      let overlap = 0;
      for (const p of placed) {
        overlap += rectsOverlapArea(cand, p, PILL_GAP);
      }
      const cx = cand.left + w / 2;
      const cy = cand.top + h / 2;
      const distSq = (cx - ax) ** 2 + (cy - ay) ** 2;
      const score = overlap * 10000 + distSq;

      if (overlap === 0) {
        bestBox = cand;
        break;
      }
      if (score < bestScore) {
        bestScore = score;
        bestBox = cand;
      }
    }

    const chosen = bestBox || { left: Math.round(minLeft), top: Math.round(minTop), w, h };
    placed.push(chosen);

    const lineEndX = clampRange(ax, chosen.left, chosen.left + chosen.w);
    const lineEndY = clampRange(ay, chosen.top, chosen.top + chosen.h);
    layouts[item.key] = {
      leftPx: chosen.left,
      topPx: chosen.top,
      widthPx: chosen.w,
      heightPx: chosen.h,
      anchorX: ax,
      anchorY: ay,
      lineEndX,
      lineEndY,
    };
  }

  return layouts;
}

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
  steps = [],
  stationOverrides = {},
}) {
  const hasKnolling = Boolean(imageUrl);
  const hasPlated = Boolean(platedImageUrl);
  const hasBom = (ingredients || []).length > 0;
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('chef_view_mode') : null;
      if (saved === 'prep_line' || saved === 'knolling' || saved === 'plated') {
        return saved;
      }
    } catch { /* ignore */ }
    if (hasBom) return 'prep_line';
    return hasKnolling ? 'knolling' : 'plated';
  });
  const [showPlatedCallouts, setShowPlatedCallouts] = useState(false);
  const [selectedIngId, setSelectedIngId] = useState(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [measuredSizes, setMeasuredSizes] = useState({});

  const containerRef = useRef(null);
  const userPickedTabRef = useRef(false);
  const stageRef = useRef(null);
  const pillRefs = useRef(new Map());
  const draggingRef = useRef(null);

  const canShowPrepLine =
    containerWidth > 0
      ? containerWidth >= 768
      : typeof window !== 'undefined'
        ? window.innerWidth >= 768
        : false;

  const selectTab = (tab) => {
    userPickedTabRef.current = true;
    setActiveTab(tab);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('chef_view_mode', tab);
      }
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (userPickedTabRef.current) return;
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('chef_view_mode') : null;
      if (saved === 'prep_line' || saved === 'knolling' || saved === 'plated') return;
    } catch { /* ignore */ }
    if (hasBom && canShowPrepLine && activeTab !== 'prep_line') {
      setActiveTab('prep_line');
    }
  }, [hasBom, canShowPrepLine, activeTab]);

  const effectiveTab =
    activeTab === 'prep_line' && canShowPrepLine
      ? 'prep_line'
      : activeTab === 'plated' && hasPlated
        ? 'plated'
        : hasKnolling
          ? 'knolling'
          : hasPlated
            ? 'plated'
            : 'knolling';
  const activeImageUrl = effectiveTab === 'plated' ? platedImageUrl : imageUrl;
  const showCallouts = effectiveTab === 'knolling' || showPlatedCallouts;

  // Observe outer container width for G1 >= 768px prep-line gate
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = (w) => {
      const rw = Math.round(w || 0);
      if (rw > 0) {
        setContainerWidth((prev) => (prev === rw ? prev : rw));
      }
    };

    const rect = el.getBoundingClientRect?.();
    if (rect && rect.width > 0) {
      updateWidth(rect.width);
    }

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const cw = entry.contentRect?.width ?? entry.target?.getBoundingClientRect?.().width ?? 0;
          updateWidth(cw);
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [effectiveTab]);

  // M10: ResizeObserver on container width (instead of window width)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = (w, h) => {
      const rw = Math.round(w || 0);
      const rh = Math.round(h || 0);
      setStageSize((prev) => (prev.width === rw && prev.height === rh ? prev : { width: rw, height: rh }));
    };

    const rect = el.getBoundingClientRect?.();
    if (rect && rect.width > 0) {
      updateSize(rect.width, rect.height);
    }

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const cw = entry.contentRect?.width ?? entry.target?.getBoundingClientRect?.().width ?? 0;
          const ch = entry.contentRect?.height ?? entry.target?.getBoundingClientRect?.().height ?? 0;
          updateSize(cw, ch);
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [effectiveTab]);

  const isNarrowContainer = stageSize.width > 0 && stageSize.width < 640;
  const isMobileMode = variant === 'compact' || isNarrowContainer;

  // M11: Merge live ingredients with all multi-instance anchors keyed by `${id}:${instance_no}`
  const { allItems, legendItems } = useMemo(() => {
    const byIngId = new Map();
    for (const raw of anchors || []) {
      const rid = String(raw.recipe_ingredient_id);
      const inst = Number(raw.instance_no || 1);
      const normalized = {
        ...raw,
        recipe_ingredient_id: raw.recipe_ingredient_id,
        instance_no: inst,
        show_label: typeof raw.show_label === 'boolean' ? raw.show_label : inst === 1,
      };
      if (!byIngId.has(rid)) byIngId.set(rid, []);
      byIngId.get(rid).push(normalized);
    }
    for (const list of byIngId.values()) {
      list.sort((a, b) => a.instance_no - b.instance_no);
    }

    const fallbackGrid = computeGridAnchors(ingredients);
    const fallbackMap = new Map(fallbackGrid.map((a) => [String(a.recipe_ingredient_id), a]));

    const items = [];
    const legend = [];

    for (let i = 0; i < (ingredients || []).length; i++) {
      const ing = ingredients[i];
      const rid = ing.recipe_ingredient_id ?? ing.id;
      const ridKey = String(rid);
      const ingAnchors = byIngId.get(ridKey);
      const anchorList =
        ingAnchors && ingAnchors.length > 0
          ? ingAnchors
          : [
              fallbackMap.get(ridKey) || {
                recipe_ingredient_id: rid,
                instance_no: 1,
                show_label: true,
                x: 0.5,
                y: 0.5,
                label_side: 'end',
                placement: 'grid',
                hidden: false,
              },
            ];

      const visibleAnchors = anchorList.filter((a) => !a.hidden);
      if (visibleAnchors.length === 0) continue;

      const qty = Number(ing.qty_base ?? ing.quantity ?? 0);
      const baseUnit = ing.base_unit || 'g';
      const labelText = `${ing.display_name_he || ing.name} — ${formatQtyHe(qty, baseUnit)}${ing.is_optional ? ` (${tr('אופציונלי')})` : ''}`;
      const primaryIdx = legend.length + 1;

      const firstItem = {
        key: `${ridKey}:${visibleAnchors[0].instance_no}`,
        index: primaryIdx,
        id: rid,
        instanceNo: visibleAnchors[0].instance_no,
        showLabel: visibleAnchors[0].show_label !== false,
        ing,
        anchor: visibleAnchors[0],
        labelText,
        x: clamp01(Number(visibleAnchors[0].x ?? 0.5)),
        y: clamp01(Number(visibleAnchors[0].y ?? 0.5)),
        labelSide: visibleAnchors[0].label_side || 'end',
      };
      legend.push(firstItem);

      for (const anchor of visibleAnchors) {
        items.push({
          key: `${ridKey}:${anchor.instance_no}`,
          index: primaryIdx,
          id: rid,
          instanceNo: anchor.instance_no,
          showLabel: anchor.show_label !== false,
          ing,
          anchor,
          labelText,
          x: clamp01(Number(anchor.x ?? 0.5)),
          y: clamp01(Number(anchor.y ?? 0.5)),
          labelSide: anchor.label_side || 'end',
        });
      }
    }

    return { allItems: items, legendItems: legend };
  }, [ingredients, anchors]);

  // Measure desktop pill boxes dynamically so collision solver uses actual rendered text widths
  useLayoutEffect(() => {
    if (isMobileMode || !showCallouts) return;
    const next = {};
    let changed = false;
    for (const item of allItems) {
      if (item.showLabel === false) continue;
      const el = pillRefs.current.get(item.key);
      if (!el) continue;
      const w = Math.round(el.offsetWidth || el.getBoundingClientRect?.().width || 0);
      const h = Math.round(el.offsetHeight || el.getBoundingClientRect?.().height || 0);
      if (w > 0 && h > 0) {
        next[item.key] = { w, h };
        const prev = measuredSizes[item.key];
        if (!prev || Math.abs(prev.w - w) > 2 || Math.abs(prev.h - h) > 2) {
          changed = true;
        }
      }
    }
    if (changed) {
      setMeasuredSizes(next);
    }
  }, [allItems, isMobileMode, showCallouts, stageSize.width]);

  const stageW = stageSize.width > 0 ? stageSize.width : Number(width) || 600;
  const stageH = stageSize.height > 0 ? stageSize.height : Math.round((stageW * (Number(height) || 384)) / (Number(width) || 512));

  const labelLayouts = useMemo(() => {
    if (isMobileMode) return {};
    return resolveLabelLayouts(allItems, stageW, stageH, measuredSizes);
  }, [allItems, isMobileMode, stageW, stageH, measuredSizes]);

  const serializeCurrentAnchors = () =>
    allItems.map((it) => ({
      recipe_ingredient_id: it.id,
      instance_no: it.instanceNo,
      show_label: it.showLabel,
      x: it.x,
      y: it.y,
      label_side: it.labelSide,
      placement: it.anchor.placement || 'grid',
      hidden: Boolean(it.anchor.hidden),
    }));

  const emitAnchorUpdate = (targetId, targetInst, nx, ny) => {
    if (!onAnchorsChange) return;
    const updated = serializeCurrentAnchors().map((a) =>
      String(a.recipe_ingredient_id) === String(targetId) && Number(a.instance_no) === Number(targetInst)
        ? { ...a, x: Number(snap005(nx).toFixed(4)), y: Number(snap005(ny).toFixed(4)), placement: 'manual' }
        : a
    );
    onAnchorsChange(updated);
  };

  const handleAddSecondaryAnchor = (primaryItem) => {
    if (!onAnchorsChange) return;
    const baseList = serializeCurrentAnchors();
    const existingForIng = baseList.filter((a) => String(a.recipe_ingredient_id) === String(primaryItem.id));
    const maxInst = existingForIng.reduce((m, a) => Math.max(m, Number(a.instance_no || 1)), 1);
    const nextInst = maxInst + 1;
    if (nextInst > 8) return;
    const newAnchor = {
      recipe_ingredient_id: primaryItem.id,
      instance_no: nextInst,
      show_label: false,
      x: Number(clamp01(primaryItem.x + 0.08).toFixed(4)),
      y: Number(clamp01(primaryItem.y + 0.08).toFixed(4)),
      label_side: primaryItem.labelSide || 'end',
      placement: 'manual',
      hidden: false,
    };
    onAnchorsChange([...baseList, newAnchor]);
  };

  const handleToggleShowLabel = (item) => {
    if (!onAnchorsChange) return;
    const updated = serializeCurrentAnchors().map((a) =>
      String(a.recipe_ingredient_id) === String(item.id) && Number(a.instance_no) === Number(item.instanceNo)
        ? { ...a, show_label: !item.showLabel }
        : a
    );
    onAnchorsChange(updated);
  };

  const handleRemoveAnchor = (item) => {
    if (!onAnchorsChange || item.instanceNo <= 1) return;
    const updated = serializeCurrentAnchors().filter(
      (a) => !(String(a.recipe_ingredient_id) === String(item.id) && Number(a.instance_no) === Number(item.instanceNo))
    );
    onAnchorsChange(updated);
  };

  const handlePointerDown = (e, item) => {
    if (mode !== 'edit') {
      setSelectedIngId(item.id);
      onSelect?.(item.id);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draggingRef.current = { id: item.id, instanceNo: item.instanceNo };
    setSelectedIngId(item.id);
    onSelect?.(item.id);
  };

  const handlePointerMove = (e) => {
    if (mode !== 'edit' || !draggingRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    emitAnchorUpdate(draggingRef.current.id, draggingRef.current.instanceNo, nx, ny);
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
    emitAnchorUpdate(item.id, item.instanceNo, nx, ny);
  };

  const handleResetGrid = () => {
    if (!onAnchorsChange) return;
    onAnchorsChange(computeGridAnchors(ingredients));
  };

  return (
    <div ref={containerRef} className="space-y-3" data-mobile-mode={isMobileMode ? 'true' : 'false'}>
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {(canShowPrepLine || (hasKnolling && hasPlated)) ? (
          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1" role="tablist">
            {canShowPrepLine && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'prep_line'}
                data-testid="view-tab-prep-line"
                onClick={() => selectTab('prep_line')}
                className={`min-h-touch px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  effectiveTab === 'prep_line'
                    ? 'bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {tr('פס')}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'knolling'}
              data-testid="view-tab-knolling"
              onClick={() => selectTab('knolling')}
              className={`min-h-touch px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                effectiveTab === 'knolling'
                  ? 'bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              {tr('תמונה מפורקת')}
            </button>
            {(hasPlated || canShowPrepLine) && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'plated'}
                data-testid="view-tab-plated"
                disabled={!hasPlated}
                onClick={() => selectTab('plated')}
                className={`min-h-touch px-3 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-40 ${
                  effectiveTab === 'plated'
                    ? 'bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {tr('מנה מוגשת')}
              </button>
            )}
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

      {effectiveTab === 'prep_line' ? (
        <PrepLineView
          ingredients={ingredients}
          steps={steps}
          stationOverrides={stationOverrides}
          selectedId={highlightId || selectedIngId}
          changedIds={changedIds}
          onSelectIngredient={(ing, stepIdx) => {
            const rid = ing.recipe_ingredient_id ?? ing.id;
            setSelectedIngId(rid);
            onSelect?.(rid, stepIdx);
          }}
        />
      ) : (
      <>
      {/* Aspect-ratio container with normalized overlay */}
      <div
        ref={stageRef}
        data-testid="deconstructed-stage"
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

        {/* Desktop leader lines SVG */}
        {showCallouts && allItems.length > 0 && !isMobileMode && (
          <svg
            viewBox={`0 0 ${stageW} ${stageH}`}
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {allItems.map((item) => {
              const pos = labelLayouts[item.key];
              if (!pos) return null;
              return (
                <line
                  key={`line-${item.key}`}
                  x1={pos.anchorX}
                  y1={pos.anchorY}
                  x2={pos.lineEndX}
                  y2={pos.lineEndY}
                  stroke="rgba(28, 25, 23, 0.5)"
                  strokeWidth="1.5"
                  strokeDasharray={item.ing.is_optional ? '4 3' : undefined}
                />
              );
            })}
          </svg>
        )}

        {/* Dots + Desktop Pill labels OR Mobile numbered dots */}
        {showCallouts &&
          allItems.map((item) => {
            const isHighlighted = highlightId != null && String(highlightId) === String(item.id);
            const isChanged = changedIds && changedIds.has(String(item.id));
            const isSelected = selectedIngId != null && String(selectedIngId) === String(item.id);
            const pos = !isMobileMode ? labelLayouts[item.key] : null;
            const dotTestId = item.instanceNo === 1 ? `dot-${item.id}` : `dot-${item.id}-${item.instanceNo}`;

            return (
              <React.Fragment key={item.key}>
                {/* Anchor dot (>= 28px touch target on mobile, 44px in edit mode, touch-none for dragging) */}
                <button
                  type="button"
                  data-testid={dotTestId}
                  tabIndex={mode === 'edit' ? 0 : -1}
                  aria-label={item.labelText}
                  onPointerDown={(e) => handlePointerDown(e, item)}
                  onKeyDown={(e) => handleKeyDown(e, item)}
                  style={{
                    left: `${item.x * 100}%`,
                    top: `${item.y * 100}%`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full transition ${
                    mode === 'edit'
                      ? 'min-w-touch min-h-touch cursor-grab active:cursor-grabbing touch-none'
                      : isMobileMode
                        ? 'min-w-[28px] min-h-[28px] w-7 h-7 cursor-pointer'
                        : 'w-6 h-6'
                  }`}
                >
                  <span
                    className={`flex items-center justify-center rounded-full border-2 border-white shadow-sm font-extrabold text-[11px] transition ${
                      item.showLabel === false
                        ? 'w-4 h-4 bg-white/85 border-[#F97316] ring-1 ring-[#1C1917]/40'
                        : isMobileMode
                          ? 'w-7 h-7 bg-[#1C1917] text-white'
                          : 'w-3.5 h-3.5 bg-[#F97316]'
                    } ${isSelected || isHighlighted ? 'ring-2 ring-[#F97316] scale-125' : ''}`}
                  >
                    {isMobileMode && item.showLabel !== false ? item.index : null}
                  </span>
                </button>

                {/* Desktop non-overlapping clamped pill callout */}
                {!isMobileMode && item.showLabel !== false && pos && (
                  <div
                    ref={(el) => {
                      if (el) pillRefs.current.set(item.key, el);
                      else pillRefs.current.delete(item.key);
                    }}
                    dir="rtl"
                    data-testid={item.instanceNo === 1 ? `callout-${item.id}` : `callout-${item.id}-${item.instanceNo}`}
                    onClick={() => {
                      setSelectedIngId(item.id);
                      onSelect?.(item.id);
                    }}
                    style={{
                      left: `${pos.leftPx}px`,
                      top: `${pos.topPx}px`,
                      fontSize: 'clamp(11px, 1.45cqw, 14px)',
                      maxWidth: `${Math.max(68, stageW - STAGE_PAD * 2)}px`,
                    }}
                    className={`absolute px-2.5 py-1 rounded-full bg-white/95 shadow-facelift text-[#1C1917] font-bold tabular-nums whitespace-nowrap pointer-events-auto transition ${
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

      {/* M10 Mobile / Compact numbered legend below image (updates live from BOM quantities) */}
      {isMobileMode && showCallouts && legendItems.length > 0 && (
        <ol
          data-testid="deconstructed-legend"
          className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs"
          dir="rtl"
        >
          {legendItems.map((item) => {
            const isHighlighted =
              (highlightId != null && String(highlightId) === String(item.id)) ||
              (selectedIngId != null && String(selectedIngId) === String(item.id));
            return (
              <li
                key={`legend-${item.id}`}
                data-testid={`legend-row-${item.id}`}
                onClick={() => {
                  setSelectedIngId(item.id);
                  onSelect?.(item.id);
                }}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border cursor-pointer transition ${
                  isHighlighted
                    ? 'bg-amber-50 border-[#F97316] ring-1 ring-[#F97316]'
                    : item.ing.is_optional
                      ? 'bg-white border-dashed border-slate-300'
                      : 'bg-white border-slate-200'
                }`}
              >
                <span className="w-6 h-6 rounded-full bg-[#1C1917] text-white font-extrabold text-[11px] flex items-center justify-center shrink-0 tabular-nums">
                  {item.index}
                </span>
                <span className="font-bold text-[#1C1917] tabular-nums">{item.labelText}</span>
              </li>
            );
          })}
        </ol>
      )}

      {/* M11 Editor controls for secondary physical spots + label toggle */}
      {mode === 'edit' && onAnchorsChange && activeImageUrl && effectiveTab === 'knolling' && legendItems.length > 0 && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1.5" dir="rtl">
          <div className="text-[11px] font-extrabold text-slate-600">{tr('ניהול מיקומי רכיבים (עוגנים נוספים / תווית)')}</div>
          <div className="flex flex-wrap gap-1.5">
            {allItems.map((item) => (
              <div
                key={`ctrl-${item.key}`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700"
              >
                <span>
                  {item.ing.display_name_he || item.ing.name}
                  {item.instanceNo > 1 ? ` (#${item.instanceNo})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleShowLabel(item)}
                  className={`px-1.5 py-0.5 rounded border text-[10px] inline-flex items-center gap-0.5 ${
                    item.showLabel ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-100 border-slate-300 text-slate-500'
                  }`}
                >
                  <Tag size={10} />
                  <span>{item.showLabel ? tr('עם תווית') : tr('ללא תווית')}</span>
                </button>
                {item.instanceNo === 1 ? (
                  <button
                    type="button"
                    aria-label={`${tr('הוסף מיקום נוסף')} ${item.ing.display_name_he || item.ing.name}`}
                    onClick={() => handleAddSecondaryAnchor(item)}
                    className="px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-[#EA580C] hover:bg-orange-100 text-[10px] inline-flex items-center gap-0.5"
                  >
                    <Plus size={10} />
                    <span>{tr('הוסף מיקום נוסף')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`${tr('הסר מיקום')} ${item.instanceNo}`}
                    onClick={() => handleRemoveAnchor(item)}
                    className="p-0.5 rounded text-slate-400 hover:text-red-600"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      </>
      )}

      {/* Visually-hidden ordered accessibility list */}
      <ol className="sr-only" dir="rtl">
        {legendItems.map((item) => (
          <li key={`sr-${item.id}`}>{item.labelText}</li>
        ))}
      </ol>
    </div>
  );
}
