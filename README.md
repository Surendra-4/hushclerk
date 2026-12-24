# Hushclerk

Office-file tools that run in the visitor's browser. A file is opened and changed on the visitor's
own computer and is never uploaded. The site is static: there is no backend, no account and no
database.

| Tool | Pages | Free | With the paid plan |
|---|---|---|---|
| Batch Replace | `/batch-replace/` | Up to 3 files | More than 3 files |
| Access to Excel | `/access-to-excel/` | Viewing, and exports of up to 1,000 rows per table | Exporting a big database in full |
| Mailbox Converter | `/olm-converter/`, `/mbox-viewer/`, `/msg-to-pdf/` | Reading, and exports of up to 25 messages | Bulk export |
| Schedule Viewer | `/xer-viewer/` | Activity table and Gantt chart | Export, critical path, comparing two versions |
| PayslipSplit | `/payslip-splitter/` | Splitting | A password on each payslip |

One paid plan covers all five tools. It is sold in three lengths, 7 days, one month and one year, each
a single payment that does not renew. When a plan ends, the tools go back to their free part.

`PRODUCT.md` says who the product is for and what it promises. `DESIGN.md` records the design
system as built.

## Layout

```
packages/
  zip          reads and rewrites ZIP archives from a Blob, without loading them whole
  xml          lossless XML scanner and a small parser
  sheets       writes .xlsx and .csv, reads spreadsheets
  license      licence keys that are checked offline, and the seller's command line
  app-kit      what every tool screen shares: worker messaging, downloads, dropped folders
  replace      find and replace inside .docx, .pptx and .xlsx
  access       reads .accdb and .mdb
  mail         reads .olm, .mbox, .eml and .msg; writes EML, MBOX, PDF and a spreadsheet index
  xer          reads Primavera P6 .xer; critical path, comparison, Excel and PDF export
  pdf-protect  puts a password on a PDF (AES-256 or AES-128)
  payslip      splits one payroll PDF into a file per employee
site/          the Astro site: pages, copy, design system, tool screens, browser tests
```

Every package in `packages/` is plain TypeScript with no DOM and no network access. The site runs
each engine in a Web Worker.

## Commands

Node 22. Run these from the repository root.

```sh
npm install
npm run dev -w site        # http://127.0.0.1:47321/, with the component gallery at /dev/kit/
npm test                   # unit tests of every package and of the site
npm run typecheck          # the packages
npm run check -w site      # the site (astro check)
npm run build -w site      # static files in site/dist
npm run e2e -w site        # browser tests against a production build
```

The browser tests run in Chromium, Firefox and WebKit, which is Safari's engine. They need the three
browsers once (`npx playwright install`, and on Linux `npx playwright install-deps` as root). They
build the site with a licence key pair made for the run and with checkout addresses that lead nowhere,
so they can test the paid features and the buy buttons without a real key or a shop. Some of them
check the output with `qpdf`, `pdfinfo` and `pdftotext`, and skip where those are missing.
`E2E_WORKERS` sets how many tests run at once (2 unless set), and `E2E_PORT` the port the built site
is served on, so that two runs can share a machine. `--project=webkit` runs one browser.

`npm run shot -w site -- /pricing/` saves screenshots of a page.

## Settings

All are read when the site is built.

| Variable | Meaning |
|---|---|
| `SITE_URL` | The public address, for the sitemap and canonical links. |
| `PUBLIC_LICENSE_PUBLIC_KEY` | The public half of the seller's key pair. Without it no licence key is accepted. |
| `PUBLIC_CHECKOUT_WEEK_USD`, `PUBLIC_CHECKOUT_WEEK_INR` | Where the buy button of the 7-day pass leads, for a visitor who pays in US dollars and for one who pays in rupees. While one is unset, the site tells those visitors that the plan is not on sale yet. |
| `PUBLIC_CHECKOUT_MONTH_USD`, `PUBLIC_CHECKOUT_MONTH_INR` | The same for the one-month plan. |
| `PUBLIC_CHECKOUT_YEAR_USD`, `PUBLIC_CHECKOUT_YEAR_INR` | The same for the one-year plan. |

Prices are written in one place, `site/src/content/pricing.ts`, and are marked provisional until the
owner confirms them.

A visitor sees rupees where their device is set to Indian time and US dollars everywhere else, and a
button on the pricing page changes it. `site/src/config/currency.ts` holds that rule. Every price is in
the page in both currencies, and a script in the head marks the page with one of them before anything
is painted: CSS hides the other. Nothing is looked up.

## Licences

A buyer gets the plan as a licence key: a signed note that says which tools it opens and until when.
The site checks the signature in the browser, so nothing is looked up on a server.

```sh
# Once: make the seller's key pair. Do this on your own machine and keep the file out of the repository.
npx tsx packages/license/scripts/license.ts keygen --out ~/hushclerk-licence.key

# For each sale: print a key for the plan that was bought.
npx tsx packages/license/scripts/license.ts mint --key ~/hushclerk-licence.key --product all --plan week   # 7 days
npx tsx packages/license/scripts/license.ts mint --key ~/hushclerk-licence.key --product all --plan month  # 31 days
npx tsx packages/license/scripts/license.ts mint --key ~/hushclerk-licence.key --product all --plan year   # 366 days

# Read what a key grants.
npx tsx packages/license/scripts/license.ts inspect <key> --public <public-key>
```

The days count from the moment the key is made. `--days` sets another number of them. A key can also be
made for some of the tools only, or with `--plan lifetime` for one that never ends. Neither is on sale,
but the site accepts both.

`keygen` prints the public key; build the site with it as `PUBLIC_LICENSE_PUBLIC_KEY`. Whoever holds
the private key file can make keys for every tool, so it never goes on a shared server or into git
(`*.key` is ignored). A key cannot be revoked once issued: the site has no server to ask.

## How the privacy promise is kept

- **Content-Security-Policy.** `site/astro.config.ts` gives every built page a policy that allows
  connections to the site's own origin only. `site/public/_headers` repeats it as a response header
  on hosts that read that file. The policy is applied to production builds, not to `npm run dev`.
- **Workers.** A tool starts its worker through `startWorker` in `site/src/ui/start-worker.ts`, which
  makes the page's policy bind the worker as well.
- **Browser tests.** Every test imports `test` from `site/e2e/helpers/test.ts`, which fails the test
  if any request left the site's origin.
- **Working offline.** A tool fetches everything it needs when its page loads, so a visitor can
  switch off the network and still run the whole job. Each tool has a browser test for this.

## Deploying

`npm run build -w site` writes a static site to `site/dist`. Any static host serves it. Cloudflare
Pages and Netlify also apply `site/public/_headers`; on another host, set the same response headers
in its own configuration.

## Before launch

These need the owner, or software this repository's tests do not have.

- Open changed files in real Word, Excel and PowerPoint. The tests check them with LibreOffice and
  three Python libraries, not with Microsoft Office.
- Open protected payslips in Adobe Acrobat, Apple Preview, and PDF apps on Android and iPhone, at
  both strengths.
- Try each tool in Safari on a Mac and on an iPhone. The browser tests run WebKit, Safari's engine,
  on Linux: that is not Safari itself, and it has no real drag from the desktop or file dialog.
- Make the production key pair, set up a payment provider and its checkout links, confirm the
  prices, and choose the domain.

## Known limits

Each tool page lists what its tool does not do; the lists are the `limits` in `site/src/content`.
Two that a buyer is likely to meet:

- PDFs written by the mail and schedule tools show Latin, Greek, Cyrillic, Vietnamese and
  Devanagari text. Other scripts need more fonts in `site/src/ui/pdf-fonts.ts`.
- A licence key cannot be revoked, and nothing stops a buyer from passing one on.
- In Safari older than the WebKit fix of November 2026, links in a mail message are worked through
  buttons laid over them. A link that a message only shows or moves while the mouse is over it
  cannot be clicked there, and the words of a link cannot be selected with the mouse. Newer Safari,
  Chrome and Firefox use the links in the text itself.

## Checks on real files

Each engine was run against public files besides its own fixtures. The scripts that fetch those
files and compare the results with other software are in `packages/*/scripts`; the files themselves
are not in the repository. `packages/replace/scripts/corpus` holds the largest of these runs: about
10,000 Word, PowerPoint and Excel files.
