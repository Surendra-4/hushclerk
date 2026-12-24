---
version: 1
slug: "src-pages-batch-replace-astro"
primary_target: "src/pages/batch-replace.astro"
related_targets: ["src/pages/access-to-excel.astro","src/pages/olm-converter.astro","src/pages/mbox-viewer.astro","src/pages/msg-to-pdf.astro","src/pages/xer-viewer.astro","src/pages/payslip-splitter.astro"]
---

# Tool page (Batch Replace, and the same template for every tool)

Scope: the page a visitor lands on from search for one tool. Visitor mode: Persuade. The working tool embedded in it follows Operate rules: standard controls, no decoration.

Audience and job: an office worker mid-task with confidential files, arriving from a search for this exact problem. They must understand the tool in one line, believe their files stay on their computer, and start at once.

Action: add files (the "Choose files" button or a drop). Proof: the tool itself working on the page, a synthetic example of its result before any file is added, and an offline test anyone can run.

Constraints: no upload, no account, no third-party request, no invented numbers, customers or competitor claims. Prices are provisional.

Memorable moment: the drop panel turns into the working tool in place the moment files arrive, and for Batch Replace the preview shows a phrase found across differently formatted pieces.

Unresolved: checkout links and final prices; a logo beyond the wordmark and tile.

## Direction contract

THESIS: The file-tool page people already know, played straight and finished to the standard of Smallpdf and iLovePDF: one plain statement of the job, one large drop panel in the tool's colour, the working tool in place. It keeps the category's arrangement and refuses the category's clutter: no ads, badges, counters, stock art or walls of search text above the tool.

OWN-WORLD: White ground, cool near-black ink, cool grey lines. One colour per tool (blue Replace, green Access, violet Mail, orange Schedules, red Payslips) for that tool's drop panel, primary action, icon tile and selection. Inter throughout. Rounded controls (10px), cards (14px), drop panel (24px). Soft two-layer shadows. Line icons at 1.75px stroke; a white glyph on a coloured rounded tile for each tool.

STORY: The visitor recognises the kind of site at once, reads what the tool does in one line, sees that files stay on their computer, drops files, checks the result, downloads, and pays when the job outgrows the free limit.

FIRST VIEWPORT: Header with the wordmark, the five tools, Pricing and the licence-key entry. A centred H1 of about 48px and one supporting sentence. Beneath them a drop panel up to 960px wide in the tool's colour, holding the primary action, a white "Choose files" button, with "or drop files here" and the accepted types. Under the panel, one line saying files stay on this computer.

FORM: The category standard, chosen by the owner at the direction round after two dealt hands, with Smallpdf and iLovePDF as craft references. seed:229bd62084f37a3e. Signature interaction: the drop panel becomes the working tool in place when files arrive. Motion: state changes only, 150 to 200ms, ease-out.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
