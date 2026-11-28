import React, { useMemo, useState } from 'react';
import { X, Check } from 'lucide-react';
import KioskImage from './KioskImage';
import QtyStepper from './QtyStepper';
import { localName, formatPrice } from '../kioskI18n';
import {
  normalizeModifierGroups, defaultSelections, toggleSelection, missingRequired, toSelectedOptions, unitPriceOf,
} from '../kioskOrder';

/** Item detail with modifiers / add-ons, quantity and add-to-order. */
const ItemSheet = ({ item, lang, t, onClose, onAdd, isLandscape }) => {
  const groups = useMemo(() => normalizeModifierGroups(item), [item]);
  const [sel, setSel] = useState(() => defaultSelections(groups));
  const [qty, setQty] = useState(1);
  const [showMissing, setShowMissing] = useState(false);

  const selectedOptions = useMemo(() => toSelectedOptions(groups, sel), [groups, sel]);
  const unit = unitPriceOf(item, selectedOptions);
  const missing = missingRequired(groups, sel);
  const name = localName(item, lang);

  const handleAdd = () => {
    if (missing.length) {
      setShowMissing(true);
      const el = document.getElementById(`kgroup-${missing[0].id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    onAdd(item, selectedOptions, qty);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={name}
        onClick={(e) => e.stopPropagation()}
        className={`kiosk-sheet flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white sm:rounded-3xl ${isLandscape ? 'max-w-[980px]' : 'max-w-[720px]'}`}
      >
        <div className={`flex min-h-0 flex-1 ${isLandscape ? 'flex-row' : 'flex-col'}`}>
          {/* Product */}
          <div className={`${isLandscape ? 'w-[38%] border-e border-slate-100 p-6' : 'flex gap-4 p-5 pb-3'} shrink-0`}>
            <div className={isLandscape ? 'w-full' : 'w-36 shrink-0'}>
              <KioskImage src={item.image_url} alt={name} rounded="rounded-2xl" />
            </div>
            <div className={isLandscape ? 'mt-4' : 'min-w-0 flex-1'}>
              <h2 className="text-[22px] font-extrabold leading-snug text-slate-900 break-words">{name}</h2>
              {item.description && (
                <p className="mt-1.5 text-[15px] font-medium leading-relaxed text-slate-500">{item.description}</p>
              )}
              <p className="mt-2 text-lg font-extrabold text-slate-900">{formatPrice(item.price)}</p>
            </div>
          </div>

          {/* Options */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-2 sm:px-6 sm:pt-6">
            {groups.map((g) => {
              const count = (sel[g.id] || []).length;
              const isMissing = showMissing && g.required && count < g.min;
              return (
                <section key={g.id} id={`kgroup-${g.id}`} className="mb-5">
                  <div className="mb-2.5 flex items-center justify-between gap-3">
                    <h3 className="text-[17px] font-bold text-slate-900">{localName(g, lang)}</h3>
                    <span className={`rounded-full px-2.5 py-1 text-[13px] font-bold ${
                      isMissing ? 'bg-red-50 text-red-600 ring-1 ring-red-200'
                        : g.required ? 'bg-orange-50 text-orange-700' : 'bg-slate-100 text-slate-500'}`}>
                      {g.required ? t('required') : t('optional')}
                      {g.multi && g.max < 99 ? ` · ${t('upTo', { n: g.max })}` : (!g.multi ? ` · ${t('chooseOne')}` : '')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {g.values.map((v) => {
                      const on = (sel[g.id] || []).includes(v.id);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => { setSel((s) => toggleSelection(groups, s, g.id, v.id)); }}
                          className={`flex min-h-[56px] items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-start transition-colors ${
                            on ? 'border-orange-300 bg-orange-50' : 'border-slate-200 bg-white active:bg-slate-50'}`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className={`flex h-6 w-6 shrink-0 items-center justify-center ${g.multi ? 'rounded-md' : 'rounded-full'} ${
                              on ? 'bg-orange-500 text-white' : 'border-2 border-slate-300 bg-white'}`}>
                              {on && <Check size={15} strokeWidth={3} />}
                            </span>
                            <span className="text-[15px] font-bold leading-tight text-slate-800 break-words">{localName(v, lang)}</span>
                          </span>
                          {v.price > 0 && <span className="shrink-0 text-[14px] font-bold text-slate-500">+{formatPrice(v.price)}</span>}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-3 border-t border-slate-100 bg-white p-4 sm:px-6">
          <button type="button" onClick={onClose} aria-label={t('cancel')}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 active:bg-slate-200">
            <X size={22} strokeWidth={2.6} />
          </button>
          <QtyStepper value={qty} onChange={setQty} label={t('qty')} />
          <button
            type="button"
            onClick={handleAdd}
            data-testid="kiosk-add"
            className={`flex h-14 flex-1 items-center justify-between rounded-2xl px-5 text-white transition-colors ${missing.length ? 'bg-slate-400' : 'bg-orange-500 active:bg-orange-600'}`}
          >
            <span className="text-[17px] font-extrabold">{missing.length && showMissing ? t('pickRequired', { group: localName(missing[0], lang) }) : t('addToOrder')}</span>
            <span className="text-[17px] font-extrabold tabular-nums">{formatPrice(unit * qty)}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ItemSheet;
