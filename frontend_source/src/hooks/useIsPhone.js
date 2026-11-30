import { useEffect, useState } from 'react';

const PHONE_UA_RE = /iPhone|Android.+Mobile|Mobile Safari/i;
const TABLET_UA_RE = /iPad|Tablet/i;

/**
 * Backup UA check for phone devices.
 * Explicitly excludes iPad and iPadOS desktop-mode UAs.
 */
export function isPhoneUserAgent(ua) {
  const str = typeof ua === 'string'
    ? ua
    : typeof navigator !== 'undefined'
      ? navigator.userAgent || ''
      : '';
  if (!str) return false;
  if (TABLET_UA_RE.test(str)) return false;
  return PHONE_UA_RE.test(str);
}

function checkIsPhoneViewport() {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(max-width: 767px)');
    if (mq && typeof mq.matches === 'boolean') {
      return mq.matches;
    }
  }
  return typeof window.innerWidth === 'number' && window.innerWidth < 768;
}

export function computeIsPhone() {
  return checkIsPhoneViewport() || isPhoneUserAgent();
}

/**
 * Returns true when running on a phone (< 768px viewport or phone UA).
 * iPad (including iPadOS desktop UA) is never treated as a phone.
 */
export function useIsPhone() {
  const [isPhone, setIsPhone] = useState(() => computeIsPhone());

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const update = () => {
      const next = computeIsPhone();
      setIsPhone((prev) => (prev === next ? prev : next));
    };

    update();

    const mq = typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)')
      : null;

    if (mq?.addEventListener) {
      mq.addEventListener('change', update);
    } else if (mq?.addListener) {
      mq.addListener(update);
    }
    window.addEventListener('resize', update);

    return () => {
      if (mq?.removeEventListener) {
        mq.removeEventListener('change', update);
      } else if (mq?.removeListener) {
        mq.removeListener(update);
      }
      window.removeEventListener('resize', update);
    };
  }, []);

  return isPhone;
}

export default useIsPhone;
