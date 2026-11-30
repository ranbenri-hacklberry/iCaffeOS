import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@/lib/social/metaSocialClient', () => ({
  SOCIAL_ENABLED: false,
  getStatus: vi.fn(async () => ({ state: 'disabled' })),
}));

vi.mock('@/services/smsService', () => ({
  getSmsHookStatus: vi.fn(async () => ({ ok: true, dryRun: true, hookConfigured: false })),
  sendLocalSms: vi.fn(async () => ({ success: true, dryRun: true })),
}));

import { getInboxConnections } from './socialInboxClient';

describe('socialInboxClient WhatsApp status mapping', () => {
  const origFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = origFetch; });

  it('maps connected status from /api/whatsapp/status', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, status: 'connected', dryRun: true }),
    }));
    const res = await getInboxConnections();
    expect(res.whatsapp.connected).toBe(true);
    expect(res.whatsapp.status).toBe('connected');
    expect(res.whatsapp.dryRun).toBe(true);
    expect(res.whatsapp.missing).toEqual([]);
  });

  it('maps mock_ready status without 503 error', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, status: 'mock_ready', dryRun: true }),
    }));
    const res = await getInboxConnections();
    expect(res.whatsapp.connected).toBe(false);
    expect(res.whatsapp.status).toBe('mock_ready');
    expect(res.whatsapp.dryRun).toBe(true);
  });
});
