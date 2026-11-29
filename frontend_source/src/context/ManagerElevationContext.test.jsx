import React from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ManagerElevationProvider, useManagerElevation } from '@/context/ManagerElevationContext';
import { ELEVATION_STORAGE_KEY } from '@/lib/managerElevation';

const validateElevationToken = vi.fn();
const endElevationSession = vi.fn();

vi.mock('@/lib/managerElevation', async () => {
  const actual = await vi.importActual('@/lib/managerElevation');
  return {
    ...actual,
    validateElevationToken: (...args) => validateElevationToken(...args),
    endElevationSession: (...args) => endElevationSession(...args),
  };
});

function Probe({ onReady }) {
  const value = useManagerElevation();
  React.useEffect(() => { onReady(value); }, [value, onReady]);
  return null;
}

describe('ManagerElevationProvider', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('does not treat a client boolean as elevation and requires a validated token', async () => {
    validateElevationToken.mockResolvedValue({ ok: false, reason: 'not_found' });
    let latest;
    render(
      <ManagerElevationProvider>
        <Probe onReady={(v) => { latest = v; }} />
      </ManagerElevationProvider>
    );
    await waitFor(() => expect(latest).toBeTruthy());
    expect(latest.isElevated).toBe(false);

    validateElevationToken.mockResolvedValue({
      ok: true,
      token: 'tok-1',
      expiresAt: '2030-01-01T00:00:00Z',
      employee: { id: 'm1', name: 'Dana', access_level: 'owner' },
    });

    await act(async () => {
      const started = await latest.beginElevation({
        elevationToken: 'tok-1',
        elevationExpiresAt: '2030-01-01T00:00:00Z',
        employee: { id: 'm1', name: 'Dana' },
      });
      expect(started).toBe(true);
    });

    await waitFor(() => expect(latest.isElevated).toBe(true));
    expect(JSON.parse(sessionStorage.getItem(ELEVATION_STORAGE_KEY)).token).toBe('tok-1');
    expect(latest.employee.name).toBe('Dana');
  });

  it('refuses to elevate when the token cannot be validated', async () => {
    validateElevationToken.mockResolvedValue({ ok: false, reason: 'rpc_missing' });
    let latest;
    render(
      <ManagerElevationProvider>
        <Probe onReady={(v) => { latest = v; }} />
      </ManagerElevationProvider>
    );
    await waitFor(() => expect(latest).toBeTruthy());
    await act(async () => {
      const started = await latest.beginElevation({ elevationToken: 'tok-x' });
      expect(started).toBe(false);
    });
    expect(latest.isElevated).toBe(false);
    expect(sessionStorage.getItem(ELEVATION_STORAGE_KEY)).toBeNull();
  });
});
