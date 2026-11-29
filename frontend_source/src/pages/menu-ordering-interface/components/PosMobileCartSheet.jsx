import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronUp, ShoppingBag } from 'lucide-react';
import SmartCart from './SmartCart';
import { tr, uiDir, uiLocale } from '@/lib/i18n/tr';
import { useTheme } from '@/context/ThemeContext';

const formatPrice = (price = 0) => {
  const num = Number(price);
  if (Number.isNaN(num)) return '0';
  const hasDecimals = num % 1 !== 0;
  return new Intl.NumberFormat(uiLocale(), {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(num);
};

/**
 * Phone-only typographic cart: a collapsed sticky bar that expands
 * into a near-full-height bottom sheet wrapping the existing SmartCart
 * (lines, customer details, totals, and the payment button).
 */
export default function PosMobileCartSheet({
  cartItems = [],
  finalTotal,
  disabled = false,
  isEditMode = false,
  ...cartProps
}) {
  const { isDarkMode } = useTheme();
  const [open, setOpen] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const startYRef = useRef(0);
  const offsetRef = useRef(0);
  const draggingRef = useRef(false);
  const openRef = useRef(open);
  const draggedRef = useRef(false);
  openRef.current = open;

  const itemCount = useMemo(
    () => (cartItems || []).reduce((sum, item) => sum + (Number(item.quantity) || 1), 0),
    [cartItems],
  );
  const total = Number(finalTotal) || 0;

  const setOffset = (value) => {
    offsetRef.current = value;
    setDragOffset(value);
  };

  const onPointerDown = (event) => {
    draggingRef.current = true;
    draggedRef.current = false;
    startYRef.current = event.clientY;
    setOffset(0);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onPointerMove = (event) => {
    if (!draggingRef.current) return;
    const dy = event.clientY - startYRef.current;
    if (Math.abs(dy) > 8) draggedRef.current = true;
    if (openRef.current) {
      setOffset(Math.max(0, dy));
    } else {
      setOffset(Math.min(0, dy));
    }
  };

  const onPointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const dy = offsetRef.current;
    setOffset(0);
    if (openRef.current) {
      if (dy > 80) setOpen(false);
    } else if (dy < -40) {
      setOpen(true);
    }
  };

  const handleBarClick = () => {
    if (draggedRef.current) return;
    setOpen((value) => !value);
  };

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const collapse = useCallback(() => setOpen(false), []);

  const sheetHeight = open
    ? 'min(92dvh, calc(100dvh - 3.25rem))'
    : 'auto';

  return (
    <div className="md:hidden" data-testid="pos-mobile-cart-sheet" dir={uiDir()}>
      {open ? (
        <button
          type="button"
          aria-label={tr('סגור עגלה')}
          className="fixed inset-0 z-40 bg-slate-900/25"
          onClick={collapse}
        />
      ) : null}

      <div
        className={`fixed inset-x-0 bottom-0 z-50 flex flex-col overflow-hidden border-t shadow-[0_-8px_30px_rgba(15,23,42,0.12)] ${
          isDarkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-[#E2E8F0] text-slate-900'
        } ${open ? 'rounded-t-3xl' : ''}`}
        style={{
          height: sheetHeight,
          transform: dragOffset ? `translateY(${dragOffset}px)` : undefined,
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          transition: draggingRef.current ? 'none' : 'transform 200ms ease, height 200ms ease',
        }}
      >
        <div
          className="shrink-0 flex flex-col items-center pt-2 pb-1 cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClick={handleBarClick}
          role="button"
          tabIndex={0}
          aria-expanded={open}
          data-testid={open ? 'pos-mobile-cart-handle' : 'pos-mobile-cart-collapsed'}
        >
          <div className={`w-10 h-1.5 rounded-full ${isDarkMode ? 'bg-slate-600' : 'bg-slate-300'}`} />
          {!open ? (
            <div className="w-full px-4 pt-2 pb-3 flex items-center gap-3">
              <div className={`flex items-center justify-center w-10 h-10 rounded-2xl shrink-0 ${
                isDarkMode ? 'bg-slate-800 text-slate-200' : 'bg-[#F1F5F9] text-slate-700'
              }`}>
                <ShoppingBag size={18} />
              </div>
              <div className="flex-1 min-w-0 text-start">
                <div className="text-sm font-black leading-tight">
                  {itemCount > 0
                    ? tr('{0} פריטים', itemCount)
                    : tr('העגלה ריקה')}
                </div>
                <div className={`text-xs font-bold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {tr('סה״כ')} ₪{formatPrice(total)}
                </div>
              </div>
              <div className={`shrink-0 h-10 px-4 rounded-full flex items-center gap-1 text-sm font-bold ${
                isDarkMode ? 'bg-white text-slate-900' : 'bg-slate-900 text-white'
              }`}>
                <span>{isEditMode ? tr('עדכון') : tr('הזמנה')}</span>
                <ChevronUp size={16} />
              </div>
            </div>
          ) : (
            <div className="w-full px-4 pt-1 pb-2 flex items-center justify-between">
              <span className="text-sm font-black">{tr('ההזמנה')}</span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  collapse();
                }}
                className={`text-xs font-bold px-3 py-1 rounded-full ${
                  isDarkMode ? 'text-slate-300 bg-slate-800' : 'text-slate-500 bg-slate-100'
                }`}
              >
                {tr('סגור')}
              </button>
            </div>
          )}
        </div>

        {open ? (
          <div className="flex-1 min-h-0 overflow-hidden" data-testid="pos-mobile-cart-expanded">
            <SmartCart
              cartItems={cartItems}
              finalTotal={finalTotal}
              disabled={disabled}
              isEditMode={isEditMode}
              className="h-full flex flex-col"
              {...cartProps}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
