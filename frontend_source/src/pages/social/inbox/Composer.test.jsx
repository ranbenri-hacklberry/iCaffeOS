import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Composer from './Composer';

describe('Composer', () => {
  it('never sends on plain Enter, sends once on Cmd/Ctrl+Enter, disables while sending, and enforces char limit', async () => {
    const onSend = vi.fn(async () => true);
    const onSuggestDraft = vi.fn(async () => 'טיוטה ממאיה');

    const { rerender } = render(
      <Composer
        channel="tiktok_comment"
        onSend={onSend}
        onSuggestDraft={onSuggestDraft}
      />,
    );

    const input = screen.getByTestId('inbox-composer-input');
    fireEvent.change(input, { target: { value: 'שלום' } });

    // Plain Enter does NOT send
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();

    // Maya suggest fills draft ONLY, never sends
    fireEvent.click(screen.getByTestId('inbox-maya-suggest'));
    await waitFor(() => expect(input).toHaveValue('טיוטה ממאיה'));
    expect(onSend).not.toHaveBeenCalled();

    // Ctrl+Enter sends once
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));

    // Over channel limit (tiktok_comment max 150) disables send button
    fireEvent.change(input, { target: { value: 'א'.repeat(160) } });
    expect(screen.getByTestId('inbox-send-btn')).toBeDisabled();

    // Sending=true disables send button
    fireEvent.change(input, { target: { value: 'תקין' } });
    rerender(<Composer channel="tiktok_comment" sending={true} onSend={onSend} />);
    expect(screen.getByTestId('inbox-send-btn')).toBeDisabled();
  });
});
