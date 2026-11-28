import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { FileSpreadsheet, Loader2, Sparkles, ArrowRight, ArrowLeft, Check, Download, Cpu, WifiOff, Upload, Wand2, Undo2, ShieldCheck, Square } from 'lucide-react';
import { tr, uiDir, getLang } from '@/lib/i18n/tr';
import { parseMenuBuffer, MenuFileError } from '@/lib/menuImport/parse';
import { heuristicMapping, mergeMappings, setColumnField, mappingProblems, mappingWarnings, FIELDS } from '@/lib/menuImport/mapping';
import { buildRows, validateRows, updateRow, summarize, excludeExactDuplicates, isImportable } from '@/lib/menuImport/rows';
import { resolveSuggestion, resolveAll, pendingCount, SUGGESTION_FIELDS } from '@/lib/menuImport/enrichment';
import { planImport, executeImport, undoImport, detectExtraColumns } from '@/lib/menuImport/importer';
import { health, proposeMapping, enrichRows, generateImage } from '@/lib/menuImport/aiClient';
import { blobToDataUrl, loadImage, exportLowRes } from '@/lib/menuImport/imageEdit';
import ImageEditor from '@/components/menu-image-editor/ImageEditor';
import RowsTable from './RowsTable';
import { fieldLabel, fileErrorText, reasonText } from './labels';

const STEPS = () => [tr('קובץ'), tr('התאמת עמודות'), tr('העשרה'), tr('תצוגה מקדימה וייבוא')];
const SAMPLES = [
  { file: 'hebrew-coffee-shop-messy.xlsx', label: 'בית קפה בעברית (כותרות מבולגנות)', en: 'Hebrew coffee shop (messy headers)' },
  { file: 'english-cafe.csv', label: 'קפה באנגלית', en: 'English cafe' },
  { file: 'arabic-sweets.csv', label: 'מתוקים בערבית (CSV עם ;)', en: 'Arabic sweets (semicolon CSV)' },
];

const card = 'rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm';
const primary = 'px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-black disabled:opacity-40 flex items-center gap-2 transition-all active:scale-95';
const ghost = 'px-4 py-2.5 rounded-xl text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2';

function Stepper({ step }) {
  return (
    <ol className="flex items-center gap-2 text-xs font-bold overflow-x-auto" data-testid="stepper">
      {STEPS().map((l, i) => (
        <li key={i} className={`flex items-center gap-2 shrink-0 ${i === step ? 'text-orange-600' : i < step ? 'text-emerald-600' : 'text-slate-400'}`}>
          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] ${i === step ? 'bg-orange-600 text-white' : i < step ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-slate-700'}`}>{i < step ? <Check size={12} /> : i + 1}</span>
          {l}{i < 3 && <span className="w-6 h-px bg-slate-300 dark:bg-slate-600" />}
        </li>
      ))}
    </ol>
  );
}

function ConfBar({ v }) {
  const pct = Math.round((v || 0) * 100);
  const color = v >= 0.8 ? 'bg-emerald-500' : v >= 0.5 ? 'bg-amber-400' : 'bg-red-400';
  return <div className="flex items-center gap-1.5"><div className="w-14 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${pct}%` }} /></div><span className="text-[10px] tabular-nums text-slate-500">{pct}%</span></div>;
}

const sourceBadge = (src) => (src === 'ai' || src === 'ai+heuristic' ? <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 text-[10px] font-black" data-testid="src-ai">{src === 'ai+heuristic' ? tr('AI + כללים') : 'AI'}</span>
  : src === 'user' ? <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-black">{tr('ידני')}</span>
    : src === 'heuristic' ? <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 text-[10px] font-black">{tr('זיהוי אוטומטי')}</span> : null);

/**
 * Menu import wizard. `db` is a supabase-like client; in sandbox mode it is an in-memory DB so nothing real is written.
 */
export default function MenuImportWizard({ db, businessId, businessName = '', sandbox = false, existingCategories: initialCats = [], existingItemNames: initialNames = [], blockedBusinessIds = [], onDone, onExit, initialFile = null }) {
  const [step, setStep] = useState(0);
  const [parsed, setParsed] = useState(null); // {name, sheets}
  const [sheetIdx, setSheetIdx] = useState(0);
  const [fileError, setFileError] = useState('');
  const [mapping, setMapping] = useState([]);
  const [mapState, setMapState] = useState({ status: 'idle' }); // idle | running | ok | fallback
  const [rows, setRows] = useState([]);
  const [skipped, setSkipped] = useState([]);
  const [svc, setSvc] = useState(null);
  const [want, setWant] = useState({ categories: true, descriptions: true, english: true, arabic: true, flags: true });
  const [enrich, setEnrich] = useState({ status: 'idle' });
  const [imageJobs, setImageJobs] = useState({});
  const [editing, setEditing] = useState(null);
  const [imp, setImp] = useState({ status: 'idle' });
  const [existingCats, setExistingCats] = useState(initialCats);
  const [existingNames, setExistingNames] = useState(initialNames);
  const imgAbort = useRef(null);
  const sheet = parsed?.sheets?.[sheetIdx];
  const dir = uiDir();

  const [extraCols, setExtraCols] = useState(null); // which optional columns (name_ar, sku, vat_rate) exist in this DB
  useEffect(() => { let alive = true; detectExtraColumns(db).then((c) => { if (alive) setExtraCols(c); }); return () => { alive = false; }; }, [db]);
  useEffect(() => { health().then((r) => setSvc(r.ok ? r.data : { llm: false, imageGen: false, bgRemove: false, offline: true })); }, []);
  useEffect(() => { setExistingCats(initialCats); setExistingNames(initialNames); }, [initialCats, initialNames]);
  const categories = useMemo(() => [...new Set([...existingCats.map((c) => c.name_he || c.name), ...rows.map((r) => r.category).filter(Boolean)])], [existingCats, rows]);
  const revalidate = useCallback((list) => validateRows(list, { existingNames }), [existingNames]);

  // ---------------------------------------------------------------- step 0: file
  const loadFile = useCallback(async (file) => {
    setFileError('');
    try {
      const buf = await file.arrayBuffer();
      const p = parseMenuBuffer(new Uint8Array(buf), file.name);
      setParsed({ name: file.name, size: file.size, ...p });
      setSheetIdx(0);
      await analyse(p.sheets[0]);
    } catch (e) {
      setParsed(null);
      setFileError(fileErrorText(e instanceof MenuFileError ? e.code : 'unreadable'));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const analyse = async (sh) => {
    const heur = heuristicMapping(sh.headers, sh.rows);
    setMapping(heur);
    setMapState({ status: 'running' });
    setStep(1);
    const ai = await proposeMapping(sh.headers, sh.rows);
    if (ai.ok) { setMapping(mergeMappings(sh.headers, heur, ai.columns)); setMapState({ status: 'ok', model: ai.model, ms: ai.ms }); }
    else setMapState({ status: 'fallback', reason: ai.reason });
  };

  const onDrop = useCallback((files) => { if (files[0]) loadFile(files[0]); }, [loadFile]);
  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, multiple: false, accept: { 'text/csv': ['.csv'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'], 'application/vnd.ms-excel': ['.xls'] } });

  const loadSample = async (file) => {
    const res = await fetch(`/menu-import-samples/${file}`);
    const blob = await res.blob();
    loadFile(new File([blob], file));
  };
  useEffect(() => { if (initialFile) loadSample(initialFile); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- step 1 -> 2
  const toEnrich = () => {
    const { rows: built, skipped: sk } = buildRows(sheet, mapping);
    setRows(revalidate(excludeExactDuplicates(revalidate(built))));
    setSkipped(sk);
    setEnrich({ status: 'idle' });
    setStep(2);
  };

  // ---------------------------------------------------------------- step 2: enrichment + images
  const runEnrich = async () => {
    setEnrich({ status: 'running', done: 0, total: 1 });
    const res = await enrichRows(rows, want, { existingCategories: categories, onProgress: (d, t) => setEnrich({ status: 'running', done: d, total: t }) });
    setRows(res.rows);
    setEnrich({ status: res.ok ? 'ok' : 'fallback', reason: res.reason, model: res.model, ms: res.ms });
  };

  const onChange = (id, patch) => setRows((cur) => updateRow(cur, id, patch, 'user', { existingNames }));
  const onResolve = (rowId, sid, decision) => setRows((cur) => resolveSuggestion(cur, rowId, sid, decision, { existingNames }));
  const bulk = (decision, fields) => setRows((cur) => resolveAll(cur, decision, { fields }, { existingNames }));

  const makeImage = async (row, signal) => {
    setImageJobs((j) => ({ ...j, [row.id]: { status: 'queued' } }));
    const r = await generateImage({ name: row.name, nameEn: row.nameEn, description: row.description, category: row.category, style: 'studio', size: '1:1' }, { signal, onStatus: (job) => setImageJobs((j) => ({ ...j, [row.id]: { status: job.status, position: job.position } })) });
    if (!r.ok) { setImageJobs((j) => ({ ...j, [row.id]: { status: r.reason === 'cancelled' ? 'idle' : 'error', reason: r.reason } })); return false; }
    const raw = await blobToDataUrl(r.blob);
    const img = await loadImage(raw);
    const c = document.createElement('canvas');
    c.width = Math.min(512, img.naturalWidth); c.height = Math.round((c.width / img.naturalWidth) * img.naturalHeight);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const dataUrl = exportLowRes(c, 0.82);
    setRows((cur) => cur.map((x) => (x.id === row.id ? { ...x, imageSuggestion: { status: 'pending', dataUrl, ms: r.job?.ms, phrase: r.phrase } } : x)));
    setImageJobs((j) => ({ ...j, [row.id]: { status: 'done', ms: r.job?.ms } }));
    return true;
  };
  const generateOne = (row) => { const ctl = new AbortController(); imgAbort.current = ctl; makeImage(row, ctl.signal); };
  const generateMissing = async () => {
    const ctl = new AbortController(); imgAbort.current = ctl;
    const targets = rows.filter((r) => r.include && r.name && !r.imageUrl && r.imageSuggestion?.status !== 'pending').slice(0, 12);
    for (const r of targets) { if (ctl.signal.aborted) break; // sequential: the local server runs one image at a time
      // eslint-disable-next-line no-await-in-loop
      await makeImage(r, ctl.signal); }
  };
  const stopImages = () => { imgAbort.current?.abort(); };
  const onResolveImage = (rowId, decision) => setRows((cur) => cur.map((r) => {
    if (r.id !== rowId || !r.imageSuggestion) return r;
    if (decision === 'accept') return { ...r, imageUrl: r.imageSuggestion.dataUrl, imageSuggestion: { ...r.imageSuggestion, status: 'accepted' }, provenance: { ...r.provenance, imageUrl: 'ai' } };
    return { ...r, imageSuggestion: null };
  }));
  const onSaveEdited = (rowId, dataUrl) => { setRows((cur) => cur.map((r) => (r.id === rowId ? { ...r, imageUrl: dataUrl, provenance: { ...r.provenance, imageUrl: 'user' }, imageSuggestion: null } : r))); setEditing(null); };

  const imagesRunning = Object.values(imageJobs).some((j) => j.status === 'queued' || j.status === 'running');
  const sum = useMemo(() => summarize(rows), [rows]);
  const pending = pendingCount(rows);
  const plan = useMemo(() => planImport(rows, { existingCategories: existingCats, existingItemNames: existingNames }), [rows, existingCats, existingNames]);

  // ---------------------------------------------------------------- step 3: import
  const doImport = async () => {
    setImp({ status: 'running', done: 0, total: plan.items.length });
    try {
      const result = await executeImport({ db, businessId, plan, blockedBusinessIds, extraColumns: extraCols || {}, onProgress: (d, t) => setImp({ status: 'running', done: d, total: t }) });
      setImp({ status: 'done', result, plan });
      onDone?.(result);
    } catch (e) { setImp({ status: 'error', message: e.message }); }
  };
  const doUndo = async () => {
    const u = await undoImport({ db, businessId, result: imp.result });
    setImp((s) => ({ ...s, status: u.ok ? 'undone' : 'undo_failed' }));
  };

  const mapProblems = mappingProblems(mapping);
  const mapWarn = mappingWarnings(mapping);
  const missingNameCol = mapProblems.includes('name');

  // ================================================================ render
  return (
    <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-4" dir={dir} data-testid="menu-import" data-lang={getLang()}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2"><FileSpreadsheet className="text-orange-600" size={24} />{tr('ייבוא תפריט מקובץ')}</h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1"><ShieldCheck size={12} className="text-emerald-600" />{tr('הקובץ נקרא בדפדפן. למודל המקומי נשלחים רק כותרות, דוגמאות קצרות ושמות מנות.')}</p>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-bold">
          {svc && (svc.llm ? <span className="px-2 py-1 rounded-full bg-emerald-100 text-emerald-700 flex items-center gap-1" data-testid="svc-llm-on"><Cpu size={11} />{tr('מודל מקומי פעיל')}</span> : <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-800 flex items-center gap-1" data-testid="svc-llm-off"><WifiOff size={11} />{tr('המודל המקומי לא זמין, נשתמש בזיהוי אוטומטי')}</span>)}
          {sandbox && <span className="px-2 py-1 rounded-full bg-slate-800 text-white" data-testid="sandbox-badge">{tr('מצב בדיקה: לא נכתב למסד הנתונים')}</span>}
        </div>
      </header>
      <Stepper step={step} />

      {/* ---------------- step 0 */}
      {step === 0 && (
        <section className={`${card} p-6 space-y-4`}>
          <div {...getRootProps()} className={`rounded-3xl border-2 border-dashed p-10 text-center cursor-pointer transition-all ${isDragActive ? 'border-orange-500 bg-orange-50' : 'border-slate-300 dark:border-slate-600 hover:border-orange-400'}`} data-testid="dropzone">
            <input {...getInputProps()} data-testid="file-input" />
            <Upload className="mx-auto text-orange-500 mb-2" size={32} />
            <p className="font-black text-slate-800 dark:text-slate-100">{tr('גררו לכאן קובץ תפריט או לחצו לבחירה')}</p>
            <p className="text-xs text-slate-500 mt-1">XLSX · XLS · CSV · {tr('עד 5MB')}</p>
          </div>
          {fileError && <p className="text-sm font-bold text-red-600" role="alert" data-testid="file-error">{fileError}</p>}
          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
            <span>{tr('אין קובץ מוכן? נסו קובץ לדוגמה:')}</span>
            {SAMPLES.map((s) => <button key={s.file} type="button" onClick={() => loadSample(s.file)} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-orange-100 font-bold flex items-center gap-1" data-testid={`sample-${s.file.split('.')[0]}`}><Download size={11} />{getLang() === 'he' ? s.label : s.en}</button>)}
          </div>
        </section>
      )}

      {/* ---------------- step 1 */}
      {step === 1 && sheet && (
        <section className={`${card} p-5 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm"><b>{parsed.name}</b> · {tr('{0} שורות, {1} עמודות', sheet.rows.length, sheet.headers.length)}{sheet.skippedRows > 0 && <span className="text-slate-500"> · {tr('דולגו {0} שורות כותרת עליונות', sheet.skippedRows)}</span>}</div>
            <div className="flex items-center gap-2 text-xs" data-testid="map-state">
              {mapState.status === 'running' && <span className="flex items-center gap-1 text-violet-700 font-bold"><Loader2 size={13} className="animate-spin" />{tr('המודל המקומי מנתח את העמודות…')}</span>}
              {mapState.status === 'ok' && <span className="text-violet-700 font-bold flex items-center gap-1"><Sparkles size={13} />{tr('הותאם על ידי {0} ב-{1} שניות', mapState.model, (mapState.ms / 1000).toFixed(1))}</span>}
              {mapState.status === 'fallback' && <span className="text-amber-700 font-bold flex items-center gap-1"><WifiOff size={13} />{tr('המודל לא זמין, זוהה לפי כללים. בדקו והתאימו.')}</span>}
            </div>
          </div>
          {parsed.sheets.length > 1 && (
            <label className="text-xs flex items-center gap-2">{tr('גליון:')}
              <select className="rounded-lg border border-slate-300 bg-white dark:bg-slate-800 p-1" value={sheetIdx} onChange={(e) => { const i = Number(e.target.value); setSheetIdx(i); analyse(parsed.sheets[i]); }}>{parsed.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>
          )}
          <div className="overflow-auto rounded-2xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"><tr><th className="p-2 text-start">{tr('עמודה בקובץ')}</th><th className="p-2 text-start">{tr('דוגמאות')}</th><th className="p-2 text-start w-56">{tr('שדה בתפריט')}</th><th className="p-2 text-start">{tr('ביטחון')}</th></tr></thead>
              <tbody>
                {mapping.map((m) => (
                  <tr key={m.col} className="border-t border-slate-100 dark:border-slate-800" data-testid="map-row">
                    <td className="p-2 font-bold whitespace-nowrap">{m.header || `(${String.fromCharCode(65 + m.col)})`}</td>
                    <td className="p-2 text-slate-500 max-w-[320px] truncate">{sheet.rows.slice(0, 3).map((r) => String(r[m.col] ?? '')).filter(Boolean).join(' · ')}</td>
                    <td className="p-2"><select value={m.field} onChange={(e) => setMapping((cur) => setColumnField(cur, m.col, e.target.value))} className={`w-full rounded-lg border p-1.5 bg-white dark:bg-slate-800 ${m.field === 'ignore' ? 'border-slate-200 text-slate-400' : 'border-orange-300 font-bold'}`} data-testid={`map-select-${m.col}`}>
                      {[...FIELDS, 'ignore'].map((f) => <option key={f} value={f}>{fieldLabel(f)}</option>)}</select></td>
                    <td className="p-2"><div className="flex items-center gap-2">{m.field !== 'ignore' && <ConfBar v={m.confidence} />}{sourceBadge(m.source)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {missingNameCol && <p className="text-xs font-bold text-red-600" role="alert">{tr('חובה לבחור עמודה לשם המוצר.')}</p>}
          {!missingNameCol && mapWarn.includes('price') && <p className="text-xs font-bold text-amber-700">{tr('לא נבחרה עמודת מחיר. כל השורות ייחסמו עד שתזינו מחיר.')}</p>}
          <div className="flex justify-between">
            <button type="button" onClick={() => { setStep(0); setParsed(null); }} className={ghost}>{dir === 'rtl' ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}{tr('קובץ אחר')}</button>
            <button type="button" disabled={missingNameCol || mapState.status === 'running'} onClick={toEnrich} className={primary} data-testid="to-enrich">{tr('המשך להעשרה')}{dir === 'rtl' ? <ArrowLeft size={14} /> : <ArrowRight size={14} />}</button>
          </div>
        </section>
      )}

      {/* ---------------- step 2 */}
      {step === 2 && (
        <section className="space-y-3">
          <div className={`${card} p-4 space-y-3`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <b className="text-sm">{tr('מה המודל יציע?')}</b>
              {[['categories', 'קטגוריות חסרות'], ['descriptions', 'תיאורים קצרים'], ['english', 'שמות באנגלית'], ['arabic', 'שמות בערבית'], ['flags', 'בדיקת מחירים וכפילויות']].map(([k, l]) => (
                <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={want[k]} onChange={(e) => setWant((w) => ({ ...w, [k]: e.target.checked }))} />{tr(l)}</label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={runEnrich} disabled={enrich.status === 'running'} className={primary} data-testid="run-enrich">{enrich.status === 'running' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{tr('הצעות מהמודל המקומי')}</button>
              {enrich.status === 'running' && <span className="text-xs text-slate-500">{tr('חלק {0} מתוך {1}', enrich.done + 1, enrich.total)}</span>}
              {enrich.status === 'ok' && <span className="text-xs text-violet-700 font-bold" data-testid="enrich-done">{tr('{0} הצעות ממתינות לאישור · {1}, {2} שניות', pending, enrich.model, ((enrich.ms || 0) / 1000).toFixed(1))}</span>}
              {enrich.status === 'fallback' && <span className="text-xs text-amber-700 font-bold" data-testid="enrich-fallback">{tr('המודל לא זמין ({0}). נוספו רק הצעות קטגוריה לפי מילות מפתח.', reasonText(enrich.reason))}</span>}
              <span className="flex-1" />
              {pending > 0 && <>
                <button type="button" className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black" onClick={() => bulk('accept', SUGGESTION_FIELDS)} data-testid="accept-all">{tr('אישור כל ההצעות ({0})', pending)}</button>
                {SUGGESTION_FIELDS.filter((f) => pendingCount(rows, f)).map((f) => <button key={f} type="button" className="px-2.5 py-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold" onClick={() => bulk('accept', [f])}>{tr('אישור {0} ({1})', fieldLabel(f), pendingCount(rows, f))}</button>)}
                <button type="button" className="px-3 py-2 rounded-xl bg-slate-200 text-slate-700 text-xs font-bold" onClick={() => bulk('reject', SUGGESTION_FIELDS)}>{tr('דחיית הכל')}</button>
              </>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
              <button type="button" onClick={generateMissing} disabled={imagesRunning || !svc?.imageGen} className={`${primary} !bg-violet-600 hover:!bg-violet-700`} data-testid="gen-missing"><Wand2 size={14} />{tr('צור תמונות לפריטים ללא תמונה (עד 12)')}</button>
              {imagesRunning && <button type="button" onClick={stopImages} className={ghost}><Square size={12} />{tr('עצירה')}</button>}
              <span className="text-[11px] text-slate-500">{svc?.imageGen ? tr('FLUX מקומי, תמונה קטנה (512px), כדקה לכל תמונה. כל תמונה מסומנת כהצעת AI וממתינה לאישור.') : tr('מחולל התמונות המקומי לא זמין כרגע.')}</span>
            </div>
          </div>
          <RowsTable rows={rows} categories={categories} onChange={onChange} onResolve={onResolve} onResolveImage={onResolveImage} onGenerateImage={generateOne} onEditImage={(r) => setEditing(r)} imageJobs={imageJobs} imageGen={!!svc?.imageGen} />
          <div className="flex justify-between">
            <button type="button" onClick={() => setStep(1)} className={ghost}>{dir === 'rtl' ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}{tr('חזרה')}</button>
            <button type="button" onClick={() => setStep(3)} className={primary} data-testid="to-preview">{tr('המשך לתצוגה מקדימה')}{dir === 'rtl' ? <ArrowLeft size={14} /> : <ArrowRight size={14} />}</button>
          </div>
        </section>
      )}

      {/* ---------------- step 3 */}
      {step === 3 && (
        <section className="space-y-3">
          <div className={`${card} p-4 flex flex-wrap items-center gap-4 text-sm`} data-testid="summary">
            <Stat n={sum.importable} label={tr('ייובאו')} tone="emerald" /><Stat n={sum.blocked} label={tr('חסומים (חסר מחיר/שם)')} tone="red" testid="stat-blocked" /><Stat n={sum.excluded} label={tr('לא נבחרו')} tone="slate" /><Stat n={sum.warnings} label={tr('עם אזהרות')} tone="amber" />
            {pending > 0 && <Stat n={pending} label={tr('הצעות ממתינות')} tone="violet" />}
            {skipped.length > 0 && <span className="text-xs text-slate-500">{tr('{0} שורות כותרת קטגוריה זוהו', skipped.length)}</span>}
          </div>
          {sum.blocked > 0 && <p className="text-xs font-bold text-red-600" role="alert" data-testid="blocked-note">{tr('שורות בלי מחיר לא ייובאו. המערכת לא ממציאה מחירים: מלאו את המחיר בטבלה או בטלו את בחירת השורה.')}</p>}
          {extraCols && !(extraCols.nameAr && extraCols.sku && extraCols.vat) && rows.some((r) => (r.nameAr && !extraCols.nameAr) || (r.sku && !extraCols.sku) || (r.vat !== null && !extraCols.vat)) && <p className="text-[11px] text-slate-500">{tr('שם בערבית, מק"ט ומע"מ מוצגים כאן אך עדיין לא נשמרים: אין להם עמודה במסד הנתונים הקיים.')}</p>}
          <RowsTable rows={rows} categories={categories} onChange={onChange} onResolve={onResolve} onResolveImage={onResolveImage} onGenerateImage={generateOne} onEditImage={(r) => setEditing(r)} imageJobs={imageJobs} imageGen={!!svc?.imageGen} />
          <div className={`${card} p-4 flex flex-wrap items-center justify-between gap-3`}>
            <div className="text-xs text-slate-600 dark:text-slate-300">
              {tr('יעד הייבוא:')} <b>{businessName || businessId}</b>{sandbox ? ` · ${tr('מצב בדיקה')}` : ''}<br />
              {tr('ייווצרו {0} פריטים, {1} קטגוריות חדשות, {2} קבוצות תוספות/גדלים. {3} יידלגו.', plan.counts.items, plan.counts.categories, plan.counts.modifierGroups, plan.counts.skipped)}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setStep(2)} className={ghost}>{dir === 'rtl' ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}{tr('חזרה')}</button>
              <button type="button" disabled={!plan.items.length || imp.status === 'running' || imp.status === 'done'} onClick={doImport} className={primary} data-testid="do-import">
                {imp.status === 'running' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{tr('ייבוא {0} פריטים', plan.items.length)}</button>
            </div>
          </div>
          {imp.status === 'running' && <div className="h-2 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-orange-500 transition-all" style={{ width: `${(imp.done / Math.max(1, imp.total)) * 100}%` }} /></div>}
          {imp.status === 'error' && <p className="text-sm font-bold text-red-600" role="alert">{imp.message === 'business_blocked' ? tr('הייבוא לעסק הזה חסום.') : tr('הייבוא נכשל. לא נכתב דבר.')}</p>}
          {(imp.status === 'done' || imp.status === 'undone' || imp.status === 'undo_failed') && (
            <div className={`${card} p-5 space-y-2 border-emerald-300`} data-testid="import-result">
              <p className="font-black text-emerald-700 flex items-center gap-2"><Check size={18} />{imp.status === 'undone' ? tr('הייבוא בוטל. הפריטים שנוצרו הוסרו.') : tr('יובאו {0} פריטים ו-{1} קטגוריות חדשות.', imp.result.imported, imp.result.createdCategoryIds.length)}</p>
              {imp.result.errors.length > 0 && <p className="text-xs font-bold text-amber-700">{tr('{0} שגיאות. הפריטים האלה לא נוצרו במלואם.', imp.result.errors.length)}</p>}
              {imp.status === 'undo_failed' && <p className="text-xs font-bold text-red-600">{tr('הביטול לא הושלם.')}</p>}
              <div className="flex gap-2">
                {imp.status === 'done' && <button type="button" onClick={doUndo} className={ghost} data-testid="undo-import"><Undo2 size={14} />{tr('ביטול הייבוא')}</button>}
                {onExit && <button type="button" onClick={onExit} className={primary}>{tr('לעורך התפריט')}</button>}
              </div>
            </div>
          )}
        </section>
      )}

      {editing && <ImageEditor src={editing.imageUrl} itemName={editing.name} itemMeta={{ nameEn: editing.nameEn, description: editing.description, category: editing.category }} imageGenAvailable={!!svc?.imageGen} bgAvailable={!!svc?.bgRemove} onClose={() => setEditing(null)} onSave={(u) => onSaveEdited(editing.id, u)} />}
    </div>
  );
}

function Stat({ n, label, tone, testid }) {
  const t = { emerald: 'text-emerald-600', red: 'text-red-600', slate: 'text-slate-500', amber: 'text-amber-600', violet: 'text-violet-600' }[tone];
  return <div className="flex items-baseline gap-1.5" data-testid={testid}><span className={`text-2xl font-black tabular-nums ${t}`}>{n}</span><span className="text-xs text-slate-500">{label}</span></div>;
}
export { isImportable };
