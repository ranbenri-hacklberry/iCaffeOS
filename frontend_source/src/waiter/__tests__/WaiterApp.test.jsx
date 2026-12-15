// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { layout, BIZ, installStorages } from './fixtures';
installStorages();

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ currentUser: { id: 'u', business_id: 'biz1', business_name: 'קפה בדיקה' } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: { message: 'offline' } }) }) }) }) } }));
vi.mock('@/components/PinCodeModal', () => ({ default: ({ isOpen, onSuccess }) => (isOpen ? <button data-testid="pin-ok" onClick={onSuccess}>pin</button> : null) }));
vi.mock('@/pages/menu-ordering-interface', async () => {
  const { useWaiterSession } = await import('@/waiter/WaiterSession');
  const { useSearchParams } = await import('react-router-dom');
  return { default: () => {
    const w = useWaiterSession(); const [p] = useSearchParams();
    return (
      <div data-testid="pos">
        <span data-testid="pos-table">{w?.table?.code}|{w?.table?.roomName}</span>
        <span data-testid="pos-params">{p.get('new') ? 'new' : `edit:${p.get('editOrderId')}`}</span>
        <button data-testid="pos-back" onClick={w.exitToMap}>back</button>
        <button data-testid="pos-send" onClick={() => { w.onOrderSent({ orderId: 'ord1', orderNumber: 55, isPaid: false }); w.exitToMap(); }}>send</button>
      </div>
    );
  } };
});

import WaiterApp from '../WaiterApp';
import { getThisDevice } from '@/lib/devices/deviceRegistry';

const Loc = () => { const l = useLocation(); return <i data-testid="loc">{l.pathname}{l.search}</i>; };
const mount = (mode = 'waiter', path = null) => render(
  <MemoryRouter initialEntries={[path || (mode === 'host' ? '/tables' : '/waiter')]}>
    <WaiterApp mode={mode} layoutLoader={async () => layout} /><Loc />
  </MemoryRouter>,
);

beforeEach(() => localStorage.clear());

describe('WaiterApp flow', () => {
  it('lands on the map: no menu/nav, title + scan button', async () => {
    mount();
    await screen.findByTestId('waiter-map');
    expect(screen.getByTestId('waiter-shell')).toHaveAttribute('data-mode', 'waiter');
    expect(screen.getByTestId('scan-table')).toBeInTheDocument();
    expect(screen.queryByTestId('host-home')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
  it('free table → POS scoped to the table (new) → send → back on the map with the table occupied', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('map-table-1'));
    expect(await screen.findByTestId('pos-table')).toHaveTextContent('1|פנים');
    expect(screen.getByTestId('pos-params')).toHaveTextContent('new');
    fireEvent.click(screen.getByTestId('pos-send'));
    await screen.findByTestId('waiter-map');
    expect(screen.getByTestId('loc')).toHaveTextContent(/^\/waiter$/);
    expect(screen.getByTestId('badge-1')).toHaveTextContent('#55');
  });
  it('occupied table → sheet → open existing order for edit; back goes to the map', async () => {
    localStorage.setItem(`icaffeos.waiter.tableOrders.v1.${BIZ}`, JSON.stringify({ t2: { orderId: 'oX', orderNumber: 9, code: '2' } }));
    mount();
    fireEvent.click(await screen.findByTestId('map-table-2'));
    fireEvent.click(await screen.findByTestId('sheet-open'));
    expect(await screen.findByTestId('pos-params')).toHaveTextContent('edit:oX');
    fireEvent.click(screen.getByTestId('pos-back'));
    await screen.findByTestId('waiter-map');
  });
  it('release table frees it', async () => {
    localStorage.setItem(`icaffeos.waiter.tableOrders.v1.${BIZ}`, JSON.stringify({ t2: { orderId: 'oX', orderNumber: 9, code: '2' } }));
    mount();
    fireEvent.click(await screen.findByTestId('map-table-2'));
    fireEvent.click(await screen.findByTestId('sheet-release'));
    await waitFor(() => expect(screen.getByTestId('map-table-2')).toHaveAttribute('data-status', 'dirty'));
    fireEvent.click(screen.getByTestId('map-table-2'));
    fireEvent.click(await screen.findByTestId('sheet-release'));
    await waitFor(() => expect(screen.getByTestId('map-table-2')).toHaveAttribute('data-status', 'free'));
  });
  it('bill request from the waiter sheet shows on the map', async () => {
    localStorage.setItem(`icaffeos.waiter.tableOrders.v1.${BIZ}`, JSON.stringify({ t2: { orderId: 'oX', orderNumber: 9, code: '2' } }));
    mount();
    fireEvent.click(await screen.findByTestId('map-table-2'));
    fireEvent.click(await screen.findByTestId('sheet-bill'));
    await waitFor(() => expect(screen.getByTestId('map-table-2')).toHaveAttribute('data-status', 'bill'));
  });
  it('deep link ?table= opens the POS directly (scan via URL)', async () => {
    mount('waiter', '/waiter?table=t7&tc=7&new=true');
    expect(await screen.findByTestId('pos-table')).toHaveTextContent('7|חצר');
  });
  it('host mode has a home button and its own base path', async () => {
    mount('host');
    await screen.findByTestId('waiter-map');
    expect(screen.getByTestId('host-home')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('map-table-1'));
    await screen.findByTestId('pos');
    fireEvent.click(screen.getByTestId('pos-back'));
    await screen.findByTestId('waiter-map');
    expect(screen.getByTestId('loc')).toHaveTextContent(/^\/tables$/);
  });
  it('staff exit: long-press the title + PIN releases the device back to full', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    localStorage.setItem('icaffeos.device.v1', JSON.stringify({ id: 'me', name: 'W', type: 'waiter' }));
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    fireEvent.pointerDown(screen.getByTestId('waiter-title'));
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    vi.useRealTimers();
    fireEvent.click(await screen.findByTestId('pin-ok'));
    await waitFor(() => expect(getThisDevice().type).toBe('full'));
    expect(screen.getByTestId('loc')).toHaveTextContent('/mode-selection');
  });
});
