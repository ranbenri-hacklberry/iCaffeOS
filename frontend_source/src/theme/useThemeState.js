import { useSyncExternalStore } from 'react';
import { getThemeState, subscribeTheme } from './themeStore';

/** React hook: the live theme state ({theme, preview, info, deviceKind, local}); re-renders on any change. */
export function useThemeState() {
  return useSyncExternalStore(subscribeTheme, getThemeState, getThemeState);
}
