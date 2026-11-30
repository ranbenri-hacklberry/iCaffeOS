import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, RefreshCw, X, Check, Image as ImageIcon, AlertCircle } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import {
  checkVisualHealth,
  generateDishVisual,
  blobToLowResDataUrl,
} from '@/lib/chefPanel/visualClient';
import { saveDishVisual, saveDishAnchors, updateMenuItemPhoto, saveInventoryPanImage } from '@/lib/chefPanel/api';
import DeconstructedDishView, { computeGridAnchors } from '@/components/chef/DeconstructedDishView';

export default function VisualsPanel({
  businessId,
  menuItem,
  draft,
  demoMode,
  onVisualsUpdated,
  onMenuPhotoUpdated,
}) {
  const [health, setHealth] = useState({ checked: false, available: false });
  const [surface, setSurface] = useState(draft?.visuals?.knolling?.surface || 'stainless');
  const [status, setStatus] = useState('idle'); // idle | queued | generating | preview | saved
  const [activeKind, setActiveKind] = useState(null);
  const [queuePos, setQueuePos] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [preview, setPreview] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [allowFreeOver12, setAllowFreeOver12] = useState(false);
  const [panStatus, setPanStatus] = useState('');
  const [panGenLogs, setPanGenLogs] = useState([]);

  const abortRef = useRef(null);
  const timerRef = useRef(null);
  const anchorSaveTimerRef = useRef(null);

  useEffect(() => {
    let alive = true;
    checkVisualHealth().then((h) => {
      if (alive) setHealth({ checked: true, available: h.available });
    });
    return () => {
      alive = false;
      abortRef.current?.abort();
      if (timerRef.current) clearInterval(timerRef.current);
      if (anchorSaveTimerRef.current) clearTimeout(anchorSaveTimerRef.current);
    };
  }, []);

  const ingredients = draft?.ingredients || [];
  const knollingIngredients = ingredients.slice(0, 12);
  const overLimit = ingredients.length > 12;

  const handleGenerate = async (kind) => {
    if (!menuItem || !health.available) return;
    setErrorMsg('');
    setActiveKind(kind);
    setStatus('queued');
    setQueuePos(0);
    setElapsedSec(0);

    const startedAt = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    const ctl = new AbortController();
    abortRef.current = ctl;

    const payload =
      kind === 'knolling'
        ? {
            kind: 'knolling',
            size: '4:3',
            surface,
            dishEn: draft?.dish_name_en || menuItem.name,
            ingredients: knollingIngredients.map((ing) => ({
              nameEn: ing.name_en || ing.display_name_he || ing.name,
              visualHintEn: ing.visual_hint_en || ing.display_name_he || ing.name,
            })),
          }
        : {
            kind: 'plated',
            size: '1:1',
            style: 'studio',
            dishEn: draft?.dish_name_en || menuItem.name,
            platedEn: draft?.visualPrompts?.plated || draft?.visualPromptEn || menuItem.name,
          };

    try {
      const res = await generateDishVisual(payload, {
        signal: ctl.signal,
        onStatus: (job) => {
          if (job.status === 'queued') {
            setStatus('queued');
            setQueuePos(job.position || 1);
          } else if (job.status === 'running') {
            setStatus('generating');
          }
        },
      });

      if (!res.ok) {
        if (res.reason !== 'cancelled') {
          setErrorMsg(tr('יצירת התמונה נכשלה') + ` (${res.reason})`);
        }
        setStatus('idle');
        return;
      }

      const { dataUrl, width, height } = await blobToLowResDataUrl(res.blob, 512);
      const grid = res.grid || { cols: 2, rows: 2 };
      const gridAnchors =
        kind === 'knolling'
          ? computeGridAnchors(knollingIngredients, grid.cols, grid.rows)
          : [];

      setPreview({
        kind,
        imageUrl: dataUrl,
        width,
        height,
        prompt: res.prompt,
        seed: res.seed,
        workflowHash: res.workflowHash,
        grid,
        surface,
        anchors: gridAnchors,
      });
      setStatus('preview');
    } finally {
      if (timerRef.current) clearInterval(timerRef.current);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setStatus('idle');
    setPreview(null);
  };

  const handleAcceptPreview = async () => {
    if (!preview || !menuItem) return;
    setErrorMsg('');
    try {
      const validAnchors = (preview.anchors || []).filter(
        (a) => typeof a.recipe_ingredient_id === 'number'
      );
      const res = await saveDishVisual({
        businessId,
        menuItemId: menuItem.id,
        kind: preview.kind,
        imageUrl: preview.imageUrl,
        meta: {
          width: preview.width,
          height: preview.height,
          prompt: preview.prompt,
          seed: preview.seed,
          workflow_hash: preview.workflowHash,
          layout: preview.kind === 'knolling' && !allowFreeOver12 ? 'grid' : 'free',
          grid_cols: preview.grid?.cols || null,
          grid_rows: preview.grid?.rows || null,
          surface: preview.surface || null,
        },
        anchors: validAnchors,
        demoMode,
      });
      setStatus('saved');
      if (onVisualsUpdated) {
        onVisualsUpdated(preview.kind, {
          id: res?.visual_id || `temp_${Date.now()}`,
          kind: preview.kind,
          image_url: preview.imageUrl,
          width: preview.width,
          height: preview.height,
          layout: preview.kind === 'knolling' && !allowFreeOver12 ? 'grid' : 'free',
          grid_cols: preview.grid?.cols || null,
          grid_rows: preview.grid?.rows || null,
          surface: preview.surface || null,
          anchors: preview.anchors || [],
        });
      }
      setPreview(null);
    } catch (err) {
      setErrorMsg(err?.message || tr('שגיאה בשמירת התמונה'));
    }
  };

  const handleAnchorsChange = (nextAnchors) => {
    const knolling = draft?.visuals?.knolling;
    if (!knolling) return;
    const prevAnchors = knolling.anchors || [];
    if (onVisualsUpdated) {
      onVisualsUpdated('knolling', { ...knolling, anchors: nextAnchors });
    }
    if (anchorSaveTimerRef.current) clearTimeout(anchorSaveTimerRef.current);
    anchorSaveTimerRef.current = setTimeout(async () => {
      try {
        await saveDishAnchors({
          businessId,
          menuItemId: menuItem.id,
          kind: 'knolling',
          visualId: knolling.id,
          anchors: nextAnchors.filter((a) => typeof a.recipe_ingredient_id === 'number'),
          demoMode,
        });
      } catch {
        if (onVisualsUpdated) {
          onVisualsUpdated('knolling', { ...knolling, anchors: prevAnchors });
        }
      }
    }, 600);
  };

  const handleGeneratePanImages = async () => {
    if (!menuItem || !health.available || !ingredients.length) return;
    setErrorMsg('');
    setPanStatus(tr('מייצר תמונות לפס...'));
    const nextLogs = [];
    try {
      for (const ing of ingredients) {
        if (ing.pan_image_url || !ing.inventory_item_id) continue;
        const res = await generateDishVisual({
          kind: 'pan',
          size: '1:1',
          ingredientEn: ing.name_en || ing.display_name_he || ing.name,
        });
        if (!res.ok) continue;
        const { dataUrl } = await blobToLowResDataUrl(res.blob, 512);
        await saveInventoryPanImage({
          businessId,
          inventoryItemId: ing.inventory_item_id,
          panImageUrl: dataUrl,
          demoMode,
        });
        nextLogs.push({
          inventory_item_id: ing.inventory_item_id,
          prompt: res.prompt,
          seed: res.seed,
          workflowHash: res.workflowHash,
          createdAt: new Date().toISOString(),
        });
      }
      if (nextLogs.length > 0) {
        setPanGenLogs((prev) => [...prev, ...nextLogs]);
      }
      setPanStatus('');
    } catch (err) {
      setPanStatus('');
      setErrorMsg(err?.message || tr('שגיאה ביצירת תמונות לפס'));
    }
  };

  const handleUseAsMenuPhoto = async () => {
    const platedUrl = draft?.visuals?.plated?.image_url;
    if (!platedUrl || !menuItem) return;
    await updateMenuItemPhoto({
      businessId,
      menuItemId: menuItem.id,
      imageUrl: platedUrl,
      demoMode,
    });
    onMenuPhotoUpdated?.(platedUrl);
  };

  const savedKnolling = draft?.visuals?.knolling;
  const savedPlated = draft?.visuals?.plated;
  const displayImage = preview?.kind === 'knolling'
    ? preview.imageUrl
    : savedKnolling?.image_url || savedPlated?.image_url || null;
  const displayAnchors = preview?.kind === 'knolling'
    ? preview.anchors
    : savedKnolling?.anchors || [];

  return (
    <section className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-3 sm:p-3 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-[#1C1917]">{tr('המחשת מנה מפורקת והגשה')}</h3>
          <p className="text-xs text-slate-500">
            {tr('תגיות הכמויות מסונכרנות בזמן אמת מטבלת הרכיבים — ללא צורך ביצירת תמונה מחדש')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSurface('stainless')}
            className={`min-h-touch px-3 py-1.5 rounded-xl border text-xs font-bold ${
              surface === 'stainless'
                ? 'bg-[#D5E5DE] border-[#C9DBD3] text-[#3F5C52]'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            {tr('נירוסטה')}
          </button>
          <button
            type="button"
            onClick={() => setSurface('wood')}
            className={`min-h-touch px-3 py-1.5 rounded-xl border text-xs font-bold ${
              surface === 'wood'
                ? 'bg-[#D5E5DE] border-[#C9DBD3] text-[#3F5C52]'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            {tr('עץ')}
          </button>
        </div>
      </div>

      {!health.checked ? null : !health.available ? (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs font-bold text-slate-600 flex items-center gap-2">
          <AlertCircle size={15} className="text-slate-400" />
          <span>{tr('שרת התמונות המקומי לא זמין')}</span>
        </div>
      ) : (
        <div className="space-y-2">
          {overLimit && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>{tr('במנה מעל 12 רכיבים. תמונת הרשת תציג עד 12 רכיבים ראשונים או פריסה חופשית.')}</span>
              <button
                type="button"
                onClick={() => setAllowFreeOver12((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-bold shrink-0"
              >
                {allowFreeOver12 ? tr('פריסת רשת (12)') : tr('פריסה חופשית')}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={status === 'queued' || status === 'generating' || ingredients.length === 0}
              onClick={() => handleGenerate('knolling')}
              className="min-h-touch px-4 py-2 rounded-xl bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] hover:bg-[#E7EEE9] text-xs font-bold inline-flex items-center gap-2 disabled:opacity-40"
            >
              <Sparkles size={15} />
              <span>{tr('צור תמונה מפורקת (Knolling)')}</span>
            </button>

            <button
              type="button"
              disabled={status === 'queued' || status === 'generating'}
              onClick={() => handleGenerate('plated')}
              className="min-h-touch px-4 py-2 rounded-xl bg-white border border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8] text-xs font-bold inline-flex items-center gap-2 disabled:opacity-40"
            >
              <ImageIcon size={15} />
              <span>{tr('צור תמונת הגשה')}</span>
            </button>

            <button
              type="button"
              data-testid="generate-pan-images-btn"
              disabled={Boolean(panStatus) || status === 'queued' || status === 'generating' || ingredients.length === 0}
              onClick={handleGeneratePanImages}
              className="min-h-touch px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-2 disabled:opacity-40"
            >
              <Sparkles size={14} />
              <span>{panStatus || tr('צור תמונות לפס')}</span>
            </button>

            {savedPlated?.image_url && (
              <button
                type="button"
                onClick={handleUseAsMenuPhoto}
                className="min-h-touch px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold"
              >
                {tr('השתמש כתמונת התפריט')}
              </button>
            )}
          </div>
        </div>
      )}

      {(status === 'queued' || status === 'generating') && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-center justify-between gap-3 text-xs font-bold">
          <span>
            {status === 'queued'
              ? `${tr('בתור ליצירה')} (#${queuePos || 1})`
              : `${tr('מייצר תמונה מקומית...')} (${elapsedSec} ${tr('שנ׳')})`}
          </span>
          <button
            type="button"
            onClick={handleCancel}
            className="min-h-touch px-3 py-1.5 rounded-xl bg-white border border-red-200 text-red-700 inline-flex items-center gap-1"
          >
            <X size={14} />
            <span>{tr('ביטול')}</span>
          </button>
        </div>
      )}

      {preview && status === 'preview' && (
        <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-emerald-900">
            {tr('תצוגה מקדימה מוכנה')} (seed: {preview.seed})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleGenerate(activeKind || 'knolling')}
              className="min-h-touch px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
            >
              <RefreshCw size={13} />
              <span>{tr('צור מחדש')}</span>
            </button>
            <button
              type="button"
              onClick={() => { setPreview(null); setStatus('idle'); }}
              className="min-h-touch px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold"
            >
              {tr('ביטול')}
            </button>
            <button
              type="button"
              onClick={handleAcceptPreview}
              className="min-h-touch px-4 py-1.5 rounded-xl bg-[#4F7A6A] text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Check size={14} />
              <span>{tr('אשר ושמור')}</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
          {errorMsg}
        </div>
      )}

      <DeconstructedDishView
        imageUrl={displayImage}
        platedImageUrl={preview?.kind === 'plated' ? preview.imageUrl : savedPlated?.image_url}
        width={preview?.width || savedKnolling?.width || 512}
        height={preview?.height || savedKnolling?.height || 384}
        dishName={menuItem?.name || ''}
        ingredients={ingredients.map((ing) => ({
          recipe_ingredient_id: ing.id,
          inventory_item_id: ing.inventory_item_id,
          display_name_he: ing.display_name_he || ing.name,
          qty_base: Number(ing.qty_base ?? ing.quantity ?? 0),
          base_unit: ing.base_unit || 'g',
          is_optional: Boolean(ing.is_optional),
          sort_order: ing.sort_order,
          pan_image_url: ing.pan_image_url || null,
          station_type: ing.station_type || null,
        }))}
        steps={draft?.steps || []}
        anchors={displayAnchors}
        mode={preview ? 'view' : 'edit'}
        variant="editor"
        onAnchorsChange={handleAnchorsChange}
      />
    </section>
  );
}
