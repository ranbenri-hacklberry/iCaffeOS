import React from 'react';
import { Check, X, Sparkles, AlertTriangle, ImagePlus, Pencil, Loader2, RefreshCw, Lightbulb } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import { fieldLabel, flagText } from './labels';

const Prov = ({ p }) => (p === 'ai' ? <span className="ms-1 px-1 rounded bg-violet-100 text-violet-700 text-[9px] font-black align-middle" title={tr('הוצע על ידי המודל המקומי ואושר')} data-testid="prov-ai">AI</span>
  : p === 'heuristic' ? <span className="ms-1 px-1 rounded bg-sky-100 text-sky-700 text-[9px] font-black align-middle" title={tr('הצעה לפי מילות מפתח, אושרה')}>{tr('הצעה')}</span> : null);

function Suggestion({ s, onResolve, rowId }) {
  return (
    <div className="mt-1 flex items-start gap-1 rounded-lg border border-dashed border-violet-300 bg-violet-50/70 dark:bg-violet-950/30 px-1.5 py-1 text-[11px]" data-testid={`sugg-${s.field}`}>
      <Sparkles size={11} className="mt-0.5 text-violet-600 shrink-0" />
      <span className="flex-1 min-w-0 break-words text-violet-900 dark:text-violet-200">{s.value}{s.source === 'heuristic' && <em className="ms-1 opacity-60">({tr('הצעה')})</em>}</span>
      <button type="button" onClick={() => onResolve(rowId, s.id, 'accept')} className="p-0.5 rounded bg-emerald-500 text-white" aria-label={tr('אישור')} data-testid="sugg-accept"><Check size={11} /></button>
      <button type="button" onClick={() => onResolve(rowId, s.id, 'reject')} className="p-0.5 rounded bg-slate-300 text-slate-700" aria-label={tr('דחייה')}><X size={11} /></button>
    </div>
  );
}

function ImageCell({ row, job, onGenerate, onEdit, onResolveImage, imageGen }) {
  const sug = row.imageSuggestion;
  const busy = job && (job.status === 'queued' || job.status === 'running');
  return (
    <div className="flex flex-col items-start gap-1 min-w-[88px]">
      {row.imageUrl ? (
        <button type="button" onClick={() => onEdit(row)} className="relative group" title={tr('עריכת תמונה')} data-testid="img-edit">
          <img src={row.imageUrl} alt="" className="w-14 h-14 rounded-lg object-cover border border-slate-200" />
          <span className="absolute inset-0 rounded-lg bg-black/40 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center"><Pencil size={14} /></span>
          <Prov p={row.provenance.imageUrl} />
        </button>
      ) : !sug && (
        <button type="button" disabled={!imageGen || busy} onClick={() => onGenerate(row)} className="w-14 h-14 rounded-lg border-2 border-dashed border-slate-300 hover:border-orange-400 text-slate-400 hover:text-orange-500 flex flex-col items-center justify-center text-[9px] font-bold disabled:opacity-40" data-testid="img-create">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={15} />}
          {busy ? (job.status === 'queued' ? tr('בתור') : tr('יוצר…')) : tr('צור תמונה')}
        </button>
      )}
      {sug?.status === 'pending' && (
        <div className="rounded-lg border border-dashed border-violet-300 bg-violet-50/70 p-1 flex flex-col gap-1" data-testid="img-suggestion">
          <div className="relative"><img src={sug.dataUrl} alt="" className="w-20 h-20 rounded-md object-cover" /><span className="absolute top-0.5 start-0.5 px-1 rounded bg-violet-600 text-white text-[9px] font-black">{tr('תמונת AI')}</span></div>
          <div className="flex gap-1">
            <button type="button" onClick={() => onResolveImage(row.id, 'accept')} className="p-1 rounded bg-emerald-500 text-white" aria-label={tr('אישור')} data-testid="img-accept"><Check size={11} /></button>
            <button type="button" onClick={() => onGenerate(row)} disabled={busy} className="p-1 rounded bg-white border border-slate-300 text-slate-700" aria-label={tr('יצירה מחדש')} data-testid="img-regen">{busy ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}</button>
            <button type="button" onClick={() => onResolveImage(row.id, 'reject')} className="p-1 rounded bg-slate-300 text-slate-700" aria-label={tr('דחייה')}><X size={11} /></button>
          </div>
          {sug.ms ? <span className="text-[9px] text-slate-500">{tr('{0} שניות', Math.round(sug.ms / 1000))}</span> : null}
        </div>
      )}
      {job?.status === 'error' && <span className="text-[9px] text-red-600">{tr('היצירה נכשלה')}</span>}
    </div>
  );
}

const inputCls = 'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-orange-300';

/**
 * Editable rows table. Suggestions are shown under the field they would fill and are applied only on accept.
 */
export default function RowsTable({ rows, categories, onChange, onResolve, onResolveImage, onGenerateImage, onEditImage, imageJobs, imageGen, showImages = true }) {
  return (
    <div className="overflow-auto rounded-2xl border border-slate-200 dark:border-slate-700 max-h-[56vh]" data-testid="rows-table">
      <datalist id="mi-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      <table className="w-full text-xs min-w-[980px]">
        <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          <tr>
            <th className="p-2 w-8" />
            <th className="p-2 text-start w-[18%]">{fieldLabel('name')}</th>
            <th className="p-2 text-start w-24">{fieldLabel('price')}</th>
            <th className="p-2 text-start w-[13%]">{fieldLabel('category')}</th>
            <th className="p-2 text-start w-[20%]">{fieldLabel('description')}</th>
            <th className="p-2 text-start w-[11%]">{fieldLabel('nameEn')}</th>
            <th className="p-2 text-start w-[11%]">{fieldLabel('nameAr')}</th>
            {showImages && <th className="p-2 text-start w-24">{tr('תמונה')}</th>}
            <th className="p-2 text-start">{tr('הערות')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const errs = r.flags.filter((f) => f.severity === 'error');
            const sugg = (field) => r.suggestions.filter((s) => s.field === field && s.status === 'pending');
            return (
              <tr key={r.id} className={`border-t border-slate-100 dark:border-slate-800 align-top ${!r.include ? 'opacity-40' : errs.length ? 'bg-red-50/60 dark:bg-red-950/20' : ''}`} data-testid="row" data-row-name={r.name}>
                <td className="p-2"><input type="checkbox" checked={r.include} onChange={(e) => onChange(r.id, { include: e.target.checked })} aria-label={tr('לייבא שורה זו')} /></td>
                <td className="p-2"><input className={inputCls} value={r.name} onChange={(e) => onChange(r.id, { name: e.target.value })} data-testid="in-name" />
                  {(r.options.length > 0 || r.sizes.length > 0) && <div className="mt-1 flex flex-wrap gap-1">{r.sizes.length > 0 && <span className="px-1 rounded bg-slate-100 text-slate-600 text-[10px]">{tr('{0} גדלים', r.sizes.length)}</span>}{r.options.length > 0 && <span className="px-1 rounded bg-slate-100 text-slate-600 text-[10px]">{tr('{0} תוספות', r.options.length)}</span>}</div>}
                </td>
                <td className="p-2">
                  <input type="number" min="0" step="0.5" className={`${inputCls} ${r.price === null && r.include ? 'border-red-400 ring-1 ring-red-300' : ''}`} value={r.price ?? ''} placeholder={tr('חסר')} onChange={(e) => onChange(r.id, { price: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} data-testid="in-price" />
                </td>
                <td className="p-2"><input list="mi-categories" className={inputCls} value={r.category} onChange={(e) => onChange(r.id, { category: e.target.value })} /><Prov p={r.provenance.category} />{sugg('category').map((s) => <Suggestion key={s.id} s={s} rowId={r.id} onResolve={onResolve} />)}</td>
                <td className="p-2"><textarea rows={2} className={inputCls} value={r.description} onChange={(e) => onChange(r.id, { description: e.target.value })} /><Prov p={r.provenance.description} />{sugg('description').map((s) => <Suggestion key={s.id} s={s} rowId={r.id} onResolve={onResolve} />)}</td>
                <td className="p-2"><input dir="ltr" className={inputCls} value={r.nameEn} onChange={(e) => onChange(r.id, { nameEn: e.target.value })} /><Prov p={r.provenance.nameEn} />{sugg('nameEn').map((s) => <Suggestion key={s.id} s={s} rowId={r.id} onResolve={onResolve} />)}</td>
                <td className="p-2"><input dir="rtl" className={inputCls} value={r.nameAr} onChange={(e) => onChange(r.id, { nameAr: e.target.value })} /><Prov p={r.provenance.nameAr} />{sugg('nameAr').map((s) => <Suggestion key={s.id} s={s} rowId={r.id} onResolve={onResolve} />)}</td>
                {showImages && <td className="p-2"><ImageCell row={r} job={imageJobs[r.id]} onGenerate={onGenerateImage} onEdit={onEditImage} onResolveImage={onResolveImage} imageGen={imageGen} /></td>}
                <td className="p-2 space-y-1">
                  {r.flags.map((f, i) => <div key={i} className={`flex items-start gap-1 text-[11px] ${f.severity === 'error' ? 'text-red-600 font-bold' : 'text-amber-700'}`} data-testid={`flag-${f.code}`}><AlertTriangle size={11} className="mt-0.5 shrink-0" />{flagText(f)}</div>)}
                  {r.aiFlags.map((f, i) => <div key={`a${i}`} className="flex items-start gap-1 text-[11px] text-violet-700" data-testid={`flag-${f.code}`}><Lightbulb size={11} className="mt-0.5 shrink-0" /><span><b className="me-1">AI</b>{flagText(f)}{f.message ? `: ${f.message}` : ''}</span></div>)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
