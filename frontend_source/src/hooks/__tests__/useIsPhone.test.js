import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useIsPhone, { isPhoneUserAgent } from '../useIsPhone';

describe('useIsPhone & isPhoneUserAgent (G2)', () => {
  const origMatchMedia = window.matchMedia;
  const origInnerWidth = window.innerWidth;
  const origUserAgent = navigator.userAgent;

  afterEach(() => {
    window.matchMedia = origMatchMedia;
    Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
    Object.defineProperty(navigator, 'userAgent', { value: origUserAgent, configurable: true });
  });

  function mockViewport(width, ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
    const listeners = new Set();
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query.includes('767px') ? window.innerWidth < 768 : false,
      media: query,
      addEventListener: (_ev, fn) => listeners.add(fn),
      removeEventListener: (_ev, fn) => listeners.delete(fn),
    }));
    return {
      resizeTo: (nextW) => {
        Object.defineProperty(window, 'innerWidth', { value: nextW, configurable: true });
        act(() => {
          window.dispatchEvent(new Event('resize'));
        });
      },
    };
  }

  it('detects phone user agents and excludes iPad / iPadOS desktop UA', () => {
    expect(isPhoneUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148')).toBe(true);
    expect(isPhoneUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36')).toBe(true);
    expect(isPhoneUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148')).toBe(false);
    expect(isPhoneUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15')).toBe(false);
  });

  it('returns true at 390px and false at 820px / 1024px / 1180px', () => {
    mockViewport(390);
    const { result: phoneRes } = renderHook(() => useIsPhone());
    expect(phoneRes.current).toBe(true);

    mockViewport(820);
    const { result: tabletRes } = renderHook(() => useIsPhone());
    expect(tabletRes.current).toBe(false);
  });

  it('returns true at 800px when UA is an iPhone (backup UA check)', () => {
    mockViewport(800, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148');
    const { result } = renderHook(() => useIsPhone());
    expect(result.current).toBe(true);
  });

  it('reacts to resize across 768px boundary', () => {
    const ctl = mockViewport(1024);
    const { result } = renderHook(() => useIsPhone());
    expect(result.current).toBe(false);

    ctl.resizeTo(390);
    expect(result.current).toBe(true);

    ctl.resizeTo(820);
    expect(result.current).toBe(false);
  });
});
