---
version: 1
slug: "src-pages-pricing-astro"
primary_target: "src/pages/pricing.astro"
related_targets: []
---

# Pricing page

Scope: `/pricing/`, the one page where a plan is bought. Mode: Persuade.

Audience and job: someone who has just tried a tool on their own files and hit the end of its free part, or who wants to know the cost before trying. They should leave knowing that trying is free, what the plan costs for the time they need, and with a buy button pressed or a tool opened.

Content: one plan for all five tools in three lengths (7 days, one month, one year), each a single payment that does not renew; prices in rupees for India and US dollars elsewhere, with a small switch; what each tool gives free and what the plan adds; how a key works; a short list of questions. Nothing about refunds, taxes or delivery times: none is decided. Prices are provisional and say so once.

Constraints: the site's design system as it stands (DESIGN.md); no kicker above the headline; no countdowns, struck-through prices or "most popular" pressure; a plan's buy button appears once its checkout address is set; until then its card says, in a block the size of the button, that it is not on sale yet. The preview is built with placeholder addresses so that the buttons can be seen.

## Direction contract

THESIS: The price is the page. Three lengths of one plan stand side by side with the amount as the largest thing on screen, and each says in plain words what the category hides: the full sum, how long it lasts, that it does not renew. It refuses the comparison-table-first page this one replaces and a per-month headline price that is really billed by the year: the year's card states the full sum first and what it comes to a month second.

OWN-WORLD: Hushclerk's system, unchanged: white ground, Inter, Replace Blue as the page's one accent, 14px cards with 1px lines, tabular figures for every amount. The year card alone sits on Accent Soft with an Accent Line edge and carries the page's one primary button; the other two are white with default buttons. The five tool tiles, each in its own colour, mark the rows of the list that says what the plan adds.

STORY: The visitor sees that looking is free and that the whole job costs one small sum for a week, a month or a year; picks a length and buys, or finds their tool in the list and opens it free. They believe it because every card states the terms beside the button.

FIRST VIEWPORT: at 1440 by 900, under the header: a one-line centred headline at the hero size, one sentence of lead, one quiet line naming the currency with its switch, then three plan cards in a row no wider than 60rem, ordered 7 days, 1 month, 1 year. In each card: the length as its title, the amount at about 4.5rem in weight 700, a line saying who the length suits, "A single payment for" and the length, the line "It does not renew.", and under them a full-width button The year card is tinted and adds what it works out to per month. All three buttons are above the fold. Under the cards, one line says what is free and links to the tools. While nothing can be bought in the visitor's currency, that line becomes the page's next step: the sentence with "Pick a tool" as the one filled button, and no card's "Not on sale yet" block is coloured like a button.

FORM: three plan cards in a row with one dominant, first on the ordered list of structures; seed: none (pinned) the owner's "plain and standard" look, recorded in DESIGN.md as "The Category Standard, Played Straight", and the owner's answers "One plan, three lengths", "Prices don't stand out", "No clear next step", "Looks like a dull table", "Page is too long", "Show buy buttons now". The arrangement itself, three cards with the year dominant, was chosen while the owner was away and waits for their word; plan cards are priced choices, not the row of look-alike feature cards DESIGN.md rules out. Signature interaction: the currency switch changes every amount and buy link on the page in place, with no reload and no motion beyond the control's own change of state. Motion: none added; controls keep the system's 150ms transitions.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

Payment provider and checkout addresses; final prices; whether the page should later name a refund policy.
