// End-to-end MOCK demo of /social against the local social-meta service (127.0.0.1 only, mock Graph, no Meta).
// Flow per language: PIN gate -> PIN -> connect (mock popup) -> pick page -> compose + image -> approve -> publish now
// -> schedule -> history -> cancel -> kill switch -> 60 s limit. Screenshots: server-mock-<step>-<lang>.png.
// Network: only BASE (+ fonts) may load; non-GET is allowed ONLY to BASE/api/social/meta/* (the local mock service).
// The demo PIN is read from services/social-meta/.env.local and never printed.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('/Users/rani/icaffeos-assistant/shots/node_modules/');
const { chromium } = require('playwright-core');
const EXE = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1254/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const BASE = process.env.BASE || 'http://127.0.0.1:4391';
const OUT = process.env.OUT || '/tmp/icaffeos-social-shots';
const SVC_DIR = path.resolve('../services/social-meta');
const langs = (process.env.LANGS || 'he,en,ar').split(',');
const envFile = Object.fromEntries(fs.readFileSync(path.join(SVC_DIR, '.env.local'), 'utf8').split('\n').map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const PIN = envFile.SOCIAL_DEMO_PIN;
const USER = { id: '43c84372-c01c-478c-8a3b-c2f3c6bb9605', name: 'מנהל', business_id: '22222222-2222-2222-2222-222222222222', access_level: 'admin', is_admin: true, role: 'admin', business_name: 'קפה שקד' };
const dict = { he: null, en: JSON.parse(fs.readFileSync('src/locales/ui/en.json', 'utf8')), ar: JSON.parse(fs.readFileSync('src/locales/ui/ar.json', 'utf8')) };
const T = (lang, he) => (lang === 'he' ? he : dict[lang][he] || he);
const TEXT = {
  he: ['☕ מאפה חדש בויטרינה! קרואסון פיסטוק טרי כל בוקר מ-7:00 #בוקרטוב #קפה', '🎶 ערב ג׳אז ביום חמישי ב-20:00. שמרו מקום! #קפה_שקד'],
  en: ['☕ New in the display case! Fresh pistachio croissant every morning from 7:00 #goodmorning #coffee', '🎶 Jazz night this Thursday at 20:00. Save your seat! #cafeshaked'],
  ar: ['☕ جديد في الواجهة! كرواسون فستق طازج كل صباح من الساعة 7:00 #صباح_الخير #قهوة', '🎶 أمسية جاز يوم الخميس الساعة 20:00. احجزوا مكانكم! #مقهى_شاكيد'],
};
const IMG = path.resolve('public/cafe-images/iced_coffee_3330.jpg');
const blocked = [];
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startService(lang) {
  const dataDir = `/tmp/icaffeos-social-meta-demo-${lang}`;
  fs.rmSync(dataDir, { recursive: true, force: true });
  const log = fs.openSync(`/tmp/icaffeos-social-meta-${lang}.log`, 'w');
  const p = spawn(process.execPath, ['server.mjs'], { cwd: SVC_DIR, env: { PATH: process.env.PATH, HOME: process.env.HOME, SOCIAL_META_DATA_DIR: dataDir, SOCIAL_APP_ORIGIN: BASE }, stdio: ['ignore', log, log] });
  for (let i = 0; i < 50; i++) {
    await sleep(200);
    try { const r = await fetch(`${BASE}/api/social/meta/health`); if (r.ok) return { p, dataDir }; } catch { /* starting */ }
  }
  throw new Error('service did not start');
}

const browser = await chromium.launch({ executablePath: EXE, headless: true });
for (const lang of langs) {
  const { p: svc, dataDir } = await startService(lang);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(({ u, lang }) => {
    localStorage.setItem('i18nextLng', lang);
    if (!sessionStorage.getItem('_seeded')) {
      localStorage.setItem('kiosk_user', JSON.stringify(u));
      localStorage.setItem('kiosk_auth_time', String(Date.now()));
      localStorage.setItem('block_background_sync', 'true');
      localStorage.setItem('business_id', u.business_id); localStorage.setItem('businessId', u.business_id);
      localStorage.removeItem('icaffeos_social_drafts_v1');
      // The app's remote-mode fetch interceptor wants a device token for /api/* in a fresh browser; a dummy one is enough
      // here (the mock service ignores it; every other backend is blocked by the route rules below).
      localStorage.setItem('device_trusted_token', 'local-demo-device');
      sessionStorage.setItem('_seeded', '1');
    }
  }, { u: USER, lang });
  await ctx.route('**/*', (route) => {
    const r = route.request(); const m = r.method(); const url = r.url();
    const local = url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:') || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url);
    if (['GET', 'HEAD', 'OPTIONS'].includes(m) && (local || url.startsWith('http://127.0.0.1:54321'))) return route.continue();
    if (m === 'POST' && url.startsWith(`${BASE}/api/social/meta/`)) return route.continue();
    blocked.push(`${m} ${url.slice(0, 110)}`); return route.abort();
  });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => console.log(`[${lang}] PAGEERR`, e.message.slice(0, 140)));
  const shot = async (step, full = false) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/server-mock-${step}-${lang}.png`, fullPage: full }); results.push(`${lang}:${step}`); };
  const btn = (he) => page.getByRole('button', { name: T(lang, he), exact: true }).first();
  const conn = page.getByTestId('social-connection');
  try {
    await page.goto(`${BASE}/social`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('social-pin').waitFor({ timeout: 20000 });
    await shot('1-pin');
    await page.getByTestId('social-pin').fill(PIN);
    await btn('כניסה').click();
    await btn('חיבור פייסבוק / אינסטגרם').waitFor({ timeout: 10000 });
    await shot('2-not-connected');
    const [popup] = await Promise.all([page.waitForEvent('popup'), btn('חיבור פייסבוק / אינסטגרם').click()]);
    await popup.waitForLoadState('domcontentloaded');
    await popup.screenshot({ path: `${OUT}/server-mock-3-popup-${lang}.png` }).catch(() => {});
    // The core auto-selects when only one page can publish; otherwise the manager picks the page.
    const pick = page.getByRole('button', { name: 'דף בדיקה (הדמיה)' });
    await Promise.race([pick.waitFor({ timeout: 10000 }), page.getByTestId('social-limits').waitFor({ timeout: 10000 })]);
    if (await pick.isVisible()) { await shot('4-select-page'); await pick.click(); }
    await page.getByTestId('social-limits').waitFor({ timeout: 10000 });
    await shot('4-connected');
    // compose + image + approve dialog
    await page.locator('textarea').first().fill(TEXT[lang][0]);
    await page.locator('input[type=file]').setInputFiles(IMG);
    await shot('5-compose', true);
    await btn('פרסום').click();
    await page.getByRole('dialog').waitFor();
    await shot('6-approve');
    await btn('כן, לפרסם').click();
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 });
    await page.waitForTimeout(1500);
    await shot('7-published', true);
    // 60 s limit: immediately try another post
    await page.locator('textarea').first().fill(TEXT[lang][1]);
    await page.getByRole('radio').nth(1).check();
    const when = new Date(Date.now() + 26 * 3600e3);
    const pad = (n) => String(n).padStart(2, '0');
    await page.locator('input[type=datetime-local]').fill(`${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`);
    await page.locator('button', { hasText: T(lang, 'אינסטגרם') }).first().click(); // FB only for the scheduled post
    await btn('תזמון פוסט').click();
    await page.getByRole('dialog').waitFor();
    await btn('כן, לפרסם').click();
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 });
    await shot('8-limit-60s');
    // wait out the 60 s gap, then schedule
    await page.waitForTimeout(61000);
    await btn('תזמון פוסט').click();
    await page.getByRole('dialog').waitFor();
    await shot('9-approve-schedule');
    await btn('כן, לפרסם').click();
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 });
    await page.waitForTimeout(1500);
    await shot('10-scheduled', true);
    await page.getByRole('button', { name: T(lang, 'ביטול תזמון') }).first().click();
    await page.waitForTimeout(2000);
    await shot('11-cancelled', true);
    // kill switch (server-side file), then try to publish
    fs.writeFileSync(path.join(dataDir, 'meta', 'KILL_SWITCH'), 'demo');
    await page.getByTitle(T(lang, 'רענון')).click();
    await page.getByTestId('social-killswitch').waitFor({ timeout: 10000 });
    await page.getByRole('radio').nth(0).check();
    await page.locator('textarea').first().fill(TEXT[lang][1] + ' ✨');
    await btn('פרסום').click();
    await page.getByRole('dialog').waitFor();
    await btn('כן, לפרסם').click();
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 });
    await shot('12-kill-switch');
    fs.unlinkSync(path.join(dataDir, 'meta', 'KILL_SWITCH'));
    await conn.getByRole('button', { name: T(lang, 'נעילה') }).click();
    await page.getByTestId('social-pin').waitFor({ timeout: 10000 });
  } catch (e) {
    console.log(`[${lang}] FAIL`, String(e.message).split('\n')[0].slice(0, 200));
    await page.screenshot({ path: `${OUT}/server-mock-FAIL-${lang}.png`, fullPage: true }).catch(() => {});
  }
  await ctx.close();
  svc.kill('SIGTERM');
  await sleep(300);
}
await browser.close();
console.log('shots', results.length, results.join(' '));
console.log('blocked', blocked.length);
fs.writeFileSync(`${OUT}/server-mock-blocked.txt`, blocked.join('\n'));
