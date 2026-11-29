import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock("@/lib/supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import IntegrationsPanel from './IntegrationsPanel';
import { resetConnectionsCache } from '@/lib/integrations/useConnections';

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', business_id: '11111111-1111-1111-1111-111111111111', access_level: 'Manager' } }),
}));

describe('IntegrationsPanel', () => {
  beforeEach(() => {
    resetConnectionsCache();
    vi.restoreAllMocks();
  });

  it('groups connectors into messaging, publishing, reviews, media and syncs two mounts on action', async () => {
    let xaiStatus = 'not_connected';
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/connect/media_xai/start')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, authType: 'api_key', formFields: [{ name: 'apiKey', labelHe: 'Key', type: 'password', required: true }] }) };
      }
      if (String(url).includes('/connect/media_xai/submit')) {
        xaiStatus = 'connected';
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          mode: 'mock',
          defaults: { media: 'media_xai' },
          connections: [
            {
              id: 'sms_itnewsletter', labelHe: 'SMS', group: 'messaging', authType: 'api_key',
              capabilities: { inbox: 'limited', publish: {} }, limitsHe: ['SMS בלבד'],
              connection: { status: 'connected', accountName: '054' },
            },
            {
              id: 'tiktok', labelHe: 'TikTok', group: 'publishing', authType: 'oauth2',
              capabilities: { inbox: 'limited', dm: false, publish: { video: true } }, limitsHe: ['ללא DM'],
              connection: { status: 'not_connected' },
            },
            {
              id: 'google_business_profile', labelHe: 'GBP', group: 'reviews', authType: 'oauth2',
              capabilities: { inbox: 'limited', reviews: true, dm: false, publish: {} }, limitsHe: ['ללא הודעות'],
              connection: { status: 'not_connected' },
            },
            {
              id: 'media_xai', labelHe: 'xAI Grok', group: 'media', authType: 'api_key',
              capabilities: { inbox: 'none', publish: { image: true, video: true } }, limitsHe: ['ברירת מחדל'],
              connection: { status: xaiStatus, isDefault: true },
            },
          ],
        }),
      };
    });

    render(
      <div>
        <IntegrationsPanel />
        <IntegrationsPanel />
      </div>,
    );

    await waitFor(() => {
      expect(screen.getAllByTestId('integrations-group-messaging')).toHaveLength(2);
      expect(screen.getAllByTestId('integrations-group-publishing')).toHaveLength(2);
      expect(screen.getAllByTestId('integrations-group-reviews')).toHaveLength(2);
      expect(screen.getAllByTestId('integrations-group-media')).toHaveLength(2);
    });

    // Connect xAI from first panel -> both mounts update to connected without reload
    fireEvent.click(screen.getAllByTestId('connect-btn-media_xai')[0]);
    await waitFor(() => expect(screen.getByTestId('connect-field-apiKey')).toBeInTheDocument());
    fireEvent.change(screen.getByTestId('connect-field-apiKey'), { target: { value: 'xai-test-key' } });
    fireEvent.click(screen.getByTestId('connect-submit-btn'));

    await waitFor(() => {
      expect(screen.getAllByTestId('check-btn-media_xai')).toHaveLength(2);
    });
  });

  it('shows manager PIN gate when gateway returns 401 PIN_REQUIRED', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/session')) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return { ok: false, status: 401, json: async () => ({ ok: false, code: 'PIN_REQUIRED' }) };
    });

    render(<IntegrationsPanel />);
    await waitFor(() => {
      expect(screen.getByTestId('hub-pin-gate')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByTestId('hub-pin-input'), { target: { value: '1234' } });
    fireEvent.click(screen.getByTestId('hub-pin-submit'));
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/social/hub/session'),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
