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

## Overview

**Creative North Star: "The Category Standard, Played Straight"**

Hushclerk looks like the file-tool sites its visitors already use, finished with care. A white page, a short plain headline, one large drop panel filled with the tool's colour, and the working tool appearing in that same place once files arrive. The phrase is the owner's own: after two rounds of bespoke directions were turned down, the familiar look was chosen on purpose, so that a visitor mid-task recognises the kind of site at once and trusts it with a contract or a payroll file.

The system keeps the category's arrangement and drops the category's clutter. There are no ads, trust seals, usage counters, stock pictures or blocks of search text above the tool. No page draws a raster image: every icon is an inline line drawing and the brand mark is an SVG. The only raster files in the build are the favicon, the touch icon and the link-preview pictures, which other programs ask for and no page loads. Colour is spent in one place per page, the tool's own hue, and everything around it is white, cool grey and near-black ink. Density is two-speed: the pages around a tool are airy and centred, and the working tool is compact, left-aligned and tabular.

Motion is limited to changes of state. Hover, press, focus, drag-over and open or closed states ease over 150ms, larger moves over 220ms, both on one ease-out curve (cubic-bezier(0.2, 0.8, 0.2, 1)). The one animated moment on a tool page is the drop panel turning into the workspace. A spinner and a skeleton shimmer run only while something loads. With reduced motion requested, changes of state are made at once, an animation lasts 1ms, the view transition is switched off and nothing scrolls smoothly by itself.

**Key Characteristics:**
- White ground, cool near-black ink, cool grey lines; one saturated colour per tool.
- Inter throughout, with weight (400 to 700) carrying the hierarchy.
- Rounded forms on a fixed ladder: controls 10px, cards and panels 14px, the drop panel 24px.
- Surfaces drawn with a 1px line; soft two-layer shadows only where something is raised or floats.
- Line icons at 1.75px stroke; a white glyph on a coloured rounded tile for each tool.
- The drop panel becomes the working tool in place.
- State changes only for motion, 150 to 220ms, ease-out.

## Colors

A neutral page with one saturated hue per tool; the neutrals lean cool so the tool colours stay clean beside them.

### Primary
- **Replace Blue** (`blue`): Batch Replace, and the default accent for pages about the whole site (home, pricing, privacy, about and the terms). Also the fixed colour of the brand mark on every page.
- **Access Green** (`green`): Access to Excel.
- **Mail Violet** (`violet`): the mailbox converter and its companion pages.
- **Schedule Orange** (`orange`): the P6 schedule viewer.
- **Payslip Red** (`red`): PayslipSplit.

Each tool colour carries white text at 4.5:1 or better (measured: 4.67 for orange up to 5.99 for violet). A page takes its colour from one attribute on the body, which sets the accent, and six shades are derived from whichever accent is in force:

- **Accent Hover** (`accent-hover`, accent mixed with 12% black) and **Accent Press** (`accent-press`, 22% black): the primary button and the drop panel under a dragged file.
- **Accent Soft** (`accent-soft`, 8% accent in white): the ground of anything selected or current, and of whatever belongs to the paid plan: the current nav link, a pressed chip, a selected table row, numbered step circles, the paid row of a tool page's price box, the year's plan card and the paid column of the pricing page's tool list, the unlock panel.
- **Accent Sunk** (`accent-sunk`, 14% accent in white): one step deeper than Accent Soft, for a flat block that stands on it where a button will be: "Not on sale yet" on the year's plan card.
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
- **Success** (`success`): the privacy line's mark, ticks in "what it handles" lists, an active licence (the header's key icon, the mark before the pricing page's free line), inserted text. It has the same value as Access Green.
- **Warning** (`warning`): warning text and icons. It comes with three pale yellows: **Warning Tint** (`warning-tint`) behind a warning badge, and **Warning Soft** (`warning-soft`) with **Warning Line** (`warning-line`) as the ground and border of a warning notice.
- **Danger** (`danger`): errors, invalid fields, destructive buttons, deleted text.
- **Highlighter Yellow** (`mark`): found text, as a highlighter would mark it, with Ink on top.
- **Access Tag** (`tag-access`) and **Schedule Tag** (`tag-schedule`): file tags only, for the two kinds of file whose tool colour another kind already wears (Excel has the green, PowerPoint the orange). They never act as an accent.

### Named Rules
**The One Colour Per Tool Rule.** A page has one accent, set once on the body. It fills the drop panel, the primary action, the tool's tile and the drag veil, and it tints selection, focus rings, links, the text caret and the browser's own controls. No other hue does any of those jobs on a tool page. The home and pricing pages, which list all five tools, are the exception: each tool's card or row sets its own accent, so its tile, its focus ring, its name under the pointer and, on a home card, its hover border and link take that tool's colour. Everything else on those two pages, the paid tint of the pricing page included, stays on blue.

**The Fill Or Tint Rule.** The full-strength accent is for the few things a visitor acts on or drops onto. Everything that merely is selected, current or related uses Accent Soft with Accent Line and Accent Ink.

## Typography

**Display Font:** Inter Variable (with Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif)
**Body Font:** the same family
**Label/Mono Font:** none; there is no second family
**While it loads:** the words are drawn at once in Arial, stretched to Inter's widths and heights, so that the page hardly moves when Inter comes (`site/src/styles/typeface.css`). It is never a choice of its own, and it stands in for Inter's own characters only: a name in Hebrew or Arabic is in the device's typeface throughout.

**Character:** One self-hosted variable family with its optical-size axis, used plainly. Headings are bold and slightly tightened, body text is regular at a generous 1.6 line height, and controls sit at semibold. Nothing is set in capitals by style and nothing is letter-spaced open.

### Hierarchy
- **Display** (700, clamp(2.25rem, 1.3rem + 3.8vw, 3.5rem), 1.06, -0.028em): the home page headline only.
- **Headline** (700, clamp(2rem, 1.35rem + 2.6vw, 3rem), 1.1, -0.022em): the H1 of every page but the home page; at most 24 characters wide, centred, balanced. In the working state it drops to 1.375rem and aligns left.
- **Title** (700, 1.75rem, 1.2, -0.018em): section headings.
- **Subtitle** (650, 1.1875rem, 1.35, -0.01em): H3s on the pages around a tool: step titles, tool-card names, panel headings, the length at the top of a plan card. Inside a workspace it is kept for what is not the name of a part: the sentence that says what was found, a message's subject, the words of an empty area.
- **Workspace heading** (650, 1rem, 1.35, no tracking): every heading of a working tool, whatever its level: the title in the workspace bar, the headings of the side panel's sections, the unlock panel's heading. A tool's name in the pricing page's tool list is set the same.
- **Price** (700, 4.5rem, 1, -0.028em, tabular): the amount on a plan card and nothing else. It has three sizes, each a token: 4.5rem in three wide cards, 3.5rem in three narrow ones (48rem to 62rem), 3rem on a phone.
- **Lead** (400, 1.1875rem, 1.55, Second Ink): the one sentence under a headline and under section headings; at most 40rem wide.
- **Body** (400, 1rem, 1.6): running text; the privacy page and the guides hold a 44rem measure.
- **Control** (600, 0.9375rem, 1.2): buttons, nav links (500), field text (400), checkbox and switch labels (400), notices, the privacy line and most text inside a tool. The size is one token, shared by every control and by text set beside controls.
- **Label** (600, 0.875rem): field labels, small buttons, segmented options, table cells (400), hints (400).
- **Caption** (600, 0.8125rem): chips, badges, table headers.

Weights in use are 400, 500, 600, 650 and 700. H4s outside a workspace, where they occur, are 650 at 1rem. A dialog's title is 1.375rem.

### Named Rules
**The One Family Rule.** Inter does every job. Hierarchy comes from size and weight, never from a second typeface, capitals or wide tracking. The only capitals on the site are file extensions written that way in the data (DOCX, XLSX) inside file tags.

**The Tabular Figures Rule.** Any number a visitor compares or watches change is set in tabular figures: columns of figures, counts, prices, progress, file sizes. Names, file names, IDs and sentences never are, since in Inter tabular figures also widen the hyphen by two fifths.

## Layout

Pages are a single centred column of full-width sections. Four container widths are in use: 70rem for ordinary sections, 82rem for the header and the tool hero, 60rem (the stage: the drop panel's own width) for every section under a tool page's hero and for the pricing page's plan cards, tool list and key columns, and 44rem for reading text. The gutter is 1.5rem, and 1rem below 40rem. The header is a 4rem bar with a bottom line: wordmark, the five tools, Pricing, and the licence-key button at the far end. Below 58rem the links fold into a menu opened from an icon button. Whatever is brought to the top of the window, an opened tool or the target of a link, stops 1rem below its edge.

A tool page opens with a centred hero (3.5rem above, 2.5rem below): headline, one lead sentence, then the tool stage, which is at most 60rem wide and holds the drop panel, then the privacy line: centred and balanced in a 44rem block, 15px in Second Ink behind a small Success mark, saying the files stay on this computer and how to check that by going offline. When files arrive the hero changes state: the headline shrinks and moves left, the lead and the privacy line are hidden, and the stage widens to the full 82rem container. The page scrolls the stage to the top, leaving 1rem above it.

Below the hero, sections alternate between white and Soft Grey bands, each with 4.5rem of vertical padding (3.5rem below 44rem); a white section that follows the hero or another white one drops its top padding. Section headings are centred in a 40rem block with 2.5rem beneath. The recurring arrangements are a row of three or four numbered steps, two bordered panels side by side for what a tool handles and what it does not, a list of plain statements each under a rule, a price box, a question list, and a centred row of link buttons to other pages ("Other tools").

Every tool page has a price box after its sections on what the tool does: one bordered 14px box of two rows, each as tall as what it says. What is free stands on white with its button at the right (under the words below 40rem). Under it, on Accent Soft, what the paid plan adds: the starting price as one phrase with its amount at the Title size, a "Provisional price" badge while that holds, one sentence, the line "Plans are not on sale yet." for as long as nothing can be bought in the visitor's currency, then "See plans" filled and "Enter a licence key" as a default button, both opening the pricing page in a new tab so that the files in the tool stay where they are.

Rows fold by rule, so that no item is left alone on a line. Three steps stand in one row from 48rem and stack below it; four go two by two from 40rem and four across from 62rem. Statements run in columns of at least 20rem, except that exactly three stack until 62rem and then stand three across. Link buttons stack at one shared width below 48rem (the width of the page below 40rem) and up to three stand in one row above it; four and eight go two by two from 40rem, and eight three over three over two from 62rem; seven go three over two over two from 40rem. Seven, and eight from 62rem, stand in three equal columns that together are at most as wide as the 60rem stage. Seven have 12px side padding between 40rem and 62rem, where the longer ones take two lines, and below 22.5rem every link button has it. Two lists under one heading stand 1.5rem apart. A link that takes two lines has them of about one length, centred as one block, with its arrow right after the last word. In lists of content and in the headings of questions, as in paragraphs, no word stands alone on the last line where the browser can help it. The home page's five tool cards sit three over two, then two by two with the fifth across below 62rem, then in one column below 40rem. The two panels still fold by themselves, where a column would be narrower than 18rem. The question list holds the 44rem measure from 62rem up; below that it is as wide as the rest of the page, except on the privacy page and the guides, whose whole column is the measure. An answer that rests on someone else's page names it on a line of its own under the answer: "Source:", the external-link icon and the page's title as a link in the Control size, opening a new tab. A tool page, a guide, the pricing page, the privacy page, the about page and the terms end with one centred line in Third Ink at the small size, "Page last changed:" and the date in words.

A guide shows how a tool does one job and leads into it, in the tool's colour. Its hero holds the headline, the lead, one centred 15px line in Second Ink on what is free and what needs a plan (and under it, while it holds, "Plans are not on sale yet."), and a large filled button that opens the tool. Each sentence of that line moves to the next line whole where one line does not hold both. The hero ends 3.5rem under its button, as far as a heading of the text stands from what precedes it. Under it, in the 44rem measure, stand the numbered steps, a ticked list of what the job leaves you with and a crossed list of what it does not do; the ticks and crosses stand centred under the numbers, so that the text of all three lists starts at one edge, as it does on the privacy page. The questions follow on a Soft Grey band with the same button under them, then under one heading the other guides as link buttons and, apart from them, the other tools, which fold as they do on a tool page. The tool's own page links to its guides under its steps, in words that begin "How to", since the name of the job alone would read as a button that does it; two of them stand side by side from 48rem.

The pricing page puts the plans where a tool page has its stage: headline, lead, the currency line, then 1.5rem down the three plan cards in the 60rem stage, with one line under them saying what is free. The tool list, the key section (two equal columns, one below 54rem) and the questions follow.

The privacy page is reading text in the 44rem measure: what happens to a file, how to check it, facts for technical readers, what the site does receive, and what that means in practice as a ticked list. Where the build counts page views, how it counts them follows as one more heading of the same text, and under its paragraphs a switch, “Do not count this browser”, with a line under its label saying what it holds for. Where Global Privacy Control or Do Not Track is on, it stands on, at half strength, and the line says so; a browser that keeps no site data is told it cannot keep the choice. Without scripts the switch is not drawn, and a sentence says that nothing is counted. The last headings of that text say what the information is for, where it is handled, what a visitor can ask for and who is responsible for the site, with a link to the page about it. Then comes what the site keeps in the browser, and last the questions, centred as on every page.

The about page and the terms are reading text too, in the same measure and layout (`layouts/ReadingPage.astro`): the headline and one lead sentence, then headings with paragraphs under them, and the date. Both speak as one person, “I”. Links stand in the running text, the email address written out as it is, and a profile as its name followed by “profile”: a link of one letter would be too small to hit. There is no list, box or button on either. One sentence of the terms is bold, the one that excludes warranties, since it has to stand out; it is in sentence case like the rest.

The part on what is kept has one of the things on the page that can be worked; where the site counts its page views, the switch over it is the other. It stands 3.5rem under the text, as any heading of that text does, and has a heading, two paragraphs and, 2rem below, a bordered 14px box with 1.5rem inside (1rem below 40rem). The box lists the four things, five where the site counts its page views, with a rule between them: the name in bold at 16px, a badge at the far end ("Saved" in the accent's soft pair, "Not saved" in grey) in a column at least 5.25rem wide, so that no name folds when a badge arrives or changes, and under both why it is kept, 15px in Second Ink. Under a last rule is the foot, in one of four states:

- a default button, "Remove all of it";
- the question, a warning notice in the button's place, with a small danger button "Remove" and a small default one "Keep";
- the outcome, a success notice in the question's place, which says what was removed;
- where nothing is saved and nothing was removed on this visit, one plain line, "Nothing is saved in this browser now.", and no button.

The question and the outcome take the focus, are named by their own first line and are brought into view, 1rem clear of the window's edge. Under 22.5rem the question's parts stand 4px apart and not 8px, so that naming all five it still fits the window. "Keep" gives the focus back to the button. For a finger the two answers are 2.75rem tall and 0.75rem apart. The page as the server draws it has the list without badges and the button disabled, until the browser has been asked. Without scripts the foot is not drawn: nothing is saved then, and the button could do nothing.

The workspace is a two-column grid: the main area takes the room and a 22.5rem side panel holds settings with the main action pinned at its foot. The side panel is sticky, 1rem from the top of the window, and sized from where it rests: its greatest height is the window's height below its own top edge, less 1rem at the foot, so it fits whether it sits under the heading or is pinned after scrolling. A pinned action too tall for that scrolls in itself and leaves the settings a few rows. A main area whose panes scroll in themselves is as tall as the side panel can be once the tool has stopped at the top of the window: the window's height (100dvh) less the 1rem stop above and the 1rem below, never under 28rem or over 64rem, so that the two end on one line. In one column the panes take the window's height less 14rem, between 20rem and 44rem.

Below 62rem the grid becomes one column: the side panel follows the results, and in all five tools its action rides at the foot of the window as a bar with a 1px border, 14px corners, an upward shadow and at most three quarters of the window's height; it stops a corner's height below the window's edge, which hides its lower corners there. A tool whose settings must be filled in before there is anything to see (Batch Replace) puts them ahead of its results instead, and its action then rides for the whole workspace. An unlock panel is never pinned in either arrangement: it is too tall, so it ends the panel where it stands.

Mail's workspace is three panes: folders (11.5rem), the list (up to 20rem) and the open message, which never has less than 18rem; where there is less, the list gives way. Below 78rem the folders fold into the browser's own drop-down above the two panes that stay, and below 44rem one pane shows at a time, the message with a way back to the list.

Spacing follows a 4px-based scale (4, 8, 12, 16, 20, 24, 32, 40, 56, 72, 96). Inside a tool the usual gaps are 8 to 16px; between page-level blocks they are 24 to 72px.

### Named Rules
**The In-Place Rule.** The drop panel and the working tool occupy the same stage. Files never send the visitor to another page or open the tool in a dialog; the panel is replaced where it stands and the page steps back around it.

## Elevation & Depth

A hybrid that leans flat. Containers are defined by a 1px line on white, and bands of Soft Grey separate sections. Shadows are soft, cool-tinted and built from two layers; they appear only on things that are raised to be pressed or that float above the page.

### Shadow Vocabulary
- **Raised** (`box-shadow: 0 1px 2px rgb(16 24 40 / 6%), 0 1px 3px rgb(16 24 40 / 8%)`): the primary button, the selected option in a segmented control, the switch's thumb.
- **Lifted** (`box-shadow: 0 2px 4px rgb(16 24 40 / 5%), 0 12px 24px -6px rgb(16 24 40 / 12%)`): the white button on the drop panel, a tool card under the pointer (with a 2px rise), the note that floats beside a bar of the schedule chart.
- **Floating** (`box-shadow: 0 8px 12px -4px rgb(16 24 40 / 8%), 0 24px 48px -12px rgb(16 24 40 / 22%)`): dialogs and menus. A dialog sits over a 45% Ink backdrop.
- **Cast Up** (`box-shadow: 0 -10px 24px -16px rgb(16 24 40 / 35%)`): the one single-layer shadow, thrown upwards by a bar that rides at the foot of the window or of a pane: the action bar of every tool on a narrow screen, and the mail link bar.

### Named Rules
**The Line First Rule.** A surface that only holds content gets a border and no shadow. A shadow means the thing can be pressed, is under the pointer, or is floating over the page. Plan cards, the price box and the unlock panel hold content: they are flat, and the year's card is set apart by its tint and its width alone.

## Shapes

Friendly rounded rectangles on a fixed ladder: small parts such as chips, menu items and the focus ring at 6px, controls at 10px, cards, panels, dialogs and the workspace at 14px, and the drop panel alone at 24px. Tool tiles are rounded squares (12px on a 48px tile, 8px on a 32px tile). Full rounding is kept for things that are pills or circles by nature: badges, the switch, the progress bar, numbered step circles, the spinner. Small controls step down to 8px, and the inner option of a segmented control to 7px so it nests in its 10px trough. One exception to the 6px ring: a table that scrolls in its own box and is worked with the arrow keys. Its ring is drawn by the box around it, 2px wide, inside the edge and above the header and rows, and takes that box's corners.

Borders are 1px and solid. Dashes mean "drop here" and nothing else: a 2px white dashed line inset 12px inside the drop panel, turning solid when a file is over it, and a 1.5px dashed border on the compact drop target inside a workspace.

Icons are 24-unit line drawings in the manner of Lucide: no fill, 1.75px stroke, round caps and joins, drawn in the current text colour at 16, 20, 24 or 32px. New icons are added to the one icon file in the same style. The brand mark is a white lowercase h on a blue rounded square, drawn as one stroke with round ends, and stays blue on every page.

## Components

Controls are plain and exact: they look like what they are, and their state is always visible. State is carried by attributes (variant, size, pressed, selected, current, invalid, busy), never by extra classes.

### Buttons
- **Shape:** rounded rectangle (10px), 40px tall, 16px side padding, 15px semibold label, 8px gap to an icon. Sizes: small 32px (8px radius, 14px label), large 48px (24px side padding, 16px label), extra large 60px (14px radius, 19px label at 650), icon-only square. An icon is 16px, and 20px in an extra-large or icon-only button.
- **Width:** a button is as wide as its words, among the settings of a side panel too. Three kinds fill their container: the main action (and the "Cancel" that takes its place while work runs), the unlock panel's buttons, and a plan card's buy button. On a phone, buttons that stand by themselves or one under another are as wide as the page.
- **Default:** white with a Strong Line border and Ink text; on hover Soft Grey with a Field Line border.
- **Primary:** filled with the accent, white text, Raised shadow; darkens to Accent Hover, then Accent Press. One to a group of actions: "Replace and download" in a tool, the year's buy button among the plan cards. A page of several sections may hold another where a section has a job of its own, as the pricing page does: "Use this key" beside the key field, a screen below the cards.
- **Inverse:** the white button on the drop panel, Accent Ink text, Lifted shadow, extra large. Its companion, **Inverse outline**, is transparent with a 70% white border and white text, for a second way in that does not compete ("Choose a folder"); on hover it takes a 14% white ground and a solid white border. Both belong only on a panel filled with the accent.
- **Ghost:** no border or ground, Second Ink text; Sunken Grey on hover.
- **Danger:** a default button with Danger text; a pale red ground on hover.
- **States:** every button moves down 1px when pressed; disabled is 50% opacity with no shadow; busy ignores the pointer and shows a spinner. So does a button of a tool that is pressed before the tool has arrived, over a slow connection: it is pressed for the visitor when the tool is there, unless they have pressed or typed something else by then. Where the browser would no longer open its file dialog for that press, the button gets the focus and an info notice over the panel asks for it once more.
- **Focus:** a 2px accent outline, 2px off the edge. On the drop panel the outline is white.

### Chips
- **Style:** a small toggle that stays pressed ("Match case", a filter): 28px tall, 6px radius, white with a Strong Line border, Second Ink 13px semibold text.
- **State:** pressed takes Accent Soft and Accent Ink, a border in the accent itself, and a 12px check before its words: on a tint alone, 1.1:1 against white, not everyone sees that it is pressed.

### Badges and file tags
- **Badge:** a pill for a count or a status, 13px semibold on Sunken Grey; accent, success, warning and danger tones use a pale ground with the tone's text. Three fixed uses in the neutral tone: "Paid plan" behind a 16px lock, beside the heading of a part of a tool that only the plan adds, for as long as the visitor has no licence; "Provisional price" beside a starting price; and "Not saved" in the list of what the site keeps in the browser, where "Saved" has the accent's tone.
- **File tag:** a small solid label with a 5px radius and white bold text naming a file's extension: 11px inside a tool, 12px on the home page's cards. Its colour names the family of file, not the tool: Word blue, Excel green, PowerPoint orange, PDF red, mail violet, with Access Tag for Access and Schedule Tag for schedules, and Third Ink for anything else.

### Cards / Containers
- **Corner Style:** 14px.
- **Background:** white.
- **Shadow Strategy:** none at rest (see Elevation); a tool card on the home page gains Lifted, an Accent Line border and a 2px rise on hover, and the whole card is the link. No other card lifts.
- **Companion links (home):** where a tool has companion pages, their names stand between the card's sentence and its foot as links in the accent, 15px, 12px apart and 4px between lines; on touch screens each is 44px tall, and a second line of them makes the card taller. The foot holds the file tags, which fold among themselves where they lack room, and "Open" at the end of their last line.
- **Border:** 1px Line.
- **Internal Padding:** 24px for cards, panels, plan cards and each row of the price box; 20px inside the workspace's side panel and the unlock panel.
- **Tool tile:** a white line glyph on a rounded square in the tool's colour, in two sizes and no others: 48px with 12px corners and a 24px glyph on a home card, 32px with 8px corners and a 16px glyph in the pricing page's tool list.

### Inputs / Fields
- **Style:** white, 1px Field Line border, 10px radius, 40px tall, 12px side padding, 15px text (16px on touch screens so iOS does not zoom). A semibold 14px label above, an optional hint in Second Ink below.
- **Focus:** the border turns the accent colour and a 2px accent outline sits 1px off it.
- **Error / Disabled:** an invalid field has a Danger border and a Danger message beneath; a disabled field sits on Soft Grey with Third Ink text.
- **Relatives:** a setting that is on or off is a switch: a 36 by 20px pill, Field Line when off and accent when on, level with the first line of its label, with an optional 14px hint in Second Ink under the label. A choice among a few is a segmented control: a Sunken Grey trough whose chosen option is a white raised tile with Ink text and a 1px Field Line ring inside its edge, and no check: one is always chosen; in a side panel it fills the width and its options take equal shares. The checkbox (the browser's own control tinted with the accent, 18px) is kept for ticking items in a list and for an agreement inside a notice. The key field is a text box of three rows in the licence dialog and of two on the pricing page.

### Navigation
- **Header links:** 15px medium, Second Ink, 36px tall with a 10px radius; Soft Grey on hover; the current tool's link sits on Accent Soft in Accent Ink, and stays lit on that tool's companion pages.
- **Licence key:** a small default button at the end of the header; its key icon turns Success green once a licence is active. On screens narrower than 344px the button shows its words without the icon, so that the header still fits. Under a finger it and the menu button have a target of at least 44px each way, while what is drawn stays 32px tall: 12px apart from 24rem up, with 6px of target around each, and below that 4px apart, where the licence button reaches up and down only and the menu button 4px to one side and 8px into the page's margin.
- **Narrow screens:** below 58rem the links become a floating menu of 36px items under an icon button. Below 18rem, which is a phone with its letters set twice as large, the two buttons go under the wordmark.
- **Footer:** a Soft Grey band with the wordmark, a short description and three link columns: the tools, the guides and the site. Below 54rem the wordmark takes a line of its own above the three, and below 44rem the tools do too, with the guides and the site side by side under them. Links are Second Ink with no underline until hover.

### Notices, progress and overlays
- **Notice:** an icon and text in a 10px-radius box with a 1px border; info uses the accent's soft pair, warning uses Warning Soft with Warning Line, and success and danger use a pale ground and border mixed from their own colour. A notice may carry a title at 650 and, under its words, small buttons for what can be done on the spot: default ones, and a danger one for what takes something away.
- **Progress:** an 8px pill track in Sunken Grey filled with the accent, with a label and a tabular count above it.
- **Dialog and menu:** white, Floating shadow; the dialog (14px radius, at most 32rem wide) has a Soft Grey footer for its actions.
- **Unlock panel:** where the free part of a tool ends: an Accent Soft box with an Accent Line border (14px radius) holding a 16px heading that names what a plan adds, a sentence or two, the starting price as one line with its amount in Ink bold, then the actions, each the full width and stacked 8px apart, and where there is something to add one closing note in 14px Second Ink. It has three states. With plans on sale, "See plans" is filled and leads, behind the external-link icon because it opens the pricing page in a new tab; "Enter a licence key" follows as a default button and opens the one dialog the site has; the free part ("Download the first 3 files"), where the tool has one, drops to a default button at the end. With none on sale, a sentence says so and the free part is filled and leads; a panel without a free part then shows default buttons only, on purpose: neither of them gets the visitor on from there, so neither is filled. With a stored key that has expired or does not cover this tool, a sentence says so before the actions. The panel stands in one of two places: where the main action sits, when the job itself goes past the free part, or among the settings under the paid control that was just used, where it is brought into view and takes the focus if a key press brought it up. It draws nothing once a key unlocks the tool.
- **Link bar (mail):** what a link in a message leads to, shown before anything opens: the address in Ink with "Open in a new tab" and "Copy address" as small default buttons and a close button in the top corner, on Accent Soft with an Accent Line edge and the Cast Up shadow. It stands at the foot of the reading pane, which gives it room from its lower end, so nothing on screen moves when it appears and the message still scrolls to its last line above it; on a phone it lies over the foot of the window instead. A long address scrolls inside it.

### Plan cards, the tool list and the currency line (pricing)
- **Plan cards:** one plan in three lengths, side by side in the 60rem stage and ordered shortest first. The two quiet cards are equally wide and the year's is wider (shares of 1, 1 and 1.24, 16px apart) wherever the three stand side by side. Each is a 14px card with a 1px Line border and 24px padding holding, top to bottom: the length as a Subtitle, the amount at the Price size, three short sentences in 15px Second Ink (who the length suits, "A single payment for" the length, "It does not renew."), then the buy button, large and full width. The cards share their rows, so amounts, sentences and buttons stand in line across all three. The year's card alone sits on Accent Soft with an Accent Line border, carries the one filled button, and adds in Accent Ink semibold what the sum comes to a month; the other two are white with default buttons. From 64rem the three sentences are three lines; below it they run on as one balanced paragraph. A plan's length never breaks across lines ("7 days" stays whole), and neither does the "A" from "single payment". Between 48rem and 62rem the cards are narrow (20px by 16px padding, 12px apart, the 3.5rem amount, a 15px buy label), and between 48rem and 54rem narrower still (12px side padding, a 14px buy label); below 48rem they stack 12px apart, with the length and the 3rem amount sharing the first line.
- **Not on sale yet:** a plan with no checkout address shows, where its button would be and as tall (48px, 10px radius), a flat Sunken Grey block reading "Not on sale yet" in Second Ink semibold; on the year's card, which is already tinted, the block is Accent Sunk. It is not a button and is not coloured like one. While nothing can be bought, the line under the cards becomes the next step: its sentence, and under it "Pick a tool" as a large filled button, the only one in view.
- **Free line:** one centred, balanced sentence in Second Ink under the cards saying what every tool does free, ending in a semibold link to the tools. For a visitor whose browser holds a key it says what they have and until when, behind a Success mark while the key is active.
- **Currency line:** under the lead, one centred 15px line in Second Ink naming the currency the prices are in (and, once, that they are provisional), with the switch beside it written as a link: Accent Ink, semibold, underlined in Accent Line, 32px tall. A press changes every amount and buy link on the page in place, with no reload and no motion. On the smallest phones the line gives way in two steps: below 368px it is 14px, and below 344px the switch reads "Show ₹" or "Show US$" in place of its full words. Every price on the site is in the page once for each currency and the visitor sees one. Without scripts the switch is not shown.
- **Tool list:** one bordered 14px box in the stage, a row per tool divided by 1px lines, in three columns (shares of 1.1, 1.1 and 1.2): the tool's small tile and its name behind it with a chevron, over the links to its companion pages (14px, 12px apart, in lines of 24px from 54rem and of 32px below it, and 44px tall on touch screens), what it does free in 15px Second Ink, and what the plan adds in Ink on Accent Soft, a tint that runs unbroken down the column from its heading. The two column headings are 15px at 650, the paid one in Accent Ink. The whole row is the link: Soft Grey under the pointer, the name in that tool's Accent Ink, the chevron moving 2px. Below 54rem the headings go and each row stacks: the tile at the side, the name, then the two parts under it, 8px apart, each led by a semibold "Free:" or "Paid:", with no tint.
- **Key section:** two equal columns on a Soft Grey band: a Title over a ticked list on how a key works, and beside it a white panel with the key field (two rows here), its hint and a filled "Use this key".

### Fact tables
A real table for what is easier to look up than to read: what is changed in each kind of file, what each mail format is good for, an example of an employee list. It takes its measures from the pricing page's tool list: one bordered 14px box, rows divided by 1px lines, 24px side padding, column heads at 15px and 650 with 8px above and below, row names at 16px and 650 in Ink, facts at 15px (1.45) in Second Ink, and below 54rem, for a table of phrases, no heads, each row stacked with 12px over it and 16px at its sides and foot, a line for each fact led by the column's head in semibold ("Word:"), the facts 8px apart. All of them, the example too, set their figures in their own widths: the site's other tables use figures of one width, which in Inter also widens a hyphen, in a phrase or in a name. No cell ends in a word alone on a line where the browser can help it. It differs in three ways: no column is tinted and no row is a link, its first column takes 21% and the others share the rest, and a row's name and facts stand on one baseline, since facts run to several lines. As a section it fills the 60rem stage under a Title of its own, which names the table to a screen reader, and it follows the two panels as a second white section. As an example it sits under the answer it belongs to, as wide as the question list, with "Example" over it at 15px in Second Ink and no bold in its rows; it shows what a sheet looks like, so it keeps its columns at every width, each as wide as its words ask, with 12px at the sides of a cell below 40rem. Neither scrolls sideways.

### Drop panel (signature)
The large panel a tool page opens with: at most 960px wide, at least 324px tall (312px below 30rem, with 28px of padding at the foot in place of 40px), 24px radius, filled with the tool's colour, with a dashed white line inset 12px. Centred inside: a 40px line icon, the extra-large white "Choose files" button (with "Choose a folder" beside it where a tool takes folders; the pair share one width and stack below 30rem), "or drop files here" at 16px medium, the accepted types at 14px, and last "Try a sample schedule", in the words that fit each tool: the least of the panel's controls, underlined 14px semibold text in the panel's white with no ground of its own. "Cancel" on the reading panel and "Open another file" beside a database's password are the same small button. It is 32px tall, and 44px under a finger, where its margins give the extra height back so that nothing around it moves. Under the pointer its ground is 12% darker than the panel, which leaves white text between 5.8:1 and 7.2:1 on the five colours; a paler ground would take it below 4.5:1. Its focus outline is white like the others, and at half strength it cannot be pressed. Only this panel offers a sample: neither the compact version nor a later step does. With a file over it the panel darkens to Accent Hover, grows by 1% and its dashes turn solid. Once files are read the panel is replaced in place by the workspace, in a 220ms transition. Inside a workspace a compact version (Soft Grey, dashed Field Line border, 14px radius) adds more files, and dragging files anywhere over a working page covers it with an 88% accent veil so a drop anywhere lands.

### Workspace and tables
A bordered, 14px-radius main area with a Soft Grey bar across its top and the work beneath: a table, or panes that scroll in themselves. Tables are 14px, with 36px rows divided by 1px lines, a sticky Soft Grey header in 13px semibold, Soft Grey on row hover and Accent Soft on selection, where Third Ink gives way to Second Ink: on the tint it would fall to 4.4:1. Figures are tabular in the columns that hold them: every column aligned to the right, page numbers, and a database's dates (4 Jul 1996); every other column, and any date written with hyphens (02-Mar-26), keeps the font's own figures and hyphen. A file's path in a list shows whole pieces only: the name always (medium weight, the only piece that may end in an ellipsis), then the folder it sits in, then the folders above, each in Second Ink and dropped entire when it does not fit; the full path is in the tooltip. In previews, found text is marked Highlighter Yellow, text that goes is struck through in Danger, and text that replaces it sits on a pale green ground in semibold.

All five tools are built from the same pieces:

- **Start:** the drop panel and, over it with a 16px gap, a danger notice when the file added last could not be used: what went wrong as its title, what to do about it beneath. When the tool itself could not be fetched, or nothing has been heard of it for half a minute, such a notice stands in the panel's place, and the panel comes back if the tool still does. It stands over the panel when the browser runs no scripts. A button outside a tool whose part of the page has not come, such as "Licence key", has one 14px sentence in Danger beside it once it is pressed: under the panel it stands in, or hanging from the header in a white box with a pale red border.
- **Sample:** made-up files for a visitor who has none at hand, fetched from the site at a press and never before, and then handed to the tool as files the visitor chose. On their way the reading panel stands in with the files glyph, no size and "Fetching the sample" beside the spinner, and "Cancel" takes the focus the pressed button had. If they do not come, the drop panel is back under a danger notice, the two in view together where the window has room and the notice first where it has not, with the focus on the button that was pressed. Two tools do more. Batch Replace fills an empty list with the two changes the page gives as examples: they are not kept for the next visit and go at "Start over", unless the visitor has changed their words, which makes them the visitor's own; and the visitor's first own file ends the job of sample files instead of joining it, since those would use up the three files a job changes without a plan. PayslipSplit finds the payslips of the sample without "Find payslips" being pressed, and of nothing else. There the sample is one whole thing, and its files never stand in a job beside the visitor's own. The first file of the visitor's own, PDFs or a list, by whatever way it comes in, ends the sample wholly: its PDFs and its list leave, and what was added is all there is, a list alone being kept as one that came first. The sample asked for over files of the visitor's own takes the place of all of them. Search engines are told to leave `/samples/` out.
- **Reading panel:** the drop panel while a file is read, in the same size and colour: the tool's glyph at 32px, the file's name at 22px, its size in 14px tabular figures, then a spinner beside the step or a progress bar (an Accent Press track with a white fill, at most 24rem wide), and "Cancel" as the same small underlined text that offers a sample on the drop panel. For a sample it is never shorter than the drop panel it takes the place of, which on a phone can be taller than its least height.
- **Workspace bar:** at least 52px tall with 16px side padding: a file tag and the title (one line, cut with an ellipsis), what is known of the file in 14px Second Ink, and at the far end small buttons for the ways to something else. The facts come in one part or two, each kept on one line and never more than two lines beside the title; where the bar is short of room the second part goes under the first, and only then is the title cut. Between 40rem and 48rem, and between 62rem and 72rem beside the side panel, facts in two parts take a line of their own under the title and the buttons. On a phone the title, the facts and the buttons each start a line, in that order, at the same edge, and the title is shown whole on as many lines as it takes: nothing else there gives the file's name.
- **Files of a job (PayslipSplit):** a step that takes many files says in its bar how many there are ("12 PDFs"), their size and their pages, with "Add more" opening the same two ways in as in Batch Replace. Where some of what was added is not used, a second part of the facts counts it ("5 added files not used"). While files are read, the label, the count and the bar of the reading stand in the place of those facts, in the height the bar has for two lines, which on a phone they keep when nothing is read: nothing that can be pressed moves when a reading begins. What was read appears at once at its end, and not while a finger or the first button of the mouse is down, for five seconds at most: a press lands on what it was aimed at. Under the bar a fold, "Files in this job", lists the files in a 10px box with 1px lines: rows of 36px, nine whole ones and the tenth cut through its name in view before the list scrolls in itself, each with the file's name in 400 weight, its pages in 14px Second Ink, and at the end of the line a small borderless button with the cross that takes it out. On a phone a long name wraps. The fold is open for up to six files and closed over a longer list. What cannot be used is said below, in one notice for each reason however many files share it: a warning while the job goes on with others, which it says, and a danger notice where nothing is left to go on with. Its small button has the words of the third step, "Leave it out". Where none can be used the bar counts files and not PDFs, since some may be none. The step has no tick while a file that held up a split waits in it. A copy of another file is told in a neutral notice. A list that is added when the job has one does not take its place, unless it comes by the list's own button ("Open another list"), which replaces at once: by every other way in (a drop on the page, the first step's buttons, a folder, with or without PDFs beside it) the list there is stays, since a folder holds files that are no list and last month's list looks like this month's. A neutral note under the list, in the second step and brought into view, names what was not used and, where that is one file, offers it with a button ("Use employees.csv instead"). Until that is pressed nothing changes, and the note stays until it is dismissed, another list takes its place, or the job is started over. Once pressed, the button is busy and says what is read (“Reading employees.csv”) until the file has been taken or refused, which may have to wait for the PDFs, and only those words are read out. Where there is no step yet, it stands on the opening panel under the notice that a list is kept, and it is not read out again when the steps open. Where more than one list was not used, the note offers none of them and says how to use one: with the list's own button where there is one, and where there is none yet, as on the opening panel, by adding it by itself. An offered list that cannot be read leaves the list there is in its place, with its columns: the note turns into a warning that says so and why, with "Dismiss" alone. A list that could not be read gives way to the next one added. Each message of the first step is read out as it comes, and those that stand are not read again with it. That a file changed before a split is said once, by the alert beside the button that was pressed; where no PDF is left to split, the keys go on to what the first step says of the file, and a pay period that was typed stays. Where a notice is about more than the three its title names, a fold in it ("All 12 files") lists them all. An employee list that comes before the PDFs is kept, and a neutral notice over the opening panel says so, or a danger notice why it cannot be used. The line that counts the employees read from the list also says that the table under it shows the first six, where there are more. A question that holds the work up (which pay period the job is for) is a warning notice whose small buttons are its answers, the unlikely one last, and it names the files of a period that has three or fewer. Of more than three periods the three with most files have their button in view, and each of the others has its own in the fold, whose list is then as long as it needs to be. Once a period is kept, a line in Second Ink says how many files went with the others. Under a finger the rows, their buttons, the folds and the buttons of these notices are 44px high, and answers stand 12px apart. In the table that is checked, the column that has the page numbers of one PDF then reads "From" and names the file without its ending, narrower than the column of the names the payslips will get: where it is short of room the name is cut, and never the page behind it. The heading over the page on show and every note about a page name the file as well, and so does the notice about pages without text. A page that would go to an employee only because of a file that does not read like the payslips, such as a letter, is left out, and its note names that file and that employee. A payslip with a page of such a file is marked for a look and counted with the others, since a letter can be filed as a payslip; it is written unless the visitor leaves the page out. The filter over the table, "Needs a look", counts what waits or is doubtful, not what the visitor has decided; with the last of it decided the whole table is back. Until then it stays pressed and the table keeps to what it counts: a page that is decided into a row that needs no look stays on show under the table. A filter that has gone off does not come back by itself. Each step has a place for what it says of its files that is there from the start and takes up no room while it is empty; that PDFs are being read, and how many were, is said there for a screen reader alone, since the bar shows it.
- **Side panel:** sections 24px apart, each a workspace heading with its controls 12px beneath; a badge or a small button may share the heading's line without adding to its height. A question that takes such a button's place ("Remove all 3?") goes under the heading on the smallest phones, below 23rem, and is never broken over two lines. An example of a file name breaks after an underscore, not inside a word. A field that is empty in every file, as the pay period is where the PDFs name none and none is typed, goes with a separator beside it (Anil_Kumar.pdf, never Anil_Kumar_.pdf), en and em dashes among them, and a pair of round or square brackets that held nothing else goes whole (never Anil_Kumar ().pdf), while a blank cell in one row of the list leaves its separators and brackets as they are. No button offers the field of the column chosen for the passwords, whether the files are locked or not, which takes {name} or {id} with it where the name or the ID column is the one chosen: a file name does not carry the password.
- **Main action:** the one filled button at the foot of the side panel: large (48px), full width, behind a 16px icon, its label running on to a second balanced line when it names a file. Below 23rem the label stands without the icon, which beside two lines would be left alone at the edge, and the space at its sides is 12px. Under it, one line in 14px Second Ink says what will happen or why the button cannot be pressed yet. Where the pattern of the file names is at fault the line only says where to correct it, since it is read out as it changes and the field says what is wrong with each letter. While its work runs, a progress bar with a label and a count takes its place, over a full-width default "Cancel". The keys go along from one step to the next only where they were on the button here: whoever takes a file out goes on at the next file. Where PayslipSplit goes through the pages a second time, because a file does not read like the payslips, the count starts again under the label "Checking what was found".
- **Finished notice:** how the last job ended, at the end of the settings and brought into view when it appears: a success notice titled with the name of the file that was downloaded (a warning when the file holds less than was asked for), one sentence on what it holds, and a small "Download again" button. A job that failed puts a danger notice in the same place. Beside the work the settings have less room with the page at its top than pinned, and less in a lower window: what was brought into view in them stays in view as that room changes, whole where there is room for it and from its top where there is less, until the visitor scrolls them, by however little, or something else is brought into view. Only they are scrolled for it, never the page.
- **Fold:** a part that opens at a press: its heading, and at the end of the line a 20px chevron in Third Ink that turns half a circle in 150ms. The question list on the pages folds the same way. Under a finger its line is 44px tall, and nothing around it moves.
- **Rows:** 36px is the row everywhere: table rows, the items of a list beside a table (folders, the tables of a database), menu items, header links. Each exception has its reason: a mail row is 52px for a sender over a subject; a match in the Batch Replace preview is 48px for a quiet note under it (88px where it stacks on a narrow screen, and 108px below 23rem, for a third line that shows what the text becomes); the schedule table is dense at 28px, and a row of its comparison is 52px for two lines.
- **Divider and note (schedule):** the line between the table and the chart, whose target is 25px wide over the edges of both, is dragged, moved with the arrow keys, or pressed: a press takes it to the next of three places, a narrow table, half and half, a wide table. The note on a bar stays while the pointer is on the bar or on the note itself, and for 300ms between the two; Escape closes it. It opens above the row wherever there is room: the bars that follow are drawn below and to the right, and there it would be in the pointer's way.
- **Narrow panes:** where a list beside the work no longer fits (the folders of a mailbox, the tables of a database), it becomes the browser's own drop-down above the work.

### For every visitor
What does not show in a picture, and holds for every screen. The browser tests check most of it (`site/e2e/accessibility.spec.ts`, `keyboard.spec.ts`, `announcements.spec.ts`, `room.spec.ts`).

- **Contrast:** text has 4.5:1 or more on its ground, in every state and on every tint; only what is switched off may have less.
- **Order:** the Tab key and a screen reader come to things in the order they stand on the screen. Where a narrow window puts a tool's settings over its work, the page has them in that order too.
- **Focus:** it is always on something in view and always shows its ring. A button that goes away as it is pressed hands it to what comes in its place: "Cancel" while work runs, the next step after it, the field a list was emptied into, the next notice's button or, once every page is decided, the main action. What has been read or made takes it, as the list of a mailbox, the tables of a database and the first field of a workspace do, where it is nowhere by then, or on a button or a link that has gone with what stood there before, whatever keys were pressed meanwhile. Whoever has put it on something that stays keeps it, and so does whoever has since clicked or tapped on something that stays, until the focus moves, with Tab say; only the opening panel's own move to "Cancel" as it is drawn does not count. A key that moves no focus, PageDown, Space or Ctrl, leaves them where they clicked. In a narrow window a control that is reached with a key stops 12px clear of the action that rides at the foot; under a mouse or a finger nothing scrolls by itself. A schedule's ring goes round the table and the chart, since its keys move through both; once zoomed in, the chart is a stop of its own and scrolls with the arrow keys.
- **What is said aloud:** that a file is being opened, that one could not be used, what was found and how a job ended, each once and in the words on the screen. A failure is an alert and the rest is said when the screen reader is free; no alert stands inside a status region, where some screen readers read it twice. A count that goes up is never read out. The place a message comes in is on the page before the message is: a screen reader may pass over one that arrives with its words.
- **Lists:** a table is one stop of the Tab key. The arrow keys move through it, and what Enter and Space do in it is said with its name.
- **Contrast themes (Windows):** the system takes away every ground. What the site says by a ground alone, a chosen option, a selected row, a switch, how far a job has got, then takes the system's colour for what is selected, a dialog gets an edge, and the schedule's chart keeps its own colours.

## Do's and Don'ts

### Do:
- **Do** set the page's tool once on the body and let the accent and its six derived shades do the rest; pages about the whole site stay on blue.
- **Do** open every tool page the same way: a headline of eight words at most, one supporting sentence, the drop panel, then the centred line saying files stay on this computer and how to check it by going offline.
- **Do** keep the working tool in the stage where the drop panel was, and put its main action at the foot of the side panel (the foot of the window on narrow screens, in every tool). Leave the unlock panel unpinned.
- **Do** lead a set of stacked actions with one filled button and keep the rest as default buttons of the same width. Where nothing in the set gets the visitor on (an unlock panel with no plans on sale and no free part), leave all of them default.
- **Do** draw containers with a 1px Line border on white, and use Soft Grey bands to separate sections.
- **Do** keep to the radius ladder: 6px small parts, 10px controls, 14px cards, 24px for the drop panel only. Tool tiles come in two sizes: 48px with 12px corners, 32px with 8px.
- **Do** use Field Line (3:1 on white) for the edge of anything a visitor types into or switches.
- **Do** set numbers in tabular figures wherever they line up or change.
- **Do** build a tool from the shared pieces: the start, the reading panel, the workspace bar, the main action with its line, the finished notice, the unlock panel, the "Paid plan" badge. Give every heading in a workspace the one 16px size.
- **Do** make an on-or-off setting a switch, and fold away what is seldom wanted under a heading with a chevron.
- **Do** keep rows at 36px unless a row has two lines to show or a table is dense by nature.
- **Do** fold a row of steps, statements or link buttons by rule, so that no item is left alone on a line.
- **Do** state a price whole: the full sum largest, then how long it lasts and that it does not renew, beside the button. Write every price in both currencies and show the visitor's.
- **Do** keep motion to state changes at 150ms or 220ms on the one ease-out curve, and honour reduced motion.
- **Do** add icons as 24-unit, 1.75px-stroke line drawings in the shared icon file.
- **Do** take warning grounds and file-tag colours from their tokens; a new literal colour belongs in the token file first.

### Don't:
- **Don't** put ads, trust seals, usage counters, stock pictures or blocks of search text above the tool; that is the free-converter feel the owner ruled out.
- **Don't** use a gradient hero or a row of three look-alike feature cards; that is the generic startup template the owner ruled out. (The loading skeleton's grey shimmer is the only gradient in the build.) The pricing page's three plan cards are not that row: they are priced choices, with one dominant. That arrangement was chosen while the owner was away and awaits their word.
- **Don't** press a price: no countdowns, struck-through amounts or "most popular" flags, and no per-month headline for a sum paid by the year.
- **Don't** stretch a button to its container's width unless it is the main action, an unlock panel's button or a plan card's buy button; on a phone, a button standing by itself may take the page's width.
- **Don't** colour a thing that cannot be pressed like a button; "Not on sale yet" is a flat block.
- **Don't** add mascots, jokes or bouncing motion, and don't stiffen the page into enterprise software; both were ruled out by the owner.
- **Don't** use a second tool's colour for an action, a selection or a focus ring on a tool page. Other hues appear there only as file tags and state colours; all five meet only where the tools are listed, on the home and pricing pages.
- **Don't** fill large areas with the accent beyond the drop panel and the drag veil; selected and current things take Accent Soft.
- **Don't** add a second typeface, capitals set by style, or open letter-spacing.
- **Don't** put a shadow on a surface that only holds content; a plan card is one.
- **Don't** open the tool or its results in a new page or a dialog; they appear in the stage where the drop panel was.
- **Don't** draw a page with raster images or icon fonts; pages have none, and icons are inline SVG. The only raster files in the build are ones other programs ask for and no page loads: the favicon, the touch icon and the link-preview pictures in `public/og/`, each drawn from the site's own mark, type and colours by a script in `site/scripts/`.
