/**
 * Pure helpers for the mobile manager KDS overview (< 768px).
 * Thresholds match existing OrderCard aging logic (15m warn, 30m critical).
 * Station filtering matches the desktop KDS Checker / Kitchen / Bar split.
 */

export const KDS_MOBILE_BREAKPOINT_PX = 768;
/** Refined KDS mockup (Nov 28 2026): 06:45 = מתעכב, 11:20 = מאחר. */
export const KDS_WAIT_WARN_MINUTES = 5;
export const KDS_WAIT_CRITICAL_MINUTES = 10;
export const KDS_STATION_STORAGE_KEY = 'kds_station_view';
export const KDS_CHECKER_STATION = 'Checker';

/** Visual tokens from /workspace/icaffeos-design/refined-kds.png and refined-kds.html */
export const KDS_FACELIFT = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surface2: '#F1F5F9',
  border: '#E2E8F0',
  text: '#0F172A',
  text2: '#334155',
  muted: '#64748B',
  accent: '#F97316',
  ink: '#0F172A',
  ok: '#2563EB',
  warn: '#D97706',
  late: '#DC2626',
  ready: '#16A34A',
  readySoft: '#F0FDF4',
  lateBorder: '#FCA5A5',
  moreBg: '#EEF2F7',
  radiusSm: '8px',
  radius: '12px',
  radiusLg: '16px',
  radiusXl: '24px',
  shadow: '0 1px 2px rgba(15,23,42,.05), 0 1px 3px rgba(15,23,42,.07)',
  cardWidth: 310,
  cardHeight: 368,
};

export const STATION_LABELS = {
  Checker: 'צ׳קר',
  Kitchen: 'מטבח',
  Bar: 'בר',
};

export const WAIT_TONE_CLASSES = {
  ok: 'bg-white border-[#E2E8F0] text-[#2563EB]',
  warn: 'bg-white border-amber-300 text-[#D97706]',
  late: 'bg-white border-[#FCA5A5] text-[#DC2626]',
  ready: 'bg-white border-[#E2E8F0] text-[#16A34A]',
  // backward-compatible aliases
  green: 'bg-white border-[#E2E8F0] text-[#2563EB]',
  orange: 'bg-white border-amber-300 text-[#D97706]',
  red: 'bg-white border-[#FCA5A5] text-[#DC2626]',
};

export const KDS_WAIT_STATE_META = {
  ok: { color: '#2563EB', label: 'בזמן', tone: 'ok' },
  warn: { color: '#D97706', label: 'מתעכב', tone: 'warn' },
  late: { color: '#DC2626', label: 'מאחר', tone: 'late' },
  ready: { color: '#16A34A', label: 'מוכן', tone: 'ready' },
};

const SOURCE_LABELS = {
  counter: 'דלפק',
  'דלפק': 'דלפק',
  dine_in: 'דלפק',
  dinein: 'דלפק',
  pos: 'דלפק',
  takeaway: 'טייק אווי',
  take_away: 'טייק אווי',
  'take-away': 'טייק אווי',
  'טייק אווי': 'טייק אווי',
  'טייקאווי': 'טייק אווי',
  delivery: 'משלוח',
  'משלוח': 'משלוח',
  pickup: 'איסוף',
  collect: 'איסוף',
  'איסוף': 'איסוף',
};

export function getOrderSourceLabel(order) {
  const raw = order?.source || order?.fulfillment_type || order?.order_type || order?.service_type || order?.channel || '';
  const key = String(raw).trim();
  if (!key) return '';
  return SOURCE_LABELS[key] || SOURCE_LABELS[key.toLowerCase()] || key;
}

export function getKdsWaitState(minutes, { isReady = false } = {}, opts = {}) {
  if (isReady) return 'ready';
  const warn = opts.warnMinutes ?? KDS_WAIT_WARN_MINUTES;
  const critical = opts.criticalMinutes ?? KDS_WAIT_CRITICAL_MINUTES;
  if (minutes >= critical) return 'late';
  if (minutes >= warn) return 'warn';
  return 'ok';
}

export function getStationLabel(station) {
  if (!station) return STATION_LABELS.Checker;
  return STATION_LABELS[station] || station;
}

export function isCheckerStation(stationView) {
  return !stationView || stationView === KDS_CHECKER_STATION;
}

export function readStoredStationView(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    return storage?.getItem(KDS_STATION_STORAGE_KEY) || KDS_CHECKER_STATION;
  } catch {
    return KDS_CHECKER_STATION;
  }
}

export function persistStationView(station, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  try {
    storage?.setItem(KDS_STATION_STORAGE_KEY, station);
  } catch {
    /* ignore quota / private mode */
  }
  return station;
}

export function resolveStationView(stationView, availableStations = []) {
  if (stationView && (availableStations.length === 0 || availableStations.includes(stationView))) {
    return stationView;
  }
  return availableStations.includes(KDS_CHECKER_STATION)
    ? KDS_CHECKER_STATION
    : (availableStations[0] || KDS_CHECKER_STATION);
}

export function itemBelongsToStation(item, stationView) {
  if (isCheckerStation(stationView)) return true;
  const areas = String(item?.production_area || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return areas.includes(stationView);
}

export function filterOrdersByStation(orders = [], stationView) {
  if (isCheckerStation(stationView)) return orders;
  return orders
    .map((order) => ({
      ...order,
      items: (order.items || []).filter((item) => itemBelongsToStation(item, stationView)),
    }))
    .filter((order) => (order.items || []).length > 0);
}

function isItemSentOrReady(item) {
  if (item?.is_early_delivered || item?.early_delivered_at) return true;
  const status = String(item?.status || item?.item_status || '').toLowerCase();
  return ['ready', 'completed', 'shipped', 'delivered'].includes(status);
}

/**
 * Split active orders into the two manager-overview zones, filtered by station.
 * Checker: currentOrders → בהכנה, completedOrders → מוכן למסירה.
 * Station: items still in prep stay in בהכנה; early-delivered / ready items go to מוכן למסירה.
 * An order may appear in both zones when only some of its station items are ready.
 */
export function splitOrdersByZone({ currentOrders = [], completedOrders = [], stationView } = {}) {
  if (isCheckerStation(stationView)) {
    return {
      preparing: filterOrdersByStation(currentOrders, stationView),
      ready: filterOrdersByStation(completedOrders, stationView),
    };
  }

  const preparing = [];
  const ready = [];

  const pushSplit = (order, target, items) => {
    if (!items.length) return;
    target.push({ ...order, items });
  };

  for (const order of filterOrdersByStation(currentOrders, stationView)) {
    const items = order.items || [];
    pushSplit(order, preparing, items.filter((item) => !isItemSentOrReady(item)));
    pushSplit(order, ready, items.filter((item) => isItemSentOrReady(item)));
  }

  for (const order of filterOrdersByStation(completedOrders, stationView)) {
    ready.push(order);
  }

  return { preparing, ready };
}

export function getWaitMinutes(createdAt, now = Date.now()) {
  if (!createdAt) return 0;
  const start = new Date(createdAt).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.floor((now - start) / 60000));
}

export function getWaitSeconds(createdAt, now = Date.now()) {
  if (!createdAt) return 0;
  const start = new Date(createdAt).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.floor((now - start) / 1000));
}

export function formatElapsedTimer(totalSeconds) {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const seconds = secs % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

export function getWaitTone(
  minutes,
  { warnMinutes = KDS_WAIT_WARN_MINUTES, criticalMinutes = KDS_WAIT_CRITICAL_MINUTES, isReady = false } = {},
) {
  return getKdsWaitState(minutes, { isReady }, { warnMinutes, criticalMinutes });
}

export function waitToneClasses(tone) {
  return WAIT_TONE_CLASSES[tone] || WAIT_TONE_CLASSES.green;
}

export function getItemCount(order) {
  return (order?.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
}

export function flattenItemIds(order) {
  const ids = [];
  for (const item of order?.items || []) {
    if (Array.isArray(item.ids) && item.ids.length) {
      item.ids.forEach((id) => id && ids.push(id));
    } else if (item.id) {
      ids.push(item.id);
    }
  }
  return ids;
}

export function getOrderDisplayNumber(order) {
  const raw = order?.orderNumber || order?.order_number || '';
  const text = String(raw);
  if (!text) return '';
  return text.startsWith('#') ? text : `#${text}`;
}

export function getCustomerName(order) {
  return order?.customerName || order?.customer_name || '';
}

function asNoteText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  return String(value.text || value.name || value.notes || '').trim();
}

export function collectOrderNotes(order) {
  const notes = [];
  const seen = new Set();
  const add = (value) => {
    const text = asNoteText(value);
    if (!text || seen.has(text)) return;
    seen.add(text);
    notes.push(text);
  };

  add(order?.notes);
  add(order?.comment);
  add(order?.special_instructions);
  add(order?.kitchen_notes);
  add(order?.order_notes);

  for (const item of order?.items || []) {
    add(item.notes);
    for (const mod of item.modifiers || item.mods || []) {
      if (mod && (mod.isNote || mod.is_note)) add(mod);
    }
  }
  return notes;
}

export function canAdvanceStage({ readOnly = true, allowAdvance = false } = {}) {
  return allowAdvance === true && readOnly !== true;
}

/**
 * Decide which existing KDS action should run when a manager advances a stage.
 * Does not perform the write — the caller invokes the matching hook function.
 */
export function getAdvanceAction({ zone, stationView, order } = {}) {
  const orderId = order?.originalOrderId || order?.id;
  const itemIds = flattenItemIds(order);
  const currentStatus = order?.orderStatus || order?.status || (zone === 'ready' ? 'ready' : 'in_progress');
  const checker = isCheckerStation(stationView);

  if (zone === 'preparing') {
    if (checker || itemIds.length === 0) {
      return { type: 'orderStatus', orderId, currentStatus, nextStage: 'ready' };
    }
    return { type: 'readyItems', orderId, itemIds, nextStage: 'ready' };
  }

  if (checker || itemIds.length === 0) {
    return { type: 'orderStatus', orderId, currentStatus: currentStatus || 'ready', nextStage: 'delivered' };
  }
  return { type: 'deliverItems', orderId, itemIds, nextStage: 'delivered' };
}

export async function applyAdvanceAction(action, handlers = {}) {
  if (!action || !canAdvanceStage({ readOnly: handlers.readOnly, allowAdvance: handlers.allowAdvance })) {
    return { ok: false, reason: 'gated' };
  }
  const { onOrderStatusUpdate, onReadyItems, onDeliverItems } = handlers;
  if (action.type === 'readyItems' && onReadyItems) {
    await onReadyItems(action.orderId, action.itemIds);
    return { ok: true };
  }
  if (action.type === 'deliverItems' && onDeliverItems) {
    await onDeliverItems(action.orderId, action.itemIds);
    return { ok: true };
  }
  if (onOrderStatusUpdate) {
    await onOrderStatusUpdate(action.orderId, action.currentStatus);
    return { ok: true };
  }
  return { ok: false, reason: 'missing-handler' };
}
