---
name: Clear Balance
colors:
  surface: '#faf8ff'
  surface-dim: '#d2d9f4'
  surface-bright: '#faf8ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f3ff'
  surface-container: '#eaedff'
  surface-container-high: '#e2e7ff'
  surface-container-highest: '#dae2fd'
  on-surface: '#131b2e'
  on-surface-variant: '#3d4a42'
  inverse-surface: '#283044'
  inverse-on-surface: '#eef0ff'
  outline: '#6d7a72'
  outline-variant: '#bccac0'
  surface-tint: '#006c4a'
  primary: '#006948'
  on-primary: '#ffffff'
  primary-container: '#00855d'
  on-primary-container: '#f5fff7'
  inverse-primary: '#68dba9'
  secondary: '#bb0112'
  on-secondary: '#ffffff'
  secondary-container: '#e02928'
  on-secondary-container: '#fffbff'
  tertiary: '#0051d5'
  on-tertiary: '#ffffff'
  tertiary-container: '#316bf3'
  on-tertiary-container: '#fefcff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#85f8c4'
  primary-fixed-dim: '#68dba9'
  on-primary-fixed: '#002114'
  on-primary-fixed-variant: '#005137'
  secondary-fixed: '#ffdad6'
  secondary-fixed-dim: '#ffb4ab'
  on-secondary-fixed: '#410002'
  on-secondary-fixed-variant: '#93000b'
  tertiary-fixed: '#dbe1ff'
  tertiary-fixed-dim: '#b4c5ff'
  on-tertiary-fixed: '#00174b'
  on-tertiary-fixed-variant: '#003ea8'
  background: '#faf8ff'
  on-background: '#131b2e'
  surface-variant: '#dae2fd'
typography:
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 30px
    letterSpacing: -0.01em
  title-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.005em
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.01em
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.02em
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 10px
    fontWeight: '700'
    lineHeight: 14px
    letterSpacing: 0.04em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style

The design system establishes a high-clarity, objective, and calming financial management atmosphere. It is engineered to replace anxiety around money management with a sense of control, structured visibility, and quiet confidence.

### Style Archetype
The system pairs **Minimalism** with **Tonal Tactility**:
- Pure, uncompromised structural layout prioritizing number legibility.
- Restrained color application reserved primarily for transactional status and budget health indicators.
- Crisp boundary definitions that give financial cards structural permanence on high-density mobile screens.

### Emotional Target
- **Absolute Trust:** Uncluttered layouts, balanced line weights, and zero decorative noise.
- **Immediate Legibility:** Clear financial status visible in under a second via high-contrast semantic indicators.
- **Disciplined Precision:** Mathematical rhythm in spacing, borders, and numerical tabular alignment.

## Colors

The palette balances clinical precision with actionable semantic feedback:

- **Primary (`#059669` - Emerald):** Indicates positive asset balances, incoming cash flow, savings goals met, and spending under budget.
- **Secondary (`#DC2626` - Vivid Crimson):** Reserved strictly for budget overruns, recurring payment alerts, overdraft warnings, and downward balance trends.
- **Tertiary (`#2563EB` - Cobalt):** Interactive actions, link indicators, and utility tags (e.g., account sync status, filter pills).
- **Neutral (`#0F172A` - Dark Slate):** Delivers strict WCAG AAA-compliant visual contrast for numerical and text hierarchies.
- **Surface Neutrals:** Base background uses `#F8FAFC`, stepping into pure `#FFFFFF` for primary cards, with `#E2E8F0` serving as subtle structural boundaries.

## Typography

Typography prioritizes high-density numerical readability and seamless compatibility with Korean font fallbacks (`Pretendard`, `Apple SD Gothic Neo`, and system sans-serif):

- **Font Pairing:** `Plus Jakarta Sans` is designated for Western numerals and Latin headings due to its structured geometry and open counters. On Korean locales, fallback to `Pretendard` maintaining matched optical scales.
- **Tabular Figures:** All balance displays, table line items, and transaction amounts must force `font-feature-settings: "tnum" 1` to prevent jitter during live data feeds and vertical scanning.
- **Currency & Denominations:** The currency indicator (₩, $, €) sits at a slightly lighter optical weight (500) than the accompanying amount (700) to keep focal priority centered on the value.

## Layout & Spacing

A compact, thumb-driven fluid grid system built specifically for one-handed mobile navigation:

- **Mobile Viewport (default):** 4-column fluid layout with `16px` outer screen margins and `16px` column gutters. Bottom app bar and key callouts maintain safe-area padding (`env(safe-area-inset-bottom)` + `12px`).
- **Tablet / Responsive Expand:** Max layout container caps at `640px` centered for tablet displays, preserving density and preventing long ocular scan lines across wide screens.
- **Vertical Rhythm:** 4px baseline sub-grid (`space-xs` = 4px, `space-sm` = 8px, `space-md` = 16px, `space-lg` = 24px, `space-xl` = 32px).
- **Element Tightness:** Transaction rows use a fixed interior padding of `12px 16px` to maximize visible transaction count without triggering mis-taps.

## Elevation & Depth

Visual separation relies on crisp border containment combined with low-deflection ambient shadows, avoiding floating or ungrounded UI components.

- **Base Canvas:** Flat `#F8FAFC`.
- **Card Surfaces:** Solid `#FFFFFF` fill overlaid with a 1px solid hairline border in `#E2E8F0`.
- **Ambient Shadow (Resting):** `0 1px 3px 0 rgba(15, 23, 42, 0.05), 0 1px 2px -1px rgba(15, 23, 42, 0.03)`. Gives physical separation without visually dirtying the neutral canvas.
- **Raised Surfaces (Modals, Sticky Action Bars, Bottom Sheets):** `0 10px 15px -3px rgba(15, 23, 42, 0.08), 0 4px 6px -4px rgba(15, 23, 42, 0.03)` with a hairline top border of `#E2E8F0`.
- **Active / Pressed State:** Elevation collapses to zero, and the background shifts to `#F1F5F9`.

## Shapes

The shape system adopts a refined, modern curvature that feels ergonomic without sacrificing data density:

- **Base Radius (0.5rem / 8px):** Applied to transaction line containers, input fields, dropdown triggers, and interactive list items.
- **Card Radius (`rounded-lg`, 1rem / 16px):** Standard for balance summary modules, categorical spend graphs, and bottom sheets.
- **Container Radius (`rounded-xl`, 1.5rem / 24px):** Reserved for primary hero account cards and full-screen modal sheets.
- **Interactive Pills (`rounded-full`):** Category tag chips, status badges, and circular action icons strictly use fully rounded caps.

## Components

### Buttons
- **Primary:** Full-width `#0F172A` background, white label, `12px 16px` padding, `rounded-md` (8px). Pressed state: `#1E293B`.
- **Positive Action:** Emerald `#059669` fill, white label; used strictly for confirmations, adding income, or finalizing savings deposits.
- **Secondary / Ghost:** Transparent background, 1px border `#CBD5E1`, text `#0F172A`.

### Transaction Lists
- **Structure:** Two-line layout. Leading element is a 40x40px rounded avatar with neutral category icon. Title (Dark Slate, `body-md` bold) on top; category and timestamp (`body-sm`, `#64748B`) below.
- **Amount Alignment:** Right-aligned tabular text. Income displays with a `+` prefix in Emerald `#059669`; expenditures display in Dark Slate `#0F172A`. Over-budget or dispute transactions display in Crimson `#DC2626`.

### Chips & Badges
- **Status Badges:** Small pill shape (`rounded-full`), `4px 10px` padding, `label-sm` font.
  - Positive: Background `#ECFDF5`, text `#047857`.
  - Alert: Background `#FEF2F2`, text `#B91C1C`.
  - Neutral: Background `#F1F5F9`, text `#475569`.

### Input Fields
- **Amount Input:** Distinct hero input with large display size (`36px`), invisible borders, centered or flush-left, currency symbol permanently anchored.
- **Standard Input:** Height 48px, background `#FFFFFF`, border 1px solid `#CBD5E1`, text `#0F172A`, placeholder `#94A3B8`. Focus state adds 2px outline in `#2563EB` with zero offset.

### Budget Progress Bar
- **Track:** 6px tall, `rounded-full`, background `#E2E8F0`.
- **Fill:** Smooth transition. Under 80% capacity is `#059669`; 80%-99% is `#D97706`; 100% or greater turns immediately to `#DC2626`.