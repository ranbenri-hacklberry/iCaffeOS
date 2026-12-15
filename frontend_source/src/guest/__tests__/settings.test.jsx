import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { installStorages, layout } from '@/waiter/__tests__/fixtures';
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import GuestOrderingSettings from '@/components/settings/GuestOrderingSettings';

const mk = () => { const saved = {}; return { saved, remote: { loadKey: vi.fn(async () => null), saveKey: vi.fn(async (b, k, v) => { saved[k] = v; }) } }; };

describe('guest ordering settings', () => {
  beforeEach(() => installStorages());
  it('off by default; enabling ordering generates short table codes and QR URLs; payment toggle only after ordering', async () => {
    const { remote, saved } = mk();
    render(<GuestOrderingSettings businessId="b1" remote={remote} layoutLoader={async () => layout} />);
    expect(screen.getByTestId('guest-enabled').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('guest-payment').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('guest-enabled'));
    await waitFor(() => expect(Object.keys(saved.guest_ordering?.table_codes || {})).toHaveLength(3));
    await waitFor(() => expect(screen.getByTestId('guest-payment').disabled).toBe(false));
    fireEvent.click(screen.getByTestId('guest-payment'));
    await waitFor(() => expect(saved.guest_ordering.payment_enabled).toBe(true));
    expect(saved.guest_ordering.enabled).toBe(true); // second toggle did not overwrite the first
    expect(saved.guest_ordering.require_open_session).toBe(true);
  });
  it('rejects a non-http base URL, accepts an https public base', async () => {
    const { remote, saved } = mk();
    render(<GuestOrderingSettings businessId="b1" remote={remote} layoutLoader={async () => layout} />);
    fireEvent.change(screen.getByTestId('guest-base'), { target: { value: 'javascript:alert(1)' } });
    expect(screen.getByTestId('guest-base-save').disabled).toBe(true);
    fireEvent.change(screen.getByTestId('guest-base'), { target: { value: 'https://cafe.example.com/' } });
    fireEvent.click(screen.getByTestId('guest-base-save'));
    await waitFor(() => expect(saved.guest_ordering.base_url).toBe('https://cafe.example.com'));
  });
});
