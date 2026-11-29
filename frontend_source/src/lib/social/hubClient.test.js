import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/db/smsDatabase', () => ({
  getContacts: vi.fn(async () => [{ phone: '+972501234567', name: 'נועה', unreadCount: 1, lastMessageAt: '2026-11-29T08:00:00Z' }]),
  getMessages: vi.fn(async () => [{ id: 1, type: 'outgoing', content: 'היי', timestamp: '2026-11-29T08:00:00Z', status: 'dry_run' }]),
  clearUnreadCount: vi.fn(async () => {}),
}));

import { listConversations, sendReply, suggestDraftReply, messageStatusLabel } from './hubClient';

describe('hubClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('merges hub conversations with local SMS Dexie contacts and maps status labels', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/conversations?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            conversations: [
              { id: 'wa-1', channel: 'whatsapp', status: 'open', lastMessageAt: '2026-11-29T10:00:00Z', contact: { displayName: 'אורי' } },
            ],
          }),
        };
      }
      if (String(url).includes('/reply')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, message: { id: 'm1', status: 'dry_run' } }) };
      }
      if (String(url).includes('/suggest')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, draft: 'היי!', autoSent: false }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    const list = await listConversations('biz-1');
    expect(list.conversations).toHaveLength(2);
    expect(list.conversations[0].id).toBe('wa-1');
    expect(list.conversations[1].id).toContain('dexie-sms-');

    const reply = await sendReply('biz-1', 'wa-1', { text: 'תודה', confirm: true });
    expect(reply.ok).toBe(true);

    const sug = await suggestDraftReply('biz-1', 'wa-1');
    expect(sug.data.autoSent).toBe(false);

    expect(messageStatusLabel('dry_run')).toBe('הדמיה');
    expect(messageStatusLabel('accepted')).toBe('התקבל אצל הספק');
    expect(messageStatusLabel('failed')).toBe('נכשל');
  });
});
