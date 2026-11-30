export type BomBaseUnit = 'g' | 'ml' | 'unit';
export type VisualKind = 'knolling' | 'plated';
export type VisualSurface = 'stainless' | 'wood';
export type LabelSide = 'start' | 'end' | 'top' | 'bottom';
export type AnchorPlacement = 'manual' | 'grid' | 'auto';
export type RecipeSource = 'manual' | 'byo_ai' | 'master_push';

export interface DishVisualAnchor {
  id?: string;
  visual_id?: string;
  recipe_ingredient_id: number;
  x: number;
  y: number;
  label_side: LabelSide;
  placement?: AnchorPlacement;
  hidden: boolean;
}

export interface VisualRef {
  id: string;
  image_url: string;
  width: number | null;
  height: number | null;
  layout: 'grid' | 'free';
  grid_cols: number | null;
  grid_rows: number | null;
  surface?: VisualSurface | null;
  anchors: DishVisualAnchor[];
}

export interface BomIngredientLine {
  id: number | string;
  inventory_item_id: number;
  name: string;
  display_name_he: string;
  qty_base: number;
  base_unit: BomBaseUnit;
  quantity_used?: number;
  unit_of_measure?: string;
  yield_percent: number | null;
  waste_percent: number | null;
  is_optional: boolean;
  sort_order: number;
  prep_note: string | null;
  cost_per_unit?: number;
  isNew?: boolean;
}

export interface RecipeStep {
  id?: string;
  phase: 'prep' | 'assembly';
  step_order: number;
  title: string;
  instruction: string;
  quantity_grams: number | null;
  duration_seconds: number | null;
}
