import React from 'react';
import { useThemeState } from './useThemeState';

/** The business logo from the theme (dark-mode variant when the screen is dark). Renders nothing when none is set. */
export default function BusinessLogo({ className = 'h-8 w-auto max-w-[140px] object-contain', alt = '' }) {
  const st = useThemeState();
  const dark = st.info?.mode === 'dark';
  const t = st.preview || st.theme;
  const src = (dark && t.logo_dark_url) || t.logo_url;
  if (!src) return null;
  return <img src={src} alt={alt} className={className} data-testid="business-logo" />;
}
