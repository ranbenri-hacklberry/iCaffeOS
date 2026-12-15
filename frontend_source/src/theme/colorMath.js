/**
 * Pure colour helpers for the business theme (no DOM, no React) — shared by the app, the tests and the MCP helper.
 * WCAG 2.x relative-luminance contrast. All inputs/outputs are '#rrggbb' hex unless noted.
 */
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHex(v) { return typeof v === 'string' && HEX.test(v.trim()); }

/** '#abc' | 'abc' | '#aabbcc' -> '#aabbcc' (lower-case) or null */
export function normHex(v) {
  if (typeof v !== 'string') return null;
  const m = HEX.exec(v.trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return `#${h}`;
}

export function hexToRgb(hex) {
  const h = normHex(hex);
  if (!h) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

const to2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const rgbToHex = ([r, g, b]) => `#${to2(r)}${to2(g)}${to2(b)}`;
/** '#f97316' -> '249 115 22' (the form Tailwind's rgb(var(--x) / <alpha-value>) needs) */
export function hexToTriplet(hex) { const c = hexToRgb(hex); return c ? c.join(' ') : '0 0 0'; }

/** Linear mix: t=0 -> a, t=1 -> b */
export function mix(a, b, t) {
  const x = hexToRgb(a); const y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t));
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const la = luminance(a); const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export const AA_TEXT = 4.5;
export const AA_LARGE = 3;

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2; let h = 0; let s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

export function hslToRgb([h, s, l]) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

export const hexToHsl = (hex) => rgbToHsl(hexToRgb(hex));
export const hslToHex = (hsl) => rgbToHex(hslToRgb(hsl));

/** Hue distance in degrees (0..180) between two hex colours; null if one is (almost) grey. */
export function hueDistance(a, b) {
  const [ha, sa] = hexToHsl(a); const [hb, sb] = hexToHsl(b);
  if (sa < 0.12 || sb < 0.12) return null;
  const d = Math.abs(ha - hb) % 360;
  return d > 180 ? 360 - d : d;
}
