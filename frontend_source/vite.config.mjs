import path from "path";
import { fileURLToPath } from "url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tagger from "@dhiwise/component-tagger";
import fs from 'node:fs';
import { rantunesProxyPlugin } from './vite-plugin-rantunes-proxy.js';
import { smsLocalSendPlugin } from './vite-plugin-sms-local-send.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const readQuotedEnvValue = (name) => {
    const files = [
      path.resolve(process.cwd(), '.env.local'),
      path.resolve(process.cwd(), '.env'),
      path.resolve(process.cwd(), 'supabase/.env'),
    ];
    const pattern = new RegExp('^' + name + '\\s*=\\s*(.*)$', 'm');
    for (const file of files) {
      if (!fs.existsSync(file)) continue;
      const match = fs.readFileSync(file, 'utf8').match(pattern);
      if (!match) continue;
      let raw = match[1].trim();
      if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
        raw = raw.slice(1, -1);
      }
      if (raw) return raw;
    }
    return '';
  };
  const isLite = env.VITE_APP_MODE === 'lite';
  const rootDir = process.cwd();

  const backendTarget = process.env.DOCKER_ENV === 'true'
    ? 'http://backend:8081'
    : 'http://localhost:8081';


  const smsBalancePlugin = () => {
    const isBalancePath = (req) => {
      const raw = String(req.url || '').split('?')[0];
      const url = raw.replace(/https?:\/\/[^/]+/i, '');
      return url === '/api/sms-balance' || url === '/api/sms/balance';
    };
    const handler = async (req, res, next) => {
      if (req.method !== 'GET' || !isBalancePath(req)) return next();
      const key = readQuotedEnvValue('GLOBAL_SMS_API_KEY') || readQuotedEnvValue('SMS_API_KEY') || String(env.GLOBAL_SMS_API_KEY || env.SMS_API_KEY || '').trim();
      if (!key) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ success: false, error: 'not_configured' }));
        return;
      }
      try {
        const upstream = await fetch('https://sapi.itnewsletter.co.il/api/restApiSms/getBalance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ ApiKey: key }),
        });
        const data = await upstream.json();
        const ok = data?.success === true || data?.success === 'true';
        const rawBalance = data?.result ?? data?.balance ?? data?.Balance ?? data?.smsBalance;
        const balance = ok ? Number(rawBalance) : null;
        console.log('[sms-balance]', JSON.stringify({
          keyLen: key.length,
          upstream: upstream.status,
          ok,
          fields: data && typeof data === 'object' ? Object.keys(data) : [],
          resultType: rawBalance === null || rawBalance === undefined ? String(rawBalance) : typeof rawBalance,
        }));
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({
          success: ok,
          balance: Number.isFinite(balance) ? balance : null,
        }));
      } catch {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ success: false }));
      }
    };
    const install = (server) => {
      const attach = () => {
        const stack = server.middlewares.stack;
        if (!stack.some((layer) => layer.handle === handler)) {
          stack.unshift({ route: '', handle: handler });
        }
      };
      attach();
      return attach;
    };
    return {
      name: 'sms-balance-endpoint',
      configureServer: install,
      configurePreviewServer: install,
    };
  };

  const plugins = [
    react(),
    tagger(),
    smsBalancePlugin(),
    rantunesProxyPlugin(),
  ];

  const srcPath = path.resolve(__dirname, "./src");

  const aliases = {
    "@": srcPath,
  };

  if (isLite) {
    const emptyModule = path.resolve(__dirname, "./src/emptyModule.jsx");
    aliases['framer-motion'] = emptyModule;
    aliases['recharts'] = emptyModule;
  }


  // ═══ Teltonika TRB950 Local Modem SMS Plugin ═══
  // Primary: Send via modem at 192.168.1.1:4433
  // Fallback: Cloud API at sapi.itnewsletter.co.il
  const smsModemPlugin = () => ({
    name: 'sms-modem-gateway',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        // Only intercept SMS send requests
        if (req.method !== 'POST' || !req.url?.includes('/api/sms/sendSmsToRecipients')) {
          return next();
        }

        // Parse request body
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', async () => {
          try {
            const data = JSON.parse(body);
            const phone = (data.destinations || '').replace(/\D/g, '');
            const text = data.txtSMSmessage || '';
            const time = new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });

            if (!phone || !text) {
              return next(); // Let proxy handle invalid requests
            }

            console.log(`\n📱 ═══════════════════════════════════════`);
            console.log(`📱 SMS OUT  │ ${time}`);
            console.log(`📱 Phone    │ ${phone}`);
            console.log(`📱 Message  │ ${text.slice(0, 50)}...`);

            // ── Try Teltonika Modem First ──
            try {
              const https = await import('https');
              if (!env.SMS_MODEM_USER || !env.SMS_MODEM_PASSWORD) throw new Error('SMS_MODEM_USER/SMS_MODEM_PASSWORD not set in .env.local');
              const modemUrl = `https://192.168.1.1:4433/cgi-bin/sms_send?username=${env.SMS_MODEM_USER}&password=${env.SMS_MODEM_PASSWORD}&number=${phone}&text=${encodeURIComponent(text)}`;

              const modemResult = await new Promise((resolve, reject) => {
                const modemReq = https.get(modemUrl, { rejectUnauthorized: false, timeout: 8000 }, (modemRes) => {
                  let responseData = '';
                  modemRes.on('data', chunk => responseData += chunk);
                  modemRes.on('end', () => {
                    if (modemRes.statusCode >= 200 && modemRes.statusCode < 300) {
                      resolve({ success: true, data: responseData });
                    } else {
                      reject(new Error(`Modem HTTP ${modemRes.statusCode}: ${responseData}`));
                    }
                  });
                });
                modemReq.on('error', reject);
                modemReq.on('timeout', () => { modemReq.destroy(); reject(new Error('Modem timeout')); });
              });

              console.log(`📱 Method   │ 🏭 MODEM (Teltonika TRB950)`);
              console.log(`✅ Modem Response │ ${modemResult.data.slice(0, 120)}`);
              console.log(`📱 ═══════════════════════════════════════\n`);

              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, result: 1, resultJSON: '[]', errDesc: '', method: 'modem' }));
              return;

            } catch (modemErr) {
              console.log(`📱 Method   │ ⚠️ MODEM FAILED → Falling back to Cloud API`);
              console.log(`📱 Error    │ ${modemErr.message}`);
            }

            // ── Fallback: Cloud SMS API ──
            try {
              const cloudUrl = 'https://sapi.itnewsletter.co.il/api/restApiSms/sendSmsToRecipients';
              const cloudRes = await fetch(cloudUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
              });
              const cloudResult = await cloudRes.json();

              const icon = cloudResult.success ? '✅' : '❌';
              console.log(`📱 Method   │ ☁️ CLOUD API (itnewsletter)`);
              console.log(`${icon} Cloud Response │ ${JSON.stringify(cloudResult).slice(0, 120)}`);
              console.log(`📱 ═══════════════════════════════════════\n`);

              res.writeHead(cloudRes.status, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ...cloudResult, method: 'cloud' }));
            } catch (cloudErr) {
              console.log(`❌ BOTH MODEM AND CLOUD FAILED │ ${cloudErr.message}`);
              console.log(`📱 ═══════════════════════════════════════\n`);
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Both modem and cloud SMS failed', method: 'none' }));
            }

          } catch (parseErr) {
            console.error('❌ SMS Plugin parse error:', parseErr.message);
            return next(); // Let proxy handle malformed requests
          }
        });
      });
    }
  });

  const proxy = {
        // Social publishing service (services/social-meta, 127.0.0.1 only). Must stay before "/api".
        // Menu import AI service (services/menu-import, 127.0.0.1 only): mapping, enrichment, FLUX images, background removal.
        // xfwd lets the service rate-limit per real client. Must stay before "/api". NOT exposed beyond this narrow prefix.
        "/api/menu-import": { target: env.MENU_IMPORT_URL || "http://127.0.0.1:8799", changeOrigin: false, secure: false, xfwd: true },
        // Floor-setup service (services/floor-setup, 127.0.0.1 only): onboarding floor plan, style photo, local FLUX redraw.
        "/api/floor-setup": { target: env.FLOOR_SETUP_URL || "http://127.0.0.1:8806", changeOrigin: false, secure: false, xfwd: true },
        "/api/social/meta": { target: env.SOCIAL_META_URL || "http://127.0.0.1:8796", changeOrigin: false, secure: false },
        "/api/social/hub": { target: env.SOCIAL_META_URL || "http://127.0.0.1:8796", changeOrigin: false, secure: false },
        "/item": { target: backendTarget, changeOrigin: true, secure: false },
        "/api/marketing": { target: backendTarget, changeOrigin: true, secure: false },
        "/api/maya": { target: backendTarget, changeOrigin: true, secure: false },
        // SMS proxy is now handled by smsModemPlugin above — this proxy is kept as a catch-all
        // for non-send SMS routes (like balance check)
        "/api/sms": {
          target: "https://sapi.itnewsletter.co.il",
          changeOrigin: true,
          secure: true,
          // /api/sms-balance must not be rewritten to the provider (prefix clash).
          bypass(req) {
            const url = String(req.url || '').split('?')[0];
            if (url === '/api/sms-balance' || url === '/api/sms/balance') return url;
          },
          rewrite: (path) => path.replace(/^\/api\/sms/, "/api/restApiSms"),
        },
        "/api": { target: backendTarget, changeOrigin: true, secure: false },
        "/supabase-api": {
          target: "http://127.0.0.1:54321",
          changeOrigin: true,
          secure: false,
          ws: true,
          rewrite: (path) => path.replace(/^\/supabase-api/, ""),
        },
        "/edge-node": {
          target: "http://100.112.253.49:8090",
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/edge-node/, ""),
        },
        "/studio": {
          target: "http://localhost:5002",
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/studio/, ""),
        },
        "/health": { target: backendTarget, changeOrigin: true, secure: false },
        "/music/volumes": { target: backendTarget, changeOrigin: true },
        "/music/library": { target: backendTarget, changeOrigin: true },
        "/music/scan": { target: backendTarget, changeOrigin: true },
        "/music/stream": { target: backendTarget, changeOrigin: true },
        "/music/folders": { target: backendTarget, changeOrigin: true },
        "/music/process": { target: backendTarget, changeOrigin: true },
        "/music/cover": { target: backendTarget, changeOrigin: true },
        "/music/sync": { target: backendTarget, changeOrigin: true },
        "/music/youtube": { target: backendTarget, changeOrigin: true },
        "/ollama": {
          target: process.env.DOCKER_ENV === 'true' ? "http://host.docker.internal:11434/api" : "http://localhost:11434/api",
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/ollama/, ""),
        },
      };

  const previewProxy = Object.fromEntries(
    Object.entries(proxy).map(([route, opts]) => {
      const target = String(opts.target || '');
      const failFast = target.includes(':8081') || target.includes(':5002');
      return [route, failFast ? { ...opts, timeout: 800, proxyTimeout: 800 } : opts];
    })
  );

  return {
    base: '/',
    build: {
      outDir: "dist",
      chunkSizeWarningLimit: isLite ? 500 : 2000,
      minify: "terser",
      terserOptions: {
        compress: {
          drop_console: true,
          drop_debugger: true,
        },
      },
      rollupOptions: {
        plugins: [],
      },
    },
    plugins: [react(), tagger(), smsBalancePlugin(), smsLocalSendPlugin(env), rantunesProxyPlugin()].filter(Boolean),
    resolve: {
      alias: aliases,
      dedupe: ['react', 'react-dom'],
    },
    server: {
      port: 4028,
      host: "0.0.0.0",
      strictPort: false,
      allowedHosts: 'all',
      // Force no-cache so tablets always get fresh code after restart
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
      hmr: {
        // Let Vite auto-detect host from window.location (works for LAN devices)
        port: 4028,
      },
      proxy,
    },
    // `vite preview` does not inherit server.proxy; keep /supabase-api working
    // on the Tailscale preview. Short timeouts only for backends that are often down.
    preview: {
      port: 4028,
      strictPort: false,
      allowedHosts: 'all',
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
      proxy: previewProxy,
      // Optional Tailscale HTTPS: set ICAFFEOS_PREVIEW_CERT / ICAFFEOS_PREVIEW_KEY
      // to PEM paths outside the repo (e.g. ~/certs). Never commit those files.
      https: (process.env.ICAFFEOS_PREVIEW_CERT && process.env.ICAFFEOS_PREVIEW_KEY)
        ? {
            cert: fs.readFileSync(process.env.ICAFFEOS_PREVIEW_CERT),
            key: fs.readFileSync(process.env.ICAFFEOS_PREVIEW_KEY),
          }
        : undefined,
    },
  };
});
