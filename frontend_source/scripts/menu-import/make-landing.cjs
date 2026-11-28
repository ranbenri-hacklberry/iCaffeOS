// Compose landing images (before/after + dish gallery) from the screenshots. usage: node make-landing.cjs <scratchDir> <outDir>
const fs = require('fs'); const path = require('path');
const { createRequire } = require('module');
const puppeteer = createRequire('/Users/rani/Projects/Resorty/')('puppeteer');
const XLSX = require(path.join(process.cwd(), 'node_modules/xlsx'));
const [scratch, out] = [process.argv[2], process.argv[3]];
fs.mkdirSync(out, { recursive: true });
const fx = path.join(process.cwd(), 'src/lib/menuImport/__fixtures__');
const b64 = (f, m) => `data:${m};base64,${fs.readFileSync(f).toString('base64')}`;
const sheet = (file) => { const wb = XLSX.read(fs.readFileSync(path.join(fx, file)), { type: 'buffer' }); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false }); };
const T = {
  he: { dir: 'rtl', before: 'לפני: קובץ האקסל שלכם', after: 'אחרי: תפריט מוכן לקופה', file: 'hebrew-coffee-shop-messy.xlsx', shot: 'he-5-preview.png' },
  en: { dir: 'ltr', before: 'Before: your spreadsheet', after: 'After: a menu ready for the POS', file: 'english-cafe.xlsx', shot: 'en-5-preview.png' },
  ar: { dir: 'rtl', before: 'قبل: ملف الإكسل الخاص بكم', after: 'بعد: قائمة جاهزة للكاشير', file: 'arabic-sweets.csv', shot: 'ar-5-preview.png' },
};
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  for (const [lang, t] of Object.entries(T)) {
    let rows;
    if (t.file.endsWith('.csv')) rows = fs.readFileSync(path.join(fx, t.file), 'utf8').replace(/^\uFEFF/, '').trim().split('\n').map((l) => l.split(';'));
    else rows = sheet(t.file);
    rows = rows.slice(0, 9).map((r) => r.slice(0, 5));
    const cols = Math.max(...rows.map((r) => r.length));
    const letters = 'ABCDEF';
    const tbl = `<table><tr><th></th>${Array.from({ length: cols }, (_, i) => `<th>${letters[i]}</th>`).join('')}</tr>${rows.map((r, i) => `<tr><th>${i + 1}</th>${Array.from({ length: cols }, (_, c) => `<td>${String(r[c] ?? '').slice(0, 22)}</td>`).join('')}</tr>`).join('')}</table>`;
    const html = `<html dir="ltr"><body style="margin:0;font-family:-apple-system,Arial,sans-serif;background:#f8fafc;width:1600px;height:760px;display:flex;gap:28px;align-items:center;justify-content:center;padding:0 30px;box-sizing:border-box">
      <style>table{border-collapse:collapse;font-size:12px;background:#fff;box-shadow:0 2px 12px #0002}td,th{border:1px solid #cbd5e1;padding:4px 8px;white-space:nowrap}th{background:#e2e8f0;font-weight:600;color:#475569}h2{font-size:22px;margin:0 0 12px}.c{flex:0 0 auto}.arrow{font-size:60px;color:#ea580c}</style>
      <div class="c" style="width:640px" dir="${t.dir}"><h2>${t.before}</h2>${tbl}</div><div class="arrow">→</div>
      <div class="c" style="width:820px" dir="${t.dir}"><h2>${t.after}</h2><img src="${b64(path.join(scratch, 'shots2', t.shot), 'image/png')}" style="width:820px;border-radius:14px;box-shadow:0 2px 12px #0003"></div></body></html>`;
    await page.setViewport({ width: 1600, height: 760 });
    await page.setContent(html); await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: path.join(out, `before-after-${lang}.png`) });
  }
  // dish gallery: original -> white -> brand (image editor output)
  const dishes = ['cappuccino', 'burger', 'cheesecake', 'sabich'];
  const cell = (d, k) => `<img src="${b64(path.join(scratch, 'landing', `${d}-${k}.webp`), 'image/webp')}" style="width:230px;height:230px;border-radius:14px">`;
  const html = `<html><body style="margin:0;background:#fff;font-family:Arial;width:1100px;padding:20px;box-sizing:border-box"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px">${['original', 'white', 'brand'].map((k) => dishes.map((d) => cell(d, k)).join('')).join('')}</div></body></html>`;
  await page.setViewport({ width: 1100, height: 760 }); await page.setContent(html); await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.join(out, 'dish-images-original-white-brand.png'), fullPage: true });
  await browser.close();
})();
