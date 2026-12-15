/**
 * theme (normalized) -> CSS variables. Pure; the DOM part lives in themeStore.js.
 * Brand shades feed Tailwind's `orange-*` and `brand-*` palettes (see tailwind.config.js), the neutral vars feed the
 * slate/gray/white overrides (tailwind/themePlugin.cjs), and the --color-* vars are the long-standing token contract.
 */
import { contrast, hexToTriplet, luminance, mix, normHex, hueDistance, AA_TEXT } from './colorMath.js';
import { DEFAULT_BRAND, FONTS, NEUTRALS, PRESETS, RADII, STATUS, STATUS_HUES, normalizeTheme } from './presets.js';

const INK = '#0f172a';
const WHITE = '#ffffff';
const STOPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const LIGHT_MIX = { 50: 0.93, 100: 0.86, 200: 0.72, 300: 0.52, 400: 0.26 };
const DARK_MIX = { 600: 0.12, 700: 0.3, 800: 0.44, 900: 0.56, 950: 0.74 };

/**
 * The accessible "solid" brand colour: the one used behind button text.
 * Prefers white text (the app hardcodes text-white on orange-500/600); darkens the brand up to 20% to reach WCAG AA;
 * otherwise switches to dark text if that passes AA on the unchanged colour; last resort: darken further.
 * @returns {{solid:string, fg:'white'|'ink', fgHex:string, ratio:number, adjusted:boolean}}
 */
export function accessibleSolid(brand, surface) {
  let b = normHex(brand) || DEFAULT_BRAND;
  // On a dark surface a dark brand (e.g. the default black) would vanish: lift it until it reads strongly (>=8:1) against the surface.
  if (surface && contrast(b, surface) < 3) {
    let t = 0; while (t < 1 && contrast(mix(b, WHITE, t), surface) < 8) t += 0.02;
    b = mix(b, WHITE, Math.min(1, t));
    const fgHex = contrast(b, INK) >= contrast(b, WHITE) ? INK : WHITE;
    return { solid: b, fg: fgHex === INK ? 'ink' : 'white', fgHex, ratio: contrast(b, fgHex), adjusted: true, passes: contrast(b, fgHex) >= AA_TEXT, lifted: true };
  }
  if (contrast(b, WHITE) >= AA_TEXT) return { solid: b, fg: 'white', fgHex: WHITE, ratio: contrast(b, WHITE), adjusted: false, passes: true };
  for (let t = 0.02; t <= 0.2001; t += 0.02) {
    const c = mix(b, '#000000', t);
    if (contrast(c, WHITE) >= AA_TEXT) return { solid: c, fg: 'white', fgHex: WHITE, ratio: contrast(c, WHITE), adjusted: true, passes: true };
  }
  if (contrast(b, INK) >= AA_TEXT) return { solid: b, fg: 'ink', fgHex: INK, ratio: contrast(b, INK), adjusted: false, passes: true };
  for (let t = 0.22; t <= 0.7001; t += 0.02) {
    const c = mix(b, '#000000', t);
    if (contrast(c, WHITE) >= AA_TEXT) return { solid: c, fg: 'white', fgHex: WHITE, ratio: contrast(c, WHITE), adjusted: true, passes: true };
  }
  return { solid: b, fg: contrast(b, INK) > contrast(b, WHITE) ? 'ink' : 'white', fgHex: contrast(b, INK) > contrast(b, WHITE) ? INK : WHITE, ratio: Math.max(contrast(b, INK), contrast(b, WHITE)), adjusted: false, passes: false };
}

/** 11-stop brand scale. Light: tints toward white, shades toward black. Dark: tints are dark washes of the surface. */
export function brandScale(brand, { dark = false, surface = '#131c2e' } = {}) {
  const acc = accessibleSolid(brand, dark ? surface : undefined);
  const B = acc.solid;
  const out = {};
  if (!dark) {
    const veryDark = luminance(B) < 0.02; // black-ish brand: "darker" hover steps must go LIGHTER or hover is invisible
    for (const s of STOPS) {
      if (s === 500) out[s] = B;
      else if (LIGHT_MIX[s] != null) out[s] = mix(B, WHITE, LIGHT_MIX[s]);
      else if (veryDark && s === 600) out[s] = mix(B, WHITE, 0.16);
      else out[s] = mix(B, '#000000', DARK_MIX[s]);
    }
    return out;
  }
  const wash = { 50: 0.1, 100: 0.16, 200: 0.26, 300: 0.42 };
  for (const s of [50, 100, 200, 300]) out[s] = mix(surface, B, wash[s]);
  out[400] = mix(B, WHITE, 0.12);
  out[500] = B;
  // text-orange-600+ is used as TEXT on soft backgrounds -> lighten until AA on the dark surface
  let t6 = 0; while (t6 < 1 && contrast(mix(B, WHITE, t6), surface) < AA_TEXT) t6 += 0.04;
  out[600] = mix(B, WHITE, Math.min(1, t6));
  out[700] = mix(B, WHITE, Math.min(1, t6 + 0.15));
  out[800] = mix(B, WHITE, Math.min(1, t6 + 0.3));
  out[900] = mix(B, WHITE, Math.min(1, t6 + 0.45));
  out[950] = mix(B, WHITE, Math.min(1, t6 + 0.6));
  return out;
}

/** Look to render for one device kind: base theme, then the business's per-device override. */
export function effectiveTheme(raw, deviceKind) {
  const t = normalizeTheme(raw);
  const o = deviceKind && t.device_overrides[deviceKind];
  if (!o) return t;
  const p = o.preset && PRESETS[o.preset];
  return normalizeTheme({ ...t, ...(p ? { preset: o.preset, mode: p.mode, brand: p.brand, neutral: p.neutral, font: p.font, radius: p.radius } : {}), ...(o.mode ? { mode: o.mode } : {}), ...(o.brand ? { brand: o.brand, preset: 'custom' } : {}), device_overrides: t.device_overrides });
}

/** 'light' | 'dark' after resolving `auto` */
export const resolveMode = (mode, prefersDark) => (mode === 'dark' ? 'dark' : mode === 'auto' ? (prefersDark ? 'dark' : 'light') : 'light');

const onColor = (bg) => (contrast(bg, WHITE) >= contrast(bg, INK) ? WHITE : INK);

/**
 * @param {object} rawTheme  stored theme (any shape — normalized here)
 * @param {{deviceKind?:string, prefersDark?:boolean, modeOverride?:'light'|'dark'|'auto'}} opts
 * @returns {{vars:Record<string,string>, mode:'light'|'dark', brandFg:'white'|'ink', primary:string, ratio:number, adjusted:boolean, warnings:string[], theme:object}}
 */
export function buildTokens(rawTheme, opts = {}) {
  const theme = effectiveTheme(rawTheme, opts.deviceKind);
  const mode = resolveMode(opts.modeOverride || theme.mode, !!opts.prefersDark);
  const dark = mode === 'dark';
  const n = (NEUTRALS[theme.neutral] || NEUTRALS.slate)[dark ? 'dark' : 'light'];
  const st = STATUS[dark ? 'dark' : 'light'];
  const acc = accessibleSolid(theme.brand, dark ? n.surface : undefined);
  const scale = brandScale(theme.brand, { dark, surface: n.surface });
  const stFg = (c) => (dark ? onColor(c) : WHITE); // light keeps today's white-on-status look
  const warnings = [];
  if (!acc.passes) warnings.push('contrast_low');
  if (acc.adjusted) warnings.push(acc.lifted ? 'brand_lightened_for_dark' : 'brand_darkened');
  const near = STATUS_HUES.find((h) => { const d = hueDistance(acc.solid, h); return d != null && d < 14; });
  if (near) warnings.push('near_status_hue');

  const v = {};
  for (const s of STOPS) v[`--brand-${s}`] = hexToTriplet(scale[s]);
  Object.assign(v, {
    '--color-primary': acc.solid, '--color-primary-foreground': acc.fgHex,
    '--color-accent': acc.solid, '--color-accent-foreground': acc.fgHex,
    '--color-accent-strong': scale[600], '--color-accent-soft': scale[50], '--color-accent-line': scale[200],
    '--color-ring': acc.solid,
    '--color-secondary': dark ? n.surface3 : n.t900, '--color-secondary-foreground': dark ? n.t900 : WHITE,
    '--color-background': n.bg, '--color-foreground': n.t900,
    '--color-border': n.border, '--color-input': n.surface,
    '--color-card': n.surface, '--color-card-foreground': n.t900,
    '--color-popover': n.surface, '--color-popover-foreground': n.t900,
    '--color-muted': n.surface2, '--color-muted-foreground': n.t500,
    '--color-surface': n.surface, '--color-surface-2': n.surface2, '--color-text-2': n.t700,
    '--color-ink': dark ? n.surface3 : n.t900,
    '--color-success': st.success, '--color-success-foreground': stFg(st.success),
    '--color-warning': st.warning, '--color-warning-foreground': stFg(st.warning),
    '--color-error': st.error, '--color-error-foreground': stFg(st.error),
    '--color-destructive': st.error, '--color-destructive-foreground': stFg(st.error),
    '--color-info': st.info,
    '--color-kds-ontime': st.kdsOntime, '--color-kds-delayed': st.kdsDelayed, '--color-kds-late': st.kdsLate, '--color-kds-ready': st.kdsReady,
    '--n-bg': n.bg, '--n-surface': n.surface, '--n-surface-2': n.surface2, '--n-surface-3': n.surface3,
    '--n-border-soft': n.borderSoft, '--n-border': n.border, '--n-border-strong': n.borderStrong, '--n-ink': n.ink,
    '--n-text-900': n.t900, '--n-text-800': n.t800, '--n-text-700': n.t700, '--n-text-600': n.t600, '--n-text-500': n.t500,
    '--font-sans': (FONTS[theme.font] || FONTS.heebo).stack,
    '--radius-scale': String((RADII[theme.radius] || RADII.default).scale),
    '--brand-fg': acc.fgHex,
  });
  return { vars: v, mode, brandFg: acc.fg, primary: acc.solid, ratio: acc.ratio, adjusted: acc.adjusted, warnings, theme };
}

/** All variable names a theme can set (used to clean up when resetting). */
export const THEME_VAR_NAMES = Object.freeze(Object.keys(buildTokens({}).vars));
