import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';

export default function PrepSteps({ steps = [], onChange }) {
  const handleAdd = (phase) => {
    const phaseSteps = steps.filter((s) => s.phase === phase);
    onChange([
      ...steps,
      {
        id: `temp_step_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        phase,
        step_order: phaseSteps.length + 1,
        title: '',
        instruction: '',
        quantity_grams: null,
        duration_seconds: null,
      },
    ]);
  };

  const updateStep = (idx, patch) => {
    onChange(steps.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeStep = (idx) => {
    onChange(steps.filter((_, i) => i !== idx));
  };

  return (
    <section className="rounded-2xl bg-white border border-slate-200/90 shadow-facelift p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-extrabold text-[#1C1917]">{tr('שלבי הכנה והרכבה (SOP)')}</h3>
          <p className="text-xs text-slate-500">{tr('מוצג לטבח הפס ב־KDS לפי סדר ההרכבה')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleAdd('prep')}
            className="min-h-touch px-3 py-2 rounded-xl bg-white border border-[#E8DFD2] text-[#8A7E70] hover:bg-[#F7F1E8] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus size={14} />
            <span>{tr('שלב הכנה')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleAdd('assembly')}
            className="min-h-touch px-3 py-2 rounded-xl bg-[#F3F7F4] border border-[#C9DBD3] text-[#4F7A6A] hover:bg-[#E7EEE9] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus size={14} />
            <span>{tr('שלב הרכבה')}</span>
          </button>
        </div>
      </div>

      {steps.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
          {tr('אין שלבי הכנה מוגדרים עדיין.')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {steps.map((step, idx) => (
            <div key={step.id || idx} className="rounded-xl border border-slate-200 p-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
              <div className="md:col-span-2 flex items-center gap-2">
                <select
                  value={step.phase}
                  onChange={(e) => updateStep(idx, { phase: e.target.value })}
                  className="w-full h-10 px-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                >
                  <option value="prep">{tr('הכנה')}</option>
                  <option value="assembly">{tr('הרכבה')}</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <input
                  type="text"
                  placeholder={tr('כותרת קצרה')}
                  value={step.title || ''}
                  onChange={(e) => updateStep(idx, { title: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <div className="md:col-span-4">
                <input
                  type="text"
                  placeholder={tr('הנחיה לטבח...')}
                  value={step.instruction || ''}
                  onChange={(e) => updateStep(idx, { instruction: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="md:col-span-2 grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min="0"
                  placeholder={tr('גרם')}
                  value={step.quantity_grams ?? ''}
                  onChange={(e) => updateStep(idx, { quantity_grams: e.target.value === '' ? null : Number(e.target.value) })}
                  className="w-full h-10 px-2 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
                <input
                  type="number"
                  min="0"
                  placeholder={tr('שניות')}
                  value={step.duration_seconds ?? ''}
                  onChange={(e) => updateStep(idx, { duration_seconds: e.target.value === '' ? null : Number(e.target.value) })}
                  className="w-full h-10 px-2 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  aria-label={tr('מחק שלב')}
                  onClick={() => removeStep(idx)}
                  className="min-w-touch min-h-touch flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
