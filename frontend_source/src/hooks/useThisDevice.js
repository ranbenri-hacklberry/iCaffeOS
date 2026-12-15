import { useEffect, useState } from 'react';
import { CHANGE_EVENT, ensureThisDevice, getThisDevice } from '@/lib/devices/deviceRegistry';

/** Reactive view of this device's identity/type (updates on settings change and across tabs). */
export function useThisDevice({ create = false } = {}) {
  const read = () => (create ? ensureThisDevice() : getThisDevice());
  const [device, setDevice] = useState(read);
  useEffect(() => {
    const on = () => setDevice(getThisDevice());
    window.addEventListener(CHANGE_EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(CHANGE_EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return device;
}
export default useThisDevice;
