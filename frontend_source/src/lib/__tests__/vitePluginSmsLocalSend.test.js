import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { smsLocalSendPlugin } from '../../../vite-plugin-sms-local-send.js';

function invokePlugin(plugin, { url, method = 'POST', body = null }) {
  return new Promise((resolve) => {
    let mw;
    const fakeServer = {
      middlewares: {
        stack: [],
      },
    };
    fakeServer.middlewares.stack.unshift = (layer) => { mw = layer.handle; };
    plugin.configureServer(fakeServer);

    const req = new EventEmitter();
    req.url = url;
    req.method = method;

    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      end(chunk) {
        resolve({ status: res.statusCode, headers, body: JSON.parse(String(chunk || '{}')) });
      },
    };

    mw(req, res, () => resolve({ next: true }));
    if (body !== null) {
      req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
    }
    req.emit('end');
  });
}

describe('vite-plugin-sms-local-send', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('defaults to dry_run and never calls upstream fetch or logs phone/text', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;

    const plugin = smsLocalSendPlugin({ SMS_DRY_RUN: '1' });
    const out = await invokePlugin(plugin, {
      url: '/api/sms/local-send',
      body: { phone: '0506102416', message: 'הזמנה סודית 99', dryRun: false },
    });

    expect(out.status).toBe(200);
    expect(out.body).toEqual({ ok: true, dryRun: true, outcome: 'dry_run' });
    expect(fetchSpy).not.toHaveBeenCalled();

    const logs = infoSpy.mock.calls.flat().join(' ');
    expect(logs).not.toContain('0506102416');
    expect(logs).not.toContain('הזמנה סודית');
  });

  it('maps HTTP 200 + {success:false} to provider_error and accepted success to accepted (never sent/delivered)', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const env = {
      SMS_DRY_RUN: '0',
      GLOBAL_SMS_API_KEY: 'test-key-xyz',
      GLOBAL_SMS_ORIGINATOR: '0548317887',
    };

    // Case 1: HTTP 200 with success:false
    globalThis.fetch = vi.fn(async () => ({
      status: 200,
      text: async () => JSON.stringify({ success: false, result: 0, errDesc: 'e 1' }),
    }));
    const plugin1 = smsLocalSendPlugin(env);
    const failRes = await invokePlugin(plugin1, {
      url: '/api/sms/local-send',
      body: { phone: '0501112233', message: 'טקסט בדיקה', dryRun: false },
    });
    expect(failRes.status).toBe(502);
    expect(failRes.body.ok).toBe(false);
    expect(failRes.body.outcome).toBe('provider_error');
    expect(failRes.body.errDesc).toBe('e 1');

    // Case 2: HTTP 200 with success:true -> accepted (NOT sent / delivered)
    globalThis.fetch = vi.fn(async () => ({
      status: 200,
      text: async () => JSON.stringify({ success: true, result: 1, errDesc: '' }),
    }));
    const okRes = await invokePlugin(plugin1, {
      url: '/api/sms/local-send',
      body: { phone: '0509998877', message: 'הזמנה מוכנה', dryRun: false },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.ok).toBe(true);
    expect(okRes.body.outcome).toBe('accepted');

    // Case 3: Immediate second send to same phone hits cooldown 429
    const rlRes = await invokePlugin(plugin1, {
      url: '/api/sms/local-send',
      body: { phone: '0509998877', message: 'הודעה שנייה', dryRun: false },
    });
    expect(rlRes.status).toBe(429);
    expect(rlRes.body.error).toBe('cooldown');

    const logs = infoSpy.mock.calls.flat().join(' ');
    expect(logs).not.toContain('0501112233');
    expect(logs).not.toContain('0509998877');
    expect(logs).not.toContain('טקסט בדיקה');
    expect(logs).not.toContain('הזמנה מוכנה');
  });
});
