/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        border: 'var(--color-border)', /* slate-200 #E2E8F0 */
        input: 'var(--color-input)', /* white */
        ring: 'var(--color-ring)', /* orange-500 #F97316 */
        background: 'var(--color-background)', /* slate-50 #F8FAFC */
        foreground: 'var(--color-foreground)', /* ink #0F172A */
        primary: {
          DEFAULT: 'var(--color-primary)', /* orange-500 #F97316 */
          foreground: 'var(--color-primary-foreground)', /* white */
        },
        secondary: {
          DEFAULT: 'var(--color-secondary)', /* orange-500 #F97316 */
          foreground: 'var(--color-secondary-foreground)', /* white */
        },
        destructive: {
          DEFAULT: 'var(--color-destructive)', /* red-600 #DC2626 */
          foreground: 'var(--color-destructive-foreground)', /* white */
        },
        muted: {
          DEFAULT: 'var(--color-muted)', /* slate-50 #F8FAFC */
          foreground: 'var(--color-muted-foreground)', /* gray-500 */
        },
        accent: {
          DEFAULT: 'var(--color-accent)', /* orange-500 #F97316 */
          foreground: 'var(--color-accent-foreground)', /* white */
        },
        popover: {
          DEFAULT: 'var(--color-popover)', /* white */
          foreground: 'var(--color-popover-foreground)', /* ink #0F172A */
        },
        card: {
          DEFAULT: 'var(--color-card)', /* white */
          foreground: 'var(--color-card-foreground)', /* ink #0F172A */
        },
        success: {
          DEFAULT: 'var(--color-success)', /* green-600 #16A34A */
          foreground: 'var(--color-success-foreground)', /* white */
        },
        warning: {
          DEFAULT: 'var(--color-warning)', /* amber-600 #D97706 */
          foreground: 'var(--color-warning-foreground)', /* white */
        },
        error: {
          DEFAULT: 'var(--color-error)', /* red-600 #DC2626 */
          foreground: 'var(--color-error-foreground)', /* white */
        },
        surface: {
          DEFAULT: 'var(--color-surface)',
          2: 'var(--color-surface-2)',
        },
        ink: 'var(--color-ink)',
        'accent-soft': 'var(--color-accent-soft)',
        'accent-strong': 'var(--color-accent-strong)',
        'accent-line': 'var(--color-accent-line)',
        kds: {
          ontime: 'var(--color-kds-ontime)',
          delayed: 'var(--color-kds-delayed)',
          late: 'var(--color-kds-late)',
          ready: 'var(--color-kds-ready)',
        },
      },
      fontFamily: {
        sans: ['Heebo', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      fontSize: {
        'xs': ['0.75rem', { lineHeight: '1rem' }],
        'sm': ['0.875rem', { lineHeight: '1.25rem' }],
        'base': ['1rem', { lineHeight: '1.5rem' }],
        'lg': ['1.125rem', { lineHeight: '1.75rem' }],
        'xl': ['1.25rem', { lineHeight: '1.75rem' }],
        '2xl': ['1.5rem', { lineHeight: '2rem' }],
        '3xl': ['1.875rem', { lineHeight: '2.25rem' }],
        '4xl': ['2.25rem', { lineHeight: '2.5rem' }],
      },
      borderRadius: {
        'kiosk': '8px',
        'kiosk-sm': '4px',
        'facelift': '12px',
        'facelift-lg': '16px',
        'facelift-xl': '24px',
      },
      spacing: {
        '18': '4.5rem',
        '88': '22rem',
      },
      animation: {
        'scale-touch': 'scale-touch 150ms ease-out',
        'slide-in': 'slide-in 300ms cubic-bezier(0.4, 0, 0.2, 1)',
      },
      keyframes: {
        'scale-touch': {
          '0%': { transform: 'scale(1)' },
          '100%': { transform: 'scale(1.02)' },
        },
        'slide-in': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      boxShadow: {
        'kiosk': '0 2px 8px rgba(0, 0, 0, 0.1)',
        'kiosk-lg': '0 4px 16px rgba(0, 0, 0, 0.15)',
        'kiosk-inset': 'inset 0 2px 4px rgba(0, 0, 0, 0.1)',
        'facelift': '0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 3px rgba(15, 23, 42, 0.07)',
        'facelift-lg': '0 10px 30px rgba(15, 23, 42, 0.10)',
      },
      minHeight: {
        'touch': '44px',
      },
      minWidth: {
        'touch': '44px',
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
  ],
}