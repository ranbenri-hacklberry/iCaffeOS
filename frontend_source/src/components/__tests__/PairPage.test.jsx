// @vitest-environment jsdom
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { installStorages } from '@/waiter/__tests__/fixtures';
installStorages();

let auth = { currentUser: { business_id: 'biz1' }, isLoading: false };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
let invites = [];
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({
  select: () => ({ eq: () => ({ single: async () => ({ data: { settings: { pairing_invites: invites } }, error: null }) }) }),
  update: (patch) => ({ eq: async () => { invites = patch.settings.pairing_invites ?? invites; return { error: null }; } }),
}) } }));
import PairPage from '@/pages/login/PairPage';
import { createInvite } from '@/lib/devices/pairing';
import { getThisDevice } from '@/lib/devices/deviceRegistry';

const Loc = () => <i data-testid="loc">{useLocation().pathname}</i>;
const mount = (search) => render(
  <MemoryRouter initialEntries={[`/pair${search}`]}>
    <Routes><Route path="/pair" element={<PairPage />} /><Route path="*" element={<Loc />} /></Routes>
  </MemoryRouter>);

beforeEach(() => { localStorage.clear(); auth = { currentUser: { business_id: 'biz1' }, isLoading: false }; invites = []; });

describe('PairPage', () => {
  it('signed-in device: claims the code, registers as waiter and lands on /waiter', async () => {
    const inv = createInvite({ type: 'waiter', name: 'iPad' }); invites = [inv];
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    mount(`?b=biz1&c=${inv.code}`);
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(screen.getByTestId('pair-done')).toBeInTheDocument();
    expect(getThisDevice().type).toBe('waiter');
    expect(invites).toEqual([]);
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    vi.useRealTimers();
    expect(screen.getByTestId('loc')).toHaveTextContent('/waiter');
  });
  it('not signed in: keeps the code pending and goes to /login', async () => {
    auth = { currentUser: null, isLoading: false };
    const inv = createInvite({ type: 'host' }); invites = [inv];
    mount(`?b=biz1&c=${inv.code}`);
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/login'));
    expect(JSON.parse(localStorage.getItem('icaffeos.pairing.pending.v1')).code).toBe(inv.code);
    expect(invites).toHaveLength(1);
  });
  it('bad / used code shows an error and registers nothing', async () => {
    mount(`?b=biz1&c=${'e'.repeat(32)}`);
    expect(await screen.findByTestId('pair-error')).toBeInTheDocument();
    expect(getThisDevice()).toBeNull();
  });
  it('malformed link shows an error', async () => {
    mount('?b=biz1');
    expect(await screen.findByTestId('pair-error')).toBeInTheDocument();
  });
});
