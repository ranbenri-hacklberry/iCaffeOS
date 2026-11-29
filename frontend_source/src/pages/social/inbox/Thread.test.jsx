import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Thread from './Thread';

describe('Thread', () => {
  it('renders status pills with provider code tooltip and 24h closed window banner', () => {
    const conv = {
      id: 'wa-1',
      channel: 'whatsapp',
      status: 'open',
      contact: { displayName: 'גיא ד.', phoneMasked: '052-•••-7731' },
      window: { open: false, templateRequired: true },
    };
    const msgs = [
      { id: 'm1', direction: 'in', text: 'היי', at: '2026-11-28T10:00:00Z', status: 'received' },
      { id: 'm2', direction: 'out', text: 'בדיקה', at: '2026-11-29T10:00:00Z', status: 'dry_run', providerCode: 'MOCK_DRY_RUN' },
      { id: 'm3', direction: 'out', text: 'SMS', at: '2026-11-29T10:05:00Z', status: 'accepted', providerCode: 'GLOBAL_SMS_OK' },
      { id: 'm4', direction: 'out', text: 'שגיאה', at: '2026-11-29T10:06:00Z', status: 'failed', providerCode: 'ERR_200_FALSE' },
    ];

    render(<Thread conversation={conv} messages={msgs} />);

    expect(screen.getByTestId('inbox-window-closed-banner')).toHaveTextContent('חלון המענה נסגר — אפשר לשלוח רק תבנית מאושרת');
    expect(screen.getByTestId('message-status-m2')).toHaveTextContent('הדמיה');
    expect(screen.getByTestId('message-status-m2')).toHaveAttribute('title', 'MOCK_DRY_RUN');
    expect(screen.getByTestId('message-status-m3')).toHaveTextContent('התקבל אצל הספק');
    expect(screen.getByTestId('message-status-m4')).toHaveTextContent('נכשל');
    expect(screen.getByTestId('message-status-m4')).toHaveAttribute('title', 'ERR_200_FALSE');
  });
});
