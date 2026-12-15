// @vitest-environment jsdom
// v3 guest safety: geofence before ordering, per-visit token from the waiter's bill QR, token dies with the visit.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { installStorages } from '@/waiter/__tests__/fixtures';
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: async () => ({ data: null }) } }));

import GuestPage from '../GuestPage';
import { distanceM, judge, checkLocation } from '../guestGeo';
import { normalizeGuestSettings, loadGuestToken } from '../guestConfig';
import { billUrl, buildBillQr } from '../billLink';

const FENCE = { enabled: true, lat: 32.0853, lng: 34.7818, radius_m: 100 };
const menu = { business: { name: 'בורגר' }, enabled: true, categories: ['עיקריות'], items: [{ id: 'm1', name: 'המבורגר', price: 60, category: 'עיקריות' }] };
const apiWith = (state) => ({
  fetchGuestMenu: async () => menu,
  fetchTableState: vi.fn(async ({ token }) => (typeof state === 'function' ? state(token) : state)),
  joinTable: vi.fn(async () => ({ ok: true, state: 'closed' })),
  submitDraft: vi.fn(), lockUnits: vi.fn(), releaseUnits: vi.fn(), recordPayment: vi.fn(),
});
const open = { enabled: true, open: true, can_order: true, geofence: FENCE, draft: null, order: null, pay: null };

describe('geofence math', () => {
  it('distance + accuracy slack (capped)', () => {
    expect(distanceM(FENCE, FENCE)).toBe(0);
    const near = { lat: 32.0858, lng: 34.7818, accuracy: 10 }; // ~55 m
    expect(judge(FENCE, near).verdict).toBe('inside');
    const far = { lat: 32.1, lng: 34.8, accuracy: 5000 }; // km away, huge accuracy must not help beyond 75 m
    expect(judge(FENCE, far).verdict).toBe('outside');
  });
  it('denied / no geolocation → not inside', async () => {
    expect((await checkLocation(FENCE, { geo: null })).state).toBe('unavailable');
    expect((await checkLocation(FENCE, { geo: { getCurrentPosition: (_ok, err) => err({ code: 1 }) } })).state).toBe('denied');
  });
  it('settings normalize geofence + require_staff_qr', () => {
    const s = normalizeGuestSettings({ enabled: true, require_staff_qr: true, geofence: { lat: 32, lng: 34.7, radius_m: 5 } });
    expect(s.require_staff_qr).toBe(true);
    expect(s.geofence).toEqual({ enabled: true, lat: 32, lng: 34.7, radius_m: 20 });
    expect(normalizeGuestSettings({ geofence: { lat: 'x' } }).geofence).toBeNull();
  });
});

describe('guest page gate', () => {
  beforeEach(() => { installStorages(); sessionStorage.clear(); });

  it('asks (our card first), inside → ordering; outside/denied → view-only menu', async () => {
    const geoCheck = vi.fn(async () => ({ state: 'outside', distance: 4000 }));
    render(<GuestPage businessId="b" code="abc12345" tableLabel="6" urlToken="tok1" pollMs={60000} geoCheck={geoCheck} api={apiWith(open)} />);
    expect(await screen.findByTestId('geo-gate')).toHaveAttribute('data-geo', 'idle');
    expect(screen.queryByTestId('add-m1')).toBeNull();
    expect(geoCheck).not.toHaveBeenCalled(); // no native prompt before the guest taps
    fireEvent.click(screen.getByTestId('geo-allow'));
    expect(await screen.findByTestId('geo-viewonly')).toHaveTextContent('להצגה בלבד');
    expect(screen.queryByTestId('add-m1')).toBeNull();
  });

  it('inside the radius → add buttons appear', async () => {
    render(<GuestPage businessId="b" code="abc12345" tableLabel="6" urlToken="tok1" pollMs={60000} geoCheck={async () => ({ state: 'inside' })} api={apiWith(open)} />);
    fireEvent.click(await screen.findByTestId('geo-allow'));
    expect(await screen.findByTestId('add-m1')).toBeInTheDocument();
    expect(screen.queryByTestId('geo-gate')).toBeNull();
  });

  it('bill QR token is stored on the phone; when the visit closes it is dropped and the page is view-only', async () => {
    let closed = false;
    const api = apiWith((token) => (closed || token !== 'visit-1' ? { enabled: true, open: false, closed: true } : { ...open, geofence: null }));
    render(<GuestPage businessId="b" code="abc12345" tableLabel="6" urlToken="visit-1" pollMs={30} api={api} />);
    expect(await screen.findByTestId('add-m1')).toBeInTheDocument();
    expect(loadGuestToken('abc12345')).toBe('visit-1');
    closed = true;
    await waitFor(() => expect(screen.queryByTestId('add-m1')).toBeNull());
    await waitFor(() => expect(loadGuestToken('abc12345')).toBe(''));
    expect(await screen.findByTestId('table-closed')).toBeInTheDocument();
  });
});

describe('waiter bill QR', () => {
  beforeEach(() => installStorages());
  it('url carries the visit token; falls back to the plain table URL when the RPC is missing', async () => {
    expect(billUrl({ base: 'https://r.example/', code: 'abc12345', token: 't k' })).toBe('https://r.example/t/abc12345?s=t%20k');
    const loader = async () => normalizeGuestSettings({ enabled: true, table_codes: { t6: 'abc12345' } });
    const enc = async (u) => `data:${u}`;
    const a = await buildBillQr({ businessId: 'b', table: { id: 't6' }, settingsLoader: loader, origin: 'http://lan', toDataUrl: enc, rpc: async () => ({ data: { session_token: 'S1' } }) });
    expect(a).toMatchObject({ url: 'http://lan/t/abc12345?s=S1', tokenBound: true });
    const b = await buildBillQr({ businessId: 'b', table: { id: 't6' }, settingsLoader: loader, origin: 'http://lan', toDataUrl: enc, rpc: async () => { throw new Error('404'); } });
    expect(b).toMatchObject({ url: 'http://lan/t/abc12345', tokenBound: false });
    expect((await buildBillQr({ businessId: 'b', table: { id: 'zz' }, settingsLoader: loader })).error).toBeTruthy();
  });
});
