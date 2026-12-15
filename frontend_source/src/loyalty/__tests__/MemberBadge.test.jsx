import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemberBadge, MemberLookup } from '../MemberBadge';
import LoyaltyCartStrip from '../MemberBadge';
import { normalizeLoyaltySettings } from '../loyaltyLogic';

vi.mock('@/lib/i18n/tr', () => ({ tr: (s) => s, uiDir: () => 'rtl', uiLocale: () => 'he-IL' }));
vi.mock('../useClub', () => ({
  useClub: () => ({ backend: { lookup: async () => null }, settings: {}, demo: false, ready: true }),
  businessIdOf: () => 'b',
}));

const settings = normalizeLoyaltySettings({ cashback: { enabled: true, percent: 5 } });
const noa = { id: 'm1', phone: '0541234567', name: 'נועה כהן', points: 7, cashback: 18.5, freeCredits: 0 };

describe('MemberBadge', () => {
  it('7/9: seven dark dots, reward circle not ready', () => {
    render(<MemberBadge member={noa} settings={settings} orderTotal={40} />);
    expect(screen.getByTestId('punch-counter').textContent).toBe('7/9');
    expect(screen.getAllByTestId('punch-dot').filter((d) => d.dataset.on === '1')).toHaveLength(7);
    expect(screen.getByTestId('punch-circles').dataset.ready).toBe('0');
    expect(screen.queryByTestId('redeem-punch')).toBeNull();
    expect(screen.getByTestId('cashback-balance').textContent).toContain('18.5');
  });
  it('9 punches: 10th green + one-tap redeem', () => {
    const onRedeem = vi.fn();
    render(<MemberBadge member={{ ...noa, points: 19 }} settings={settings} onRedeemPunch={onRedeem} />);
    expect(screen.getByTestId('punch-circles').dataset.ready).toBe('1');
    expect(screen.getByTestId('punch-reward').className).toContain('club-ring-ready');
    fireEvent.click(screen.getByTestId('redeem-punch'));
    expect(onRedeem).toHaveBeenCalled();
  });
  it('cashback hidden when off or unknown (not migrated)', () => {
    render(<MemberBadge member={{ ...noa, cashback: null }} settings={settings} />);
    expect(screen.queryByTestId('cashback-pill')).toBeNull();
  });
  it('compact: small summary row with name, cashback and 9+1, no redeem button and no big frame', () => {
    const { container } = render(<MemberBadge compact member={noa} settings={settings} orderTotal={40} />);
    expect(screen.getByTestId('member-badge').dataset.compact).toBe('1');
    expect(screen.getByTestId('member-name').textContent).toContain('נועה');
    expect(screen.getByTestId('punch-counter').textContent).toBe('7/9');
    expect(screen.getByTestId('cashback-balance').textContent).toContain('18.5');
    expect(screen.queryByTestId('redeem-punch')).toBeNull();
    expect(container.innerHTML).not.toMatch(/bg-amber-50|border-amber-200|הכרטיסייה מתקדמת/);
  });
});

describe('MemberLookup', () => {
  it('unknown phone → quick signup with optional name', async () => {
    const backend = { lookup: vi.fn().mockResolvedValue(null), signup: vi.fn().mockResolvedValue({ phone: '0501112222', name: '', points: 0 }) };
    const onMember = vi.fn();
    render(<MemberLookup backend={backend} settings={settings} onMember={onMember} />);
    fireEvent.change(screen.getByTestId('member-phone'), { target: { value: '050-111-2222' } });
    await waitFor(() => expect(screen.getByTestId('member-new')).toBeTruthy());
    fireEvent.click(screen.getByTestId('member-signup'));
    await waitFor(() => expect(onMember).toHaveBeenCalled());
    expect(backend.signup).toHaveBeenCalledWith({ phone: '0501112222', name: '' });
  });
  it('known phone → member', async () => {
    const backend = { lookup: vi.fn().mockResolvedValue(noa), signup: vi.fn() };
    const onMember = vi.fn();
    render(<MemberLookup backend={backend} settings={settings} onMember={onMember} />);
    fireEvent.change(screen.getByTestId('member-phone'), { target: { value: '0541234567' } });
    await waitFor(() => expect(onMember).toHaveBeenCalledWith(noa, { via: 'lookup' }));
  });
});

describe('LoyaltyCartStrip default visibility', () => {
  const backend = { lookup: vi.fn().mockResolvedValue(null), signup: vi.fn() };
  const clubOf = (settings) => ({ backend, settings, demo: false, ready: true });

  it('shows the phone strip when settings were never saved (defaults)', () => {
    render(<LoyaltyCartStrip club={clubOf({ ...normalizeLoyaltySettings(null), saved: false })} />);
    expect(screen.getByTestId('loyalty-strip')).toBeTruthy();
    expect(screen.getByTestId('member-phone')).toBeTruthy();
  });

  it('hides the strip when the owner turned every toggle off', () => {
    const off = normalizeLoyaltySettings({ punch: { enabled: false }, cashback: { enabled: false }, joinGift: { enabled: false }, birthday: { enabled: false } });
    const { container } = render(<LoyaltyCartStrip club={clubOf({ ...off, saved: true })} />);
    expect(container.querySelector('[data-testid=loyalty-strip]')).toBeNull();
  });
});
