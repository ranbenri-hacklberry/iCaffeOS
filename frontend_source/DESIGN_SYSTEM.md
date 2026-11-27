# iCaffe Kiosk Design System

## 1. Core Principles
- **Flat Design**: Avoid 3D effects, heavy drop shadows, and "beveled" borders.
- **Compactness**: Optimize for single-screen views on iPad/Tablets. Avoid unnecessary scrolling.
- **Touch-First**: Large touch targets (min-height 48px-56px for primary actions).
- **Cleanliness**: Minimal noise, clear hierarchy, whitespace used for grouping.

## 2. Color Palette (Facelift 2026-11)
Tokens live in `src/styles/tailwind.css` `:root`.

- **Background**: `#F8FAFC` (`bg-background`)
- **Surface**: `#FFFFFF` / `#F1F5F9` (`bg-card`, `bg-surface-2`)
- **Border**: `#E2E8F0`
- **Text**: `#0F172A` / `#334155` / muted `#64748B`
- **Accent (single)**: Orange `#F97316` (strong `#EA580C`, soft `#FFF7ED`)
- **Ink CTAs**: `#0F172A` (`bg-slate-900` / `bg-ink`)
- **KDS states**: on time `#2563EB`, delayed `#D97706`, late `#DC2626`, ready `#16A34A`

### Primary Actions (Add to Cart, Confirm)
- **Background**: Orange (`bg-orange-500`) or Ink (`bg-slate-900`) when the screen calls for a solid confirm
- **Hover**: Darker Orange (`hover:bg-orange-600`) / `hover:bg-black`
- **Text**: White (`text-white`)

### Secondary Actions (Cancel, Back)
- **Background**: Light Gray (`bg-slate-100` or `bg-slate-50`)
- **Hover**: Medium Gray (`hover:bg-slate-200`)
- **Text**: Dark Gray (`text-slate-800`)

### Selected options (modifiers, tabs, payment method)
- **Background**: Soft orange (`bg-orange-50` / `bg-accent-soft`)
- **Border**: Orange line (`border-orange-200` / `border-accent-line`)
- **Active**: Orange (`bg-orange-500`, `text-white`)

### Text
- **Headings**: `text-slate-900`, `font-bold`/`font-black`
- **Body**: `text-slate-700`, `font-medium`
- **Muted**: `text-slate-500`

## 3. Component Styles

### Buttons
- **Shape**: `rounded-xl` or `rounded-2xl`
- **Style**: Flat (no `border-b-4` for 3D effect).
- **Border**: Thin 1px border for secondary/unselected states (`border-gray-200`).
- **Shadows**: Minimal or none (`shadow-none` or `shadow-sm`).
- **Font**: `font-extrabold` for primary actions, `font-bold` for options.

### Modals
- **Width**: Compact (`max-w-md`) for option selection.
- **Border Radius**: `rounded-3xl`
- **Header**: Simple, contains Image + Title. No close button if "Cancel" exists in footer.
- **Footer**: Sticky bottom, contains primary actions.

### Cards (Menu Items)
- **Shape**: `rounded-2xl`
- **Background**: White
- **Shadow**: Soft shadow (`shadow-sm` or `shadow-md`).

## 4. Layout Patterns
- **Grids**: Use `grid-cols-2` or `grid-cols-3` for options.
- **Spacing**: Consistent padding (`p-4`), gaps (`gap-3` or `gap-4`).
- **RTL**: All interfaces are Right-to-Left (`dir="rtl"`).

## 5. Specific UI Elements
- **Price Display**: Simple text inside buttons (e.g., "₪12"), no background bubbles (`bg-white/20`) unless necessary for contrast.
- **Icons**: Use minimal emoji or SVG icons for quick visual recognition (e.g., 🥛 for milk).
