import type { BomBaseUnit } from '@/types/chefPanel';

export interface InventoryUnitInfo {
  unit?: string | null;
  base_unit?: string | null;
  bom_base_unit?: BomBaseUnit | null;
  base_per_stock_unit?: number | null;
  weight_per_unit?: number | null;
  units_per_kg?: number | null;
  cost_per_unit?: number | null;
  price?: number | null;
}

const GRAM_UNITS = new Set(['g', 'gr', 'gram', 'grams', 'גרם', 'ג׳', "ג'"]);
const KG_UNITS = new Set(['kg', 'ק"ג', 'ק״ג', 'קג']);
const ML_UNITS = new Set(['ml', 'מ"ל', 'מ״ל', 'מל']);
const LITER_UNITS = new Set(['l', 'liter', 'liters', 'ליטר']);
const COUNT_UNITS = new Set(['unit', 'units', 'pcs', 'יח', 'יח׳', "יח'", 'יחידה', 'יחידות']);

function cleanUnit(raw?: string | null): string {
  return String(raw ?? '').trim().toLowerCase();
}

/**
 * Normalizes a free-text unit label into one of the three base dimensions ('g' | 'ml' | 'unit'),
 * or null if it is a package/unknown unit (e.g. 'חבילה', 'קרטון 2', 'קרטון 300', 'מארז').
 */
export function normalizeUnit(text?: string | null): BomBaseUnit | null {
  const u = cleanUnit(text);
  if (!u) return null;
  if (GRAM_UNITS.has(u) || KG_UNITS.has(u)) return 'g';
  if (ML_UNITS.has(u) || LITER_UNITS.has(u)) return 'ml';
  if (COUNT_UNITS.has(u)) return 'unit';
  return null;
}

/** Infers the best default BomBaseUnit ('g' | 'ml' | 'unit') for an inventory item. */
export function inferItemBaseUnit(item?: InventoryUnitInfo | null): BomBaseUnit | null {
  if (!item) return null;
  if (item.bom_base_unit === 'g' || item.bom_base_unit === 'ml' || item.bom_base_unit === 'unit') {
    return item.bom_base_unit;
  }
  return normalizeUnit(item.unit) || normalizeUnit(item.base_unit);
}

function directFactorFor(unitText: string, baseUnit: BomBaseUnit): number | null {
  if (baseUnit === 'g') {
    if (GRAM_UNITS.has(unitText)) return 1;
    if (KG_UNITS.has(unitText)) return 1000;
    return null;
  }
  if (baseUnit === 'ml') {
    if (ML_UNITS.has(unitText)) return 1;
    if (LITER_UNITS.has(unitText)) return 1000;
    return null;
  }
  if (baseUnit === 'unit') {
    if (COUNT_UNITS.has(unitText)) return 1;
    return null;
  }
  return null;
}

/**
 * Converts a BOM line quantity (in baseUnit) into stock units (inventory_items.current_stock).
 * Mirrors SQL public.to_stock_units(p_qty_base, p_base_unit, p_inventory_item_id).
 * Never converts ml <-> g. Returns null when conversion is unresolved.
 */
export function toStock(
  qtyBase: number,
  baseUnit: BomBaseUnit,
  inventoryItem?: InventoryUnitInfo | null,
): number | null {
  if (typeof qtyBase !== 'number' || !Number.isFinite(qtyBase) || qtyBase < 0) return null;
  if (baseUnit !== 'g' && baseUnit !== 'ml' && baseUnit !== 'unit') return null;
  if (!inventoryItem) return null;

  const uPrimary = cleanUnit(inventoryItem.unit) || cleanUnit(inventoryItem.base_unit);
  const uFallback = cleanUnit(inventoryItem.base_unit);
  const inferredDim = inventoryItem.bom_base_unit || normalizeUnit(inventoryItem.unit) || normalizeUnit(inventoryItem.base_unit);

  // 1. Explicit base_per_stock_unit override
  const bpsu = Number(inventoryItem.base_per_stock_unit);
  if (Number.isFinite(bpsu) && bpsu > 0) {
    if (inventoryItem.bom_base_unit) {
      if (inventoryItem.bom_base_unit !== baseUnit) return null;
      return qtyBase / bpsu;
    }
    if ((inferredDim === 'g' || inferredDim === 'ml') && inferredDim !== baseUnit) {
      return null;
    }
    return qtyBase / bpsu;
  }

  // 2. Direct unit inference from unit, then base_unit
  const f1 = uPrimary ? directFactorFor(uPrimary, baseUnit) : null;
  if (f1 !== null) return qtyBase / f1;

  if (uFallback && uFallback !== uPrimary) {
    const f2 = directFactorFor(uFallback, baseUnit);
    if (f2 !== null) return qtyBase / f2;
  }

  // 3. Weight fallbacks (grams only — never ml)
  if (baseUnit === 'g') {
    const wpu = Number(inventoryItem.weight_per_unit);
    if (Number.isFinite(wpu) && wpu > 0) {
      return qtyBase / wpu;
    }
    const upkg = Number(inventoryItem.units_per_kg);
    if (Number.isFinite(upkg) && upkg > 0) {
      return qtyBase / (1000 / upkg);
    }
  }

  return null;
}

export function formatNumberTrimmed(value: number, maxDecimals = 3): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(maxDecimals));
  return String(rounded);
}

const HE_UNIT_LABELS: Record<BomBaseUnit, string> = {
  g: 'גרם',
  ml: 'מ״ל',
  unit: 'יח׳',
};

/** Formats a base quantity in Hebrew with up to 3 decimals and trailing zeros stripped. */
export function formatQtyHe(
  qty: number,
  unit: BomBaseUnit | string,
  opts: { convertLargeToKg?: boolean } = {},
): string {
  const num = Number(qty);
  if (!Number.isFinite(num)) return `0 ${HE_UNIT_LABELS.g}`;

  if (opts.convertLargeToKg && unit === 'g' && num >= 1000) {
    return `${formatNumberTrimmed(num / 1000, 3)} ק״ג`;
  }
  if (opts.convertLargeToKg && unit === 'ml' && num >= 1000) {
    return `${formatNumberTrimmed(num / 1000, 3)} ליטר`;
  }

  const label = (HE_UNIT_LABELS as Record<string, string>)[unit] || String(unit || '');
  return `${formatNumberTrimmed(num, 3)} ${label}`.trim();
}

/**
 * Computes theoretical cost of a BOM line accounting for yield_percent and waste_percent.
 * Returns null if the stock conversion is unresolved.
 */
export function costOfLine(
  qtyBase: number,
  baseUnit: BomBaseUnit,
  inventoryItem?: InventoryUnitInfo | null,
  opts: { yieldPercent?: number | null; wastePercent?: number | null } = {},
): number | null {
  const yieldPct = opts.yieldPercent != null && opts.yieldPercent > 0 ? opts.yieldPercent : 100;
  const wastePct = opts.wastePercent != null && opts.wastePercent >= 0 ? opts.wastePercent : 0;
  const effectiveQty = (qtyBase / (yieldPct / 100)) * (1 + wastePct / 100);
  const stockQty = toStock(effectiveQty, baseUnit, inventoryItem);
  if (stockQty === null) return null;
  const unitCost = Number(inventoryItem?.cost_per_unit ?? inventoryItem?.price ?? 0);
  if (!Number.isFinite(unitCost)) return 0;
  return stockQty * unitCost;
}
