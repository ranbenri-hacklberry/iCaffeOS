import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, RotateCcw, RotateCw, FlipHorizontal, Upload, Wand2, Eraser, Save, Loader2, Undo2, ImageIcon, Sparkles } from 'lucide-react';
import { tr, uiDir } from '@/lib/i18n/tr';
import { CROP_PRESETS, renderEdit, exportLowRes, loadImage, fileToDataUrl, blobToDataUrl, downscaleToDataUrl, isNeutral, dataUrlBytes } from '@/lib/menuImport/imageEdit';
import { removeBackground, generateImage } from '@/lib/menuImport/aiClient';

const DEFAULT_EDIT = { rotate: 0, flipH: false, ratio: 1, preset: '1:1', zoom: 1, cx: 0.5, cy: 0.5, filters: { brightness: 100, contrast: 100, saturation: 100 }, bg: 'original', brand: '#f97316' };

const presetLabel = (p) => (p.id === 'kiosk' ? tr('כרטיס קיוסק') : p.id === 'free' ? tr('חופשי') : p.id);
const reasonText = (r) => ({ rate_limited: tr('הגעת למגבלת הבקשות. נסו שוב בעוד כמה דקות.'), unavailable: tr('השירות המקומי כבוי כרגע.'), network: tr('אין חיבור לשירות המקומי.'), timeout: tr('הפעולה לקחה יותר מדי זמן.'), failed: tr('הפעולה נכשלה.'), cancelled: tr('בוטל.'), busy: tr('השירות עסוק, נסו שוב.') }[r] || tr('הפעולה נכשלה.'));

/**
 * Per-item image editor: crop presets, rotate, brightness/contrast/saturation, local background removal,
 * replace by upload, and regenerate with the local FLUX model. Saves a low-res (<=512px) WebP data URL.
 */
export default function ImageEditor({ src, itemName = '', itemMeta = {}, onSave, onClose, imageGenAvailable = true, bgAvailable = true, startPrompt = '' }) {
  const [edit, setEdit] = useState(DEFAULT_EDIT);
  const [baseUrl, setBaseUrl] = useState(src || '');
  const [cutUrl, setCutUrl] = useState(null);
  const [base, setBase] = useState(null);
  const [cut, setCut] = useState(null);
  const [busy, setBusy] = useState(null); // 'bg' | 'gen' | 'save'
  const [genInfo, setGenInfo] = useState(null);
  const [prompt, setPrompt] = useState(startPrompt);
  const [style, setStyle] = useState('studio');
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const canvasRef = useRef(null);
  const drag = useRef(null);
  const abortRef = useRef(null);
  const fileRef = useRef(null);
  const originalRef = useRef(src || '');

  useEffect(() => { let alive = true; if (baseUrl) loadImage(baseUrl).then((i) => alive && setBase(i)).catch(() => alive && setError(tr('לא ניתן לטעון את התמונה לעריכה. העלו עותק מהמחשב.'))); else setBase(null); return () => { alive = false; }; }, [baseUrl]);
  useEffect(() => { let alive = true; if (cutUrl) loadImage(cutUrl).then((i) => alive && setCut(i)); else setCut(null); return () => { alive = false; }; }, [cutUrl]);

  const draw = useCallback(() => {
    if (!base || !canvasRef.current) return;
    try {
      const out = renderEdit(base, cut, edit, 512);
      const c = canvasRef.current;
      c.width = out.width; c.height = out.height;
      c.getContext('2d').drawImage(out, 0, 0);
    } catch { setError(tr('לא ניתן לעבד את התמונה (מקור חיצוני). העלו עותק מהמחשב.')); }
  }, [base, cut, edit]);
  useEffect(draw, [draw]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const set = (patch) => setEdit((e) => ({ ...e, ...patch }));
  const setFilter = (k, v) => setEdit((e) => ({ ...e, filters: { ...e.filters, [k]: Number(v) } }));
  const pushHistory = () => setHistory((h) => [...h.slice(-4), { baseUrl, cutUrl, edit }]);

  const replaceBase = (url) => { pushHistory(); setBaseUrl(url); setCutUrl(null); setEdit((e) => ({ ...DEFAULT_EDIT, ratio: e.ratio, preset: e.preset })); setError(''); };

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try { replaceBase(await fileToDataUrl(f)); } catch (err) { setError(err.message === 'too_large' ? tr('הקובץ גדול מדי (מקסימום 8MB).') : tr('סוג קובץ לא נתמך. בחרו PNG, JPG או WebP.')); }
  };

  const doBgRemove = async () => {
    setBusy('bg'); setError('');
    try {
      const small = await downscaleToDataUrl(baseUrl, 768, 'image/png');
      const r = await removeBackground(small);
      if (!r.ok) setError(reasonText(r.reason));
      else { pushHistory(); setCutUrl(r.image); set({ bg: 'white' }); }
    } catch { setError(tr('לא ניתן לעבד את התמונה (מקור חיצוני). העלו עותק מהמחשב.')); }
    setBusy(null);
  };

  const doGenerate = async () => {
    setBusy('gen'); setError(''); setGenInfo({ status: 'queued' });
    const ctl = new AbortController();
    abortRef.current = ctl;
    const r = await generateImage({ name: itemName, nameEn: itemMeta.nameEn, description: itemMeta.description, category: itemMeta.category, style, size: edit.preset === '4:3' ? '4:3' : '1:1', prompt }, { signal: ctl.signal, onStatus: (j) => setGenInfo(j) });
    if (r.ok) { replaceBase(await blobToDataUrl(r.blob)); setGenInfo({ status: 'done', ms: r.job?.ms }); } else { setGenInfo(null); if (r.reason !== 'cancelled') setError(reasonText(r.reason)); }
    abortRef.current = null;
    setBusy(null);
  };

  const undo = () => { const h = history[history.length - 1]; if (!h) return; setHistory((x) => x.slice(0, -1)); setBaseUrl(h.baseUrl); setCutUrl(h.cutUrl); setEdit(h.edit); };
  const resetAll = () => { setHistory([]); setBaseUrl(originalRef.current); setCutUrl(null); setEdit(DEFAULT_EDIT); };

  const save = async () => {
    if (!base) return;
    setBusy('save');
    try { onSave(exportLowRes(renderEdit(base, cut, edit, 512))); } catch { setError(tr('לא ניתן לשמור את התמונה (מקור חיצוני). העלו עותק מהמחשב.')); setBusy(null); }
  };

  // drag to pan the crop window
  const onDown = (e) => { if (!base) return; drag.current = { x: e.clientX, y: e.clientY, cx: edit.cx, cy: edit.cy }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const onMove = (e) => {
    const d = drag.current; if (!d) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const k = 1 / Math.max(1, edit.zoom);
    set({ cx: Math.min(1, Math.max(0, d.cx - ((e.clientX - d.x) / rect.width) * k)), cy: Math.min(1, Math.max(0, d.cy - ((e.clientY - d.y) / rect.height) * k)) });
  };
  const onUp = () => { drag.current = null; };

  const neutral = isNeutral(edit.filters);
  const size = useMemo(() => '', []);
  void size;
  const Btn = ({ children, active, ...p }) => (
    <button type="button" {...p} className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all disabled:opacity-40 ${active ? 'bg-orange-500 text-white border-orange-500' : 'bg-white/70 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-orange-300'} ${p.className || ''}`}>{children}</button>
  );
  const Slider = ({ label, k }) => (
    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
      <span className="w-20 shrink-0">{label}</span>
      <input type="range" min="40" max="160" value={edit.filters[k]} onChange={(e) => setFilter(k, e.target.value)} className="flex-1 accent-orange-500" data-testid={`slider-${k}`} />
      <span className="w-9 text-end tabular-nums">{edit.filters[k]}</span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3" dir={uiDir()} data-testid="image-editor">
      <div className="w-full max-w-4xl max-h-[94vh] overflow-hidden rounded-3xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xl flex flex-col">
        <header className="flex items-center justify-between px-5 py-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon size={18} className="text-orange-500 shrink-0" />
            <h2 className="font-black truncate">{tr('עריכת תמונה')}{itemName ? ` · ${itemName}` : ''}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={tr('סגירה')}><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-auto grid md:grid-cols-[minmax(0,1fr)_320px] gap-4 p-4">
          <div className="flex flex-col items-center gap-2">
            <div className="relative w-full max-w-[460px] aspect-square rounded-2xl overflow-hidden flex items-center justify-center" style={{ backgroundImage: 'conic-gradient(#e2e8f0 25%, #f8fafc 0 50%, #e2e8f0 0 75%, #f8fafc 0)', backgroundSize: '18px 18px' }}>
              {base ? (
                <canvas ref={canvasRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} className="max-w-full max-h-full touch-none cursor-grab active:cursor-grabbing" data-testid="editor-canvas" />
              ) : baseUrl ? <Loader2 className="animate-spin text-slate-400" /> : <p className="text-xs text-slate-500 px-6 text-center" data-testid="editor-empty">{tr('אין עדיין תמונה לפריט. אפשר להעלות קובץ או ליצור תמונה עם FLUX.')}</p>}
              {busy && busy !== 'save' && (
                <div className="absolute inset-0 bg-white/70 dark:bg-slate-900/70 flex flex-col items-center justify-center gap-2 text-sm font-bold" data-testid="editor-busy">
                  <Loader2 className="animate-spin text-orange-500" />
                  {busy === 'bg' ? tr('מסירים רקע במודל מקומי…') : genInfo?.status === 'queued' && genInfo.position > 0 ? tr('בתור: מקום {0}', genInfo.position) : tr('FLUX מצייר תמונה… בדרך כלל כדקה')}
                  {busy === 'gen' && <button type="button" onClick={() => abortRef.current?.abort()} className="text-xs underline">{tr('ביטול')}</button>}
                </div>
              )}
            </div>
            <p className="text-[11px] text-slate-500">{tr('גררו את התמונה כדי למקם את החיתוך. התמונה נשמרת קטנה (עד 512px).')}</p>
            {error && <p className="text-xs font-bold text-red-600" role="alert" data-testid="editor-error">{error}</p>}
          </div>

          <div className="flex flex-col gap-4 text-sm">
            <section>
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-500 mb-1.5">{tr('חיתוך')}</h3>
              <div className="flex flex-wrap gap-1.5">
                {CROP_PRESETS.map((p) => <Btn key={p.id} active={edit.preset === p.id} onClick={() => set({ preset: p.id, ratio: p.ratio, cx: 0.5, cy: 0.5, zoom: 1 })} data-testid={`crop-${p.id}`}>{presetLabel(p)}</Btn>)}
              </div>
              <label className="flex items-center gap-2 text-xs mt-2 text-slate-600 dark:text-slate-300"><span className="w-20">{tr('זום')}</span>
                <input type="range" min="1" max="3" step="0.05" value={edit.zoom} onChange={(e) => set({ zoom: Number(e.target.value) })} className="flex-1 accent-orange-500" data-testid="slider-zoom" /></label>
            </section>
            <section>
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-500 mb-1.5">{tr('סיבוב')}</h3>
              <div className="flex gap-1.5">
                <Btn onClick={() => set({ rotate: (edit.rotate + 270) % 360 })} aria-label={tr('סיבוב שמאלה')} data-testid="rot-left"><RotateCcw size={14} /></Btn>
                <Btn onClick={() => set({ rotate: (edit.rotate + 90) % 360 })} aria-label={tr('סיבוב ימינה')} data-testid="rot-right"><RotateCw size={14} /></Btn>
                <Btn active={edit.flipH} onClick={() => set({ flipH: !edit.flipH })} aria-label={tr('היפוך')}><FlipHorizontal size={14} /></Btn>
              </div>
            </section>
            <section className="space-y-1.5">
              <div className="flex items-center justify-between"><h3 className="text-xs font-black uppercase tracking-wide text-slate-500">{tr('התאמות')}</h3>
                {!neutral && <button type="button" className="text-[11px] underline text-slate-500" onClick={() => set({ filters: DEFAULT_EDIT.filters })}>{tr('איפוס')}</button>}</div>
              <Slider label={tr('בהירות')} k="brightness" /><Slider label={tr('ניגודיות')} k="contrast" /><Slider label={tr('רוויה')} k="saturation" />
            </section>
            <section>
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-500 mb-1.5">{tr('רקע')}</h3>
              {!cut ? (
                <Btn onClick={doBgRemove} disabled={!base || !!busy || !bgAvailable} data-testid="bg-remove"><Eraser size={13} className="inline me-1" />{tr('הסרת רקע (מקומי)')}</Btn>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Btn active={edit.bg === 'original'} onClick={() => set({ bg: 'original' })}>{tr('מקורי')}</Btn>
                  <Btn active={edit.bg === 'white'} onClick={() => set({ bg: 'white' })} data-testid="bg-white">{tr('לבן')}</Btn>
                  <Btn active={edit.bg === 'brand'} onClick={() => set({ bg: 'brand' })} data-testid="bg-brand">{tr('צבע מותג')}</Btn>
                  <input type="color" value={edit.brand} onChange={(e) => set({ brand: e.target.value, bg: 'brand' })} className="w-7 h-7 rounded border-0 p-0 bg-transparent" aria-label={tr('צבע מותג')} />
                  <Btn active={edit.bg === 'transparent'} onClick={() => set({ bg: 'transparent' })}>{tr('שקוף')}</Btn>
                </div>
              )}
              {!bgAvailable && <p className="text-[11px] text-slate-500 mt-1">{tr('השירות המקומי להסרת רקע לא זמין.')}</p>}
            </section>
            <section>
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-500 mb-1.5">{tr('החלפה ויצירה')}</h3>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFile} data-testid="editor-file" />
              <Btn onClick={() => fileRef.current?.click()} disabled={!!busy}><Upload size={13} className="inline me-1" />{tr('החלפה בקובץ')}</Btn>
              <div className="mt-2 space-y-1.5 rounded-xl border border-orange-200 dark:border-orange-900/50 bg-orange-50/60 dark:bg-orange-950/20 p-2.5">
                <label className="text-[11px] font-bold text-orange-700 dark:text-orange-300 flex items-center gap-1"><Sparkles size={12} />{tr('יצירה מחדש עם FLUX (מקומי)')}</label>
                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, 160))} rows={2} placeholder={tr('תיאור נוסף (אופציונלי), למשל: על צלחת קרמיקה לבנה')} className="w-full text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2" data-testid="gen-prompt" />
                <div className="flex items-center gap-1.5">
                  <select value={style} onChange={(e) => setStyle(e.target.value)} className="text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5">
                    <option value="studio">{tr('סטודיו')}</option><option value="plain">{tr('רקע לבן')}</option><option value="rustic">{tr('שולחן עץ')}</option>
                  </select>
                  <Btn onClick={doGenerate} disabled={!!busy || !imageGenAvailable || !itemName} data-testid="gen-btn"><Wand2 size={13} className="inline me-1" />{tr('צור תמונה')}</Btn>
                </div>
                {!imageGenAvailable && <p className="text-[11px] text-slate-500">{tr('מחולל התמונות המקומי לא זמין כרגע.')}</p>}
                {genInfo?.status === 'done' && <p className="text-[11px] text-emerald-700">{tr('נוצר תוך {0} שניות', Math.round((genInfo.ms || 0) / 1000))}</p>}
              </div>
            </section>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900">
          <div className="flex gap-1.5">
            <Btn onClick={undo} disabled={!history.length || !!busy}><Undo2 size={13} className="inline me-1" />{tr('ביטול פעולה')}</Btn>
            <Btn onClick={resetAll} disabled={!!busy}>{tr('חזרה למקור')}</Btn>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800">{tr('ביטול')}</button>
            <button type="button" onClick={save} disabled={!base || !!busy} className="px-5 py-2 rounded-xl text-sm font-black bg-orange-600 hover:bg-orange-700 text-white disabled:opacity-50 flex items-center gap-1.5" data-testid="editor-save">
              {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{tr('שמירה')}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

