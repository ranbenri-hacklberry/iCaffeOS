// @vitest-environment node
import { describe, it, expect } from 'vitest';
import express from 'express';
import http from 'node:http';
import { createWhatsappShimRouter } from '../../../backend/api/whatsappShim.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

describe('H1: /api/whatsapp/* backward-compatible shim', () => {
  it('supports status, connect, send (dry-run), and logout without ever returning 503', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/whatsapp', createWhatsappShimRouter({
      socialMetaUrl: 'http://127.0.0.1:1', // unreachable hub
      fetchFn: async () => { throw new Error('ECONNREFUSED'); },
    }));

    const { server, baseUrl } = await listen(app);
    try {
      const st1 = await fetch(`${baseUrl}/api/whatsapp/status`);
      expect(st1.status).toBe(200);
      const d1 = await st1.json();
      expect(d1.ok).toBe(true);
      expect(d1.dryRun).toBe(true);
      expect(d1.status).toBe('mock_ready');

      const conn = await fetch(`${baseUrl}/api/whatsapp/connect`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mockConfirm: true }),
      });
      expect(conn.status).toBe(200);
      const dc = await conn.json();
      expect(dc.status).toBe('connected');
      expect(dc.dryRun).toBe(true);

      const send = await fetch(`${baseUrl}/api/whatsapp/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: '0501234567', text: 'שלום צוות!' }),
      });
      expect(send.status).toBe(200);
      const ds = await send.json();
      expect(ds.ok).toBe(true);
      expect(ds.dryRun).toBe(true);
      expect(ds.status).toBe('dry_run');

      const out = await fetch(`${baseUrl}/api/whatsapp/logout`, { method: 'POST' });
      expect(out.status).toBe(200);
      const dl = await out.json();
      expect(dl.status).toBe('disconnected');
    } finally {
      server.close();
    }
  });

  it('delegates status to social-meta hub whatsapp_waha when hub responds', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/whatsapp', createWhatsappShimRouter({
      socialMetaUrl: 'http://127.0.0.1:8796',
      fetchFn: async (url) => {
        if (String(url).endsWith('/connections')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              connections: [{ provider: 'whatsapp_waha', connection: { status: 'connected', accountId: '050-000-1234' } }],
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      },
    }));

    const { server, baseUrl } = await listen(app);
    try {
      const st = await fetch(`${baseUrl}/api/whatsapp/status`, {
        headers: { cookie: 'icaffeos_social_session=abc' },
      });
      expect(st.status).toBe(200);
      const d = await st.json();
      expect(d.source).toBe('social_hub');
      expect(d.status).toBe('connected');
      expect(d.dryRun).toBe(true);
    } finally {
      server.close();
    }
  });
});
