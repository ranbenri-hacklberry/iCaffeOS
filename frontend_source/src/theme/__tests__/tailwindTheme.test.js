// @vitest-environment node
// Compiles the REAL tailwind.config.js for a few classes and checks that the theme variables are wired in (and ordered after core).
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let css = '';
const rule = (sel) => { const i = css.indexOf(sel); return i < 0 ? null : css.slice(i, css.indexOf('}', i) + 1); };

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-theme-'));
  const html = path.join(dir, 'x.html');
  fs.writeFileSync(html, '<div class="bg-white hover:bg-slate-50 md:bg-slate-100 bg-white/80 text-slate-900 text-slate-500/70 border-slate-200 divide-slate-100 bg-slate-900 bg-orange-500 bg-orange-500/20 text-orange-700 ring-orange-500 bg-brand-50 rounded-2xl rounded-full dark:bg-slate-800 bg-kds-late text-primary-foreground font-sans"></div>');
  css = execFileSync(path.join(process.cwd(), 'node_modules/.bin/tailwindcss'), ['-c', 'tailwind.config.js', '--content', html, '-i', 'src/styles/tailwind.css'], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}, 120000);

describe('tailwind theme wiring', () => {
  it('neutral utilities are re-pointed at theme variables, AFTER the core rule (so they win)', () => {
    const core = css.indexOf('rgb(255 255 255 / var(--tw-bg-opacity))');
    const themed = css.indexOf('background-color: var(--n-surface)');
    expect(core).toBeGreaterThan(-1);
    expect(themed).toBeGreaterThan(core); // later declaration/rule wins
    expect(css).toMatch(/\.hover\\:bg-slate-50:hover\s*\{[^}]*var\(--n-bg\)/);
    expect(css).toMatch(/\.md\\:bg-slate-100\s*\{[^}]*var\(--n-surface-2\)/);
    expect(css).toMatch(/\.bg-white\\\/80\s*\{[^}]*color-mix\(in srgb, var\(--n-surface\) 80%/);
    expect(css).toMatch(/\.text-slate-900\s*\{[^}]*var\(--n-text-900\)/);
    expect(css).toMatch(/\.text-slate-500\\\/70\s*\{[^}]*var\(--n-text-500\) 70%/);
    expect(css).toMatch(/\.border-slate-200\s*\{[^}]*var\(--n-border\)/);
    expect(css).toMatch(/\.divide-slate-100 > :not\(\[hidden\]\) ~ :not\(\[hidden\]\)\s*\{[^}]*var\(--n-border-soft\)/);
    expect(css).toMatch(/\.bg-slate-900\s*\{[^}]*var\(--n-ink\)/);
  });
  it('orange-* and brand-* are the brand scale (with alpha support); no orange literal survives', () => {
    expect(css).toMatch(/\.bg-orange-500\s*\{[^}]*rgb\(var\(--brand-500\) \/ var\(--tw-bg-opacity/);
    expect(css).toMatch(/\.bg-orange-500\\\/20\s*\{[^}]*rgb\(var\(--brand-500\) \/ 0\.2\)/);
    expect(css).toMatch(/\.bg-brand-50\s*\{[^}]*var\(--brand-50\)/);
    expect(css).not.toMatch(/249 115 22|#f97316/i);
  });
  it('rounded steps scale with --radius-scale, but rounded-full does not', () => {
    expect(rule('.rounded-2xl{')).toContain('var(--radius-scale, 1)');
    expect(rule('.rounded-full{')).not.toContain('radius-scale');
  });
  it('dark: variant follows data-theme="dark" (not the OS)', () => {
    expect(css).toContain('[data-theme="dark"]');
    expect(css).not.toContain('prefers-color-scheme: dark');
  });
  it('KDS status + primary tokens and the font variable', () => {
    expect(css).toMatch(/\.bg-kds-late\s*\{[^}]*var\(--color-kds-late\)/);
    expect(css).toMatch(/\.text-primary-foreground\s*\{[^}]*var\(--color-primary-foreground\)/);
    expect(css).toMatch(/\.font-sans\s*\{[^}]*var\(--font-sans\)/);
  });
  it('default CSS variables on :root are the black default (no orange)', () => {
    expect(css).toMatch(/--color-primary:\s*#131314/);
    expect(css).toMatch(/--brand-500:\s*19 19 20/);
  });
});
