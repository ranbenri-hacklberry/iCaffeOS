/**
 * KDS order card — facelift (2026-11): zone-fit height (max 368), ~1.5x wide
 * two-column layout when items overflow, then +N truncation. Action stays visible.
 * @abra-table orders, order_items
 * @abra-dexie orders, order_items
 */


import React, { useState, useEffect, useLayoutEffect, useCallback, memo, useMemo, useRef } from 'react';
import { Clock, Edit, RotateCcw, Flame, Truck, Phone, MapPin, Package, Check, CheckCircle, Box, CreditCard, MessageCircle, ChefHat } from 'lucide-react';
import { sortItems } from '@/utils/kdsUtils';
import { getShortName, getModColorClass } from '@/config/modifierShortNames';
import { tr } from '@/lib/i18n/tr';
import { visibleModifierLabel } from '@/pages/kds/hooks/kdsProcessingHelpers';
import {
  KDS_CARD_MAX_HEIGHT_PX,
  planKdsTicketLayout,
} from '@/pages/kds/lib/kdsTicketLayout';
import '@/pages/kds/kds-ticket-grid.css';

import {
  formatElapsedTimer,
  getKdsWaitState,
  getOrderDisplayNumber,
  getOrderSourceLabel,
  getWaitMinutes,
  getWaitSeconds,
  KDS_FACELIFT,
  KDS_WAIT_STATE_META,
} from '@/pages/kds/lib/kdsMobileOverview';

// Fallback for item icons to prevent crash
const getIcon = (name) => null;

const PAYMENT_STYLES = {
  cash: 'bg-green-100 text-green-700 border-green-200',
  credit_card: 'bg-blue-100 text-blue-700 border-blue-200',
  bit: 'bg-cyan-100 text-cyan-700 border-cyan-200',
  paybox: 'bg-pink-100 text-pink-700 border-pink-200',
  gift_card: 'bg-purple-100 text-purple-700 border-purple-200',
  oth: 'bg-orange-100 text-orange-700 border-orange-200',
};

const PAYMENT_LABELS = {
  cash: tr("מזומן"),
  credit_card: tr("אשראי"),
  bit: tr("ביט"),
  paybox: tr("פייבוקס"),
  gift_card: tr("שובר"),
  oth: tr("על חשבון הבית"),
};

const FaceliftTimer = memo(({ order, isHistory, isReady }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (isReady || isHistory) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isReady, isHistory]);

  const anchor = isReady || isHistory
    ? (order.ready_at || order.updated_at || order.created_at)
    : order.created_at;
  const seconds = getWaitSeconds(anchor, now);
  const minutes = getWaitMinutes(anchor, now);
  const state = getKdsWaitState(minutes, { isReady: isReady || isHistory });
  const meta = KDS_WAIT_STATE_META[state];

  return (
    <div className="text-left leading-tight shrink-0" data-testid="kds-facelift-timer" data-state={state}>
      <div className="text-[22px] font-bold tabular-nums" style={{ color: meta.color }}>
        {formatElapsedTimer(seconds)}
      </div>
      <div className="text-[13px] font-medium" style={{ color: meta.color }}>{tr(meta.label)}</div>
    </div>
  );
});

FaceliftTimer.displayName = 'FaceliftTimer';

const OrderCard = memo(({
  order,
  isReady = false,
  isHistory = false,
  isDriverView = false,
  isKanban = false,
  glowClass = '',
  onOrderStatusUpdate,
  onPaymentCollected,
  onFireItems,
  onReadyItems,
  onDeliverItems,
  onToggleEarlyDelivered,
  onStationDeliver,
  onRefireItem,
  onEditOrder,
  onCancelOrder,
  onRefresh,
  onOpenAssembly,
  getSmsStatus,
  isStationView = false,
  isSentLane = false,
  hasUrgent = false,
  showElapsedTimer = false,
}) => {
  const [isUpdating, setIsUpdating] = useState(false);

  // 📱 SMS Status for this order
  const orderId = order.originalOrderId || order.id;
  const smsStatus = getSmsStatus ? getSmsStatus(orderId) : null;

  // --- 🔋 LITE MODE SUPPORT ---
  // Force Lite Mode optimizations if we are on a tablet-sized screen (width <= 1280px) OR if explicitly set
  const isLiteMode = useMemo(() => {
    const stored = localStorage.getItem('lite_mode') === 'true';
    const isTablet = window.innerWidth <= 1280;
    return stored || isTablet;
  }, []);

  // 🕵️ DEBUG: Log order 3757 to see why name is missing
  useEffect(() => {
    if (String(order.orderNumber).includes('3757')) {
      console.log('🕵️ OrderCard 3757 Debug:', {
        customerName: order.customerName,
        customer_name: order.customer_name,
        orderNumber: order.orderNumber,
        customerId: order.customerId
      });
    }
  }, [order]);

  // --- 🕒 AGING LOGIC ---
  const [agingMinutes, setAgingMinutes] = useState(0);

  useEffect(() => {
    if (isHistory || isReady) return;

    const calculateAging = () => {
      const start = new Date(order.created_at).getTime();
      const now = Date.now();
      const diff = Math.max(0, now - start);
      setAgingMinutes(Math.floor(diff / 60000));
    };

    calculateAging();
    const interval = setInterval(calculateAging, 30000); // Check every 30s
    return () => clearInterval(interval);
  }, [order.created_at, isHistory, isReady]);

  const agingClass = useMemo(() => {
    if (isHistory || isReady) return '';
    // Original production classes that trigger kdsStyles.css overrides
    if (agingMinutes >= 10) {
      return 'aging-late';
    }
    return '';
  }, [agingMinutes, isHistory, isReady, isLiteMode]);

  // Memoize status styles to avoid recalculating classes
  const statusStyles = useMemo(() => {
    const statusLower = (order.orderStatus || '').toLowerCase();
    const isUnpaid = order.isPaid === false;
    const isDelayedCard = order.type === 'delayed';
    const isUnpaidDelivered = order.type === 'unpaid_delivered';

    if (isReady || isHistory) return 'border border-[#E2E8F0]';
    if (agingMinutes >= 10) return 'border border-[#FCA5A5]';
    return 'border border-[#E2E8F0]';
  }, [order.type, order.orderStatus, isHistory, order.isPaid, isLiteMode, agingMinutes, isReady]);

  const unifiedItems = useMemo(() => {
    const allItems = order.items || [];

    // 🥤 SORT: Drinks (משקאות) first, then food — easier for checker to read
    return [...allItems].sort((a, b) => {
      const aIsDrink = (a.category || '').includes('משקאות');
      const bIsDrink = (b.category || '').includes('משקאות');
      if (aIsDrink && !bIsDrink) return -1;
      if (!aIsDrink && bIsDrink) return 1;
      return 0;
    });
  }, [order.items]);

  const cardRef = useRef(null);
  const itemsAreaRef = useRef(null);
  const [measuredHeight, setMeasuredHeight] = useState(KDS_CARD_MAX_HEIGHT_PX);
  const [itemsAreaPx, setItemsAreaPx] = useState(null);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const apply = () => {
      const h = el.clientHeight;
      if (h > 0) setMeasuredHeight(h);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = itemsAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const apply = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) setItemsAreaPx(h);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(
    () => planKdsTicketLayout({
      itemCount: unifiedItems.length,
      cardHeight: measuredHeight,
      itemsAreaPx,
      isHistory,
    }),
    [unifiedItems.length, measuredHeight, itemsAreaPx, isHistory],
  );

  const visibleItems = unifiedItems.slice(0, layout.visibleCount);
  const hiddenItemsCount = layout.hiddenCount;
  const rightColItems = layout.isWide ? visibleItems.slice(0, layout.rightCount) : visibleItems;
  const leftColItems = layout.isWide ? visibleItems.slice(layout.rightCount) : [];


  // Calculate packing progress for Kanban
  const packedCount = useMemo(() => {
    if (!order.items) return 0;
    // For Kanban, we count items that ARE 'ready' (packed) or 'shipped' as packed.
    return order.items.filter(i => i.item_status === 'ready' || i.item_status === 'shipped').length;
  }, [order.items]);

  const totalItems = order.items?.length || 0;
  const isPartiallyPacked = !isHistory && !isReady && totalItems > 0 && packedCount > 0;
  const orderStatusLower = (order.orderStatus || '').toLowerCase();
  const isPending = orderStatusLower === 'pending';
  const isHeld = orderStatusLower === 'held';
  const isReadyStatus = ['ready', 'completed', 'shipped'].includes(orderStatusLower);
  const isNew = orderStatusLower === 'new';

  const nextStatusLabel = isReady 
    ? tr("נמסר") 
    : (isHeld 
        ? (order.isFired ? tr("מוכן להגשה") : tr("הכן עכשיו!")) 
        : tr("מוכן להגשה"));

  const actionBtnColor = isReadyStatus
    ? 'bg-[#0F172A] text-white hover:bg-black h-[52px] rounded-xl text-[18px] font-bold shadow-none'
    : (isHeld
      ? 'bg-gradient-to-r from-orange-500 to-red-600 text-white shadow-orange-200 h-[52px] rounded-xl text-[18px] font-bold'
      : 'bg-[#16A34A] text-white hover:bg-[#15803D] h-[52px] rounded-xl text-[18px] font-bold shadow-none');

  // Narrow 310px, or ~1.5x (465px) two-column when items overflow the zone height.
  const cardWidthClass = isDriverView ? 'w-full min-h-0' : (layout.isWide ? 'w-[465px]' : 'w-[310px]');

  const deliveryInfo = useMemo(() => {
    if (!order.delivery_info) return {};
    return typeof order.delivery_info === 'string' ? JSON.parse(order.delivery_info) : order.delivery_info;
  }, [order.delivery_info]);

  const renderItemRow = useCallback((item, idx, isLarge) => {
    // KDS: Early Delivery (Visual Strikethrough/Dimming)
    const isEarlyDelivered = !isReady && !isHistory && (item.is_early_delivered === true);
    const isUrgentItem = !!item.urgent_at;

    // Readiness Status (Green Badge/Checkmark)
    // Applied when item is 'ready' or 'shipped'
    const isReadyItem = (item.item_status === 'ready' || item.item_status === 'shipped');
    const isPackedItem = isReadyItem; // Maintain compatibility with existing variable usage

    const nameSizeClass = isHistory ? 'text-sm' : 'text-[18px] font-medium leading-7';
    const badgeSizeClass = isHistory ? 'w-5 h-5 text-xs' : 'w-7 h-7 text-[15px]';
    const modSizeClass = isHistory ? 'text-[10px]' : 'text-[13px]';

    const isPrepStarted = item.item_status === 'prep_started';

    // Dim items that don't need prep in the bottom list (ready/history)
    const isDimmed = (isReady || isHistory) && item.isPrepRequired === false;

    return (
      <div key={`${item.menuItemId}-${item.modsKey || item.id || idx}`} className={`flex flex-col py-1.5 ${isEarlyDelivered ? 'rounded-md bg-green-50' : ''} ${(isPrepStarted || isPackedItem) ? 'bg-green-50/40 rounded-md' : ''} ${isDimmed ? 'opacity-40 grayscale-[0.5]' : ''} ${isUrgentItem && isStationView ? 'bg-red-50 rounded-md border border-red-200' : ''}`}>
        <div className="flex items-start gap-[5px] relative">



          <div
            className={`flex items-start gap-[5px] flex-1 min-w-0 tracking-tight p-1 -m-1 rounded-lg`}
          >
            {/* Quantity Badge */}
            <span className={`flex items-center justify-center rounded-lg font-bold shrink-0 ${badgeSizeClass} ${
              item.quantity > 1 ? 'bg-[#F97316] text-white' : (order.type === 'delayed' ? 'bg-gray-300 text-gray-600' : 'bg-[#0F172A] text-white')
              }`}>
              {tr(item.quantity)}
            </span>

            {/* 🔥 Urgent Badge */}
            {isUrgentItem && isStationView && (
              <span className="bg-red-500 text-white px-1.5 py-0.5 rounded text-[10px] font-bold shadow animate-pulse shrink-0 mt-0.5">
                {tr("🔥 דחוף")}
              </span>
            )}

            <div className="flex-1 pt-0.5 min-w-0 pr-0">
              {(() => {
                if (!item.modifiers || item.modifiers.length === 0) {
                  return (
                    <div className="flex flex-col">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-right leading-normal whitespace-normal break-words">
                        <span
                          className={`font-bold ${isEarlyDelivered ? 'text-[#0F172A]' : 'text-[#0F172A]'} ${nameSizeClass}`}
                        >
                          {getIcon(item.name)} {item.name}
                        </span>
                        {onOpenAssembly && item.menuItemId && (
                          <button
                            type="button"
                            data-testid="kds-open-assembly-btn"
                            aria-label={`${tr('כרטיס הרכבה')} ${item.name}`}
                            title={tr('כרטיס הרכבה')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenAssembly(item.menuItemId, item);
                            }}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-400 hover:text-[#EA580C] hover:bg-orange-50 transition shrink-0"
                          >
                            <ChefHat size={14} />
                          </button>
                        )}

                      </div>
                    </div>
                  );
                }

                const visibleMods = item.modifiers
                  .map(mod => {
                    const resolvedName = visibleModifierLabel(mod);
                    return {
                      ...(typeof mod === 'object' && mod ? mod : {}),
                      fullName: resolvedName,
                      shortName: getShortName(resolvedName)
                    };
                  })
                  .filter(mod => Boolean(mod.fullName));

                return (
                  <div className="flex flex-col">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-right leading-normal whitespace-normal break-words">
                      <span
                        className={`font-bold ${isEarlyDelivered ? 'text-[#0F172A]' : 'text-[#0F172A]'} ${nameSizeClass}`}
                      >
                        {getIcon(item.name)} {item.name}
                      </span>
                        {onOpenAssembly && item.menuItemId && (
                          <button
                            type="button"
                            data-testid="kds-open-assembly-btn"
                            aria-label={`${tr('כרטיס הרכבה')} ${item.name}`}
                            title={tr('כרטיס הרכבה')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenAssembly(item.menuItemId, item);
                            }}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-400 hover:text-[#EA580C] hover:bg-orange-50 transition shrink-0"
                          >
                            <ChefHat size={14} />
                          </button>
                        )}


                      {visibleMods.map((mod, i) => (
                        <span key={i} className={`${modSizeClass} inline-block bg-[#F1F5F9] text-[#334155] px-2 py-px rounded-md leading-snug max-w-full text-right whitespace-pre-wrap break-words`}>
                          {tr(mod.shortName)}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    );
  }, [isHistory, isReady, order.type, onReadyItems, order.id, isKanban, onOpenAssembly]);

  // Detect item addition (merge) for flash effect
  const prevItemsLength = React.useRef(order.items?.length || 0);
  const [shouldFlash, setShouldFlash] = useState(false);

  useEffect(() => {
    if (order.items?.length > prevItemsLength.current) {
      // Items added -> Merge detected
      setShouldFlash(true);
      const timer = setTimeout(() => setShouldFlash(false), 1500); // Flash for 1.5s
      return () => clearTimeout(timer);
    }
    prevItemsLength.current = order.items?.length;
  }, [order.items?.length]);

  return (
    <div
      ref={cardRef}
      data-testid={layout.isWide ? 'kds-ticket-wide' : 'kds-ticket'}
      data-wide={layout.isWide ? 'true' : 'false'}
      className={`kds-card ${cardWidthClass} flex-shrink-0 rounded-[16px] flex flex-col min-h-0 font-heebo bg-white ${statusStyles} ${agingClass} ${glowClass} ${shouldFlash && !isLiteMode ? 'ring-2 ring-orange-300 z-20' : ''} relative overflow-hidden`}
      style={{ boxShadow: KDS_FACELIFT.shadow }}
    >

      {/* Header — refined facelift: name + #num · source on the start side, large elapsed timer on the end */}
      <div className="z-0 shrink-0 flex justify-between items-start px-3.5 pt-3 pb-2.5 border-b border-[#F1F5F9] gap-3">
        <div className="flex flex-col flex-1 min-w-0">
          <div className="flex flex-col w-full">
            <div className="flex items-center gap-2 w-full">
              <div className="text-[20px] font-bold text-[#0F172A] leading-tight tracking-tight whitespace-normal break-words">
                {(() => {
                  const name = order.customerName || order.customer_name;
                  if (name && !['אורח', 'אורח אנונימי', 'Guest', ''].includes(name)) return name;
                  return getOrderDisplayNumber(order) || tr("אורח");
                })()}
              </div>
            </div>
            <div className="text-[13px] font-medium text-[#64748B] mt-0.5 tabular-nums">
              {(() => {
                const num = getOrderDisplayNumber(order);
                const source = getOrderSourceLabel(order);
                if (num && source) return `${num} · ${tr(source)}`;
                if (num) return num;
                return source ? tr(source) : '';
              })()}
            </div>

            {isDriverView && (
              <div className="flex flex-col gap-1 mt-2 bg-slate-50 p-2 rounded-lg border border-slate-100">
                {order.customerPhone && (
                  <div className="flex items-center gap-2 text-slate-700">
                    <Phone size={14} className="text-slate-400" />
                    <span className="font-mono font-bold text-sm" dir="ltr">{order.customerPhone}</span>
                  </div>
                )}
                {(order.deliveryAddress || deliveryInfo.address) && (
                  <div className="flex items-start gap-2 text-slate-800">
                    <MapPin size={14} className="mt-1 shrink-0 text-purple-500" />
                    <span className="font-bold text-sm leading-tight">{order.deliveryAddress || deliveryInfo.address}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="text-left flex flex-col items-end shrink-0 gap-1">
          <div className="flex items-start gap-1.5">
            {!isHistory && onEditOrder && (
              <button
                onClick={(e) => { 
                    e.stopPropagation(); 
                    onEditOrder(order); 
                }}
                className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                title={tr("עריכת הזמנה")}
              >
                <Edit size={14} />
              </button>
            )}
            {showElapsedTimer ? (
              <FaceliftTimer order={order} isHistory={isHistory} isReady={isReady} />
            ) : null}
          </div>
            {smsStatus && (
              <div className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold transition-all ${
                smsStatus === 'pending' ? 'bg-orange-50 border-orange-300 text-orange-600 animate-pulse' :
                smsStatus === 'sent' ? 'bg-green-50 border-green-300 text-green-600' :
                'bg-red-50 border-red-300 text-red-600'
              }`}>
                <MessageCircle size={10} />
                <span>{smsStatus === 'pending' ? tr("שולח...") : smsStatus === 'sent' ? tr("נשלח ✓") : tr("נכשל ✗")}</span>
              </div>
            )}
        </div>
      </div>

      {/* Items Area — two columns when wide; leftover items become +N. */}
      <div ref={itemsAreaRef} className="z-0 flex-1 min-h-0 overflow-hidden px-3.5 py-1.5">
        {layout.isWide ? (
          <div className="flex flex-col h-full min-h-0">
            <div className="flex flex-1 min-h-0 gap-2">
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden border-l border-[#E2E8F0] pl-2">
                {rightColItems.map((item, idx) => renderItemRow(item, idx, true))}
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {leftColItems.map((item, idx) => renderItemRow(item, idx, true))}
              </div>
            </div>
            {hiddenItemsCount > 0 && (
              <div className="mt-1.5 px-2 py-1.5 rounded-lg bg-[#EEF2F7] border border-[#E2E8F0] text-[14px] font-bold text-[#0F172A] shrink-0" data-testid="kds-more-items">
                +{hiddenItemsCount}{" "}{tr("פריטים נוספים")}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col h-full min-h-0">
            {visibleItems.map((item, idx) => renderItemRow(item, idx, false))}
            {hiddenItemsCount > 0 && (
              <div className="mt-1.5 px-2 py-1.5 rounded-lg bg-[#EEF2F7] border border-[#E2E8F0] text-[14px] font-bold text-[#0F172A] shrink-0" data-testid="kds-more-items">
                +{hiddenItemsCount}{" "}{tr("פריטים נוספים")}
              </div>
            )}
          </div>
        )}
      </div>

      <div className={`mt-auto shrink-0 flex flex-col gap-2 relative z-50 px-3 pb-3`}>
        {isHeld ? (
          <button
            disabled={isUpdating}
            onClick={async (e) => {
              e.stopPropagation(); setIsUpdating(true);
              try {
                const flatIds = order.items.flatMap(i => i.ids || [i.id]);
                if (onFireItems) await onFireItems(order.originalOrderId || order.id, flatIds);
              } finally { setIsUpdating(false); }
            }}
            onTouchEnd={async (e) => {
                // Prevent ghost clicks but handle touch immediately
                e.preventDefault();
                e.stopPropagation();
                if (isUpdating) return;
                setIsUpdating(true);
                try {
                  const flatIds = order.items.flatMap(i => i.ids || [i.id]);
                  if (onFireItems) await onFireItems(order.originalOrderId || order.id, flatIds);
                } finally { setIsUpdating(false); }
            }}
            className="w-full py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white rounded-xl font-black text-lg shadow-lg active:translate-y-1 transition-all flex items-center justify-center gap-2"
          >
            <Flame size={18} className="fill-white animate-pulse" />
            <span>{isUpdating ? tr("שולח...") : tr("הכן עכשיו!")}</span>
          </button>
        ) : (
          <>
            {isHistory && (
              <div className="mt-1 mb-2 pt-2 border-t border-gray-100 flex flex-col gap-1.5 px-2">
                <div className="flex items-start gap-1.5 text-slate-500 font-bold">
                  <Clock size={16} className="mt-0.5 shrink-0" />
                  <div className="flex flex-col gap-0.5">
                     <div className="flex items-center gap-2">
                        <span className="text-xs">{tr("משך הכנה:")}</span>
                        <span className="text-xs font-black text-slate-700">{order.duration || '-'}</span>
                     </div>
                     {order.duration2 && (
                       <div className="flex items-center gap-2 text-[11px] opacity-80">
                          <span className="text-slate-500">#2</span>
                          <span className="font-black text-slate-600">{tr(order.duration2)}</span>
                       </div>
                     )}
                  </div>
                </div>
              </div>
            )}

            {isHistory && (
              <div className="mt-auto pt-2 border-t border-gray-100/50">
                <div className="flex flex-col gap-1.5">
                  {/* 🎯 STATION MODE: Clean read-only tracking status */}
                  {isStationView ? (
                    <div className={`flex items-center justify-center gap-2 p-2.5 rounded-xl text-sm font-black transition-colors ${
                      (order.orderStatus || '').toLowerCase() === 'completed' || (order.orderStatus || '').toLowerCase() === 'shipped'
                        ? 'bg-green-50 border border-green-200 text-green-700'
                        : 'bg-amber-50 border border-amber-200 text-amber-700'
                    }`}>
                      {(order.orderStatus || '').toLowerCase() === 'completed' || (order.orderStatus || '').toLowerCase() === 'shipped'
                        ? <><CheckCircle size={16} className="text-green-500" /> <span>{tr("נמסר ללקוח ✅")}</span></>
                        : <><span>{tr("ממתין בצ׳קר 🧑‍💼")}</span></>
                      }
                    </div>
                  ) : (
                    <>
                      {/* 🧑‍💼 CHECKER MODE: Full admin payment & edit UI */}
                      <div className={`flex items-center gap-2 p-1 border rounded-xl transition-colors ${order.isPaid ? 'bg-green-50 border-green-100' : 'bg-red-50 border-red-100'}`}>
                        <div className={`flex-1 flex items-center justify-between text-xs ${order.isPaid ? 'text-gray-500 bg-gray-50/80 border-gray-100' : 'text-orange-600 bg-white border-orange-600 shadow-sm -translate-y-0.5 cursor-pointer hover:bg-orange-50 transition-colors'} p-1.5 rounded-lg border`}>

                          {!order.isPaid ? (
                            <div className="flex items-center justify-between w-full" onClick={(e) => { e.stopPropagation(); if (onPaymentCollected) onPaymentCollected(order); }}>
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-6 h-6 flex items-center justify-center bg-orange-100 rounded-lg">
                                  <CreditCard className="w-4 h-4 text-orange-600" />
                                </div>
                                <span className="font-bold">{tr("לתשלום")}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0 px-1">
                                <span className="text-sm font-black text-amber-800 tracking-tight">
                                  ₪{(order.totalOriginalAmount || order.fullTotalAmount || order.totalAmount)?.toLocaleString()}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between w-full">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <CheckCircle size={14} className="text-green-500 shrink-0" />
                                <div className="flex flex-col">
                                  <span className="font-bold text-xs whitespace-normal break-words">
                                    {PAYMENT_LABELS[order.payment_method] || order.payment_method || tr("שולם")}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0 px-1">
                                <span className="text-sm font-black text-slate-800 tracking-tight">
                                  ₪{(order.totalOriginalAmount || order.fullTotalAmount || order.totalAmount)?.toLocaleString()}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {onEditOrder && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditOrder(order);
                          }}
                          className="w-full py-1.5 bg-slate-100/80 hover:bg-slate-200 text-slate-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border border-slate-200"
                        >
                          <Edit size={12} />
                          {tr("עריכת הזמנה")}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}


            {!isHistory && (
              <div className="flex items-stretch gap-2 mt-auto h-11 w-full text-sm relative">

                {/* --- 💰 UNPAID & COMPLETED (DELIVERED) MODE --- */}
                {(order.isPaid === false && (orderStatusLower === 'completed' || orderStatusLower === 'shipped')) ? (
                  <button
                    disabled={isUpdating}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (onPaymentCollected) {
                        setIsUpdating(true);
                        await onPaymentCollected(order);
                        setIsUpdating(false);
                      }
                    }}
                    onTouchEnd={async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (isUpdating || !onPaymentCollected) return;
                        setIsUpdating(true);
                        await onPaymentCollected(order);
                        setIsUpdating(false);
                    }}
                    className="flex-1 bg-white border-2 border-orange-600 hover:bg-orange-50 text-orange-600 rounded-xl font-black text-lg shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 outline-none"
                  >
                    <img
                      src={`http://${window.location.hostname}:54321/storage/v1/object/public/Photos/cashregister.jpg`}
                      onError={(e) => {
                        e.target.style.display = 'none';
                        e.target.nextSibling.style.display = 'block';
                      }}
                      alt={tr("קופה")}
                      className="w-8 h-8 object-contain"
                    />
                    <div style={{ display: 'none' }} className="text-white">
                      <CreditCard size={20} />
                    </div>
                    <span>{tr("גביית תשלום: ₪")}{order.totalAmount?.toLocaleString()}</span>
                  </button>
                ) : (
                  <>
                    {/* Kanban Packing Status */}
                    {isKanban && isPartiallyPacked && (
                      <div className="absolute left-0 bottom-0 top-0 flex items-center justify-center bg-green-100 text-green-800 text-xs font-bold px-3 rounded-xl border border-green-200 shadow-sm z-10 transition-all">
                        <Box size={14} className="ml-1 text-green-600" />
                        <span>{packedCount}/{tr(totalItems)}{" "}{tr("ארוז")}</span>
                      </div>
                    )}

                    {isReady && !isKanban && (
                      <button
                        disabled={isUpdating}
                        onClick={async (e) => {
                          e.stopPropagation(); setIsUpdating(true);
                          try { await onOrderStatusUpdate(order.originalOrderId || order.id, 'undo_ready'); }
                          finally { setIsUpdating(false); }
                        }}
                        onTouchEnd={async (e) => {
                             e.preventDefault();
                             e.stopPropagation();
                             if (isUpdating) return;
                             setIsUpdating(true);
                             try { await onOrderStatusUpdate(order.originalOrderId || order.id, 'undo_ready'); }
                             finally { setIsUpdating(false); }
                        }}
                        className="w-[52px] h-[52px] bg-[#F1F5F9] border-0 rounded-xl flex items-center justify-center text-[#334155] shrink-0 active:scale-95 transition-all outline-none"
                      >
                        <RotateCcw size={20} />
                      </button>
                    )}

                    <button
                      disabled={isUpdating}
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (isUpdating) return;
                        setIsUpdating(true);
                        try {
                          const orderId = order.originalOrderId || order.id;
                          const flatIds = order.items.flatMap(i => i.ids || [i.id]);

                          if (isStationView) {
                               const { supabase } = await import('@/lib/supabase');
                               const now = new Date().toISOString();
                               const { error } = await supabase.from('order_items').update({ early_delivered_at: now }).in('id', flatIds);
                               if (error) {
                                  console.error('❌ Supabase Write Failed:', error);
                               } else {
                                  // ✅ CONFIRMED WRITE: Mirror to Dexie so useLiveQuery triggers re-render
                                  const db = (await import('@/db/database')).default;
                                  for (const itemId of flatIds) {
                                    db.order_items.update(itemId, {
                                      early_delivered_at: now,
                                      is_early_delivered: true,
                                      updated_at: now
                                    }).catch(e => console.warn('Dexie mirror failed:', e));
                                  }
                               }
                          }
                          else if (isHeld) {
                             if (onFireItems) await onFireItems(orderId, flatIds);
                          } else if (orderStatusLower === 'in_progress' && onReadyItems) {
                             await onReadyItems(orderId, flatIds);
                          } else if (isReadyStatus && onDeliverItems) {
                             await onDeliverItems(orderId, flatIds);
                          } else {
                             await onOrderStatusUpdate(orderId, order.orderStatus);
                          }
                        } catch (err) {
                             console.error('🔥 OrderCard Action Failed (onClick):', err);
                        } finally { setIsUpdating(false); }
                      }}
                      onTouchEnd={async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (isUpdating) return;
                        setIsUpdating(true);
                        try {
                          const orderId = order.originalOrderId || order.id;
                          const flatIds = order.items.flatMap(i => i.ids || [i.id]);

                          if (isStationView) {
                               const { supabase } = await import('@/lib/supabase');
                               const now = new Date().toISOString();
                               const { error } = await supabase.from('order_items').update({ early_delivered_at: now }).in('id', flatIds);
                               if (error) {
                                  console.error('❌ Supabase Write Failed:', error);
                               } else {
                                  // ✅ CONFIRMED WRITE: Mirror to Dexie so useLiveQuery triggers re-render
                                  const db = (await import('@/db/database')).default;
                                  for (const itemId of flatIds) {
                                    db.order_items.update(itemId, {
                                      early_delivered_at: now,
                                      is_early_delivered: true,
                                      updated_at: now
                                    }).catch(e => console.warn('Dexie mirror failed:', e));
                                  }
                               }
                          }
                          else if (isHeld) {
                             if (onFireItems) await onFireItems(orderId, flatIds);
                          } else if (orderStatusLower === 'in_progress' && onReadyItems) {
                             await onReadyItems(orderId, flatIds);
                          } else if (isReadyStatus && onDeliverItems) {
                             await onDeliverItems(orderId, flatIds);
                          } else {
                             await onOrderStatusUpdate(orderId, order.orderStatus);
                          }
                        } catch (err) {
                             console.error('🔥 OrderCard Action Failed (onTouchEnd):', err);
                        } finally { setIsUpdating(false); }
                      }}
                      className={`flex-1 ${actionBtnColor} active:scale-[0.99] transition-all flex items-center justify-center ${isUpdating ? 'opacity-50 cursor-not-allowed' : ''} outline-none`}
                    >
                      {isUpdating ? tr("מעדכן...") : (isStationView ? ((order.items || []).every(i => i.early_delivered_at) ? tr("נשלח ✓") : tr("מוכן!")) : nextStatusLabel)}
                    </button>

                    {order.isPaid === false && (
                      <button
                        disabled={isUpdating}
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (onPaymentCollected) {
                            setIsUpdating(true); await onPaymentCollected(order); setIsUpdating(false);
                          }
                        }}
                        onTouchEnd={async (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (isUpdating || !onPaymentCollected) return;
                            setIsUpdating(true); await onPaymentCollected(order); setIsUpdating(false);
                        }}
                        className="w-11 h-11 bg-white border-2 border-orange-600 rounded-xl shadow-sm flex items-center justify-center hover:bg-orange-50 shrink-0 relative active:scale-95 transition-all outline-none"
                      >
                        <img
                          src={`http://${window.location.hostname}:54321/storage/v1/object/public/Photos/cashregister.jpg`}
                          onError={(e) => {
                            e.target.style.display = 'none';
                            e.target.nextSibling.style.display = 'block';
                          }}
                          alt={tr("קופה")}
                          className="w-9 h-9 object-contain"
                        />
                        <div style={{ display: 'none' }} className="text-orange-600">
                          <CreditCard size={24} />
                        </div>
                        <span className="absolute -top-1.5 -right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-md ring-1 ring-white">
                          ₪{order.totalAmount?.toFixed(0)}
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
        {/* Station View: "Sent to Checker" button */}
        {isStationView && !isSentLane && !isHistory && !isReady && onStationDeliver && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              const orderId = order.originalOrderId || order.id;
              onStationDeliver(orderId, order.items || []);
            }}
            className="w-full mt-1 py-2.5 bg-emerald-500 text-white text-sm font-bold rounded-xl active:scale-[0.98] transition-all shadow-sm"
          >
            {tr("✅ יצא לצ׳קר")}
          </button>
        )}



      </div>
    </div>
  );
}, (prevProps, nextProps) => {
  return (
    prevProps.isReady === nextProps.isReady &&
    prevProps.isHistory === nextProps.isHistory &&
    prevProps.order.orderStatus === nextProps.order.orderStatus &&
    prevProps.order.isPaid === nextProps.order.isPaid &&
    prevProps.order.customerName === nextProps.order.customerName &&
    prevProps.order.customerPhone === nextProps.order.customerPhone &&
    prevProps.order.updated_at === nextProps.order.updated_at &&
    prevProps.order.type === nextProps.order.type &&
    prevProps.order.items?.length === nextProps.order.items?.length &&
    prevProps.order.items?.every((item, idx) => {
      const nextItem = nextProps.order.items[idx];
      return item.id === nextItem?.id &&
        item.item_status === nextItem?.item_status &&
        item.is_early_delivered === nextItem?.is_early_delivered &&
        item.early_delivered_at === nextItem?.early_delivered_at &&
        item.urgent_at === nextItem?.urgent_at;
    }) &&
    prevProps.isStationView === nextProps.isStationView &&
    prevProps.isSentLane === nextProps.isSentLane &&
    prevProps.hasUrgent === nextProps.hasUrgent &&
    // SMS status comparison
    (prevProps.getSmsStatus ? prevProps.getSmsStatus(prevProps.order.originalOrderId || prevProps.order.id) : null) ===
    (nextProps.getSmsStatus ? nextProps.getSmsStatus(nextProps.order.originalOrderId || nextProps.order.id) : null)
  );
});

OrderCard.displayName = 'OrderCard';
export default OrderCard;