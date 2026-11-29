import { useEffect, useState } from 'react';
import { KDS_MOBILE_BREAKPOINT_PX } from '@/pages/kds/lib/kdsMobileOverview';

export default function useIsMobileKds(breakpoint = KDS_MOBILE_BREAKPOINT_PX) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false,
  );

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const onChange = (event) => setIsMobile(event.matches);
    setIsMobile(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, [breakpoint]);

  return isMobile;
}
