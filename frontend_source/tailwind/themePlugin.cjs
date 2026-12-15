/**
 * Business-theme neutrals for the whole app WITHOUT rewriting ~17,000 hardcoded Tailwind classes.
 *
 * The app is built from `bg-white / bg-slate-50 / text-slate-900 / border-slate-200 …`. This plugin re-points exactly
 * those utilities (bg / text / border / divide, every variant: hover, focus, md:, group-hover …, and /NN opacity forms)
 * at CSS variables set by src/theme (tokens.js). With the default theme the variables hold Tailwind's own slate values,
 * so nothing changes visually; a dark or tinted theme re-colours every screen at once.
 *
 * bg-slate-900 is the "ink" surface (dark CTAs, pills, headers): --n-ink = near-black in light themes, a lifted slate in dark themes
 * so it stays visible. Deliberately NOT remapped: bg-slate-700/800, text-white, `black`.
 * Run `npm run theme:audit` for what is still hardcoded.
 */
const plugin = require('tailwindcss/plugin');

const BG = { white: '--n-surface', 'slate-50': '--n-bg', 'gray-50': '--n-bg', 'slate-100': '--n-surface-2', 'gray-100': '--n-surface-2', 'slate-200': '--n-surface-3', 'gray-200': '--n-surface-3', 'slate-900': '--n-ink', 'gray-900': '--n-ink' };
const BORDER = { 'slate-100': '--n-border-soft', 'gray-100': '--n-border-soft', 'slate-200': '--n-border', 'gray-200': '--n-border', 'slate-300': '--n-border-strong', 'gray-300': '--n-border-strong' };
const TEXT = { 'slate-900': '--n-text-900', 'gray-900': '--n-text-900', 'slate-800': '--n-text-800', 'gray-800': '--n-text-800', 'slate-700': '--n-text-700', 'gray-700': '--n-text-700', 'slate-600': '--n-text-600', 'gray-600': '--n-text-600', 'slate-500': '--n-text-500', 'gray-500': '--n-text-500' };
const OPACITIES = [5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95];

module.exports = plugin(function ({ addUtilities }) {
  const u = {};
  const esc = (s) => s.replace(/\//g, '\\/');
  const add = (cls, prop, v, divide) => {
    const sel = `.${esc(cls)}`;
    u[divide ? `${sel} > :not([hidden]) ~ :not([hidden])` : sel] = { [prop]: v };
  };
  for (const [k, v] of Object.entries(BG)) {
    add(`bg-${k}`, 'background-color', `var(${v})`);
    for (const o of OPACITIES) add(`bg-${k}/${o}`, 'background-color', `color-mix(in srgb, var(${v}) ${o}%, transparent)`);
  }
  for (const [k, v] of Object.entries(BORDER)) {
    add(`border-${k}`, 'border-color', `var(${v})`);
    add(`divide-${k}`, 'border-color', `var(${v})`, true);
    for (const o of OPACITIES) add(`border-${k}/${o}`, 'border-color', `color-mix(in srgb, var(${v}) ${o}%, transparent)`);
  }
  for (const [k, v] of Object.entries(TEXT)) {
    add(`text-${k}`, 'color', `var(${v})`);
    for (const o of OPACITIES) add(`text-${k}/${o}`, 'color', `color-mix(in srgb, var(${v}) ${o}%, transparent)`);
  }
  // white borders (cards on tinted pages) follow the surface
  add('border-white', 'border-color', 'var(--n-surface)');
  addUtilities(u);
});

module.exports.NEUTRAL_MAP = { BG, BORDER, TEXT };
