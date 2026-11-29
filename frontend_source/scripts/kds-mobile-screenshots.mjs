import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', 'kds-preview-static');
const outDir = path.resolve(__dirname, '..', 'kds-mobile-screenshots');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      let filePath = path.join(root, decodeURIComponent(url.pathname));
      if (url.pathname === '/' || url.pathname.endsWith('/')) {
        filePath = path.join(root, 'kds-mobile-preview.html');
      }
      if (!filePath.startsWith(root)) {
        res.writeHead(403);
        res.end();
        return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          fs.readFile(path.join(root, 'kds-mobile-preview.html'), (err2, html) => {
            if (err2) {
              res.writeHead(404);
              res.end('not found');
              return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
          });
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      if (port === 4028 || port === 3001) {
        server.close();
        reject(new Error(`refusing reserved port ${port}`));
        return;
      }
      resolve({ server, port });
    });
  });
}

const shots = [
  { file: 'kds-overview-he-390-checker.png', width: 390, height: 844, lang: 'he', station: 'Checker' },
  { file: 'kds-overview-he-390-kitchen.png', width: 390, height: 844, lang: 'he', station: 'Kitchen' },
  { file: 'kds-overview-he-360-bar.png', width: 360, height: 800, lang: 'he', station: 'Bar' },
  { file: 'kds-overview-en-390-checker.png', width: 390, height: 844, lang: 'en', station: 'Checker' },
  { file: 'kds-overview-he-390-sheet.png', width: 390, height: 844, lang: 'he', station: 'Checker', sheet: 'ord-mix' },
];

const { server, port } = await startServer();
console.log(`serving ${root} on http://127.0.0.1:${port}`);
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
try {
  for (const shot of shots) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height },
      locale: shot.lang === 'en' ? 'en-US' : 'he-IL',
    });
    await context.addInitScript(({ lang, station }) => {
      localStorage.setItem('i18nextLng', lang);
      localStorage.setItem('kds_station_view', station);
    }, { lang: shot.lang, station: shot.station });
    const page = await context.newPage();
    const params = new URLSearchParams({ lang: shot.lang, station: shot.station });
    if (shot.sheet) params.set('sheet', shot.sheet);
    const url = `http://127.0.0.1:${port}/kds-mobile-preview.html?${params.toString()}`;
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="kds-mobile-overview"]');
    await page.waitForSelector('[data-testid="kds-station-switcher"]');
    if (shot.sheet) {
      await page.waitForSelector('[data-testid="kds-bottom-sheet"]');
    }
    await page.waitForTimeout(400);
    const dest = path.join(outDir, shot.file);
    await page.screenshot({ path: dest, fullPage: false });
    console.log('wrote', dest);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
