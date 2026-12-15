/**
 * Runtime theme store: holds the business theme, applies it to <html> (CSS variables, data-theme, font, color-scheme),
 * keeps a local cache so the next load paints correctly with no flash, and talks to the DB through get/set_business_theme
 * (with a businesses.settings.theme fallback where the migration is not applied yet).
 *
 * Precedence for what a screen shows:  this device's local override  >  business per-device override (kds, pos…)  >  business theme.
 * Nothing here ever throws into the UI.
 */
import { buildTokens, THEME_VAR_NAMES } from './tokens.js';
import { DEFAULT_THEME, DEVICE_KINDS, FONTS, normalizeTheme } from './presets.js';

const CACHE_KEY = 'icaffeos.theme.v1';
const LOCAL_KEY = 'icaffeos.theme.device';
const FONT_LINK_ID = 'icaffeos-theme-font';

const hasDom = typeof document !== 'undefined';
const listeners = new Set();
let state = { businessId: null, theme: normalizeTheme(DEFAULT_THEME), preview: null, deviceKind: 'pos', local: {}, info: null, loaded: false };

const readJson = (k) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const writeJson = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota / private mode */ } };
const prefersDark = () => { try { return !!window.matchMedia?.('(prefers-color-scheme: dark)').matches; } catch { return false; } };

/** Route -> which kind of screen this is (for per-device overrides). */
export function deviceKindForPath(pathname = '') {
  const p = String(pathname).toLowerCase();
  if (p.startsWith('/kds') || p.startsWith('/mobile-kds') || p.startsWith('/kitchen')) return 'kds';
  if (p.startsWith('/waiter') || p.startsWith('/tables')) return 'waiter';
  if (p.startsWith('/t/') || p.startsWith('/order-tracking') || p.startsWith('/bill')) return 'guest';
  if (p.startsWith('/kiosk')) return 'kiosk';
  if (p.startsWith('/host')) return 'host';
  if (p.startsWith('/display') || p.startsWith('/customer-display')) return 'display';
  if (p.startsWith('/login') || p.startsWith('/pair') || p.startsWith('/connect') || p.startsWith('/invite')) return 'login';
  return 'pos';
}

function currentTheme() {
  const base = state.preview || state.theme;
  const kind = DEVICE_KINDS.includes(state.deviceKind) ? state.deviceKind : 'pos';
  const loc = state.local || {};
  if (!state.preview && (loc.mode || loc.preset || loc.brand)) {
    return normalizeTheme({ ...base, device_overrides: { ...base.device_overrides, [kind]: { ...(base.device_overrides[kind] || {}), ...loc } } });
  }
  return base;
}

function ensureFont(fontId) {
  if (!hasDom) return;
  const f = FONTS[fontId] || FONTS.heebo;
  let link = document.getElementById(FONT_LINK_ID);
  if (!f.google || fontId === 'heebo') { link?.remove(); return; } // Heebo is already imported by tailwind.css; system needs nothing
  const href = `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`;
  if (!link) { link = document.createElement('link'); link.id = FONT_LINK_ID; link.rel = 'stylesheet'; document.head.appendChild(link); }
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

/** Write the tokens of `theme` to <html>. Returns the build info (mode, warnings, contrast…). */
export function applyThemeToDom(theme, { deviceKind = state.deviceKind, modeOverride } = {}) {
  const info = buildTokens(theme, { deviceKind, prefersDark: prefersDark(), modeOverride });
  if (!hasDom) return info;
  const root = document.documentElement;
  for (const [k, val] of Object.entries(info.vars)) root.style.setProperty(k, val);
  root.dataset.theme = info.mode;
  root.dataset.brandFg = info.brandFg;
  root.classList.toggle('dark', info.mode === 'dark');
  root.style.colorScheme = info.mode;
  ensureFont(info.theme.font);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', info.vars['--color-background']);
  return info;
}

export function clearThemeFromDom() {
  if (!hasDom) return;
  const root = document.documentElement;
  for (const k of THEME_VAR_NAMES) root.style.removeProperty(k);
  delete root.dataset.theme; delete root.dataset.brandFg;
  root.classList.remove('dark'); root.style.colorScheme = '';
}

function emit() { listeners.forEach((f) => { try { f(); } catch { /* ignore */ } }); }

function reapply() {
  state = { ...state, info: applyThemeToDom(currentTheme()) };
  emit();
}

export const getThemeState = () => state;
export function subscribeTheme(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** First paint: cached theme of this device (no network). Safe to call before React renders. */
export function bootTheme(pathname = hasDom ? window.location.pathname : '/') {
  const cached = readJson(CACHE_KEY);
  state = { ...state, businessId: cached?.bid || null, theme: normalizeTheme(cached?.theme), local: readJson(LOCAL_KEY) || {}, deviceKind: deviceKindForPath(pathname) };
  state.info = applyThemeToDom(currentTheme());
  if (hasDom) {
    try {
      window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (currentTheme().mode === 'auto' || state.local?.mode === 'auto') reapply(); });
      window.addEventListener('storage', (e) => {
        if (e.key === CACHE_KEY || e.key === LOCAL_KEY) {
          const c = readJson(CACHE_KEY);
          state = { ...state, theme: normalizeTheme(c?.theme), local: readJson(LOCAL_KEY) || {} };
          reapply();
        }
      });
    } catch { /* old webview */ }
  }
  return state.info;
}

export function setDeviceKind(kind) {
  if (kind === state.deviceKind) return;
  state = { ...state, deviceKind: kind };
  reapply();
}

/** Use this theme right now (already loaded from the DB or just saved) and cache it for the next load. */
export function setBusinessTheme(businessId, theme, { cache = true, keepPreview = false } = {}) {
  const t = normalizeTheme(theme);
  state = { ...state, businessId: businessId || state.businessId, theme: t, preview: keepPreview ? state.preview : null, loaded: true };
  if (cache) writeJson(CACHE_KEY, { bid: state.businessId, theme: t, at: Date.now() });
  reapply();
  return t;
}

/** Live preview (settings screen): applies to the whole app without saving. `null` ends the preview. */
export function previewTheme(theme) {
  state = { ...state, preview: theme ? normalizeTheme(theme) : null };
  reapply();
}

/** This device only (e.g. the kitchen screen forced dark). `{}`/null clears. */
export function setLocalOverride(o) {
  const clean = {};
  if (o && ['light', 'dark', 'auto'].includes(o.mode)) clean.mode = o.mode;
  if (o?.preset) clean.preset = o.preset;
  if (o?.brand) clean.brand = o.brand;
  state = { ...state, local: clean };
  writeJson(LOCAL_KEY, Object.keys(clean).length ? clean : null);
  reapply();
}

export function resetThemeForTests() { state = { businessId: null, theme: normalizeTheme(DEFAULT_THEME), preview: null, deviceKind: 'pos', local: {}, info: null, loaded: false }; listeners.clear(); }

// ───────────────────────────── remote (DB) ─────────────────────────────
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const rpcMissing = (e) => !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist|schema cache/i.test(e.message || ''));

/** → normalized theme | null (business has none saved) | undefined (could not reach the DB: keep what we have). Never throws. */
export async function loadRemoteTheme(supabase, businessId) {
  try {
    const { data, error } = await supabase.rpc('get_business_theme', { p_business_id: businessId });
    if (!error && isObj(data) && 'theme' in data) return data.theme ? normalizeTheme(data.theme) : null;
    if (error && !rpcMissing(error)) return undefined;
    // anything else (e.g. a proxy answering [] for an unknown function) = "RPC not available" -> read settings below
  } catch { /* fall through */ }
  try {
    const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
    if (error) return undefined;
    const t = data?.settings?.theme;
    return t ? normalizeTheme(t) : null;
  } catch { return undefined; }
}

/** Saves through set_business_theme; where the RPC is missing/denied, falls back to businesses.settings.theme. */
export async function saveRemoteTheme(supabase, businessId, theme) {
  const t = normalizeTheme(theme);
  let via = 'rpc';
  try {
    const { data, error } = await supabase.rpc('set_business_theme', { p_theme: t, p_business_id: businessId, p_merge: false });
    if (!error && isObj(data) && data.ok === true) { return { ok: true, via, theme: normalizeTheme(data.theme || t) }; }
    if (error && !rpcMissing(error) && !/permission|not allowed|forbidden|42501/i.test(`${error.code} ${error.message}`)) return { ok: false, error };
    if (isObj(data) && data.ok === false && data.error !== 'forbidden') return { ok: false, error: new Error(data.error) };
  } catch (e) { /* fall through to settings */ }
  try {
    const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
    if (error) throw error;
    const { error: upErr } = await supabase.from('businesses').update({ settings: { ...(data?.settings || {}), theme: t } }).eq('id', businessId);
    if (upErr) throw upErr;
    via = 'settings';
    return { ok: true, via, theme: t };
  } catch (e) { return { ok: false, error: e }; }
}

/** Load the business theme from the DB and apply it (no-op when nothing saved). */
export async function syncBusinessTheme(supabase, businessId) {
  if (!businessId) return null;
  const t = await loadRemoteTheme(supabase, businessId);
  if (t === undefined) return undefined; // offline / error: keep the cached theme
  setBusinessTheme(businessId, t || DEFAULT_THEME, { keepPreview: true }); // a background refresh must not kill an edit in progress
  return t;
}

/** Back to the default theme: reset_business_theme, or removes businesses.settings.theme where the RPC is missing/denied. */
export async function resetRemoteTheme(supabase, businessId) {
  try {
    const { data, error } = await supabase.rpc('reset_business_theme', { p_business_id: businessId });
    if (!error && isObj(data) && data.ok === true) return { ok: true, via: 'rpc' };
  } catch { /* fall through */ }
  try {
    const { data, error } = await supabase.from('businesses').select('settings').eq('id', businessId).single();
    if (error) throw error;
    const { theme: _drop, ...rest } = data?.settings || {};
    const { error: upErr } = await supabase.from('businesses').update({ settings: rest }).eq('id', businessId);
    if (upErr) throw upErr;
    return { ok: true, via: 'settings' };
  } catch (e) { return { ok: false, error: e }; }
}

/** Business id of the signed-in staff device (same sources the rest of the app uses). */
export function storedBusinessId() {
  try {
    const u = JSON.parse(localStorage.getItem('kiosk_user') || 'null');
    return u?.business_id || localStorage.getItem('business_id') || localStorage.getItem('businessId') || null;
  } catch { return null; }
}
