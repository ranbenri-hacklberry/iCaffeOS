import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WhatsAppConnect from './WhatsAppConnect';
import { resetConnectionsCache } from '@/lib/integrations/useConnections';

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', business_id: '11111111-1111-1111-1111-111111111111' } }),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(async () => 'data:image/png;base64,MOCK_LOCAL_QR'),
  },
}));

describe('WhatsAppConnect thin wrapper', () => {
  beforeEach(() => {
    resetConnectionsCache();
    vi.restoreAllMocks();
  });

  it('renders QR locally via qrcode data URL and NEVER requests api.qrserver.com', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/connect/whatsapp_waha/start')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            authType: 'qr_session',
            qrText: 'icaffeos-waha-mock://pair?n=abc',
            pairingCode: '1234-5678',
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          mode: 'mock',
          connections: [{
            id: 'whatsapp_waha',
            labelHe: 'WhatsApp (WAHA מקומי)',
            group: 'messaging',
            authType: 'qr_session',
            capabilities: { inbox: 'full', dm: true, publish: {} },
            limitsHe: ['לא רשמי'],
            connection: { status: 'not_connected' },
          }],
        }),
      };
    });

    const { container } = render(<WhatsAppConnect />);
    await waitFor(() => expect(screen.getByTestId('connect-btn-whatsapp_waha')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('connect-btn-whatsapp_waha'));

    await waitFor(() => {
      const img = screen.getByTestId('whatsapp-local-qr');
      expect(img).toHaveAttribute('src', 'data:image/png;base64,MOCK_LOCAL_QR');
    });
    expect(container.innerHTML).not.toContain('qrserver.com');
  });
});
