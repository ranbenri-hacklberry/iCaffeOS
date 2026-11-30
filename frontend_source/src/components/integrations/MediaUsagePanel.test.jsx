import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', business_id: '11111111-1111-1111-1111-111111111111' } }),
}));

import MediaUsagePanel from './MediaUsagePanel';

describe('MediaUsagePanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays today/month spend and saves updated limits', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/media/limits')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, limits: { dailyUsdCap: 5, monthlyUsdCap: 30, maxVideoSeconds: 10, maxImagesPerDay: 20 } }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          today: { usd: 0.42, images: 6 },
          month: { usd: 2.15 },
          limits: { dailyUsdCap: 3, monthlyUsdCap: 30, maxVideoSeconds: 10, maxImagesPerDay: 20 },
        }),
      };
    });

    render(<MediaUsagePanel />);
    await waitFor(() => {
      expect(screen.getByTestId('media-usage-panel')).toHaveTextContent('$0.42 / $3.00');
      expect(screen.getByTestId('media-usage-panel')).toHaveTextContent('$2.15 / $30.00');
    });

    fireEvent.click(screen.getByTestId('media-limits-save'));
    await waitFor(() => {
      expect(screen.getByTestId('media-usage-panel')).toHaveTextContent('התקרות נשמרו.');
    });
  });
});
