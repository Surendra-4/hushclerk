# Hushclerk

Office-file tools that run in the visitor's browser. A file is opened and changed on the visitor's
own computer and is never uploaded. The site is static: there is no backend, no account and no
database.

| Tool | Pages | Free | With the paid plan |
|---|---|---|---|
| Batch Replace | `/batch-replace/` | Up to 3 files | More than 3 files |
| Access to Excel | `/access-to-excel/` | Viewing, and exports of up to 1,000 rows per table | Exporting a big database in full |
| Mailbox Converter | `/olm-converter/`, `/mbox-viewer/`, `/mbox-to-pdf/`, `/msg-to-pdf/` | Reading, and exports of up to 25 messages | Bulk export |
| Schedule Viewer | `/xer-viewer/` | Activity table and Gantt chart | Export, critical path, comparing two versions |
| PayslipSplit | `/payslip-splitter/` | Splitting | A password on each payslip |

Three guides show how a tool does one job and lead into it: `/compare-xer-files/` for Schedule Viewer,
and `/replace-from-excel-list/` and `/change-company-name/` for Batch Replace. `site/src/config/guides.ts`
lists them.

One paid plan covers all five tools. It is sold in three lengths, 7 days, one month and one year, each
a single payment that does not renew. When a plan ends, the tools go back to their free part.

`PRODUCT.md` says who the product is for and what it promises. `DESIGN.md` is the short form of the
design system as built: its colours, type sizes and rules. The full record, section by section, is
in `.impeccable/design-full.md`.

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
is served on, so that two runs can share a machine. `E2E_PATIENCE=4` makes the tests wait four times
as long, for a machine so busy that they run out of time. `--project=webkit` runs one browser.

`npm run shot -w site -- /pricing/` saves screenshots of a page.

Some files in `site/public` are drawn by scripts, which need Playwright's Chromium: `npm run icons -w site`
makes `favicon.ico` and `apple-touch-icon.png` from `favicon.svg`, and `npm run og -w site` makes the
picture in `og/` that stands for each page where a link to it is shared. A unit test says when a picture
no longer shows its page's heading. `npm run samples -w site` makes the sample files that the
tool pages offer, in `samples/`, all but the Access database: `site/scripts/samples.ts` says how that one
is made and why a licence and a notice lie beside it. A unit test opens each of them. Another says when a
page's copy has changed and its date in `site/src/content/updated.ts` has not: that date is shown on the
page and given in the sitemap.

## Settings

All are read when the site is built.

| Variable | Meaning |
|---|---|
| `SITE_URL` | The public address, for the sitemap and canonical links. Set it in the environment: it is not read from a `.env` file. |
| `PUBLIC_GOOGLE_SITE_VERIFICATION` | The code that Google Search Console gives the owner of the site: the `content` of its tag, without the tag. The home page carries it. Without it no page does. |
| `PUBLIC_LICENSE_PUBLIC_KEY` | The public half of the seller's key pair. Without it no licence key is accepted. |
| `PUBLIC_CHECKOUT_WEEK_USD`, `PUBLIC_CHECKOUT_WEEK_INR` | Where the buy button of the 7-day pass leads, for a visitor who pays in US dollars and for one who pays in rupees. While one is unset, the site tells those visitors that the plan is not on sale yet. |
| `PUBLIC_CHECKOUT_MONTH_USD`, `PUBLIC_CHECKOUT_MONTH_INR` | The same for the one-month plan. |
| `PUBLIC_CHECKOUT_YEAR_USD`, `PUBLIC_CHECKOUT_YEAR_INR` | The same for the one-year plan. |
| `ALLOW_PROVISIONAL_PRICES_ON_SALE` | For tests and previews only, never for the real site. Set to `1`, it lets a plan have a buy button while its price is still provisional. Set it in the environment: unlike the `PUBLIC_` settings, it is not read from a `.env` file. |

Prices are written in one place, `site/src/content/pricing.ts`, and are marked provisional until the
owner confirms them.

The build stops before it writes anything, and says which setting is at fault, in seven cases: it runs on
Vercel without a `SITE_URL`, so that every canonical link would name a site that does not exist;
`PUBLIC_GOOGLE_SITE_VERIFICATION` holds more than letters, digits, `-` and `_`; a checkout
address is not a whole address that starts with `https://`; two settings hold the same address; there
are checkout addresses but no `PUBLIC_LICENSE_PUBLIC_KEY`; that key is not the public half of a key
pair, which matters most when it is the private half, because every `PUBLIC_` setting is published with
the site; or a plan has an address in a currency in which its price is still provisional.

A visitor sees rupees in India and US dollars everywhere else, and a button on the pricing page changes
it. Every price is in the page in both currencies, and a script in the head marks the page with one of
them before anything is painted: CSS hides the other. The script goes by the visitor's own choice, then
by the country the host last named, then by the time zone of the device. Once a page is up it asks the
host for the country again, in one request for the headers of `/country.txt`, and changes its prices if
the answer calls for it. `site/src/config/currency.ts` holds that rule.

## Licences

A buyer gets the plan as a licence key: a signed note that says which tools it opens and until when.
The site checks the signature in the browser, so nothing is looked up on a server.

```sh
# Once: make the seller's key pair. Do this on your own machine and keep the file out of the repository.
npx tsx packages/license/scripts/license.ts keygen --out ~/hushclerk-licence.key

# Whenever you need it again: print the public key that belongs to the private one.
npx tsx packages/license/scripts/license.ts public --key ~/hushclerk-licence.key

# For each sale: print a key for the plan that was bought.
npx tsx packages/license/scripts/license.ts mint --key ~/hushclerk-licence.key --product all --plan week   # 7 days
npx tsx packages/license/scripts/license.ts mint --key ~/hushclerk-licence.key --product all --plan month  # 31 days
npx tsx packages/license/scripts/license.ts mint --key ~/hushclerk-licence.key --product all --plan year   # 366 days

# Read what a key grants.
npx tsx packages/license/scripts/license.ts inspect <key> --public <public-key>
```

The days count from the moment the key is made, not from when the buyer first uses it. So never make
keys ahead of a sale: a key that lies waiting is already running out. A new key does not add to the
one before it either. It takes its place. `--days` sets another number of days. A key can also be
made for some of the tools only, or with `--plan lifetime` for one that never ends. Neither is on sale,
but the site accepts both.

`keygen` prints the public key; build the site with it as `PUBLIC_LICENSE_PUBLIC_KEY`. Whoever holds
the private key file can make keys for every tool, so it never goes on a shared server or into git
(`*.key` is ignored). A key cannot be revoked once issued: the site has no server to ask.

## How the privacy promise is kept

- **Content-Security-Policy.** `site/astro.config.ts` gives every built page a policy that allows
  connections to the site's own origin only. `site/public/_headers` and, for Vercel, `site/vercel.json`
  repeat it as a response header. The policy is applied to production builds, not to `npm run dev`.
- **Workers.** A tool starts its worker through `startWorker` in `site/src/ui/start-worker.ts`, which
  makes the page's policy bind the worker as well.
- **Browser tests.** Every test imports `test` from `site/e2e/helpers/test.ts`, which fails the test
  if any request left the site's origin.
- **Working offline.** A tool fetches everything it needs when its page loads, so a visitor can
  switch off the network and still run the whole job. Each tool has a browser test for this. Only the
  sample files are fetched later, from the site itself, when the visitor asks for them.

## Deploying

`npm run build -w site` writes a static site to `site/dist`. Any static host serves it. The response
headers it should go out with are in two files: Cloudflare Pages and Netlify read
`site/public/_headers`, and Vercel reads `site/vercel.json`. The two have to say the same, and a test
fails when they do not. On another host, set the same headers in its own configuration.

For a Vercel project, set:

- Root Directory: `site`. Leave "Include files outside the root directory in the Build Step" on, as it
  is by default, because the site is built from `packages/` too.
- Framework Preset: Astro. Node.js Version: 22.x.
- Environment variables: `SITE_URL`, and `PUBLIC_LICENSE_PUBLIC_KEY` once licence keys are sold.

On Vercel a rule in `site/vercel.json` sends `/country.txt` with an `X-Country` header: the country Vercel
finds by IP address. `_headers` has no way to say that, so on the other hosts, as on localhost, the file
comes without it and the time zone decides the currency.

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
- At the payment provider, set the amount of each plan in each currency to the one in
  `site/src/content/pricing.ts`, tax included. Nothing checks that the two agree.
- On the day the checkout addresses or the public key are set, give the tool pages and the pricing page
  that day's date in `site/src/content/updated.ts`, and run the unit tests for the new seals. Settings
  change what these pages say, and no test notices that.
- Have the rupee checkout accept Indian payment methods only. Any visitor can switch the page to
  rupees, which are the lower prices.
- Write a refund and cancellation statement and give a way to contact the seller. The site has
  neither yet, and Indian payment gateways and the e-commerce rules expect both.

## Known limits

Each tool page lists what its tool does not do; the lists are the `limits` in `site/src/content`.
Three that a buyer is likely to meet:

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
