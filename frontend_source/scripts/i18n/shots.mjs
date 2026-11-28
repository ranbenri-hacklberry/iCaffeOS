// Read-only screenshots of the i18n build (local preview only). Non-GET requests are blocked.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Users/rani/icaffeos-assistant/shots/node_modules/');
const { chromium } = require('playwright-core');
const EXE = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1254/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const BASE = process.env.BASE || 'http://127.0.0.1:4391';
const OUT = process.env.OUT || '/Users/rani/Projects/icaffeos-i18n/shots';
const langs = (process.env.LANGS || 'en,ar').split(',');
const only = process.argv[2] ? process.argv[2].split(',') : null;
const USER = { id: '43c84372-c01c-478c-8a3b-c2f3c6bb9605', name: 'מנהל', business_id: '22222222-2222-2222-2222-222222222222', access_level: 'admin', is_admin: true, role: 'admin', business_name: 'iCaffe (dev)' };
const dict = { he: null, en: JSON.parse(fs.readFileSync('src/locales/ui/en.json', 'utf8')), ar: JSON.parse(fs.readFileSync('src/locales/ui/ar.json', 'utf8')) };
const T = (lang, he) => (lang === 'he' ? he : dict[lang][he] || he);
// [name, start path, auth, clicks (Hebrew source keys, clicked in order), fullPage]
const PAGES = [
  ['login', '/login', false, [], false],
  ['home', '/mode-selection', true, [], false],
  ['pos', '/mode-selection', true, ['=POS'], false],
  ['kds', '/mode-selection', true, ['=KDS'], false],
  ['inventory', '/mode-selection', true, ['ניהול מלאי'], false],
  ['menu-editor', '/mode-selection', true, ['עריכת תפריט'], false],
  ['prep', '/mode-selection', true, ['הכנות/משימות'], false],
  ['dashboard', '/data-manager-interface', true, [], false],
  ['reports', '/data-manager-interface', true, ['דוחות'], false],
  ['dashboard-settings', '/data-manager-interface', true, ['הגדרות'], true],
  ['settings', '/profile-settings', true, [], true],
  ['owner-settings', '/owner-settings', true, [], false],
  ['maya', '/maya', true, [], false],
];
if (process.env.PAGESET === 'social') {
  PAGES.length = 0;
  PAGES.push(
    ['home', '/mode-selection', true, [], false],
    ['social', '/mode-selection', true, ['פרסום לרשתות'], true],
    ['social-draft', '/social', true, ['type:☕ מאפה חדש בויטרינה! קרואסון פיסטוק טרי כל בוקר מ-7:00 #בוקרטוב #קפה'], true],
    ['management-settings', '/owner-settings', true, [], false],
    ['management-orders', '/owner-settings', true, ['הזמנות'], false],
    ['management-customers', '/owner-settings', true, ['לקוחות'], false],
    ['management-reports', '/owner-settings', true, ['דוחות'], false],
    ['management-team', '/owner-settings', true, ['עובדים'], false],
  );
}
const blocked = [];
const browser = await chromium.launch({ executablePath: EXE, headless: true });
for (const lang of langs) {
  for (const [name, path, auth, clicks, full] of PAGES) {
    if (only && !only.includes(name)) continue;
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
    await ctx.addInitScript(({ u, lang, auth }) => {
      localStorage.setItem('i18nextLng', lang);
      if (auth && !sessionStorage.getItem('_seeded')) {
        localStorage.setItem('kiosk_user', JSON.stringify(u));
        localStorage.setItem('kiosk_auth_time', String(Date.now()));
        localStorage.setItem('block_background_sync', 'true');
        localStorage.setItem('business_id', u.business_id); localStorage.setItem('businessId', u.business_id);
        sessionStorage.setItem('_seeded', '1');
      }
    }, { u: USER, lang, auth });
    await ctx.route('**/*', (route) => {
      const r = route.request(); const m = r.method(); const url = r.url();
      if (['GET', 'HEAD', 'OPTIONS'].includes(m)) {
        if (url.startsWith(BASE) || url.startsWith('http://127.0.0.1:54321') || url.startsWith('data:') || url.startsWith('blob:') || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) return route.continue();
        blocked.push('EXT ' + m + ' ' + url.slice(0, 100)); return route.abort();
      }
      blocked.push(m + ' ' + url.slice(0, 120)); return route.abort();
    });
    const page = await ctx.newPage();
    page.on('dialog', d => d.dismiss());
    page.on('pageerror', e => console.log(`[${lang}/${name}] PAGEERR`, e.message.slice(0, 140)));
    try {
      await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(6000);
      for (const c of clicks) {
        if (c.startsWith('type:')) { await page.locator('textarea').first().fill(lang === 'he' ? c.slice(5) : (lang === 'en' ? '☕ New in the display case! Fresh pistachio croissant every morning from 7:00 #goodmorning #coffee' : '☕ جديد في الواجهة! كرواسون فستق طازج كل صباح من الساعة 7:00 #صباح_الخير #قهوة')); await page.waitForTimeout(800); continue; }
        const txt = c.startsWith('=') ? c.slice(1) : T(lang, c);
        await page.getByText(txt, { exact: true }).locator('visible=true').first().click({ timeout: 8000 });
        await page.waitForTimeout(6000);
      }
      const info = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, url: location.pathname, heb: (document.body.innerText.match(/[\u0590-\u05FF]+/g) || []).length, lines: [...new Set(document.body.innerText.split('\n').filter(l => /[\u0590-\u05FF]/.test(l)))].slice(0, 25) }));
      await page.screenshot({ path: `${OUT}/${name}-${lang}${process.env.SUFFIX || ""}.png`, fullPage: !!full });
      console.log(`${lang}/${name}`, JSON.stringify({ ...info, lines: process.env.PROBE ? info.lines : undefined }));
    } catch (e) { console.log(`${lang}/${name} FAIL`, e.message.slice(0, 120)); }
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(`${OUT}/blocked.txt`, [...new Set(blocked)].join('\n'));
console.log('blocked non-GET/external:', new Set(blocked).size);
