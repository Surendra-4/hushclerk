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
    height: "17.5rem"
  drop-panel-over:
    backgroundColor: "{colors.accent-hover}"
  tool-tile:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.bg}"
    rounded: "12px"
    size: "3rem"
---

# Design System: Hushclerk

## Overview

**Creative North Star: "The Category Standard, Played Straight"**

Hushclerk looks like the file-tool sites its visitors already use, finished with care. A white page, a short plain headline, one large drop panel filled with the tool's colour, and the working tool appearing in that same place once files arrive. The phrase is the owner's own: after two rounds of bespoke directions were turned down, the familiar look was chosen on purpose, so that a visitor mid-task recognises the kind of site at once and trusts it with a contract or a payroll file.

The system keeps the category's arrangement and drops the category's clutter. There are no ads, trust seals, usage counters, stock pictures or blocks of search text above the tool. The build ships no raster image at all: every icon is an inline line drawing and the brand mark is an SVG. Colour is spent in one place per page, the tool's own hue, and everything around it is white, cool grey and near-black ink. Density is two-speed: the pages around a tool are airy and centred, and the working tool is compact, left-aligned and tabular.

Motion is limited to changes of state. Hover, press, focus, drag-over and open or closed states ease over 150ms, larger moves over 220ms, both on one ease-out curve (cubic-bezier(0.2, 0.8, 0.2, 1)). The one animated moment on a tool page is the drop panel turning into the workspace. A spinner and a skeleton shimmer run only while something loads. With reduced motion requested, every duration falls to 1ms and the view transition is switched off.

**Key Characteristics:**
- White ground, cool near-black ink, cool grey lines; one saturated colour per tool.
- Inter throughout, with weight (400 to 700) carrying the hierarchy.
- Rounded forms on a fixed ladder: controls 10px, cards 14px, the drop panel 24px.
- Surfaces drawn with a 1px line; soft two-layer shadows only where something is raised or floats.
- Line icons at 1.75px stroke; a white glyph on a coloured rounded tile for each tool.
- The drop panel becomes the working tool in place.
- State changes only for motion, 150 to 220ms, ease-out.

## Colors

A neutral page with one saturated hue per tool; the neutrals lean cool so the tool colours stay clean beside them.

### Primary
- **Replace Blue** (`blue`): Batch Replace, and the default accent for pages about the whole site (home, pricing, privacy). Also the fixed colour of the brand mark on every page.
- **Access Green** (`green`): Access to Excel.
- **Mail Violet** (`violet`): the mailbox converter and its two companion pages.
- **Schedule Orange** (`orange`): the P6 schedule viewer.
- **Payslip Red** (`red`): PayslipSplit.

Each tool colour carries white text at 4.5:1 or better (measured: 4.67 for orange up to 5.99 for violet). A page takes its colour from one attribute on the body, which sets the accent, and five shades are derived from whichever accent is in force:

- **Accent Hover** (`accent-hover`, accent mixed with 12% black) and **Accent Press** (`accent-press`, 22% black): the primary button and the drop panel under a dragged file.
- **Accent Soft** (`accent-soft`, 8% accent in white): the ground of anything selected or current: the current nav link, a pressed chip, a selected table row, numbered step circles, the licence row of the price box, the unlock panel.
- **Accent Line** (`accent-line`, 30% accent in white): the border that goes with Accent Soft, and the resting underline of a link.
- **Accent Ink** (`accent-ink`, accent mixed with 18% black): text in the accent colour, on white or on Accent Soft.

The frontmatter records these shades as derived from blue; on a tool page the same formulas run on that tool's colour.

### Neutral
- **Page White** (`bg`): the page, cards, fields, dialogs.
- **Soft Grey** (`bg-soft`): alternate section bands, the footer, workspace bars, table headers, row hover, default notices.
- **Sunken Grey** (`bg-sunken`): tracks and wells: the segmented control's trough, the progress track, neutral badges, ghost-button hover.
- **Ink** (`ink`): headings and body text.
- **Second Ink** (`ink-2`): supporting text, the lead sentence, nav links at rest, hints.
- **Third Ink** (`ink-3`): placeholders, empty cells, quiet icons, the neutral file tag. 4.89:1 on white, so it is used on white and Soft Grey only.
- **Line** (`line`): the 1px border of cards, panels and table rows, and section dividers.
- **Strong Line** (`line-strong`): the border of default buttons and chips, and scrollbar thumbs.
- **Field Line** (`field-line`): the border of inputs, selects and the switch at rest. 3:1 against white so a field's edge is visible to everyone.

### State
- **Success** (`success`): the privacy line's mark, ticks in "what it handles" lists, an active licence, inserted text. It has the same value as Access Green.
- **Warning** (`warning`): warning text and icons. It comes with three pale yellows: **Warning Tint** (`warning-tint`) behind a warning badge, and **Warning Soft** (`warning-soft`) with **Warning Line** (`warning-line`) as the ground and border of a warning notice.
- **Danger** (`danger`): errors, invalid fields, destructive buttons, deleted text.
- **Highlighter Yellow** (`mark`): found text, as a highlighter would mark it, with Ink on top.
- **Access Tag** (`tag-access`) and **Schedule Tag** (`tag-schedule`): file tags only, for the two kinds of file whose tool colour another kind already wears (Excel has the green, PowerPoint the orange). They never act as an accent.

### Named Rules
**The One Colour Per Tool Rule.** A page has one accent, set once on the body. It fills the drop panel, the primary action, the tool's tile and the drag veil, and it tints selection, focus rings, links, the text caret and the browser's own controls. No other hue does any of those jobs on a tool page. The home and pricing pages, which list all five tools, are the exception: each tool's card or row sets its own accent, so its tile, hover border and link take that tool's colour.

**The Fill Or Tint Rule.** The full-strength accent is for the few things a visitor acts on or drops onto. Everything that merely is selected, current or related uses Accent Soft with Accent Line and Accent Ink.

## Typography

**Display Font:** Inter Variable (with Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif)
**Body Font:** the same family
**Label/Mono Font:** none; there is no second family

**Character:** One self-hosted variable family with its optical-size axis, used plainly. Headings are bold and slightly tightened, body text is regular at a generous 1.6 line height, and controls sit at semibold. Nothing is set in capitals by style and nothing is letter-spaced open.

### Hierarchy
- **Display** (700, clamp(2.25rem, 1.3rem + 3.8vw, 3.5rem), 1.06, -0.028em): the home page headline only.
- **Headline** (700, clamp(2rem, 1.35rem + 2.6vw, 3rem), 1.1, -0.022em): the H1 of a tool page and of pricing; at most 24 characters wide, centred, balanced. In the working state it drops to 1.375rem and aligns left.
- **Title** (700, 1.75rem, 1.2, -0.018em): section headings.
- **Subtitle** (650, 1.1875rem, 1.35, -0.01em): H3s, step titles, card and panel headings, the "matches found" summary line.
- **Lead** (400, 1.1875rem, 1.55, Second Ink): the one sentence under a headline and under section headings; at most 40rem wide.
- **Body** (400, 1rem, 1.6): running text; prose pages hold a 44rem measure.
- **Control** (600, 0.9375rem, 1.2): buttons, nav links (500), field text (400), checkbox and switch labels (400), notices, the privacy line and most text inside a tool. The size is one token, shared by every control and by text set beside controls.
- **Label** (600, 0.875rem): field labels, small buttons, segmented options, table cells (400), hints (400).
- **Caption** (600, 0.8125rem): chips, badges, table headers.

Weights in use are 400, 500, 600, 650 and 700. H4s, where they occur, are 650 at 1rem.

### Named Rules
**The One Family Rule.** Inter does every job. Hierarchy comes from size and weight, never from a second typeface, capitals or wide tracking. The only capitals on the site are file extensions written that way in the data (DOCX, XLSX) inside file tags.

**The Tabular Figures Rule.** Any number a visitor compares or watches change is set in tabular figures: tables, counts, badges, prices, progress, file sizes.

## Layout

Pages are a single centred column of full-width sections. Three container widths are in use: 70rem for ordinary sections, 82rem for the header and the tool hero, and 44rem for reading text. The gutter is 1.5rem, and 1rem below 40rem. The header is a 4rem bar with a bottom line: wordmark, the five tools, Pricing, and the licence-key button at the far end. Below 58rem the links fold into a menu opened from an icon button.

A tool page opens with a centred hero (3.5rem above, 2.5rem below): headline, one lead sentence, then the tool stage, which is at most 60rem wide and holds the drop panel, then the privacy line: centred and balanced in a 44rem block, 15px in Second Ink behind a small Success mark, saying the files stay on this computer and how to check that by going offline. When files arrive the hero changes state: the headline shrinks and moves left, the lead and the privacy line are hidden, and the stage widens to the full 82rem container. The page scrolls the stage to the top, leaving 1rem above it.

Below the hero, sections alternate between white and Soft Grey bands, each with 4.5rem of vertical padding (3.5rem below 44rem). Section headings are centred in a 40rem block with 2.5rem beneath. The recurring arrangements are a row of three or four numbered steps, two bordered panels side by side for what a tool handles and what it does not, a two-column list of plain statements each under a rule, a price box of two rows, each as tall as what it says (what is free on white with its button at the right, and under it what a licence adds on Accent Soft, with both prices on one line), and a question list in the 44rem measure. Grids are auto-fit with minimum column widths, so they fold without breakpoints of their own.

The workspace is a two-column grid: the main area takes the room and a 22.5rem side panel holds settings with the primary action pinned at its foot. The side panel is sticky, 1rem from the top of the window, and sized from where it rests: its greatest height is the window's height below its own top edge, so it fits whether it sits under the heading or is pinned after scrolling. A pinned action too tall for that scrolls in itself and leaves the settings a few rows.

Below 62rem the grid becomes one column: the side panel follows the results and its action sticks to the bottom of the window. A tool whose settings must be filled in before there is anything to see (Batch Replace) puts them ahead of its results instead; its action then rides at the foot of the window for the whole workspace, as a bar with rounded top corners, an upward shadow and at most three quarters of the window's height. The unlock panel is never pinned in either arrangement: it is too tall, so it ends the workspace where it stands.

Spacing follows a 4px-based scale (4, 8, 12, 16, 20, 24, 32, 40, 56, 72, 96). Inside a tool the usual gaps are 8 to 16px; between page-level blocks they are 24 to 72px.

### Named Rules
**The In-Place Rule.** The drop panel and the working tool occupy the same stage. Files never send the visitor to another page or open the tool in a dialog; the panel is replaced where it stands and the page steps back around it.

## Elevation & Depth

A hybrid that leans flat. Containers are defined by a 1px line on white, and bands of Soft Grey separate sections. Shadows are soft, cool-tinted and built from two layers; they appear only on things that are raised to be pressed or that float above the page.

### Shadow Vocabulary
- **Raised** (`box-shadow: 0 1px 2px rgb(16 24 40 / 6%), 0 1px 3px rgb(16 24 40 / 8%)`): the primary button, the selected option in a segmented control, the switch's thumb, the price box.
- **Lifted** (`box-shadow: 0 2px 4px rgb(16 24 40 / 5%), 0 12px 24px -6px rgb(16 24 40 / 12%)`): the white button on the drop panel, a tool card under the pointer (with a 2px rise), a card marked as raised.
- **Floating** (`box-shadow: 0 8px 12px -4px rgb(16 24 40 / 8%), 0 24px 48px -12px rgb(16 24 40 / 22%)`): dialogs and menus. A dialog sits over a 45% Ink backdrop.
- **Cast Up** (`box-shadow: 0 -10px 24px -16px rgb(16 24 40 / 35%)`): the one single-layer shadow, thrown upwards by the action bar that rides at the foot of the window on a narrow screen.

### Named Rules
**The Line First Rule.** A surface that only holds content gets a border and no shadow. A shadow means the thing can be pressed, is under the pointer, or is floating over the page.

## Shapes

Friendly rounded rectangles on a fixed ladder: small parts such as chips, menu items and the focus ring at 6px, controls at 10px, cards, panels, dialogs and the workspace at 14px, and the drop panel alone at 24px. Tool tiles are rounded squares (12px on a 48px tile, 8px on a 32px tile). Full rounding is kept for things that are pills or circles by nature: badges, the switch, the progress bar, numbered step circles, the spinner. Small controls step down to 8px, and the inner option of a segmented control to 7px so it nests in its 10px trough. One exception to the 6px ring: a table that scrolls in its own box and is worked with the arrow keys. Its ring is drawn by the box around it, 2px wide, inside the edge and above the header and rows, and takes that box's corners.

Borders are 1px and solid. Dashes mean "drop here" and nothing else: a 2px white dashed line inset 12px inside the drop panel, turning solid when a file is over it, and a 1.5px dashed border on the compact drop target inside a workspace.

Icons are 24-unit line drawings in the manner of Lucide: no fill, 1.75px stroke, round caps and joins, drawn in the current text colour at 16, 20, 24 or 32px. New icons are added to the one icon file in the same style. The brand mark is a white lowercase h on a blue rounded square, drawn as one stroke with round ends, and stays blue on every page.

## Components

Controls are plain and exact: they look like what they are, and their state is always visible. State is carried by attributes (variant, size, pressed, selected, current, invalid, busy), never by extra classes.

### Buttons
- **Shape:** rounded rectangle (10px), 40px tall, 16px side padding, 15px semibold label, 8px gap to an icon. Sizes: small 32px (8px radius), large 48px, extra large 60px (14px radius, 18px label at 650), icon-only square. A button can also take the full width of its container, as the actions in the side panel and the unlock panel do.
- **Default:** white with a Strong Line border and Ink text; on hover Soft Grey with a Field Line border.
- **Primary:** filled with the accent, white text, Raised shadow; darkens to Accent Hover, then Accent Press. One per view: "Replace and download".
- **Inverse:** the white button on the drop panel, Accent Ink text, Lifted shadow, extra large. Its companion, **Inverse outline**, is transparent with a 70% white border and white text, for a second way in that does not compete ("Choose a folder"); on hover it takes a 14% white ground and a solid white border. Both belong only on a panel filled with the accent.
- **Ghost:** no border or ground, Second Ink text; Sunken Grey on hover.
- **Danger:** a default button with Danger text; a pale red ground on hover.
- **States:** every button moves down 1px when pressed; disabled is 50% opacity with no shadow; busy ignores the pointer and shows a spinner.
- **Focus:** a 2px accent outline, 2px off the edge. On the drop panel the outline is white.

### Chips
- **Style:** a small toggle that stays pressed ("Match case", a filter): 28px tall, 6px radius, white with a Strong Line border, Second Ink 13px semibold text.
- **State:** pressed or checked takes Accent Soft, Accent Line and Accent Ink.

### Badges and file tags
- **Badge:** a pill for a count or a status, 13px semibold on Sunken Grey; accent, success, warning and danger tones use a pale ground with the tone's text.
- **File tag:** a small solid label with a 5px radius and white 11px bold text naming a file's extension. Its colour names the family of file, not the tool: Word blue, Excel green, PowerPoint orange, PDF red, mail violet, with Access Tag for Access and Schedule Tag for schedules, and Third Ink for anything else.

### Cards / Containers
- **Corner Style:** 14px.
- **Background:** white.
- **Shadow Strategy:** none at rest (see Elevation); a tool card on the home page gains Lifted, an Accent Line border and a 2px rise on hover, and the whole card is the link.
- **Border:** 1px Line.
- **Internal Padding:** 24px for cards and panels, 24px by 32px for each row of the price box, 20px inside the workspace's side panel and the unlock panel.

### Inputs / Fields
- **Style:** white, 1px Field Line border, 10px radius, 40px tall, 12px side padding, 15px text (16px on touch screens so iOS does not zoom). A semibold 14px label above, an optional hint in Second Ink below.
- **Focus:** the border turns the accent colour and a 2px accent outline sits 1px off it.
- **Error / Disabled:** an invalid field has a Danger border and a Danger message beneath; a disabled field sits on Soft Grey with Third Ink text.
- **Relatives:** the checkbox uses the browser's own control tinted with the accent (18px); the switch is a 36 by 20px pill, Field Line when off and accent when on; the segmented control is a Sunken Grey trough whose chosen option is a white raised tile.

### Navigation
- **Header links:** 15px medium, Second Ink, 36px tall with a 10px radius; Soft Grey on hover; the current tool's link sits on Accent Soft in Accent Ink, and stays lit on that tool's companion pages.
- **Licence key:** a small default button at the end of the header; its key icon turns Success green once a licence is active. On screens narrower than 344px the button shows its words without the icon, so that the header still fits.
- **Narrow screens:** below 58rem the links become a floating menu of 36px items under an icon button.
- **Footer:** a Soft Grey band with the wordmark, a short description and two link columns; links are Second Ink with no underline until hover.

### Notices, progress and overlays
- **Notice:** an icon and text in a 10px-radius box with a 1px border; info uses the accent's soft pair, warning uses Warning Soft with Warning Line, and success and danger use a pale ground and border mixed from their own colour.
- **Progress:** an 8px pill track in Sunken Grey filled with the accent, with a label and a tabular count above it.
- **Dialog and menu:** white, Floating shadow; the dialog (14px radius, at most 32rem wide) has a Soft Grey footer for its actions.
- **Unlock panel:** where the free part of a tool ends: an Accent Soft box with an Accent Line border (14px radius) holding a 16px heading, one sentence, one line per price with the amount first in Ink, then the actions, each the full width and stacked 8px apart, and one closing note in 14px Second Ink. One action is filled and leads: the free part ("Download the first 3 files") until licences are on sale, the buy button after, when the free part drops to a default button at the end. "Enter a licence key" sits under the leading action as a default button and opens the one dialog the site has. The panel appears in the side panel where the primary action sits.
- **Link bar (mail):** what a link in a message leads to, shown before anything opens: the address in Ink with "Open in a new tab" and "Copy address" as small default buttons and a close button in the top corner, on Accent Soft with an Accent Line edge and the Cast Up shadow. It stands at the foot of the reading pane, which gives it room from its lower end, so nothing on screen moves when it appears and the message still scrolls to its last line above it; on a phone it lies over the foot of the window instead. A long address scrolls inside it.

### Drop panel (signature)
The large panel a tool page opens with: at most 960px wide, at least 280px tall, 24px radius, filled with the tool's colour, with a dashed white line inset 12px. Centred inside: a 40px line icon, the extra-large white "Choose files" button (with "Choose a folder" beside it where a tool takes folders; the pair share one width and stack below 30rem), "or drop files here" at 16px medium, and the accepted types at 14px. With a file over it the panel darkens to Accent Hover, grows by 1% and its dashes turn solid. Once files are read the panel is replaced in place by the workspace, in a 220ms transition. Inside a workspace a compact version (Soft Grey, dashed Field Line border, 14px radius) adds more files, and dragging files anywhere over a working page covers it with an 88% accent veil so a drop anywhere lands.

### Workspace and tables
A bordered, 14px-radius main area with a Soft Grey bar across its top (file counts with file tags, then the ways to change the list) and a results table beneath. Tables are 14px, tabular, with 36px rows divided by 1px lines, a sticky Soft Grey header in 13px semibold, Soft Grey on row hover and Accent Soft on selection. A file's path in a list shows whole pieces only: the name always (medium weight, the only piece that may end in an ellipsis), then the folder it sits in, then the folders above, each in Second Ink and dropped entire when it does not fit; the full path is in the tooltip. In previews, found text is marked Highlighter Yellow, text that goes is struck through in Danger, and text that replaces it sits on a pale green ground in semibold.

## Do's and Don'ts

### Do:
- **Do** set the page's tool once on the body and let the accent and its five derived shades do the rest; pages about the whole site stay on blue.
- **Do** open every tool page the same way: a headline of eight words at most, one supporting sentence, the drop panel, then the centred line saying files stay on this computer and how to check it by going offline.
- **Do** keep the working tool in the stage where the drop panel was, and put its primary action at the foot of the side panel (the foot of the window on narrow screens). Leave the unlock panel unpinned.
- **Do** lead a set of stacked actions with one filled button and keep the rest as default buttons of the same width.
- **Do** draw containers with a 1px Line border on white, and use Soft Grey bands to separate sections.
- **Do** keep to the radius ladder: 6px small parts, 10px controls, 14px cards, 24px for the drop panel only.
- **Do** use Field Line (3:1 on white) for the edge of anything a visitor types into or switches.
- **Do** set numbers in tabular figures wherever they line up or change.
- **Do** keep motion to state changes at 150ms or 220ms on the one ease-out curve, and honour reduced motion.
- **Do** add icons as 24-unit, 1.75px-stroke line drawings in the shared icon file.
- **Do** take warning grounds and file-tag colours from their tokens; a new literal colour belongs in the token file first.

### Don't:
- **Don't** put ads, trust seals, usage counters, stock pictures or blocks of search text above the tool; that is the free-converter feel the owner ruled out.
- **Don't** use a gradient hero or a row of three look-alike feature cards; that is the generic startup template the owner ruled out. (The loading skeleton's grey shimmer is the only gradient in the build.)
- **Don't** add mascots, jokes or bouncing motion, and don't stiffen the page into enterprise software; both were ruled out by the owner.
- **Don't** use a second tool's colour for an action, a selection or a focus ring on a tool page. Other hues appear there only as file tags and state colours; all five meet only where the tools are listed, on the home and pricing pages.
- **Don't** fill large areas with the accent beyond the drop panel and the drag veil; selected and current things take Accent Soft.
- **Don't** add a second typeface, capitals set by style, or open letter-spacing.
- **Don't** put a shadow on a surface that only holds content.
- **Don't** open the tool or its results in a new page or a dialog; they appear in the stage where the drop panel was.
- **Don't** ship raster images or icon fonts; the build has none, and icons are inline SVG.
