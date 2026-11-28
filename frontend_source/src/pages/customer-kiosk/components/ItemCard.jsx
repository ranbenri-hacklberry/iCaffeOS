import React from 'react';
import { Plus } from 'lucide-react';
import KioskImage from './KioskImage';
import { localName, formatPrice } from '../kioskI18n';

/**
 * Menu card: square image, dish name wraps onto up to two lines at a moderate size
 * (never ellipsized), price + add affordance.
 */
const ItemCard = ({ item, lang, t, onOpen, qtyInCart = 0 }) => {
  const soldOut = item.is_in_stock === false;
  const name = localName(item, lang);
  return (
    <button
      type="button"
      onClick={() => !soldOut && onOpen(item)}
      disabled={soldOut}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 text-start shadow-sm transition-transform active:scale-[0.98] ${soldOut ? 'opacity-60' : ''}`}
      data-testid="kiosk-item"
    >
      <div className="relative">
        <KioskImage src={item.image_url} alt={name} rounded="rounded-xl" />
        {soldOut && (
          <span className="absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-slate-900/85 px-3 py-1 text-sm font-bold text-white">{t('soldOut')}</span>
        )}
        {qtyInCart > 0 && (
          <span className="absolute top-2 end-2 flex h-8 min-w-8 items-center justify-center rounded-full bg-orange-500 px-2 text-sm font-extrabold text-white shadow">{qtyInCart}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-1.5 pb-1 pt-2.5">
        <h3 className="kiosk-name min-h-[2.6em] text-[16px] font-bold leading-[1.3] text-slate-900">{name}</h3>
        <div className="mt-auto flex items-center justify-between pt-1.5">
          <span className="text-[16px] font-extrabold text-slate-900">{formatPrice(item.price)}</span>
          {!soldOut && (
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-orange-50 text-orange-600 ring-1 ring-orange-200 group-active:bg-orange-500 group-active:text-white">
              <Plus size={20} strokeWidth={2.6} />
            </span>
          )}
        </div>
      </div>
    </button>
  );
};

export default ItemCard;
