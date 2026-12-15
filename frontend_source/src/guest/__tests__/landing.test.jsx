import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { installStorages } from '@/waiter/__tests__/fixtures';

vi.mock('../guestApi', async (orig) => ({ ...(await orig()), resolveTable: vi.fn() }));
vi.mock('../GuestPage', () => ({ default: ({ code, tableLabel }) => <div data-testid="guest-page">guest {code} table {tableLabel}</div> }));
vi.mock('@/waiter/layoutSource', () => ({ loadFloorLayout: vi.fn(async () => ({ rooms: [{ id: 'r1', name: 'פנים' }], tables: [{ id: 't3', code: '3', roomId: 'r1' }] })) }));

import TableLanding, { staffBusinessId } from '../TableLanding';
import { resolveTable } from '../guestApi';
import { saveDeviceList } from '@/lib/devices/deviceRegistry';
import { saveGuestSettings } from '../guestConfig';

const Where = () => { const l = useLocation(); return <div data-testid="where">{l.pathname}{l.search}</div>; };
const mount = (code) => render(
  <MemoryRouter initialEntries={[`/t/${code}`]}>
    <Routes><Route path="/t/:code" element={<TableLanding />} /><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter>,
);

describe('one printed QR: /t/<code>', () => {
  beforeEach(() => { installStorages(); vi.clearAllMocks(); });

  it('unpaired phone (no staff session) → guest menu, resolved server-side by code', async () => {
    resolveTable.mockResolvedValue({ ok: true, business_id: 'b1', table_id: 't3', table_label: '3' });
    mount('abcd2345');
    expect(await screen.findByTestId('guest-page')).toHaveTextContent('table 3');
    expect(staffBusinessId()).toBeNull();
  });

  it('signed-in but device NOT registered in the business → still guest', async () => {
    localStorage.setItem('kiosk_user', JSON.stringify({ business_id: 'b1' }));
    resolveTable.mockResolvedValue({ ok: true, business_id: 'b1', table_id: 't3', table_label: '3' });
    mount('abcd2345');
    expect(await screen.findByTestId('guest-page')).toBeTruthy();
  });

  it('paired staff device → redirected to the waiter table (new order), never the guest page', async () => {
    localStorage.setItem('kiosk_user', JSON.stringify({ business_id: 'b1' }));
    localStorage.setItem('icaffeos.device.v1', JSON.stringify({ id: 'dev1', name: 'iPad', type: 'waiter' }));
    saveDeviceList('b1', [{ id: 'dev1', name: 'iPad', type: 'waiter' }]);
    await saveGuestSettings('b1', { saveKey: async () => {} }, { enabled: true, table_codes: { t3: 'abcd2345' } });
    expect(staffBusinessId()).toBe('b1');
    mount('abcd2345');
    const w = await screen.findByTestId('where');
    expect(w.textContent).toMatch(/^\/waiter\?/);
    expect(w.textContent).toContain('table=t3');
    expect(w.textContent).toContain('new=true');
    expect(resolveTable).not.toHaveBeenCalled();
  });

  it('unknown code → friendly error', async () => {
    resolveTable.mockResolvedValue({ ok: false });
    mount('zzzzzzzz');
    expect(await screen.findByTestId('bad-table-qr')).toBeTruthy();
  });
});
