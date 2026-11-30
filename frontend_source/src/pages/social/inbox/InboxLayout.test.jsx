import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { business_id: '11111111-1111-1111-1111-111111111111', business_name: 'קפה שקד' } }),
}));

vi.mock('@/hooks/social/useSocialHub', () => ({
  useSocialHub: () => ({
    mode: 'mock',
    connections: [],
    byId: {},
    loading: false,
    error: null,
    sessionReady: true,
    refresh: vi.fn(),
    unlockWithPin: vi.fn(),
  }),
}));

vi.mock('@/lib/social/socialHubClient', () => ({
  listConversations: vi.fn(async () => ({ ok: true, conversations: [], summary: { totalUnread: 0, byChannel: {} } })),
  getConversation: vi.fn(async () => ({ ok: true, messages: [] })),
  sendInboxMessage: vi.fn(async () => ({ ok: true })),
  assignConversation: vi.fn(async () => ({ ok: true })),
  suggestReply: vi.fn(async () => ({ ok: true, suggestion: '' })),
  listPosts: vi.fn(async () => ({ ok: true, posts: [] })),
  createPost: vi.fn(async () => ({ ok: true })),
  approvePost: vi.fn(async () => ({ ok: true })),
  publishPost: vi.fn(async () => ({ ok: true })),
  cancelPost: vi.fn(async () => ({ ok: true })),
  retryPost: vi.fn(async () => ({ ok: true })),
  listMediaAssets: vi.fn(async () => ({ ok: true, assets: [] })),
}));

import SocialHubPage from '../index';

describe('M7: /social mobile layout & channel chips', () => {
  it('renders RTL container with overflow-x-hidden, 44px mobile channel chips, and full Instagram DM label', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/social?tab=messages']}>
        <SocialHubPage />
      </MemoryRouter>,
    );
    const root = container.firstElementChild;
    expect(root.getAttribute('dir')).toBe('rtl');
    expect(root.className).toContain('overflow-x-hidden');

    const chips = screen.getByTestId('mobile-channel-chips');
    expect(chips.className).toContain('overflow-x-auto');
    const igChips = screen.getAllByText('Instagram DM');
    expect(igChips.length).toBeGreaterThan(0);
    const mobileIgBtn = chips.querySelector('button:nth-child(4)');
    expect(mobileIgBtn.className).toContain('min-h-[44px]');
    expect(mobileIgBtn.className).toContain('whitespace-nowrap');

    const cfSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/social/inbox/ChannelFilter.jsx'), 'utf8');
    expect(cfSrc).toContain('min-h-[44px]');
    expect(cfSrc).toContain('whitespace-nowrap');
  });
});
