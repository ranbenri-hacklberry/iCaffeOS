import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequireManagerElevation from '../RequireManagerElevation';

let mockUser = { id: 'u1', access_level: 'Worker', is_admin: false };
let mockElevated = false;
const mockBeginElevation = vi.fn(async () => true);

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: mockUser }),
}));

vi.mock('@/context/ManagerElevationContext', () => ({
  useManagerElevation: () => ({
    isElevated: mockElevated,
    beginElevation: mockBeginElevation,
  }),
}));

vi.mock('@/components/PinCodeModal', () => ({
  default: ({ isOpen, onSuccess, featureName }) =>
    isOpen ? (
      <div data-testid="pin-modal">
        <span>{featureName}</span>
        <button
          type="button"
          onClick={() => onSuccess({ elevation_token: 'tok-123', elevation_expires_at: '2099-01-01', name: 'Rani' })}
        >
          unlock
        </button>
      </div>
    ) : null,
}));

describe('RequireManagerElevation', () => {
  beforeEach(() => {
    mockUser = { id: 'u1', access_level: 'Worker', is_admin: false };
    mockElevated = false;
    mockBeginElevation.mockClear();
  });

  it('shows PinCodeModal when user is not admin and not elevated', () => {
    render(
      <MemoryRouter>
        <RequireManagerElevation featureName="פאנל שף">
          <div data-testid="secret-panel">content</div>
        </RequireManagerElevation>
      </MemoryRouter>
    );
    expect(screen.queryByTestId('secret-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('pin-modal')).toBeInTheDocument();

    fireEvent.click(screen.getByText('unlock'));
    expect(mockBeginElevation).toHaveBeenCalledWith(expect.objectContaining({ elevationToken: 'tok-123' }));
  });

  it('renders children when user is elevated', () => {
    mockElevated = true;
    render(
      <MemoryRouter>
        <RequireManagerElevation featureName="פאנל שף">
          <div data-testid="secret-panel">content</div>
        </RequireManagerElevation>
      </MemoryRouter>
    );
    expect(screen.getByTestId('secret-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('pin-modal')).not.toBeInTheDocument();
  });

  it('renders children when user is owner/admin', () => {
    mockUser = { id: 'u2', access_level: 'Admin', is_admin: true };
    render(
      <MemoryRouter>
        <RequireManagerElevation featureName="פאנל שף">
          <div data-testid="secret-panel">content</div>
        </RequireManagerElevation>
      </MemoryRouter>
    );
    expect(screen.getByTestId('secret-panel')).toBeInTheDocument();
  });
});
