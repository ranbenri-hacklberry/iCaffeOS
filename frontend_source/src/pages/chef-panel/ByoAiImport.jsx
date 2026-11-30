import React, { useMemo, useState } from 'react';
import { Copy, ClipboardPaste, Check, X, AlertCircle, Plus, SkipForward } from 'lucide-react';
import Select from '@/components/ui/Select';
import { tr } from '@/lib/i18n/tr';
import { buildChefAiTemplate, parseChefDishImport } from '@/lib/chefPanel/byoAi';
import {
  matchImportedIngredients,
  loadSavedAliases,
  saveIngredientAlias,
} from '@/lib/chefPanel/matchIngredients';
import { createInventoryItemForBom } from '@/lib/chefPanel/api';
import { formatQtyHe } from '@/lib/bom/units';

async function copyToClipboardWithFallback(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through
    }
  }
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
  return false;
}

export default function ByoAiImport({
  businessId,
  dishName,
  category,
  inventoryItems = [],
  demoMode = false,
  onInventoryCreated,
  onApplyDraft,
}) {
  const [toast, setToast] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [rawJson, setRawJson] = useState('');
  const [parseErrors, setParseErrors] = useState([]);
  const [parsedDish, setParsedDish] = useState(null);
  const [reviewRows, setReviewRows] = useState([]); // [{ line, match, action: 'match'|'skip', selectedInvId }]
  const [creatingIdx, setCreatingIdx] = useState(null);
  const [newInvForm, setNewInvForm] = useState({ name: '', category: 'כללי', unit: 'גרם', factor: '' });
  const [creatingBusy, setCreatingBusy] = useState(false);

  const inventoryNames = useMemo(
    () => (inventoryItems || []).map((i) => i.name).filter(Boolean),
    [inventoryItems]
  );

  const invOptions = useMemo(
    () =>
      (inventoryItems || []).map((i) => ({
        value: String(i.id),
        label: `${i.name} (${i.unit || i.base_unit || 'גרם'})`,
      })),
    [inventoryItems]
  );

  const handleCopyTemplate = async () => {
    const promptText = buildChefAiTemplate({ dishName, category, inventoryNames });
    await copyToClipboardWithFallback(promptText);
    setToast(tr('התבנית הועתקה'));
    setTimeout(() => setToast(''), 2500);
  };

  const runParseAndMatch = (text) => {
    const res = parseChefDishImport(text);
    if (!res.ok || !res.data) {
      setParseErrors(res.errors || [{ path: '$', message: tr('JSON לא תקין') }]);
      setParsedDish(null);
      setReviewRows([]);
      return;
    }

    setParseErrors([]);
    setParsedDish(res.data);

    const aliases = loadSavedAliases(businessId);
    const matches = matchImportedIngredients(res.data.ingredients, inventoryItems, aliases);
    const rows = matches.map((m) => ({
      line: m.line,
      match: m,
      action: m.status === 'matched' && m.bestItem ? 'match' : 'pending',
      selectedInvId: m.status === 'matched' && m.bestItem ? m.bestItem.id : (m.candidates?.[0]?.unitCompatible ? m.candidates[0].item.id : null),
      isNewCreated: false,
    }));

    // If every single row is cleanly matched, still show review summary or allow immediate apply
    setReviewRows(rows);
  };

  const handlePasteClipboard = async () => {
    try {
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        setRawJson(text);
        runParseAndMatch(text);
      }
    } catch {
      // user can paste manually in textarea
    }
  };

  const handleCreateInv = async (rowIdx, line) => {
    if (!newInvForm.name.trim()) return;
    setCreatingBusy(true);
    try {
      const created = await createInventoryItemForBom({
        businessId,
        name: newInvForm.name.trim(),
        category: newInvForm.category.trim() || 'כללי',
        unit: newInvForm.unit.trim() || 'גרם',
        bomBaseUnit: line.unit,
        basePerStockUnit: newInvForm.factor ? Number(newInvForm.factor) : (line.unit === 'g' ? 1 : line.unit === 'ml' ? 1 : 1),
        demoMode,
      });
      if (onInventoryCreated) onInventoryCreated(created);
      saveIngredientAlias(businessId, line.name_he, created.id);
      setReviewRows((prev) =>
        prev.map((r, i) =>
          i === rowIdx
            ? { ...r, action: 'match', selectedInvId: created.id, isNewCreated: true }
            : r
        )
      );
      setCreatingIdx(null);
      setNewInvForm({ name: '', category: 'כללי', unit: 'גרם', factor: '' });
    } finally {
      setCreatingBusy(false);
    }
  };

  const summary = useMemo(() => {
    let matched = 0;
    let newCount = 0;
    let skipped = 0;
    let unresolved = 0;
    for (const r of reviewRows) {
      if (r.action === 'skip') skipped++;
      else if (r.action === 'match' && r.selectedInvId) {
        if (r.isNewCreated) newCount++;
        else matched++;
      } else {
        unresolved++;
      }
    }
    return { matched, newCount, skipped, unresolved };
  }, [reviewRows]);

  const handleApplyToEditor = () => {
    if (!parsedDish || summary.unresolved > 0) return;

    const invMap = new Map((inventoryItems || []).map((i) => [Number(i.id), i]));
    const draftIngredients = reviewRows
      .filter((r) => r.action === 'match' && r.selectedInvId)
      .map((r, idx) => {
        const inv = invMap.get(Number(r.selectedInvId));
        saveIngredientAlias(businessId, r.line.name_he, r.selectedInvId);
        return {
          id: `temp_ai_${Date.now()}_${idx}`,
          inventory_item_id: Number(r.selectedInvId),
          name: inv?.name || r.line.name_he,
          display_name_he: r.line.name_he,
          qty_base: r.line.quantity,
          base_unit: r.line.unit,
          yield_percent: r.line.yield_percent ?? 100,
          waste_percent: 0,
          is_optional: Boolean(r.line.is_optional),
          sort_order: idx,
          prep_note: r.line.prep_note || '',
          visual_hint_en: r.line.visual_hint_en || '',
          isNew: true,
        };
      });

    const draftSteps = (parsedDish.prep_steps || []).map((s, idx) => ({
      id: `temp_ai_step_${Date.now()}_${idx}`,
      phase: s.phase,
      step_order: s.order || idx + 1,
      title: s.title || '',
      instruction: s.instruction,
      quantity_grams: s.quantity_grams ?? null,
      duration_seconds: s.duration_seconds ?? null,
    }));

    onApplyDraft({
      dish_name_he: parsedDish.dish_name_he,
      dish_name_en: parsedDish.dish_name_en,
      ingredients: draftIngredients,
      steps: draftSteps,
      visual_prompt_en: parsedDish.visual_prompt_en,
      allergens: parsedDish.allergens || [],
      source: 'byo_ai',
    });

    setSheetOpen(false);
    setRawJson('');
    setParsedDish(null);
    setReviewRows([]);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 relative">
      <button
        type="button"
        onClick={handleCopyTemplate}
        className="min-h-touch px-3.5 py-2 rounded-xl bg-white border border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8] text-xs font-bold inline-flex items-center gap-2 transition active:scale-95"
      >
        <Copy size={15} />
        <span>{tr('העתק תבנית לשף AI')}</span>
      </button>

      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        className="min-h-touch px-3.5 py-2 rounded-xl bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] hover:bg-[#E7EEE9] text-xs font-bold inline-flex items-center gap-2 transition active:scale-95"
      >
        <ClipboardPaste size={15} />
        <span>{tr('הדבק JSON וטען מנה')}</span>
      </button>

      {toast && (
        <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
          {toast}
        </span>
      )}

      {sheetOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="rounded-2xl bg-white border border-slate-200 shadow-facelift-lg max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-[#1C1917]">{tr('ייבוא מנה משף AI (BYO-AI)')}</h3>
                <p className="text-xs text-slate-500">{tr('הטעינה היא טיוטה בלבד — לחיצה על שמור תעדכן את המערכת')}</p>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="min-w-touch min-h-touch flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700">{tr('הדבק את פלט ה-JSON מהמודל החיצוני:')}</label>
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="min-h-touch px-3 py-1.5 rounded-xl bg-white border border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ClipboardPaste size={14} />
                  <span>{tr('הדבק מהלוח')}</span>
                </button>
              </div>

              <textarea
                rows={6}
                dir="ltr"
                value={rawJson}
                onChange={(e) => {
                  setRawJson(e.target.value);
                  runParseAndMatch(e.target.value);
                }}
                placeholder='{"schema":"icaffeos.chef_dish.v1", ...}'
                className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 font-mono text-xs focus:outline-none focus:border-[#F97316]"
              />

              {parseErrors.length > 0 && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-red-800">
                    <AlertCircle size={14} />
                    <span>{tr('נמצאו שגיאות ב־JSON:')}</span>
                  </div>
                  <ul className="text-xs text-red-700 space-y-0.5 list-disc pr-5">
                    {parseErrors.map((e, i) => (
                      <li key={i}>
                        <code className="font-mono bg-red-100 px-1 rounded">{e.path}</code>: {e.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {parsedDish && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <div>
                      <span className="text-sm font-extrabold text-[#1C1917]">{parsedDish.dish_name_he}</span>
                      <span className="text-xs text-slate-500 mr-2">({parsedDish.dish_name_en})</span>
                    </div>
                    <div className="text-xs font-bold text-slate-600">
                      {summary.matched} {tr('הותאמו')} · {summary.newCount} {tr('חדשים')} · {summary.skipped} {tr('הושמטו')}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {reviewRows.map((row, idx) => {
                      const status = row.match.status;
                      const isResolved = row.action === 'skip' || (row.action === 'match' && !!row.selectedInvId);
                      return (
                        <div key={idx} className={`rounded-xl border p-3 ${isResolved ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50/40'}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-[#1C1917]">{row.line.name_he}</span>
                              <span className="text-xs font-bold text-slate-600 tabular-nums">
                                ({formatQtyHe(row.line.quantity, row.line.unit)})
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                status === 'matched'
                                  ? 'bg-[#F3F7F4] text-[#3F5C52] border-[#C9DBD3]'
                                  : status === 'ambiguous'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-red-50 text-red-700 border-red-200'
                              }`}>
                                {status === 'matched' ? tr('זוהה אוטומטית') : status === 'ambiguous' ? tr('נדרשת בחירה') : tr('לא נמצא במלאי')}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setCreatingIdx(creatingIdx === idx ? null : idx);
                                  setNewInvForm({
                                    name: row.line.name_he,
                                    category: 'כללי',
                                    unit: row.line.unit === 'ml' ? 'מ"ל' : row.line.unit === 'unit' ? 'יח׳' : 'גרם',
                                    factor: '1',
                                  });
                                }}
                                className="h-9 px-2.5 rounded-lg bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] text-xs font-bold inline-flex items-center gap-1"
                              >
                                <Plus size={13} />
                                <span>{tr('צור פריט מלאי חדש')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, action: r.action === 'skip' ? 'pending' : 'skip' } : r))
                                  )
                                }
                                className={`h-9 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 ${
                                  row.action === 'skip'
                                    ? 'bg-slate-800 text-white border-slate-800'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                <SkipForward size={13} />
                                <span>{tr('השמט שורה')}</span>
                              </button>
                            </div>
                          </div>

                          {row.action !== 'skip' && (
                            <Select
                              searchable
                              options={invOptions}
                              value={row.selectedInvId ? String(row.selectedInvId) : ''}
                              onChange={(val) =>
                                setReviewRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, action: 'match', selectedInvId: Number(val) } : r))
                                )
                              }
                              placeholder={tr('התאם לפריט קיים...')}
                            />
                          )}

                          {creatingIdx === idx && (
                            <div className="mt-2 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <input
                                type="text"
                                value={newInvForm.name}
                                onChange={(e) => setNewInvForm((f) => ({ ...f, name: e.target.value }))}
                                placeholder={tr('שם פריט')}
                                className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                              />
                              <input
                                type="text"
                                value={newInvForm.category}
                                onChange={(e) => setNewInvForm((f) => ({ ...f, category: e.target.value }))}
                                placeholder={tr('קטגוריה')}
                                className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                              />
                              <input
                                type="text"
                                value={newInvForm.unit}
                                onChange={(e) => setNewInvForm((f) => ({ ...f, unit: e.target.value }))}
                                placeholder={tr('יחידת מלאי')}
                                className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                              />
                              <button
                                type="button"
                                disabled={creatingBusy}
                                onClick={() => handleCreateInv(idx, row.line)}
                                className="h-9 px-3 rounded-lg bg-[#4F7A6A] text-white text-xs font-bold"
                              >
                                {tr('שמור פריט חדש')}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="min-h-touch px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-sm font-bold"
              >
                {tr('ביטול')}
              </button>
              <button
                type="button"
                disabled={!parsedDish || summary.unresolved > 0}
                onClick={handleApplyToEditor}
                className="min-h-touch px-5 py-2 rounded-xl bg-[#F97316] text-white text-sm font-extrabold inline-flex items-center gap-2 disabled:opacity-40"
              >
                <Check size={16} />
                <span>{tr('טען למנה')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
