import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ConversationList from './ConversationList';

const items = [
  {
    id: 'c1',
    channel: 'whatsapp',
    status: 'open',
    unreadCount: 3,
    assignee: { id: 'dana', name: 'דנה' },
    contact: { displayName: 'נועה כ.', phoneMasked: '050-•••-4218' },
    lastMessageAt: '2026-11-29T10:00:00Z',
    lastMessagePreview: 'יש קרואסון פיסטוק?',
  },
  {
    id: 'c2',
    channel: 'sms',
    status: 'closed',
    unreadCount: 0,
    assignee: null,
    contact: { displayName: 'תומר ק.', phoneMasked: '054-•••-9102' },
    lastMessageAt: '2026-11-29T09:00:00Z',
    lastMessagePreview: 'ההזמנה מוכנה',
  },
];

describe('ConversationList', () => {
  it('renders unread count badge, channel label, assignee chip, and triggers filters/search', () => {
    const onSelect = vi.fn();
    const onStatusFilter = vi.fn();
    const onToggleMine = vi.fn();
    const onSearch = vi.fn();

    render(
      <ConversationList
        conversations={items}
        selectedId="c1"
        onSelect={onSelect}
        statusFilter="all"
        onStatusFilter={onStatusFilter}
        mineOnly={false}
        onToggleMine={onToggleMine}
        search=""
        onSearch={onSearch}
      />,
    );

    expect(screen.getByTestId('unread-badge-c1')).toHaveTextContent('3');
    expect(screen.queryByTestId('unread-badge-c2')).not.toBeInTheDocument();
    expect(screen.getByText('WhatsApp')).toBeInTheDocument();
    expect(screen.getByText('דנה')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('conversation-row-c2'));
    expect(onSelect).toHaveBeenCalledWith(items[1]);

    fireEvent.click(screen.getByTestId('inbox-status-filter-open'));
    expect(onStatusFilter).toHaveBeenCalledWith('open');

    fireEvent.click(screen.getByTestId('inbox-filter-mine'));
    expect(onToggleMine).toHaveBeenCalledWith(true);

    fireEvent.change(screen.getByTestId('inbox-search-input'), { target: { value: 'קרואסון' } });
    expect(onSearch).toHaveBeenCalledWith('קרואסון');
  });
});
