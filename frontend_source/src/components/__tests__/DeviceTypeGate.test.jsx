// @vitest-environment jsdom
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ currentUser: null }) }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import DeviceTypeGate from '../DeviceTypeGate';
import { installStorages } from '@/waiter/__tests__/fixtures';
installStorages();

const setType = (type) => localStorage.setItem('icaffeos.device.v1', JSON.stringify({ id: 'd', name: 'D', type }));
const app = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <DeviceTypeGate>
      <Routes>
        <Route path="/" element={<div>root</div>} />
        <Route path="/mode-selection" element={<div>modes</div>} />
        <Route path="/owner-settings" element={<div>settings</div>} />
        <Route path="/waiter" element={<div>waiter-home</div>} />
        <Route path="/tables" element={<div>tables-home</div>} />
        <Route path="/kds" element={<div>kds-home</div>} />
        <Route path="/login" element={<div>login</div>} />
      </Routes>
    </DeviceTypeGate>
  </MemoryRouter>,
);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('DeviceTypeGate', () => {
  it('full POS: no redirect anywhere', () => {
    setType('full'); app('/'); expect(screen.getByText('root')).toBeInTheDocument();
  });
  it('no identity yet behaves as full', () => { app('/owner-settings'); expect(screen.getByText('settings')).toBeInTheDocument(); });
  it('waiter: every other route is redirected to /waiter, login stays reachable', async () => {
    setType('waiter');
    app('/owner-settings'); await screen.findByText('waiter-home');
  });
  it('waiter can still sign in', () => { setType('waiter'); app('/login'); expect(screen.getByText('login')).toBeInTheDocument(); });
  it('host lands on the table map once, then can go anywhere', async () => {
    setType('host'); app('/mode-selection'); await screen.findByText('tables-home');
    expect(sessionStorage.getItem('icaffeos.device.landingDone')).toBe('1');
  });
  it('host does not re-land after the first landing', () => {
    setType('host'); sessionStorage.setItem('icaffeos.device.landingDone', '1'); app('/mode-selection');
    expect(screen.getByText('modes')).toBeInTheDocument();
  });
  it('kitchen lands on KDS and keeps access to other routes', async () => {
    setType('kitchen'); app('/'); await screen.findByText('kds-home');
  });
  it('kitchen can open settings directly (not locked)', () => { setType('kitchen'); app('/owner-settings'); expect(screen.getByText('settings')).toBeInTheDocument(); });
});
