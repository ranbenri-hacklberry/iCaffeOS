// Screenshot the import wizard against a `vite preview` build (127.0.0.1 only).
// usage: node shoot-flow.cjs <lang he|en|ar> <sample> <outDir> [imageRows=1]
const { createRequire } = require('module');
const req = createRequire(process.env.PUPPETEER_FROM || process.cwd() + '/');
const puppeteer = req('puppeteer');
const lang = process.argv[2] || 'he';
const sample = process.argv[3] || 'sample-hebrew-coffee-shop-messy';
const out = process.argv[4] || '/tmp/shots';
const imageRows = Number(process.argv[5] ?? 1);
const BASE = process.env.BASE || 'http://127.0.0.1:4311';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const t0 = Date.now(); const times = {};
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  const errs = [];
  page.on('response', (r) => { if (r.url().includes('/api/menu-import')) console.log('api', r.status(), r.request().method(), r.url().replace(BASE, '')); });
  
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument((l) => { localStorage.setItem('i18nextLng', l); localStorage.setItem('language', l); localStorage.setItem('app_language', l); }, lang);
  await page.goto(BASE + '/menu-import-sandbox', { waitUntil: 'networkidle2' });
  await page.waitForSelector('[data-testid=menu-import]', { timeout: 20000 });
  const shot = async (n) => { await sleep(400); await page.screenshot({ path: `${out}/${lang}-${n}.png`, fullPage: false }); };
  const click = async (id) => { await page.waitForSelector(`[data-testid=${id}]`, { timeout: 30000 }); await page.click(`[data-testid=${id}]`); };
  await shot('1-upload');
  await click(sample);
  await page.waitForSelector('[data-testid=map-state]', { timeout: 120000 });
  await page.waitForFunction(() => document.querySelector('[data-testid=map-state]')?.textContent?.length > 3, { timeout: 120000 });
  await page.waitForSelector('[data-testid=to-enrich]:not([disabled])', { timeout: 240000 });
  times.mappingMs = Date.now() - t0;
  await shot('2-mapping');
  await click('to-enrich');
  await click('run-enrich');
  const te = Date.now();
  await page.waitForSelector('[data-testid=enrich-done],[data-testid=enrich-fallback]', { timeout: 240000 });
  times.enrichMs = Date.now() - te;
  await shot('3-enrich');
  // image suggestions for first N rows
  const btns = await page.$$('[data-testid=img-create]');
  const ti = Date.now();
  for (let i = 0; i < Math.min(imageRows, btns.length); i++) { await btns[i].click(); }
  if (imageRows) {
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid=img-suggestion]').length >= n, { timeout: 600000 }, imageRows);
    times.imageMs = Date.now() - ti;
    await page.evaluate(() => document.querySelector('[data-testid=img-suggestion]')?.scrollIntoView({ block: 'center' }));
    await shot('4-images');
  }
  await click('accept-all').catch(() => {});
  await sleep(500);
  await click('to-preview');
  await page.waitForSelector('[data-testid=summary]', { timeout: 20000 });
  await shot('5-preview');
  await click('do-import');
  await page.waitForSelector('[data-testid=import-result]', { timeout: 60000 });
  await page.evaluate(() => document.querySelector('[data-testid=import-result]')?.scrollIntoView({ block: 'center' }));
  await shot('6-result');
  console.log(JSON.stringify({ lang, sample, times, errs: errs.slice(0, 8) }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
