/**
 * Same-origin proxy from the iCaffeOS preview (HTTPS) to the RanTunes
 * server already running on loopback :8080. Avoids mixed content.
 * Authenticates with RanTunes' loopback local-device handshake and
 * keeps the session in memory — never writes tokens to disk or logs.
 */
import http from 'node:http';

const PREFIX = '/rantunes-api';
const UPSTREAM_HOST = '127.0.0.1';
const UPSTREAM_PORT = 8080;

const DROP_REQ_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'upgrade',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'forwarded',
  'cf-connecting-ip',
  'cf-ray',
  'cf-visitor',
  'cookie',
  'host',
  'origin',
]);

const DROP_RES_HEADERS = new Set([
  'set-cookie',
  'connection',
  'keep-alive',
  'transfer-encoding',
]);

function clientIp(req) {
  const addr = req.socket?.remoteAddress || req.connection?.remoteAddress || '';
  return String(addr).replace(/^::ffff:/, '') || '-';
}

function safeProxyPath(url) {
  const raw = String(url || '');
  const cut = raw.split('?')[0];
  return cut.length > 200 ? `${cut.slice(0, 200)}…` : cut;
}

function logProxy(req, status) {
  const ip = clientIp(req);
  const method = String(req.method || 'GET').toUpperCase();
  const path = safeProxyPath(req.url);
  console.log(`[rantunes-proxy] ${method} ${path} ${status} from ${ip}`);
}

function forwardRequestHeaders(src) {
  const out = {};
  for (const [key, value] of Object.entries(src.headers || {})) {
    if (!DROP_REQ_HEADERS.has(key.toLowerCase())) out[key] = value;
  }
  return out;
}

function parseSessionCookie(setCookie) {
  if (!setCookie) return null;
  const first = Array.isArray(setCookie) ? setCookie[0] : String(setCookie).split(',')[0];
  const pair = String(first).split(';')[0].trim();
  if (!pair.startsWith('rt_session=') || pair.length < 16) return null;
  return pair;
}

function loginUpstream() {
  const body = Buffer.from('{}');
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: UPSTREAM_HOST,
      port: UPSTREAM_PORT,
      path: '/api/auth/local-device',
      method: 'POST',
      headers: {
        Host: `${UPSTREAM_HOST}:${UPSTREAM_PORT}`,
        Origin: `http://${UPSTREAM_HOST}:${UPSTREAM_PORT}`,
        'Content-Type': 'application/json',
        'Content-Length': body.length,
        'Accept': 'application/json',
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const cookie = parseSessionCookie(res.headers['set-cookie']);
        if (res.statusCode === 200 && cookie) {
          resolve(cookie);
          return;
        }
        reject(new Error(`local-device login failed (${res.statusCode || 0})`));
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('local-device login timeout'));
    });
    req.end(body);
  });
}

export function rantunesProxyPlugin() {
  let sessionCookie = null;
  let loginInFlight = null;

  const ensureSession = async () => {
    if (sessionCookie) return sessionCookie;
    if (!loginInFlight) {
      loginInFlight = loginUpstream()
        .then((cookie) => {
          sessionCookie = cookie;
          return cookie;
        })
        .finally(() => {
          loginInFlight = null;
        });
    }
    return loginInFlight;
  };

  const proxyOnce = (req, res, cookie, { pipeBody = true } = {}) => new Promise((resolve) => {
    const incoming = String(req.url || '');
    const slash = incoming.indexOf(PREFIX);
    const rest = slash === -1 ? '/' : incoming.slice(slash + PREFIX.length) || '/';
    const path = rest.startsWith('/') ? rest : `/${rest}`;

    const headers = forwardRequestHeaders(req);
    headers.Host = `${UPSTREAM_HOST}:${UPSTREAM_PORT}`;
    headers.Cookie = cookie;

    const proxyReq = http.request({
      host: UPSTREAM_HOST,
      port: UPSTREAM_PORT,
      path,
      method: req.method,
      headers,
    }, (proxyRes) => {
      if (proxyRes.statusCode === 401) {
        proxyRes.resume();
        resolve('unauthorized');
        return;
      }
      res.statusCode = proxyRes.statusCode;
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        if (DROP_RES_HEADERS.has(key.toLowerCase())) continue;
        if (value !== undefined) res.setHeader(key, value);
      }
      proxyRes.pipe(res);
      proxyRes.on('end', () => resolve('ok'));
      proxyRes.on('error', () => resolve('error'));
    });

    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ error: 'RanTunes unavailable' }));
      } else {
        res.destroy();
      }
      resolve('error');
    });
    proxyReq.setTimeout(120000, () => {
      proxyReq.destroy();
    });
    if (pipeBody) req.pipe(proxyReq);
    else proxyReq.end();
  });

  const handler = async (req, res, next) => {
    const raw = String(req.url || '').split('?')[0];
    const pathOnly = raw.replace(/https?:\/\/[^/]+/i, '');
    if (pathOnly !== PREFIX && !pathOnly.startsWith(`${PREFIX}/`)) {
      return next();
    }

    const finish = (status) => {
      if (!res.headersSent) {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        const message = status === 401 ? 'Authentication required' : 'RanTunes unavailable';
        res.end(JSON.stringify({ error: message }));
      }
      logProxy(req, status);
    };

    try {
      let cookie;
      try {
        cookie = await ensureSession();
      } catch {
        finish(502);
        return;
      }

      let result = await proxyOnce(req, res, cookie);
      if (result === 'unauthorized') {
        sessionCookie = null;
        try {
          cookie = await ensureSession();
        } catch {
          finish(401);
          return;
        }
        // Body was already consumed on the first attempt; only retry
        // idempotent requests that do not need a body.
        if (req.method === 'GET' || req.method === 'HEAD') {
          result = await proxyOnce(req, res, cookie, { pipeBody: false });
        }
        if (result === 'unauthorized') {
          finish(401);
          return;
        }
      }
      if (result === 'error') {
        logProxy(req, res.statusCode || 502);
        return;
      }
      if (result === 'ok') {
        logProxy(req, res.statusCode || 200);
      }
    } catch {
      finish(502);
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
    name: 'rantunes-same-origin-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}
