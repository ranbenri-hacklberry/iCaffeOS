import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', business_id: '11111111-1111-1111-1111-111111111111' } }),
}));

import MediaGeneratorDialog from './MediaGeneratorDialog';
import { resetConnectionsCache } from '@/lib/integrations/useConnections';

describe('MediaGeneratorDialog', () => {
  beforeEach(() => {
    resetConnectionsCache();
    vi.restoreAllMocks();
  });

  it('shows cost estimate, blocks when over cap, and attaches generated asset', async () => {
    let overCap = false;
    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/connections')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            mode: 'mock',
            defaults: { media: 'media_xai' },
            connections: [
              { id: 'media_xai', labelHe: 'xAI Grok', group: 'media', connection: { status: 'connected', isDefault: true } },
              { id: 'media_local_flux', labelHe: 'FLUX מקומי', group: 'media', connection: { status: 'connected', isDefault: false } },
            ],
          }),
        };
      }
      if (u.includes('/media/estimate')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            provider: 'xai',
            supported: true,
            usd: 0.07,
            model: 'grok-imagine-image-2.0',
            cap: overCap
              ? { allowed: false, code: 'DAILY_USD_CAP', reasonHe: 'הבקשה חורגת מתקרת ההוצאה היומית ($3).' }
              : { allowed: true },
            usage: { today: { usd: 0.14, images: 2 }, limits: { dailyUsdCap: 3 } },
          }),
        };
      }
      if (u.includes('/media/assets')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, assets: [] }) };
      }
      if (u.includes('/media/generate')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, job: { id: 'j1', status: 'running', provider: 'xai' } }) };
      }
      if (u.includes('/media/jobs/j1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            job: { id: 'j1', status: 'done' },
            asset: { id: 'a1', kind: 'image', url: '/api/social/hub/media/assets/a1/file', prompt: 'קרואסון' },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });

    const onSelectAsset = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <MediaGeneratorDialog open={true} onClose={onClose} onSelectAsset={onSelectAsset} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('media-cost-estimate')).toHaveTextContent('$0.07');
    });

    fireEvent.change(screen.getByTestId('media-prompt-input'), { target: { value: 'קרואסון פיסטוק' } });
    fireEvent.click(screen.getByTestId('media-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('media-attach-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('media-attach-btn'));
    expect(onSelectAsset).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }));

    // Re-open when over cap -> generate button disabled
    overCap = true;
    rerender(<MediaGeneratorDialog open={false} onClose={onClose} onSelectAsset={onSelectAsset} />);
    rerender(<MediaGeneratorDialog open={true} onClose={onClose} onSelectAsset={onSelectAsset} />);
    await waitFor(() => {
      expect(screen.getByTestId('media-cost-estimate')).toHaveTextContent('חורגת מתקרת');
    });
    fireEvent.change(screen.getByTestId('media-prompt-input'), { target: { value: 'קפה' } });
    expect(screen.getByTestId('media-generate-btn')).toBeDisabled();
  });
});
