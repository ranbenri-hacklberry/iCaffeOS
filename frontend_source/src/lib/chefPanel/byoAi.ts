import { z } from 'zod';

export const BYO_AI_SCHEMA_VERSION = 'icaffeos.chef_dish.v1' as const;
export const MAX_BYO_AI_PAYLOAD_BYTES = 64 * 1024;
export const MAX_INVENTORY_PROMPT_NAMES = 300;

function stripControlChars(s: string): string {
  // Keep normal tabs/newlines out of single-line fields; remove ASCII control chars 0x00..0x1F and 0x7F
  return s.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

const cleanString = (minLen: number, maxLen: number) =>
  z.preprocess(
    (val) => (typeof val === 'string' ? stripControlChars(val) : val),
    z.string()
      .min(minLen, `נדרש טקסט באורך ${minLen} תווים לפחות`)
      .max(maxLen, `אורך מרבי מותר הוא ${maxLen} תווים`)
  );

const optionalCleanString = (maxLen: number) =>
  z.preprocess(
    (val) => (val == null ? undefined : typeof val === 'string' ? stripControlChars(val) : val),
    z.string().max(maxLen, `אורך מרבי מותר הוא ${maxLen} תווים`).optional()
  );

const UnitSchema = z.enum(['g', 'ml', 'unit']);

const RawIngredientSchema = z
  .object({
    name_he: cleanString(1, 80),
    name_en: cleanString(1, 80),
    quantity: z.union([z.number(), z.string()]),
    unit: UnitSchema,
    yield_percent: z.number().gt(0, 'תפוקה חייבת להיות גדולה מ-0').lte(100, 'תפוקה עד 100%').optional().default(100),
    is_optional: z.boolean().optional().default(false),
    prep_note: optionalCleanString(120),
    visual_hint_en: cleanString(1, 160),
  })
  .strict();

const IngredientSchema = RawIngredientSchema.superRefine((val, ctx) => {
  const raw = val.quantity;
  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const m = /^([+-]?\d+(?:\.\d+)?)\s*(g|gr|gram|grams|ml|unit|units|גרם|מ"ל|מ״ל|יח׳|יח)?$/i.exec(trimmed);
    if (!m) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['quantity'], message: 'כמות חייבת להיות מספר תקין' });
      return;
    }
    const suffix = (m[2] || '').toLowerCase();
    if (suffix) {
      const suffixUnit =
        ['g', 'gr', 'gram', 'grams', 'גרם'].includes(suffix)
          ? 'g'
          : ['ml', 'מ"ל', 'מ״ל'].includes(suffix)
            ? 'ml'
            : 'unit';
      if (suffixUnit !== val.unit) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['quantity'],
          message: `היחידה במחרוזת ("${suffix}") אינה תואמת לשדה unit ("${val.unit}")`,
        });
        return;
      }
    }
    num = Number(m[1]);
  } else {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['quantity'], message: 'כמות חייבת להיות מספר' });
    return;
  }

  if (!Number.isFinite(num) || num <= 0 || num > 5000) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['quantity'],
      message: 'כמות חייבת להיות גדולה מ-0 ועד 5000',
    });
  }
}).transform((val) => {
  const num =
    typeof val.quantity === 'number'
      ? val.quantity
      : Number(/^([+-]?\d+(?:\.\d+)?)/.exec(String(val.quantity).trim())![1]);
  return {
    ...val,
    quantity: Number(num.toFixed(1)),
  };
});

const PrepStepSchema = z
  .object({
    phase: z.enum(['prep', 'assembly']),
    order: z.number().int().min(1).max(100),
    title: optionalCleanString(60).default(''),
    instruction: cleanString(1, 400),
    quantity_grams: z.number().min(0).max(5000).nullable().optional(),
    duration_seconds: z.number().int().min(0).max(86400).nullable().optional(),
  })
  .strict();

export const ChefDishImportV1 = z
  .object({
    schema: z.literal(BYO_AI_SCHEMA_VERSION, {
      errorMap: () => ({ message: `schema חייב להיות "${BYO_AI_SCHEMA_VERSION}"` }),
    }),
    dish_name_he: cleanString(1, 80),
    dish_name_en: cleanString(1, 80),
    category: optionalCleanString(80),
    yield_portions: z.number().positive().max(100).optional().default(1),
    ingredients: z
      .array(IngredientSchema)
      .min(1, 'נדרש לפחות רכיב אחד')
      .max(30, 'מותר עד 30 רכיבים למנה'),
    prep_steps: z.array(PrepStepSchema).max(30, 'מותר עד 30 שלבי הכנה').optional().default([]),
    allergens: z.array(cleanString(1, 40)).max(20).optional().default([]),
    visual_prompt_en: z
      .object({
        knolling: cleanString(1, 1000),
        plated: cleanString(1, 1000),
      })
      .strict(),
  })
  .strict();

export type ChefDishImportV1Type = z.infer<typeof ChefDishImportV1>;

export interface TemplateContext {
  dishName?: string | null;
  category?: string | null;
  inventoryNames?: string[];
}

export function buildChefAiTemplate(ctx: TemplateContext = {}): string {
  const dishName = stripControlChars(String(ctx.dishName || '')) || '(new dish)';
  const category = stripControlChars(String(ctx.category || '')) || '-';
  const names = (ctx.inventoryNames || [])
    .map((n) => stripControlChars(String(n || '')))
    .filter(Boolean)
    .slice(0, MAX_INVENTORY_PROMPT_NAMES);
  const inventoryStr = names.length > 0 ? names.join(', ') : '-';

  return `You are a professional chef assistant for a café kitchen. Return ONE JSON object and nothing else —
no markdown, no comments, no explanations.

Dish: ${dishName}   Category: ${category}   Portions: 1

Rules:
- "schema" must be "icaffeos.chef_dish.v1".
- Quantities are for ONE portion, as served (after cooking), in "g" for solids, "ml" for liquids,
  "unit" only for countable items (egg, bun, slice). Use numbers, not strings. Up to 1 decimal place.
- Use Hebrew ingredient names a café cook would recognise. Prefer names from this list when the
  ingredient exists in our inventory (exact spelling): ${inventoryStr}
- If a raw-to-cooked loss matters, set "yield_percent" (e.g. 85 for onions sautéed), else 100.
- prep_steps: short imperative Hebrew instructions; phase "prep" for mise en place, "assembly" for
  plating at the pass. Put the grams in "quantity_grams" when a step uses one ingredient.
- visual_prompt_en.knolling: an English description for a top-down knolling photo where EVERY
  ingredient from the list appears once, separately, in its own spot, in the same order as the
  ingredients array, each in a small neutral bowl or directly on the surface, nothing overlapping.
- visual_prompt_en.plated: an English description of the finished plated dish.
- Do not invent brand names, prices, nutrition values or allergens you are not sure about.

JSON shape:
{"schema":"icaffeos.chef_dish.v1","dish_name_he":"","dish_name_en":"","category":"",
 "yield_portions":1,
 "ingredients":[{"name_he":"","name_en":"","quantity":0,"unit":"g","yield_percent":100,
                 "is_optional":false,"prep_note":"","visual_hint_en":""}],
 "prep_steps":[{"phase":"prep","order":1,"title":"","instruction":"","quantity_grams":0,
                "duration_seconds":0}],
 "allergens":[],
 "visual_prompt_en":{"knolling":"","plated":""}}`;
}

/** Extracts the first balanced JSON object from raw LLM output (supports markdown fences or prose). */
export function extractFirstJsonObject(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;

  let start = -1;
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start !== -1) {
          return text.slice(start, i + 1);
        }
      }
    }
  }
  return null;
}

export interface ParsedDishImportResult {
  ok: boolean;
  data?: ChefDishImportV1Type;
  errors?: Array<{ path: string; message: string }>;
}

function translateZodIssue(issue: z.ZodIssue): string {
  if (issue.code === 'unrecognized_keys') {
    return `שדה לא מוכר לא מורשה: ${issue.keys.join(', ')}`;
  }
  if (issue.code === 'invalid_type') {
    if (issue.received === 'undefined') return 'שדה חובה חסר';
    return `סוג ערך שגוי (נדרש ${issue.expected}, התקבל ${issue.received})`;
  }
  if (issue.code === 'invalid_enum_value') {
    return `ערך לא חוקי. ערכים מותרים: ${issue.options.join(', ')}`;
  }
  return issue.message || 'ערך לא תקין';
}

export function parseChefDishImport(raw: string): ParsedDishImportResult {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, errors: [{ path: '$', message: 'הטקסט שהודבק ריק' }] };
  }
  const byteSize = new TextEncoder().encode(raw).length;
  if (byteSize > MAX_BYO_AI_PAYLOAD_BYTES) {
    return { ok: false, errors: [{ path: '$', message: 'גודל הקובץ חורג ממגבלת 64KB' }] };
  }

  const jsonStr = extractFirstJsonObject(raw);
  if (!jsonStr) {
    return { ok: false, errors: [{ path: '$', message: 'לא נמצא אובייקט JSON תקין בטקסט' }] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch (err: any) {
    return { ok: false, errors: [{ path: '$', message: `שגיאת תחביר ב-JSON: ${err?.message || 'לא תקין'}` }] };
  }

  const res = ChefDishImportV1.safeParse(parsed);
  if (!res.success) {
    return {
      ok: false,
      errors: res.error.issues.map((issue) => ({
        path: issue.path.length ? issue.path.join('.') : '$',
        message: translateZodIssue(issue),
      })),
    };
  }

  return { ok: true, data: res.data };
}
