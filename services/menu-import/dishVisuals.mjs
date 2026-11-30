import crypto from 'node:crypto';
import { buildImagePrompt, buildWorkflow, IMAGE_SIZES } from './images.mjs';

const SURFACES = {
  stainless: 'on a clean brushed stainless-steel kitchen counter',
  wood: 'on a clean light oak wood board',
};

export const clipVisualText = (s, maxLen = 120) =>
  String(s || '')
    .replace(/[\u0000-\u001f"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);

export function gridFor(n) {
  const count = Number(n);
  if (!Number.isInteger(count) || count < 1 || count > 12) {
    throw Object.assign(new Error('invalid_component_count'), { code: 'bad_request' });
  }
  if (count === 1) return { cols: 1, rows: 1 };
  if (count === 2) return { cols: 2, rows: 1 };
  if (count === 3) return { cols: 3, rows: 1 };
  if (count === 4) return { cols: 2, rows: 2 };
  if (count <= 6) return { cols: 3, rows: 2 };
  if (count <= 9) return { cols: 3, rows: 3 };
  return { cols: 4, rows: 3 };
}

export function buildKnollingPrompt({ dishEn, ingredients = [], surface = 'stainless', cols, rows, extra = '' }) {
  const list = Array.isArray(ingredients) ? ingredients.slice(0, 12) : [];
  const count = Math.max(1, list.length);
  const grid = cols && rows ? { cols, rows } : gridFor(count);
  const surfaceText = SURFACES[surface] || SURFACES.stainless;
  const dish = clipVisualText(dishEn, 80) || 'cafe dish';

  const itemsText = list
    .map((ing, idx) => {
      const hint = clipVisualText(ing?.visualHintEn || ing?.nameEn || `ingredient ${idx + 1}`, 90);
      return `${idx + 1}. exactly one single group or small bowl of ${hint}`;
    })
    .join('; ');

  const extraClip = clipVisualText(extra, 140);
  const parts = [
    `Top-down overhead knolling flat lay photograph of the deconstructed components of ${dish}`,
    `containing exactly ${count} separate components arranged one per cell in an invisible ${grid.cols}x${grid.rows} grid with generous even spacing`,
    `read in order left-to-right then top-to-bottom: ${itemsText || '1. exactly one single main component'}`,
    `each ingredient appears exactly once, a single group per item, no duplicates, no repeated items, no repeated bowls, no item placed inside another item's bowl, nothing overlapping, nothing touching the edges`,
    `each component in its own plain neutral bowl or directly on the surface, ${surfaceText}`,
    `soft even diffused daylight, no harsh shadows, sharp focus, high detail, food styling, no duplicate items, no extra components, no text, no labels, no people, no hands, no logos`,
  ];
  if (extraClip) parts.splice(4, 0, extraClip);
  return parts.join(', ');
}

export function buildPanPrompt({ ingredientEn, extra = '' }) {
  const ing = clipVisualText(ingredientEn, 90) || 'fresh culinary ingredient';
  const extraClip = clipVisualText(extra, 140);
  const parts = [
    `top-down photo of a single stainless steel gastronorm pan filled with ${ing}`,
    'pan fills the frame',
    'plain brushed stainless kitchen prep counter',
    'soft even daylight, sharp focus, high detail',
    'plain, no text, no labels, no people, no hands, no utensils',
  ];
  if (extraClip) parts.splice(2, 0, extraClip);
  return parts.join(', ');
}

export function buildPlatedPrompt({ dishEn, platedEn = '', style = 'studio', extra = '' }) {
  const phrase = clipVisualText(platedEn || dishEn, 80) || 'cafe dish';
  return buildImagePrompt({
    phrase,
    style: ['studio', 'plain', 'rustic'].includes(style) ? style : 'studio',
    extra: clipVisualText(extra, 160),
  });
}

export function computeWorkflowHash(workflow) {
  return crypto.createHash('sha256').update(JSON.stringify(workflow)).digest('hex');
}

export function prepareDishVisualJob(body = {}) {
  const kind = body.kind;
  if (kind !== 'knolling' && kind !== 'plated' && kind !== 'pan') {
    throw Object.assign(new Error('invalid_kind'), { code: 'bad_request' });
  }

  const defaultSize = kind === 'knolling' ? '4:3' : '1:1';
  const size = body.size == null ? defaultSize : String(body.size);
  if (!IMAGE_SIZES[size]) {
    throw Object.assign(new Error('invalid_size'), { code: 'bad_request' });
  }

  const [width, height] = IMAGE_SIZES[size];
  const seed = Number.isInteger(body.seed) ? body.seed : crypto.randomInt(1, 2 ** 31);

  let prompt;
  let grid = null;
  if (kind === 'knolling') {
    const ingredients = Array.isArray(body.ingredients) ? body.ingredients : [];
    if (ingredients.length < 1 || ingredients.length > 12) {
      throw Object.assign(new Error('ingredients_count'), { code: 'bad_request' });
    }
    grid = gridFor(ingredients.length);
    prompt = buildKnollingPrompt({
      dishEn: body.dishEn || body.dishNameEn || body.nameEn || 'cafe dish',
      ingredients,
      surface: body.surface === 'wood' ? 'wood' : 'stainless',
      cols: grid.cols,
      rows: grid.rows,
      extra: body.extra || '',
    });
  } else if (kind === 'pan') {
    const ingredientEn = clipVisualText(body.ingredientEn || body.visualHintEn || body.nameEn || '', 90);
    if (!ingredientEn) {
      throw Object.assign(new Error('missing_ingredient_name'), { code: 'bad_request' });
    }
    prompt = buildPanPrompt({
      ingredientEn,
      extra: body.extra || '',
    });
  } else {
    const dishEn = clipVisualText(body.dishEn || body.dishNameEn || body.nameEn || '', 80);
    const platedEn = clipVisualText(body.platedEn || '', 80);
    if (!dishEn && !platedEn) {
      throw Object.assign(new Error('missing_dish_name'), { code: 'bad_request' });
    }
    prompt = buildPlatedPrompt({
      dishEn,
      platedEn,
      style: body.style || 'studio',
      extra: body.extra || '',
    });
  }

  const wf = buildWorkflow({ prompt, width, height, steps: 4, seed });
  const workflowHash = computeWorkflowHash(wf);
  return { kind, size, width, height, seed, prompt, workflowHash, grid };
}
