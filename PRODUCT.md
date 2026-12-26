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
- Someone who must open or hand over an Outlook for Mac mailbox (.olm): a person leaving a job or moving from Mac to Windows, a lawyer or HR team receiving a mailbox. Also people opening Google Takeout .mbox backups and batches of saved emails (Outlook .msg files, and .eml files from other mail programs).
- Site engineers, clients, contractors, subcontractors and claims consultants who receive Primavera P6 schedules (.xer) and have no P6 licence.
- Payroll staff and accountancy firms who receive one PDF holding every employee's payslip and must split it, name each file, password-protect it and send it out. Those on Tally are a case of their own: TallyPrime's Export writes one PDF per employee, named after the employee and with no password, so they add all of those at once with the list and get each one named and locked. A job is one pay period, from one PDF or many.

The site speaks to Indian and international visitors evenly (owner's decision): neutral international English, examples that work anywhere, and every price in the visitor's own currency: rupees in India, US dollars elsewhere.

The markets the owner wants the site to win are the United States, the European Union, India and China (owner's decision, 2026-12-27).

## Product Purpose

Hushclerk is one site of office-file tools that run entirely in the visitor's browser:

1. Batch Replace: find and replace many phrases across many Word, PowerPoint and Excel files at once, with a preview of every match and a ZIP of updated files whose formatting is intact.
2. Access to Excel: open an Access database, browse its tables, export them to Excel or CSV.
3. Mailbox converter: open an Outlook for Mac archive (.olm), browse it like an inbox, export to EML or MBOX, PDF, or a spreadsheet index. Companion pages open Google Takeout .mbox files, convert .mbox files to PDF, and convert Outlook .msg and .eml files to PDF in bulk.
4. P6 schedule viewer: open a .xer file, see the activity table and a Gantt chart; export, critical path and comparison of two versions are the paid extras.
5. PayslipSplit: split one payroll PDF, or many at once, into a named, password-protected PDF per employee.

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

- No backend, and no network calls from any engine. Every engine must work with the network unplugged once the page has loaded. One thing on a tool page is fetched later and only at the visitor's press: the made-up sample files, from the site's own origin. The request carries nothing of the visitor's, and a tool must work without it.
- The site can count its page views, with Vercel Web Analytics and with nothing else. A build does so only when `PUBLIC_ANALYTICS` is set to `vercel`; without it nothing is counted. Counting sets no cookie, keeps nothing in the browser of itself, records nothing from inside a tool, and leaves out a visitor who has Global Privacy Control or Do Not Track on. Since 2026-12-27 every visitor can turn counting off for their browser, with a switch on the privacy page. The privacy page says what a page view sends, and changes with the setting. The live site has counted since 2026-12-26: the owner's launch checklist asked for analytics.
- The site sets no cookie. It keeps up to five things in the visitor's browser, in local storage: the licence key, Batch Replace's list and options, the currency the visitor chose, the country the host named, and the visitor's choice not to be counted. `site/src/content/kept.ts` lists them, and the privacy page shows that list and offers to remove what is on it. None of them is sent anywhere or used to follow a visitor, and the site has no consent banner. The rules on consent in the EU and the UK cover local storage as well as cookies; whether any of them needs consent there has not been checked with a lawyer.
- Minimal resources: static hosting, small page weight, heavy libraries loaded only on the tool page that needs them.
- Pricing model, decided by the owner on 2026-12-25 after research into comparable sites; the amounts stay provisional until the owner confirms them:
  - Every tool keeps its free part: Batch Replace up to 3 files, Access viewing and small exports, mail reading, schedule viewing, payslip splitting.
  - One paid plan unlocks the rest on all five tools. It is sold in three lengths, each a single payment that does not renew: 7 days ($7, Rs 349), one month ($12, Rs 599), one year ($79, Rs 3,499).
  - Two currencies only: rupees for visitors in India, US dollars for everyone else, never both. India is told from the visitor's IP address, by the site's own host, or from the browser's time zone where the host does not say, and a small switch corrects a wrong guess.
  - It is not a subscription and is never called one: nothing renews, so there is nothing to cancel. The words are "plan" and, for the short one, "pass".
  - The earlier model (a one-time licence per tool) is gone. The key format still accepts a lifetime key, for keys the owner hands out.
- Why this model (the research of 2026-12-25, in brief): all 13 comparable file-tool sites checked sell one plan for every tool; typical prices are $6-12 a month and $36-79 a year, with India at about half the dollar price where a site localises it (iLovePDF Rs 500 and Rs 2,900 against $9 and $60). Short passes are established for one-off jobs (Sejda sells 7 days for $5), and three of the five tools are bought for a single job. Automatic renewals fail often in India (press reports citing payments-network data put failed auto-debits at 55-90% across banks), and with no server each renewal would need a new key, so single payments suit both the buyers and the design.
- Still open on the selling side: the payment provider (the research favours a merchant of record that takes UPI and rupees in India and cards in dollars abroad), and how a key with an end date is made at the moment of purchase: by a small function that signs and emails it, or by hand at first.
- Known limits to state plainly wherever they apply: legacy .doc/.xls/.ppt files and password-protected documents are not processed; scanned payroll PDFs without a text layer cannot be split automatically.
- Decided by the owner on 2026-12-27:
  - The site is run from India by Sai Surendra Patthigulla, under Indian law. No city, state, postal address or court has been given, so none is named.
  - It is for adults: people aged 18 or over. The terms say so, and nothing on the site checks it.
  - The markets the owner wants to win are the United States, the European Union, India and China.
  - The contact address is the email address on the page about the site (`/about/`), which the terms (`/terms/`) give too.
  - The profile links are GitHub, LinkedIn and X. `site/src/config/owner.ts` holds them, with the name, the country and the address.
- Working rules for the pages, from the research (`docs/rules-by-region-2026-12-27.md`) and the fact review, not from the owner: no page claims to comply with a named law, since what the four markets ask has not been checked with a lawyer; the terms and the page about the site speak as one person, “I”, never as “we”; and on those two pages a plan is paid for and gives a licence for its length, with nobody said to buy or own one (the pricing page does say “Buy the 7-day pass”). And every visitor can turn the counting of page views off, with a switch on the privacy page.
- Undecided: payment provider and checkout flow, final prices, whether the domain is registered, how licence keys reach buyers, who may use one licence key, and whether the privacy page’s promise to answer a complaint within one month stands (the owner has been asked). A refund and cancellation statement is still to be written before anything is sold.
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
