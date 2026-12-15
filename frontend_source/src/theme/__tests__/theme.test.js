// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { contrast, hexToHsl, mix, normHex } from '../colorMath';
import { DEFAULT_BRAND, DEFAULT_THEME, NEUTRALS, PRESETS, applyPreset, isDefaultTheme, normalizeTheme } from '../presets';
import { accessibleSolid, brandScale, buildTokens, effectiveTheme } from '../tokens';
import { applyThemeToDom, bootTheme, deviceKindForPath, getThemeState, loadRemoteTheme, previewTheme, resetThemeForTests, saveRemoteTheme, setBusinessTheme, setDeviceKind, setLocalOverride, syncBusinessTheme } from '../themeStore';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
beforeEach(() => { vi.stubGlobal('localStorage', memStore()); Object.defineProperty(window, 'localStorage', { value: globalThis.localStorage, configurable: true }); resetThemeForTests(); document.documentElement.removeAttribute('style'); document.documentElement.removeAttribute('data-theme'); document.documentElement.className = ''; });

describe('colour maths', () => {
  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast('#767676', '#ffffff')).toBeGreaterThan(4.5); // the classic AA grey
    expect(contrast('#777777', '#ffffff')).toBeLessThan(4.6);
  });
  it('normalizes hex', () => { expect(normHex('#ABC')).toBe('#aabbcc'); expect(normHex('nope')).toBeNull(); expect(normHex('#12345')).toBeNull(); });
});

describe('default theme = black accent, no orange (Ran)', () => {
  it('default brand is #131314 and the whole default palette has no orange hue', () => {
    expect(DEFAULT_BRAND).toBe('#131314');
    const t = buildTokens({});
    expect(t.primary).toBe('#131314');
    expect(t.vars['--color-primary-foreground']).toBe('#ffffff');
    for (const s of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]) {
      const [r, g, b] = t.vars[`--brand-${s}`].split(' ').map(Number);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(6); // greyscale
    }
    for (const p of Object.values(PRESETS)) { const [h, s] = hexToHsl(p.brand); expect(!(h >= 15 && h <= 45 && s > 0.6)).toBe(true); } // no orange preset
  });
  it('hover shade (600) of a black brand is LIGHTER so hover is visible', () => {
    const sc = brandScale('#131314');
    expect(contrast(sc[600], '#131314')).toBeGreaterThan(1.3);
  });
  it('default theme is recognised as default', () => { expect(isDefaultTheme({})).toBe(true); expect(isDefaultTheme({ brand: '#0ea5e9' })).toBe(false); });
});

describe('accessible brand colours (WCAG AA)', () => {
  const brands = ['#131314', '#0ea5e9', '#16a34a', '#e11d48', '#8b5cf6', '#facc15', '#f4f4f5', '#7c7c7c', '#ffffff', '#000000', '#00ff00', '#ff00ff', '#e8d9c0'];
  for (const b of brands) {
    it(`${b}: text on the primary reaches AA in light and dark`, () => {
      for (const dark of [false, true]) {
        const t = buildTokens({ brand: b, mode: dark ? 'dark' : 'light', neutral: 'slate' });
        const fg = t.vars['--color-primary-foreground']; const bg = t.vars['--color-primary'];
        expect(contrast(bg, fg), `${b} ${dark ? 'dark' : 'light'} ${bg}/${fg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it('darkens mid brands to keep white text (green) and switches to dark text when that is cleaner (sky/yellow)', () => {
    expect(accessibleSolid('#16a34a')).toMatchObject({ fg: 'white', adjusted: true });
    expect(accessibleSolid('#0ea5e9').fg).toBe('ink');
    expect(accessibleSolid('#facc15').fg).toBe('ink');
  });
  it('brand is lifted on a dark surface so a black brand stays visible', () => {
    const t = buildTokens({ mode: 'dark' });
    expect(contrast(t.primary, NEUTRALS.slate.dark.surface)).toBeGreaterThanOrEqual(7);
    expect(t.warnings).toContain('brand_lightened_for_dark');
  });
  it('dark scale: text shades (600+) read on the dark surface', () => {
    const sc = brandScale('#8b5cf6', { dark: true, surface: NEUTRALS.slate.dark.surface });
    expect(contrast(sc[600], NEUTRALS.slate.dark.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(sc[700], NEUTRALS.slate.dark.surface)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('every preset', () => {
  for (const [id] of Object.entries(PRESETS)) {
    it(`${id}: valid, AA text on primary, body text AA on background, KDS status unchanged by brand`, () => {
      const th = applyPreset({}, id); const t = buildTokens(th);
      expect(contrast(t.vars['--color-primary'], t.vars['--color-primary-foreground'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.vars['--color-foreground'], t.vars['--color-background'])).toBeGreaterThanOrEqual(7);
      expect(contrast(t.vars['--color-muted-foreground'], t.vars['--color-background'])).toBeGreaterThanOrEqual(3.5);
      const base = buildTokens({ ...th, brand: '#ff00ff' });
      for (const k of ['--color-kds-ontime', '--color-kds-delayed', '--color-kds-late', '--color-kds-ready', '--color-success', '--color-error']) expect(t.vars[k]).toBe(base.vars[k]);
    });
  }
  it('KDS status colours are four distinct hues in light and dark', () => {
    for (const mode of ['light', 'dark']) { const v = buildTokens({ mode }).vars; expect(new Set([v['--color-kds-ontime'], v['--color-kds-delayed'], v['--color-kds-late'], v['--color-kds-ready']]).size).toBe(4); }
  });
  it('status colours reach WCAG AA-large (3:1) as text on the surface in both modes (KDS uses them bold + large)', () => {
    for (const mode of ['light', 'dark']) { const v = buildTokens({ mode }).vars; for (const k of ['--color-kds-late', '--color-kds-ready', '--color-kds-ontime']) expect(contrast(v[k], v['--color-surface'])).toBeGreaterThanOrEqual(3); }
  });
});

describe('normalizeTheme (untrusted JSON -> safe theme)', () => {
  it('drops junk, clamps enums, lower-cases hex', () => {
    const t = normalizeTheme({ brand: '#ABCDEF', mode: 'purple', font: 'comic', radius: 99, evil: '<x>', logo_url: 'javascript:alert(1)', device_overrides: { kds: { mode: 'dark', x: 1 }, toaster: { mode: 'dark' } } });
    expect(t).toMatchObject({ brand: '#abcdef', mode: 'light', font: 'heebo', radius: 'default', logo_url: null });
    expect(t.evil).toBeUndefined(); expect(t.device_overrides).toEqual({ kds: { mode: 'dark' } });
  });
  it('accepts https and data: logos only', () => {
    expect(normalizeTheme({ logo_url: 'https://x.test/a.png' }).logo_url).toBe('https://x.test/a.png');
    expect(normalizeTheme({ logo_url: 'data:image/png;base64,AAAA' }).logo_url).toMatch(/^data:image\/png/);
    expect(normalizeTheme({ logo_url: 'data:text/html;base64,AAAA' }).logo_url).toBeNull();
  });
  it('never throws', () => { for (const x of [null, undefined, 5, 'x', [], { device_overrides: 3 }]) expect(() => normalizeTheme(x)).not.toThrow(); });
  it('applyPreset keeps logo and device overrides', () => {
    const t = applyPreset({ logo_url: 'https://x.test/a.png', device_overrides: { kds: { mode: 'dark' } } }, 'ocean');
    expect(t).toMatchObject({ preset: 'ocean', brand: '#0ea5e9', logo_url: 'https://x.test/a.png' }); expect(t.device_overrides.kds.mode).toBe('dark');
  });
});

describe('modes + per-device override', () => {
  it('auto follows the OS', () => {
    expect(buildTokens({ mode: 'auto' }, { prefersDark: true }).mode).toBe('dark');
    expect(buildTokens({ mode: 'auto' }, { prefersDark: false }).mode).toBe('light');
  });
  it('business per-device override (KDS forced dark) only affects that device kind', () => {
    const theme = { mode: 'light', device_overrides: { kds: { mode: 'dark' } } };
    expect(buildTokens(theme, { deviceKind: 'kds' }).mode).toBe('dark');
    expect(buildTokens(theme, { deviceKind: 'pos' }).mode).toBe('light');
    expect(effectiveTheme({ ...theme, device_overrides: { kds: { preset: 'midnight' } } }, 'kds').brand).toBe('#8b5cf6');
  });
  it('routes map to device kinds', () => {
    expect(deviceKindForPath('/kds')).toBe('kds'); expect(deviceKindForPath('/mobile-kds')).toBe('kds'); expect(deviceKindForPath('/t/abc')).toBe('guest');
    expect(deviceKindForPath('/waiter')).toBe('waiter'); expect(deviceKindForPath('/kiosk')).toBe('kiosk'); expect(deviceKindForPath('/login')).toBe('login'); expect(deviceKindForPath('/')).toBe('pos');
  });
});

describe('themeStore (DOM)', () => {
  it('boot applies the cached theme before React, with no network', () => {
    localStorage.setItem('icaffeos.theme.v1', JSON.stringify({ bid: 'b1', theme: { brand: '#0ea5e9', mode: 'dark' } }));
    bootTheme('/');
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('dark'); expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('--color-primary')).not.toBe(''); expect(root.dataset.brandFg).toBe('ink');
  });
  it('setBusinessTheme applies live + caches; preview does not persist', () => {
    bootTheme('/');
    setBusinessTheme('b1', { brand: '#16a34a' });
    expect(document.documentElement.style.getPropertyValue('--font-sans')).toContain('Heebo');
    const saved = JSON.parse(localStorage.getItem('icaffeos.theme.v1'));
    expect(saved.theme.brand).toBe('#16a34a');
    previewTheme({ brand: '#e11d48', radius: 'sharp' });
    expect(document.documentElement.style.getPropertyValue('--radius-scale')).toBe('0.3');
    expect(JSON.parse(localStorage.getItem('icaffeos.theme.v1')).theme.brand).toBe('#16a34a');
    previewTheme(null);
    expect(document.documentElement.style.getPropertyValue('--radius-scale')).toBe('1');
  });
  it('device kind switch re-applies the per-device override live', () => {
    bootTheme('/'); setBusinessTheme('b1', { mode: 'light', device_overrides: { kds: { mode: 'dark' } } });
    expect(document.documentElement.dataset.theme).toBe('light');
    setDeviceKind('kds'); expect(document.documentElement.dataset.theme).toBe('dark');
    setDeviceKind('pos'); expect(document.documentElement.dataset.theme).toBe('light');
  });
  it('this-device override wins over the business theme and survives reload', () => {
    bootTheme('/'); setBusinessTheme('b1', { mode: 'light' });
    setLocalOverride({ mode: 'dark' }); expect(document.documentElement.dataset.theme).toBe('dark');
    resetThemeForTests(); document.documentElement.removeAttribute('data-theme'); bootTheme('/');
    expect(document.documentElement.dataset.theme).toBe('dark');
    setLocalOverride(null); expect(document.documentElement.dataset.theme).toBe('light');
  });
  it('system font does not inject a stylesheet; a Google font does, once', () => {
    bootTheme('/'); setBusinessTheme('b1', { font: 'system' });
    expect(document.getElementById('icaffeos-theme-font')).toBeNull();
    setBusinessTheme('b1', { font: 'rubik' }); setBusinessTheme('b1', { font: 'rubik' });
    expect(document.querySelectorAll('#icaffeos-theme-font').length).toBe(1);
  });
  it('applyThemeToDom exposes warnings for low-contrast / status-hue brands', () => {
    expect(applyThemeToDom({ brand: '#dc2626' }).warnings).toContain('near_status_hue');
  });
});

describe('remote load/save with fallback', () => {
  const mk = ({ rpc, settings = {} }) => {
    const row = { settings };
    return {
      row,
      rpc: vi.fn(rpc),
      from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { settings: row.settings }, error: null }) }) }), update: (v) => ({ eq: async () => { row.settings = v.settings; return { error: null }; } }) }),
    };
  };
  it('reads through the RPC', async () => {
    const sb = mk({ rpc: async () => ({ data: { theme: { brand: '#0ea5e9' } }, error: null }) });
    expect((await loadRemoteTheme(sb, 'b1')).brand).toBe('#0ea5e9');
  });
  it('RPC missing -> reads businesses.settings.theme', async () => {
    const sb = mk({ rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }), settings: { theme: { brand: '#16a34a' } } });
    expect((await loadRemoteTheme(sb, 'b1')).brand).toBe('#16a34a');
  });
  it('a proxy that answers [] for an unknown RPC is treated as missing (reads/writes settings.theme)', async () => {
    const sb = mk({ rpc: async () => ({ data: [], error: null }), settings: { theme: { brand: '#16a34a' } } });
    expect((await loadRemoteTheme(sb, 'b1')).brand).toBe('#16a34a');
    expect(await saveRemoteTheme(sb, 'b1', { brand: '#0ea5e9' })).toMatchObject({ ok: true, via: 'settings' });
    expect(sb.row.settings.theme.brand).toBe('#0ea5e9');
  });
  it('network error -> undefined and the cached theme is kept', async () => {
    const sb = { rpc: async () => ({ data: null, error: { code: '500', message: 'boom' } }) };
    expect(await loadRemoteTheme(sb, 'b1')).toBeUndefined();
    bootTheme('/'); setBusinessTheme('b1', { brand: '#0ea5e9' });
    expect(await syncBusinessTheme(sb, 'b1')).toBeUndefined();
    expect(getThemeState().theme.brand).toBe('#0ea5e9');
  });
  it('save: RPC ok', async () => {
    const sb = mk({ rpc: async (_n, a) => ({ data: { ok: true, theme: a.p_theme }, error: null }) });
    const r = await saveRemoteTheme(sb, 'b1', { brand: '#0ea5e9' });
    expect(r).toMatchObject({ ok: true, via: 'rpc' });
    expect(sb.rpc).toHaveBeenCalledWith('set_business_theme', expect.objectContaining({ p_business_id: 'b1', p_merge: false }));
  });
  it('save: RPC forbidden (LAN/anon session) or missing -> falls back to settings.theme', async () => {
    for (const out of [{ data: { ok: false, error: 'forbidden' }, error: null }, { data: null, error: { code: 'PGRST202', message: 'x' } }]) {
      const sb = mk({ rpc: async () => out, settings: { other: 1 } });
      const r = await saveRemoteTheme(sb, 'b1', { brand: '#16a34a' });
      expect(r).toMatchObject({ ok: true, via: 'settings' });
      expect(sb.row.settings).toMatchObject({ other: 1, theme: { brand: '#16a34a' } });
    }
  });
  it('save: validation error from the server is reported, not swallowed', async () => {
    const sb = mk({ rpc: async () => ({ data: null, error: { code: '22023', message: 'invalid_theme:brand' } }) });
    expect((await saveRemoteTheme(sb, 'b1', {})).ok).toBe(false);
  });
});

describe('ink surface (bg-slate-900 CTAs/pills)', () => {
  it('keeps white text readable and, in dark themes, sits on the surface level of the elevation ladder, in every preset', () => {
    for (const id of Object.keys(PRESETS)) {
      const p = { id };
      const { vars, mode } = buildTokens(applyPreset(DEFAULT_THEME, id));
      const ink = vars['--n-ink'];
      const surface = vars['--n-surface'];
      expect(ink, p.id).toBeTruthy();
      expect(contrast(ink, '#ffffff'), `${p.id} white-on-ink`).toBeGreaterThanOrEqual(4.5);
      if (mode === 'dark') expect(ink, `${p.id} dark ink = surface (elevation ladder)`).toBe(surface);
    }
  });
});
