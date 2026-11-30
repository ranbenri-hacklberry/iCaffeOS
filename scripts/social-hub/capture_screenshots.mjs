import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/Users/rani/icaffeos-assistant/shots/node_modules/');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FRONTEND_DIR = path.join(ROOT, 'frontend_source');
const SVC_DIR = path.join(ROOT, 'services/social-meta');
const OUT_DIR = path.join(ROOT, 'docs/antigravity/screens/social-hub');
const DATA_DIR = `/tmp/icaffeos-social-hub-shots-${process.pid}`;
const EXE = process.env.HOME + '/Library/Caches/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-mac-arm64/chrome-headless-shell';

const GW_PORT = 8795;
const PREVIEW_PORT = 4198;
const BASE = `http://127.0.0.1:${PREVIEW_PORT}`;
const PIN = process.env.SOCIAL_DEMO_PIN || '0000';
const BIZ = '22222222-2222-2222-2222-222222222222';
const USER = {
  id: '43c84372-c01c-478c-8a3b-c2f3c6bb9605',
  name: 'מנהל משמרת',
  business_id: BIZ,
  access_level: 'admin',
  is_admin: true,
  role: 'admin',
  business_name: 'קפה שקד',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealth(url) {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* wait */ }
    await sleep(200);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(DATA_DIR, { recursive: true, force: true });

let gwProc = null;
let previewProc = null;
let browser = null;

try {
  gwProc = spawn(process.execPath, ['server.mjs'], {
    cwd: SVC_DIR,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: 'development',
      META_GRAPH_MOCK: '1',
      SOCIAL_META_PORT: String(GW_PORT),
      SOCIAL_META_DATA_DIR: DATA_DIR,
      SOCIAL_APP_ORIGIN: BASE,
      SOCIAL_DEMO_PIN: PIN,
      SOCIAL_DEMO_BUSINESS_IDS: BIZ,
      SOCIAL_SESSION_KEY: 's'.repeat(48),
      META_TOKEN_KEK: 'k'.repeat(48),
    },
    stdio: 'ignore',
  });
  await waitHealth(`http://127.0.0.1:${GW_PORT}/api/social/hub/health`);

  previewProc = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT)], {
    cwd: FRONTEND_DIR,
    env: {
      ...process.env,
      SOCIAL_META_URL: `http://127.0.0.1:${GW_PORT}`,
    },
    stdio: 'ignore',
  });
  await waitHealth(`${BASE}/`);

  browser = await chromium.launch({ executablePath: EXE, headless: true });

  async function openContext(viewport) {
    const ctx = await browser.newContext({ viewport, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
    await ctx.addInitScript(({ u }) => {
      localStorage.setItem('i18nextLng', 'he');
      localStorage.setItem('kiosk_user', JSON.stringify(u));
      localStorage.setItem('kiosk_auth_time', String(Date.now()));
      localStorage.setItem('block_background_sync', 'true');
      localStorage.setItem('business_id', u.business_id);
      localStorage.setItem('businessId', u.business_id);
      localStorage.setItem('device_trusted_token', 'local-demo-device');
    }, { u: USER });

    await ctx.route('**/*', (route) => {
      const r = route.request();
      const url = r.url();
      const allowed = url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:') || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url);
      if (allowed) return route.continue();
      return route.abort();
    });
    return ctx;
  }

  // 1. Desktop 1280x800
  const ctx1280 = await openContext({ width: 1280, height: 800 });
  const page = await ctx1280.newPage();
  await page.goto(`${BASE}/social`, { waitUntil: 'networkidle' });

  // Authenticate hub session in browser context + connect mock providers for rich UI
  await page.evaluate(async ({ biz, pin }) => {
    const post = (p, body) => fetch(`/api/social/hub${p}?businessId=${biz}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-iCaffeOS-Social': '1' },
      body: JSON.stringify({ ...body, businessId: biz }),
    });
    await post('/session', { pin });
    await post('/connect/media_xai/submit', { apiKey: 'xai-mock-demo' });
    await post('/connect/sms_itnewsletter/submit', { apiKey: 'sms-mock', originator: '0548317887' });
    await post('/connect/whatsapp_waha/submit', { mockConfirm: true, phoneNumber: '050-000-1234' });
  }, { biz: BIZ, pin: PIN });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // Screenshot 1: /social publish (1280x800)
  await page.fill('[data-testid="publish-body-input"]', 'בוקר טוב מקפה שקד! ☕ קרואסון פיסטוק טרי יצא מהתנור #קפה #בוקרטוב');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, 'social-publish-1280.png'), fullPage: false });
  const overflowPublish1280 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

  // Screenshot 2: MediaGeneratorDialog (1280x800)
  await page.click('[data-testid="publish-open-ai-media"]');
  await page.waitForSelector('[data-testid="media-generator-dialog"]');
  await page.fill('[data-testid="media-prompt-input"]', 'קרואסון פיסטוק טרי ליד קפוצ׳ינו באור בוקר');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'social-media-generator-1280.png'), fullPage: false });
  await page.click('[data-testid="media-generator-dialog"] button[aria-label="סגור"]');

  // Screenshot 3: Connections Drawer (1280x800)
  await page.click('[data-testid="social-connections-drawer-btn"]');
  await page.waitForSelector('[data-testid="social-connections-drawer"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'social-connections-drawer-1280.png'), fullPage: false });
  await page.click('[data-testid="social-connections-drawer"] button[aria-label="סגור"]');

  // Screenshot 4: /social?tab=messages (1280x800)
  await page.click('[data-testid="social-tab-messages"]');
  await page.waitForSelector('[data-testid="unified-inbox-page"]');
  await page.waitForTimeout(500);
  await page.click('[data-testid="conversation-row-wa-croissant"]');
  await page.waitForSelector('[data-testid="inbox-thread"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'social-inbox-1280.png'), fullPage: false });
  const overflowInbox1280 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

  // Screenshot 5 & 6: Settings > אינטגרציות + שימוש (1280x800)
  await page.goto(`${BASE}/owner-settings?tab=integrations`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="settings-integrations-tab"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, 'settings-integrations-1280.png'), fullPage: false });
  await page.click('[data-testid="integrations-usage-toggle"]');
  await page.waitForSelector('[data-testid="media-usage-panel"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_DIR, 'settings-usage-1280.png'), fullPage: false });

  await ctx1280.close();

  // 2. Mobile / narrow 390x844
  const ctx390 = await openContext({ width: 390, height: 844 });
  const mPage = await ctx390.newPage();
  await mPage.goto(`${BASE}/social`, { waitUntil: 'networkidle' });
  await mPage.evaluate(async ({ biz, pin }) => {
    await fetch(`/api/social/hub/session?businessId=${biz}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-iCaffeOS-Social': '1' },
      body: JSON.stringify({ businessId: biz, pin }),
    });
  }, { biz: BIZ, pin: PIN });
  await mPage.reload({ waitUntil: 'networkidle' });
  await mPage.waitForTimeout(400);
  await mPage.screenshot({ path: path.join(OUT_DIR, 'social-publish-390.png'), fullPage: false });
  const overflowPublish390 = await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

  await mPage.click('[data-testid="social-tab-messages"]');
  await mPage.waitForSelector('[data-testid="unified-inbox-page"]');
  await mPage.waitForTimeout(500);
  await mPage.screenshot({ path: path.join(OUT_DIR, 'social-inbox-390.png'), fullPage: false });
  const overflowInbox390 = await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

  await mPage.goto(`${BASE}/owner-settings?tab=integrations`, { waitUntil: 'networkidle' });
  await mPage.waitForSelector('[data-testid="settings-integrations-tab"]');
  await mPage.waitForTimeout(400);
  await mPage.screenshot({ path: path.join(OUT_DIR, 'settings-integrations-390.png'), fullPage: false });

  await ctx390.close();

  console.log(JSON.stringify({
    ok: true,
    outDir: OUT_DIR,
    files: fs.readdirSync(OUT_DIR).sort(),
    overflow: {
      publish1280: overflowPublish1280,
      inbox1280: overflowInbox1280,
      publish390: overflowPublish390,
      inbox390: overflowInbox390,
    },
  }, null, 2));
} finally {
  if (browser) await browser.close().catch(() => {});
  if (previewProc) previewProc.kill('SIGTERM');
  if (gwProc) gwProc.kill('SIGTERM');
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}
