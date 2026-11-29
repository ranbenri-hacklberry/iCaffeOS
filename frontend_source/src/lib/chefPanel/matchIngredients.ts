import { inferItemBaseUnit } from '@/lib/bom/units';
import type { BomBaseUnit } from '@/types/chefPanel';

const FINAL_LETTER_MAP: Record<string, string> = {
  ך: 'כ',
  ם: 'מ',
  ן: 'נ',
  ף: 'פ',
  ץ: 'צ',
};

export function normalizeIngredientName(input?: string | null): string {
  if (!input) return '';
  let s = String(input)
    // Strip Hebrew niqqud and cantillation marks
    .replace(/[\u0591-\u05C7]/g, '')
    // Unify geresh/gershayim variants
    .replace(/[׳'״"]/g, '')
    // Replace punctuation with spaces
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .toLowerCase();

  // Normalize Hebrew final letters
  s = s.replace(/[ךםןףץ]/g, (ch) => FINAL_LETTER_MAP[ch] || ch);
  return s.replace(/\s+/g, ' ').trim();
}

function bigrams(str: string): string[] {
  const s = str.replace(/\s+/g, '');
  if (s.length < 2) return s ? [s] : [];
  const res: string[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    res.push(s.slice(i, i + 2));
  }
  return res;
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const bgA = bigrams(a);
  const bgB = bigrams(b);
  if (!bgA.length || !bgB.length) return 0;
  const counts = new Map<string, number>();
  for (const x of bgA) counts.set(x, (counts.get(x) || 0) + 1);
  let matches = 0;
  for (const y of bgB) {
    const c = counts.get(y) || 0;
    if (c > 0) {
      matches++;
      counts.set(y, c - 1);
    }
  }
  return (2 * matches) / (bgA.length + bgB.length);
}

function tokenJaccard(a: string, b: string): number {
  const tA = new Set(a.split(' ').filter(Boolean));
  const tB = new Set(b.split(' ').filter(Boolean));
  if (!tA.size || !tB.size) return 0;
  let inter = 0;
  for (const t of tA) {
    if (tB.has(t)) inter++;
  }
  const union = tA.size + tB.size - inter;
  return union === 0 ? 0 : inter / union;
}

export interface InventoryCandidateItem {
  id: number;
  name: string;
  unit?: string | null;
  base_unit?: string | null;
  bom_base_unit?: BomBaseUnit | null;
  base_per_stock_unit?: number | null;
  weight_per_unit?: number | null;
  units_per_kg?: number | null;
  cost_per_unit?: number | null;
}

export interface ImportedIngredientLine {
  name_he: string;
  name_en?: string;
  quantity: number;
  unit: BomBaseUnit;
  yield_percent?: number;
  is_optional?: boolean;
  prep_note?: string;
  visual_hint_en?: string;
}

export interface MatchCandidate {
  item: InventoryCandidateItem;
  score: number;
  unitCompatible: boolean;
}

export interface IngredientMatchResult {
  line: ImportedIngredientLine;
  status: 'matched' | 'ambiguous' | 'unmatched';
  bestItem: InventoryCandidateItem | null;
  bestScore: number;
  candidates: MatchCandidate[];
}

const ALIAS_STORAGE_PREFIX = 'icaffeos_chef_ing_alias_';

export function loadSavedAliases(businessId?: string | null): Record<string, number> {
  if (typeof localStorage === 'undefined' || !businessId) return {};
  try {
    const raw = localStorage.getItem(`${ALIAS_STORAGE_PREFIX}${businessId}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveIngredientAlias(businessId: string | null | undefined, nameHe: string, inventoryItemId: number): void {
  if (typeof localStorage === 'undefined' || !businessId || !nameHe || !inventoryItemId) return;
  try {
    const cur = loadSavedAliases(businessId);
    cur[normalizeIngredientName(nameHe)] = Number(inventoryItemId);
    localStorage.setItem(`${ALIAS_STORAGE_PREFIX}${businessId}`, JSON.stringify(cur));
  } catch {
    // ignore storage errors
  }
}

export function isUnitCompatible(lineUnit: BomBaseUnit, invItem: InventoryCandidateItem): boolean {
  const itemDim = inferItemBaseUnit(invItem);
  if (!itemDim) {
    // Package units with explicit base_per_stock_unit or grams fallback via weight_per_unit
    if (invItem.base_per_stock_unit && Number(invItem.base_per_stock_unit) > 0) return true;
    if (lineUnit === 'g' && (Number(invItem.weight_per_unit) > 0 || Number(invItem.units_per_kg) > 0)) return true;
    return false;
  }
  if (itemDim === lineUnit) return true;
  if (lineUnit === 'g' && itemDim === 'unit' && (Number(invItem.weight_per_unit) > 0 || Number(invItem.units_per_kg) > 0)) {
    return true;
  }
  return false;
}

export function matchImportedIngredients(
  lines: ImportedIngredientLine[],
  inventory: InventoryCandidateItem[],
  aliases: Record<string, number> = {},
): IngredientMatchResult[] {
  return (lines || []).map((line) => {
    const rawHe = String(line.name_he || '').trim();
    const normHe = normalizeIngredientName(rawHe);
    const normEn = normalizeIngredientName(line.name_en);

    // Check alias table first
    const aliasTargetId = aliases[normHe] ?? aliases[rawHe];

    const scored: MatchCandidate[] = [];
    for (const item of inventory || []) {
      const unitCompatible = isUnitCompatible(line.unit, item);
      const itemRaw = String(item.name || '').trim();
      const itemNorm = normalizeIngredientName(itemRaw);

      let score = 0;
      if (itemRaw === rawHe) {
        score = 1.0;
      } else if (itemNorm && (itemNorm === normHe || (normEn && itemNorm === normEn))) {
        score = 0.95;
      } else if (aliasTargetId && Number(item.id) === Number(aliasTargetId)) {
        score = 0.95;
      } else {
        const dice = Math.max(diceSimilarity(normHe, itemNorm), normEn ? diceSimilarity(normEn, itemNorm) : 0);
        const jacc = Math.max(tokenJaccard(normHe, itemNorm), normEn ? tokenJaccard(normEn, itemNorm) : 0);
        score = Math.max(dice, jacc);
      }

      if (score >= 0.6) {
        scored.push({ item, score: Number(score.toFixed(3)), unitCompatible });
      }
    }

    scored.sort((a, b) => {
      if (a.unitCompatible !== b.unitCompatible) return a.unitCompatible ? -1 : 1;
      return b.score - a.score;
    });

    const top3 = scored.slice(0, 3);
    const compatHigh = scored.filter((c) => c.unitCompatible && c.score >= 0.9);

    if (compatHigh.length === 1) {
      return {
        line,
        status: 'matched',
        bestItem: compatHigh[0].item,
        bestScore: compatHigh[0].score,
        candidates: top3,
      };
    }

    if (top3.length > 0) {
      return {
        line,
        status: 'ambiguous',
        bestItem: top3[0].unitCompatible ? top3[0].item : null,
        bestScore: top3[0].score,
        candidates: top3,
      };
    }

    return {
      line,
      status: 'unmatched',
      bestItem: null,
      bestScore: 0,
      candidates: [],
    };
  });
}
