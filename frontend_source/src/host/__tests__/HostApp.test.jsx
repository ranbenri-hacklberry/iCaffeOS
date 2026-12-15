// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { layout, BIZ, installStorages } from '@/waiter/__tests__/fixtures';
installStorages();

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ currentUser: { id: 'u', business_id: 'biz1', business_name: 'קפה בדיקה' } }) }));
vi.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ isDarkMode: false }) }));
vi.mock('@/context/MusicContext', () => ({ useMusic: () => ({ playbackTarget: null, setPlaybackTarget: () => {} }), default: React.createContext(null) }));
vi.mock('@/components/music/MiniMusicPlayer', () => ({ default: () => null }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: { message: 'offline' } }) }) }) }) } }));

import HostApp from '../HostApp';
import { addReservation, addWaiting, emptyHost, seatReservation, formatWhen } from '../hostState';

const HOST_KEY = `icaffeos.host.v1.${BIZ}`;
const mount = () => render(
  <MemoryRouter initialEntries={['/tables']}>
    <HostApp layoutLoader={async () => layout} />
  </MemoryRouter>,
);

beforeEach(() => localStorage.clear());

describe('host side panel + refined map', () => {
  it('uses the unified header with the clock in its usual center place', async () => {
    mount();
    const header = (await screen.findByTestId('host-shell')).querySelector('header');
    expect(header).toBeTruthy();
    const clock = header.querySelector('.tabular-nums');
    expect(clock).toBeTruthy();
    expect(clock.textContent).toMatch(/\d{1,2}:\d{2}/);
  });

  it('shows a persistent side panel with reservations (default) and a separate waitlist tab', async () => {
    const state = addWaiting(addReservation(emptyHost(), { name: 'מיכל', size: 4, at: Date.now() + 3600000, phone: '050-1' }), { name: 'דני', size: 2, quotedMin: 15 });
    localStorage.setItem(HOST_KEY, JSON.stringify(state));
    mount();
    await screen.findByTestId('host-panel');
    expect(screen.getByTestId('host-panel-tab-reservations')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('res-card-מיכל')).toBeInTheDocument();
    expect(screen.queryByTestId('wl-item-דני')).toBeNull();
    fireEvent.click(screen.getByTestId('host-panel-tab-waitlist'));
    expect(screen.getByTestId('wl-item-דני')).toBeInTheDocument();
    expect(screen.queryByTestId('res-card-מיכל')).toBeNull();
    expect(screen.queryByTestId('host-tab-waitlist')).toBeNull(); // no full-page waitlist tab
  });

  it('adds a reservation from the inline form', async () => {
    mount();
    await screen.findByTestId('host-add-reservation');
    fireEvent.click(screen.getByTestId('host-add-reservation'));
    fireEvent.change(screen.getByTestId('res-name'), { target: { value: 'יוסי' } });
    fireEvent.change(screen.getByTestId('res-phone'), { target: { value: '054-999' } });
    fireEvent.click(screen.getByTestId('res-save'));
    expect(await screen.findByTestId('res-card-יוסי')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(HOST_KEY)).reservations[0]).toMatchObject({ name: 'יוסי', phone: '054-999', status: 'booked' });
  });

  it('tapping a table swaps the panel to details; back returns to the last tab; map stays visible', async () => {
    localStorage.setItem(HOST_KEY, JSON.stringify(addWaiting(emptyHost(), { name: 'דני', size: 3 })));
    mount();
    await screen.findByTestId('host-table-1');
    fireEvent.click(screen.getByTestId('host-panel-tab-waitlist'));
    expect(screen.getByTestId('wl-item-דני')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('host-table-1'));
    expect(await screen.findByTestId('host-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('host-table-1')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('host-panel-back')).toBeInTheDocument();
    expect(screen.getByTestId('host-room-פנים')).toBeInTheDocument(); // map still there
    fireEvent.click(screen.getByTestId('host-panel-back'));
    expect(screen.getByTestId('host-panel-tab-waitlist')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('wl-item-דני')).toBeInTheDocument();
  });

  it('does not draw a table number on the host map (schematic); name is only in the panel', async () => {
    mount();
    const g = await screen.findByTestId('host-table-1');
    const texts = [...g.querySelectorAll('text')].map((n) => n.textContent);
    expect(texts).not.toContain('1');
    fireEvent.click(g);
    expect(await screen.findByTestId('host-sheet')).toHaveTextContent('שולחן 1');
  });

  it('free table can be seated from the panel; occupied table opens an order', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('host-table-2'));
    fireEvent.click(await screen.findByTestId('seat-confirm'));
    await waitFor(() => expect(screen.getByTestId('host-table-2')).toHaveAttribute('data-status', 'seated'));
    expect(screen.getByTestId('sheet-status')).toBeInTheDocument();
    expect(screen.getByTestId('act-open-order')).toHaveTextContent('פתיחת הזמנה');
  });

  it('status legend is a compact dot + count row, not boxy chips', async () => {
    mount();
    const bar = await screen.findByTestId('host-summary');
    expect(bar.querySelector('[data-testid="host-summary-free"]')).toBeInTheDocument();
    expect(bar.querySelector('.shadow-sm')).toBeNull();
    expect(screen.getByTestId('host-summary-free').className).not.toMatch(/bg-white/);
    expect(screen.getByTestId('host-zone-all')).toBeInTheDocument();
  });
});

describe('reservations helpers', () => {
  it('seats a booked reservation onto a free table and marks it seated', () => {
    let s = addReservation(emptyHost(), { name: 'מיכל', size: 4 }, { id: 'r1' });
    s = seatReservation(s, 'r1', 't3');
    expect(s.tables.t3).toMatchObject({ status: 'seated', guests: 4 });
    expect(s.reservations[0]).toMatchObject({ status: 'seated', tableId: 't3' });
    expect(seatReservation(s, 'r1', 't9').tables.t3).toBe(s.tables.t3); // already seated, no-op
  });
  it('formatWhen is a short he-IL / Jerusalem stamp', () => {
    expect(formatWhen(Date.parse('2026-12-05T20:00:00+02:00'))).toMatch(/20:00/);
  });
});
