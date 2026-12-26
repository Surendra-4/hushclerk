---
name: Hushclerk
description: Office-file tools that run in the browser, in the familiar file-tool look, one colour per tool.
colors:
  blue: "#1f5edc"
  green: "#12804a"
  violet: "#6b46d9"
  orange: "#c4500a"
  red: "#d42d4a"
  accent-hover: "color-mix(in oklab, #1f5edc, black 12%)"
  accent-press: "color-mix(in oklab, #1f5edc, black 22%)"
  accent-soft: "color-mix(in oklab, #1f5edc 8%, white)"
  accent-sunk: "color-mix(in oklab, #1f5edc 14%, white)"
  accent-line: "color-mix(in oklab, #1f5edc 30%, white)"
  accent-ink: "color-mix(in oklab, #1f5edc, black 18%)"
  bg: "#ffffff"
  bg-soft: "#f5f7fa"
  bg-sunken: "#edf0f5"
  ink: "#121826"
  ink-2: "#465066"
  ink-3: "#687186"
  line: "#e1e5ec"
  line-strong: "#cdd3dd"
  field-line: "#8a93a6"
  success: "#12804a"
  warning: "#8f5200"
  warning-tint: "#fff1cf"
  warning-soft: "#fff7e0"
  warning-line: "#efd28a"
  danger: "#c4252f"
  mark: "#ffe58a"
  tag-access: "#9b2c4a"
  tag-schedule: "#a4470c"
typography:
  display:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "clamp(2.25rem, 1.3rem + 3.8vw, 3.5rem)"
    fontWeight: 700
    lineHeight: 1.06
    letterSpacing: "-0.028em"
  headline:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "clamp(2rem, 1.35rem + 2.6vw, 3rem)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.022em"
  title:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.018em"
  subtitle:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 650
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  workspace-heading:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: 1.35
    letterSpacing: "0em"
  price:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "4.5rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.028em"
  lead:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  control:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.2
  label:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  caption:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: "6px"
  control-sm: "8px"
  md: "10px"
  lg: "14px"
  xl: "24px"
  full: "999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
  "8": "2rem"
  "10": "2.5rem"
  "14": "3.5rem"
  "18": "4.5rem"
  "24": "6rem"
components:
  button:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 1rem"
    height: "2.5rem"
  button-hover:
    backgroundColor: "{colors.bg-soft}"
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.bg}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 1rem"
    height: "2.5rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-primary-active:
    backgroundColor: "{colors.accent-press}"
  button-main-action:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.bg}"
    rounded: "{rounded.md}"
    padding: "0.5rem 0.75rem"
    height: "3rem"
    width: "100%"
  button-inverse:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.lg}"
    padding: "0 2rem"
    height: "3.75rem"
  button-inverse-outline:
    backgroundColor: "transparent"
    textColor: "{colors.bg}"
    rounded: "{rounded.lg}"
    padding: "0 2rem"
    height: "3.75rem"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "0 1rem"
    height: "2.5rem"
  button-ghost-hover:
    backgroundColor: "{colors.bg-sunken}"
    textColor: "{colors.ink}"
  button-danger:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.danger}"
    rounded: "{rounded.md}"
    padding: "0 1rem"
    height: "2.5rem"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 0.75rem"
    height: "2.5rem"
  chip:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink-2}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    padding: "0 0.5rem"
    height: "1.75rem"
  chip-selected:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-ink}"
  badge:
    backgroundColor: "{colors.bg-sunken}"
    textColor: "{colors.ink-2}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    padding: "0.125rem 0.5rem"
  nav-link:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    padding: "0 0.75rem"
    height: "2.25rem"
  nav-link-current:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-ink}"
  card:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "1.5rem"
  drop-panel:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.bg}"
    rounded: "{rounded.xl}"
    padding: "2.5rem 1.5rem"
    height: "20.25rem"
  drop-panel-over:
    backgroundColor: "{colors.accent-hover}"
  tool-tile:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.bg}"
    rounded: "12px"
    size: "3rem"
  tool-tile-sm:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.bg}"
    rounded: "{rounded.control-sm}"
    size: "2rem"
  plan-card:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "1.5rem"
  plan-card-year:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "1.5rem"
  plan-closed:
    backgroundColor: "{colors.bg-sunken}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    height: "3rem"
  plan-closed-year:
    backgroundColor: "{colors.accent-sunk}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    height: "3rem"
---

# Design System: Hushclerk

<!-- impeccable:design-map -->
Name: Hushclerk
Colors: primary: blue #1f5edc; neutral: bg #ffffff; state: success #12804a; primary: green #12804a; primary: violet #6b46d9; primary: orange #c4500a; primary: red #d42d4a (+22 more in the sidecar)
Fonts: Inter Variable (display, headline, title, subtitle, workspace-heading, price, lead, body, control, label, caption)
Spacing: 1 0.25rem, 2 0.5rem, 3 0.75rem, 4 1rem, 5 1.25rem, 6 1.5rem, 8 2rem, 10 2.5rem, 14 3.5rem, 18 4.5rem, 24 6rem
Radius: sm 6px, control-sm 8px, md 10px, lg 14px, xl 24px, full 999px
North Star: "The Category Standard, Played Straight"
Rules:
- The One Colour Per Tool Rule. A page has one accent, set once on the body.
- (+5 more)
Elevation:
- Raised: 0 1px 2px rgb(16 24 40 / 6%), 0 1px 3px rgb(16 24 40 / 8%)
- Lifted: 0 2px 4px rgb(16 24 40 / 5%), 0 12px 24px -6px rgb(16 24 40 / 12%)
- (+2 more)
Don't:
- Don't put ads, trust seals, usage counters, stock pictures or blocks of search text above the tool; that is the free-converter feel the owner ruled out.
- Don't use a gradient hero or a row of three look-alike feature cards; that is the generic startup template the owner ruled out.
- Don't press a price: no countdowns, struck-through amounts or "most popular" flags, and no per-month headline for a sum paid by the year.
- Don't stretch a button to its container's width unless it is the main action, an unlock panel's button or a plan card's buy button; on a phone, a button standing by itself may take the page's width.
- Don't colour a thing that cannot be pressed like a button; "Not on sale yet" is a flat block.
- Don't add mascots, jokes or bouncing motion, and don't stiffen the page into enterprise software; both were ruled out by the owner.
- Don't use a second tool's colour for an action, a selection or a focus ring on a tool page.
- Don't fill large areas with the accent beyond the drop panel and the drag veil; selected and current things take Accent Soft.
- Don't add a second typeface, capitals set by style, or open letter-spacing.
- Don't put a shadow on a surface that only holds content; a plan card is one.
- Don't open the tool or its results in a new page or a dialog; they appear in the stage where the drop panel was.
- Don't draw a page with raster images or icon fonts; pages have none, and icons are inline SVG. The only raster files in the build are ones other programs ask for and no page loads: the favicon, the touch icon and the link-preview pictures in `public/og/`, each drawn from the site's own mark, type and colours by a script in `site/scripts/`.
Full: .impeccable/design-full.md (read a section when you need its detail)
