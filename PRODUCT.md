# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro (static output) with Preact for the interactive tools, TypeScript throughout. Each tool's engine is a framework-free TypeScript library in `packages/*` that runs in a Web Worker. There is no backend: the site builds to static files that can be hosted anywhere. Chosen by the owner from a recommendation on 2026-12-24.

## Users

Ordinary office people with a one-off, tedious file job and no specialist software. They arrive from a search for their exact problem, usually mid-task, often holding confidential files: contracts, patient or student records, private email, salary data.

- Operations and admin staff at a company that is rebranding or moving office, with hundreds of Word, PowerPoint and Excel files carrying the old name, address and phone number.
- Lawyers and chartered-accountant firms updating client names, years or clauses across templates ("FY 2025-26" to "FY 2026-27").
- Agencies reusing one client's decks for another; translators and HR teams fixing a term across many documents.
- Someone handed an Access database (.accdb or .mdb) from a school, clinic, shop, NGO or government office, often on a Mac or Chromebook where Access does not run.
- Someone who must open or hand over an Outlook for Mac mailbox (.olm): a person leaving a job or moving from Mac to Windows, a lawyer or HR team receiving a mailbox. Also people opening Google Takeout .mbox backups and batches of Outlook .msg files.
- Site engineers, clients, contractors, subcontractors and claims consultants who receive Primavera P6 schedules (.xer) and have no P6 licence.
- Payroll staff and accountancy firms who receive one PDF holding every employee's payslip and must split it, name each file, password-protect it and send it out. Their payroll typically runs on Tally or Excel.

The site speaks to Indian and international visitors evenly (owner's decision): neutral international English, examples that work anywhere, and the regional price shown where a tool has two.

## Product Purpose

Hushclerk is one site of office-file tools that run entirely in the visitor's browser:

1. Batch Replace: find and replace many phrases across many Word, PowerPoint and Excel files at once, with a preview of every match and a ZIP of updated files whose formatting is intact.
2. Access to Excel: open an Access database, browse its tables, export them to Excel or CSV.
3. Mailbox converter: open an Outlook for Mac archive (.olm), browse it like an inbox, export to EML or MBOX, PDF, or a spreadsheet index. Companion pages open Google Takeout .mbox files and convert Outlook .msg files to PDF in bulk.
4. P6 schedule viewer: open a .xer file, see the activity table and a Gantt chart; export, critical path and comparison of two versions are the paid extras.
5. PayslipSplit: split one payroll PDF into a named, password-protected PDF per employee.

The tools share buyers and search authority, which is why they live on one site (owner's reasoning).

Success, as inferred from the brief: a visitor finishes the job in minutes without installing anything or uploading a file, trusts the result enough to send it on, and pays when the job is big.

## Positioning

The work happens on the visitor's own computer, and files are never uploaded. The alternatives are doing it by hand one file at a time, desktop software that is often Windows-only and costs more, macros most people cannot write, or online converters that take a confidential file onto someone else's server.

For Batch Replace specifically: Word, PowerPoint and Excel replace in one file at a time, and no browser tool handles many files and many phrases across all three formats. Inside an Office file a phrase is often stored in pieces (part bold, part plain, or split by a spell-check marker); finding and replacing it without breaking the file is the hard part and the defence against quick copies.

## Operating Context

- A work desk, a folder of files, a deadline. The visitor drags files or a folder into the page, checks a preview or browses the contents, and downloads a result.
- No account and no installation. Paid unlocks are licence keys pasted into the site and verified in the browser.
- Results are sent on to clients, employees, colleagues and courts, so the visitor needs to see exactly what was changed and what was left alone.
- Typical machines are ordinary office laptops; files range from a few kilobytes to multi-gigabyte mail archives.

## Capabilities and Constraints

- No backend and no network calls from any tool. Every engine must work with the network unplugged once the page has loaded.
- Minimal resources: static hosting, small page weight, heavy libraries loaded only on the tool page that needs them.
- Pricing model, from the owner's brief; the amounts are intentions, not final prices:
  - Batch Replace: free for up to 3 files, then about $19–29 one-time, or a $5 pass for one week.
  - Access to Excel: viewing free, about $19 one-time for full export of big databases.
  - Mailbox converter: browsing free, about $29 one-time for bulk export.
  - P6 schedule viewer: viewing free, about $49 one-time for export and comparison.
  - PayslipSplit: splitting free, about Rs 999 a year in India or $29 abroad for per-employee passwords.
- Known limits to state plainly wherever they apply: legacy .doc/.xls/.ppt files and password-protected documents are not processed; scanned payroll PDFs without a text layer cannot be split automatically.
- Undecided: payment provider and checkout flow, final prices, domain, and how licence keys reach buyers.
- To test before launch (owner's note): password-protected payslips must be checked on Android and iPhone PDF apps, some of which reject strongly encrypted files.

## Brand Commitments

- Name: Hushclerk, chosen by the owner on 2026-12-24: the discreet office clerk who does the paperwork and tells no one. It replaced the working name Inhouse, which another company in the document field already uses (inhouse.app). On that date hushclerk.com was unregistered and a web search found no product of the same name. Trademark registers are unchecked, and the domain is not yet registered.
- Visual direction: the category standard, played straight. The owner looked at four bespoke directions on 2026-12-24 and chose the familiar file-tool look instead: white pages, a large drop area, friendly rounded shapes, one colour per tool. Smallpdf and iLovePDF set the level of craft to match; they are not a look to copy, and none of their branding, text or artwork is used.
- The only brand asset is the mark: a white lowercase h on the blue rounded square, in the header, the footer and the favicon. No other logo work exists yet.
- The owner's anti-references. The site must not feel like any of these, even if polished:
  - a free-converter site (cluttered, ad-style, cheap; not somewhere you would put a confidential contract or a payroll file);
  - a generic startup template (gradient hero, three feature cards);
  - too playful (mascots, jokes, bounce a lawyer, accountant or project engineer would not take seriously);
  - too corporate (stiff enterprise software, when these are quick tools for ordinary office people).

## Evidence on Hand

- The working tools themselves, which can be demonstrated live on the page with synthetic sample files.
- No testimonials, customer names, usage numbers, benchmarks or press exist. Do not invent any.
- The competitor prices and behaviours mentioned in the owner's brief are unverified. Do not publish them as facts and do not name competitors.

## Product Principles

1. Files stay on the visitor's computer. A feature that would need an upload is not built.
2. Show the result before asking for money: browsing, previewing and checking are free; the bulk job or the export is paid.
3. Never break a file or lose data silently. Say what was changed, what was left alone, and why.
4. One job per tool, finished in minutes, with no account.
5. Plain words for people who are not technical, in a voice that takes their work seriously.
