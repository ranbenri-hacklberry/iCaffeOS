import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequireManagerElevation from '../RequireManagerElevation';

let mockUser = { id: 'e1', access_level: 'Cashier', is_admin: false };
let mockElevated = false;

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: mockUser }),
}));

vi.mock('@/context/ManagerElevationContext', () => ({
  useManagerElevation: () => ({ isElevated: mockElevated, beginElevation: vi.fn() }),
}));

vi.mock('@/components/PinCodeModal', () => ({
  default: ({ isOpen, featureName }) => (isOpen ? <div data-testid="pin-modal-mock">{featureName}</div> : null),
}));

describe('RequireManagerElevation', () => {
  it('blocks non-manager/non-elevated users with PinCodeModal', () => {
    mockUser = { id: 'e1', access_level: 'Cashier', is_admin: false };
    mockElevated = false;
    render(
      <MemoryRouter>
        <RequireManagerElevation featureName="ניהול סושיאל והודעות">
          <div data-testid="protected-content">Secret</div>
        </RequireManagerElevation>
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument();
    expect(screen.getByTestId('pin-modal-mock')).toBeInTheDocument();
  });

  it('allows elevated staff or owner/admin', () => {
    mockUser = { id: 'e1', access_level: 'Cashier', is_admin: false };
    mockElevated = true;
    render(
      <MemoryRouter>
        <RequireManagerElevation featureName="ניהול סושיאל והודעות">
          <div data-testid="protected-content">Allowed</div>
        </RequireManagerElevation>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('protected-content')).toBeInTheDocument();
  });

  it('backend_server.js does not import missing whatsappManager.mjs', () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'backend_server.js'), 'utf8');
    expect(serverSrc).not.toMatch(/import\s+whatsAppManager\s+from/);
    expect(serverSrc).toContain('createWhatsappShimRouter');
    expect(serverSrc).not.toContain('WHATSAPP_GATEWAY_MOVED');
  });
});
