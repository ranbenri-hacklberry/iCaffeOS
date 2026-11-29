import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { isTailscalePreviewHost, resolveLocalSupabaseUrl } from '../supabaseUrl';
import { isHomePreviewMode } from '../homePreviewMode';

const here = dirname(fileURLToPath(import.meta.url));

describe('resolveLocalSupabaseUrl', () => {
  it('uses same-origin /supabase-api for Tailscale 100.x and *.ts.net HTTPS hosts', () => {
    expect(isTailscalePreviewHost('100.127.14.15')).toBe(true);
    expect(isTailscalePreviewHost('max.tail9a5357.ts.net')).toBe(true);
    expect(isTailscalePreviewHost('app.icaffeos.com')).toBe(false);
    expect(isTailscalePreviewHost('localhost')).toBe(false);
    expect(isTailscalePreviewHost('192.168.1.10')).toBe(false);

    expect(resolveLocalSupabaseUrl({
      hostname: 'max.tail9a5357.ts.net',
      origin: 'https://max.tail9a5357.ts.net:4028',
      protocol: 'https:',
    })).toBe('https://max.tail9a5357.ts.net:4028/supabase-api');

    expect(resolveLocalSupabaseUrl({
      hostname: '100.127.14.15',
      origin: 'https://100.127.14.15:4028',
      protocol: 'https:',
    })).toBe('https://100.127.14.15:4028/supabase-api');

    expect(resolveLocalSupabaseUrl({
      hostname: 'localhost',
      origin: 'http://localhost:4028',
      protocol: 'http:',
    })).toBe('http://localhost:54321');

    expect(resolveLocalSupabaseUrl({
      hostname: 'app.icaffeos.com',
      origin: 'https://app.icaffeos.com',
      protocol: 'https:',
    })).toBe('https://app.icaffeos.com:54321');
  });
});

describe('isHomePreviewMode', () => {
  it('is true with ?preview=1 or a public *-desktop-preview path', () => {
    expect(isHomePreviewMode({ location: { search: '?preview=1', pathname: '/' } })).toBe(true);
    expect(isHomePreviewMode({ location: { search: '', pathname: '/kds-desktop-preview' } })).toBe(true);
    expect(isHomePreviewMode({ location: { search: '', pathname: '/pos-desktop-preview' } })).toBe(true);
    expect(isHomePreviewMode({ location: { search: '', pathname: '/mode-selection' } })).toBe(false);
  });
});

describe('preview proxy and chrome', () => {
  it('keeps the Vite preview /supabase-api proxy and enables websockets', () => {
    const src = readFileSync(join(here, '../../../vite.config.mjs'), 'utf8');
    expect(src).toContain('"/supabase-api"');
    expect(src).toContain('previewProxy');
    expect(src).toMatch(/\/supabase-api[\s\S]*ws:\s*true/);
  });

  it('hides the Local POS Engine badge on login and invite screens', () => {
    const src = readFileSync(join(here, '../../components/ConnectivityStatus.jsx'), 'utf8');
    expect(src).toContain("startsWith('/login')");
    expect(src).toContain("startsWith('/invite')");
    expect(src).toContain('isHomePreviewMode');
  });

  it('exposes public desktop previews for home miniatures', () => {
    const routes = readFileSync(join(here, '../../Routes.jsx'), 'utf8');
    expect(routes).toContain('/pos-desktop-preview');
    expect(routes).toContain('/kds-desktop-preview');
    expect(routes).toContain('/music-desktop-preview');
    expect(routes).not.toMatch(/path="\/pos-desktop-preview"[^\n]*ProtectedRoute/);
  });

    it('embeds live POS/KDS/iMusic miniatures on the home tiles', () => {
    const tile = readFileSync(join(here, '../../components/HomeStationTile.jsx'), 'utf8');
    expect(tile).toContain('LiveScreenMiniature');
    expect(tile).toContain('pointer-events-none');
    expect(tile).toContain("loading=\"eager\"");
    expect(tile).toContain('PREVIEW_LOAD_TIMEOUT_MS');
    expect(tile).toContain("liveState === 'ready'");
    const dash = readFileSync(join(here, '../../pages/login/HierarchicalDashboard.jsx'), 'utf8');
    expect(dash).toContain('/pos-desktop-preview');
    expect(dash).toContain('/kds-desktop-preview');
    expect(dash).toContain('/music-desktop-preview');
  });
});

describe('HomeStationTile miniature scale', () => {
  it('pins the iframe to physical top-left so RTL home does not clip the scaled preview', () => {
    const src = readFileSync(join(here, '../../components/HomeStationTile.jsx'), 'utf8');
    expect(src).toContain("dir=\"ltr\"");
    expect(src).toContain("transformOrigin: 'top left'");
    expect(src).toContain('position: \'absolute\'');
    expect(src).toContain('left: 0');
  });
});
