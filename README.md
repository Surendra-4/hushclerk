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

Four guides show how a tool does one job and lead into it: `/compare-xer-files/` for Schedule Viewer,
`/replace-from-excel-list/` and `/change-company-name/` for Batch Replace, and `/tally-payslip-password/`
for PayslipSplit. `site/src/config/guides.ts` lists them.

Four pages are about the site as a whole: `/pricing/`, `/privacy/`, `/about/` (who runs it, from where, and
how to reach them) and `/terms/`. The name, the country, the email address and the profiles are written once,
in `site/src/config/owner.ts`.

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
  payslip      splits one payroll PDF or many into a file per employee
site/          the Astro site: pages, copy, design system, tool screens, browser tests
ops/           what looks after the site once it is live: the check of the live site, alerts, budgets
```

Every package in `packages/` is plain TypeScript with no DOM and no network access. The site runs
each engine in a Web Worker.

## Commands

Node 22. Run these from the repository root.

```sh
npm install
npm run dev -w site        # http://127.0.0.1:47321/, with the component gallery at /dev/kit/
npm test                   # unit tests of every package and of the site
npm run typecheck          # the packages and ops/
npm run check -w site      # the site (astro check)
npm run build -w site      # static files in site/dist
npm run e2e -w site        # browser tests against a production build
npm run e2e:devices -w site  # of those, only the ones for a phone and a tablet, worked by touch
```

The browser tests run in Chromium, Firefox and WebKit, which is Safari's engine. They need the three
browsers once (`npx playwright install`, and on Linux `npx playwright install-deps` as root). They
build the site with a licence key pair made for the run and with checkout addresses that lead nowhere,
so they can test the paid features and the buy buttons without a real key or a shop. Some of them
check the output with `qpdf`, `pdfinfo` and `pdftotext`, and skip where those are missing.
`E2E_WORKERS` sets how many tests run at once (2 unless set), and `E2E_PORT` the port the built site
is served on, so that two runs can share a machine. `E2E_PATIENCE=4` makes the tests wait four times
as long, for a machine so busy that they run out of time. `--project=webkit` runs one browser.

Three files run in Chromium only: the rules of accessibility (`accessibility.spec.ts`), the room for large
letters (`room.spec.ts`) and the slow network (`slow-network.spec.ts`). `site/playwright.config.ts` says why.
The tests in `site/e2e/devices` run with the size, the touch and the name of a Pixel 7, an iPhone 14 and an
iPad, in Chromium and WebKit. That is not the device itself: see "Before launch". Two files start a server
that speaks HTTP/2, as the real host does, and need `openssl` for its certificate. With `E2E_FIGURES=1` the
slow-network tests print what each page weighs, and how long it and its tool take over a slow connection.

Some unit tests judge a file by what another program reads in it, or need files that are not in the
repository, and skip where those are missing. `bash ops/install-readers.sh` installs the programs on
Ubuntu 24.04. `ops/src/skipped.ts` lists every file with tests like that and what they need, and on
GitHub a run that skips any other test fails.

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
| `PUBLIC_ANALYTICS` | Set to `vercel`, it has Vercel Web Analytics count the page views, and the privacy page says how. Without it no page has the script and the privacy page says nothing of counting. See "Counting page views" below before you set it. |
| `ALLOW_PROVISIONAL_PRICES_ON_SALE` | For tests and previews only, never for the real site. Set to `1`, it lets a plan have a buy button while its price is still provisional. Set it in the environment: unlike the `PUBLIC_` settings, it is not read from a `.env` file. |
| `PUBLIC_TEST_ONLY_REFUND_STATEMENT` | For the browser tests only, which set it: it stands in for the refund statement beside checkout addresses that end in `.example`. A build with it and any other checkout address stops, and so does one on Vercel. |

Prices are written in one place, `site/src/content/pricing.ts`, and are marked provisional until the
owner confirms them.

The build stops before it writes anything, and says which setting is at fault, in ten cases: it runs on
Vercel without a `SITE_URL`, so that every canonical link would name a site that does not exist;
`PUBLIC_ANALYTICS` holds anything but `vercel`; `PUBLIC_GOOGLE_SITE_VERIFICATION` holds more than
letters, digits, `-` and `_`; a checkout
address is not a whole address that starts with `https://`; two settings hold the same address; there
are checkout addresses but no `PUBLIC_LICENSE_PUBLIC_KEY`; that key is not the public half of a key
pair, which matters most when it is the private half, because every `PUBLIC_` setting is published with
the site; a plan has an address in a currency in which its price is still provisional; there is a checkout
address and no refund statement is written (`refunds` in `site/src/content/pricing.ts`); or the browser tests’
stand-in for one is set on Vercel, or beside an address that does not end in `.example`.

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
  if any request left the site's origin, if the site has set a cookie, or if it has kept anything in the
  browser that is not on the list in `site/src/content/kept.ts`. The privacy page shows that list and has
  a button that removes what is on it.
- **Counting.** Off unless the build asks for it. With it on, `site/src/scripts/page-views.ts` lets
  Vercel's script send one note for each page opened, without what follows `?` or `#`, and does not load
  it at all where Global Privacy Control or Do Not Track is on, or where the visitor has switched counting off
  on the privacy page.
- **Working offline.** A tool fetches everything it needs when its page loads, so a visitor can
  switch off the network and still run the whole job. Each tool has a browser test for this. Only the
  sample files are fetched later, from the site itself, when the visitor asks for them.

## Deploying

`npm run build -w site` writes a static site to `site/dist`. Any static host serves it. The response
headers it should go out with are in two files: Cloudflare Pages and Netlify read
`site/public/_headers`, and Vercel reads `site/vercel.json`. The two have to say the same, and a test
fails when they do not. On another host, set the same headers in its own configuration.

Files under `/_astro/` carry a hash of their content in their name, so browsers may keep them for a year.
Pages have to be asked for again each time, or a visitor would go on seeing the page from before a
deployment. So do pictures, the icons and the sample files: their names stay the same when they change.
Asking again costs one short answer, few visitors ever fetch a sample or a sharing picture, and a
browser keeps the icon of a site in a store of its own.

For a Vercel project, set:

- Root Directory: `site`. Leave "Include files outside the root directory in the Build Step" on, as it
  is by default, because the site is built from `packages/` too.
- Framework Preset: Astro. Node.js Version: 22.x.
- Environment variables: `SITE_URL`, and `PUBLIC_LICENSE_PUBLIC_KEY` once licence keys are sold.

On Vercel a rule in `site/vercel.json` sends `/country.txt` with an `X-Country` header: the country Vercel
finds by IP address. `_headers` has no way to say that, so on the other hosts, as on localhost, the file
comes without it and the time zone decides the currency.

### Counting page views

Do it in this order:

1. Switch Web Analytics on for the project in Vercel's dashboard.
2. Set `PUBLIC_ANALYTICS` to `vercel` in the project's settings, for Production.
3. On that day give `/privacy/` the day's date in `site/src/content/updated.ts`, run the unit tests, and
   put in the seal they print: the page says more from then on, and no test can tell that a setting has
   changed. The push that carries it is the deployment that starts the counting.

The other way round, `/_vercel/insights/script.js` answers 404 on every page until the next deployment.
That is an error in the browser's console, which can take Lighthouse's score for good practice under its
limit. The script, about 4.5 kB before compression, also counts towards the weights in
`ops/lighthouse/budgets.ts`.

On 2026-12-27, with Web Analytics on, the live site answered `GET /_vercel/insights/script.js` with 200 and
`POST /_vercel/insights/view` with 200. The rule in `vercel.json` that ends every address with a slash does
not reach them, so nothing there has to change.

The Hobby plan includes 50,000 page views a month, over all projects of the account, and shows the last
month of them. Past that number the counting goes on for 3 days and then pauses for 7. Nothing is charged.
To see whether it works, open the site in a browser of your own: Vercel's script sends nothing from one that
a program drives.

The live site has counted since 2026-12-26 (UTC). That evening one visit to
`/xer-viewer/?utm_source=mail&to=someone#saved` asked for the script once and sent one note, whose whole
content was `{"o":"https://hushclerk.vercel.app/xer-viewer/","sv":"0.1.3","r":""}`. Nothing followed after
an in-page link, a new address, Back, or the tab going out of sight. No cookie was set, and local storage
held only the country.

To stop counting, remove `PUBLIC_ANALYTICS` from the project's settings, give `/privacy/` that day's date
and the seal the tests print, and push. The privacy page then says nothing of counting again.

Every visitor can turn counting off for their browser with “Do not count this browser” on the privacy page.
The choice is kept in local storage as `odt.nocount`, and `site/src/scripts/page-views.ts` goes by it as it
goes by Global Privacy Control and Do Not Track.
The browser keeps it for one address of the site, so it does not carry over to a custom domain or a preview.

## Operating it

The site is a folder of files on a host, so there is little to run. What there is runs on GitHub, free of
charge, and is described in `.github/workflows` and `ops/`.

### The checks

| Workflow | When | What it does |
|---|---|---|
| CI (`ci.yml`) | Every push to `main` and `staging`, and every pull request. Not when only documents changed. | Types, unit tests, a production build |
| Secrets (`secrets.yml`) | Every push to any branch | Looks through the whole history for passwords, tokens and private keys |
| Live site (`live.yml`) | After every deployment of `main`, and every six hours | `ops/check-live.ts`: every page in the sitemap with its title, description, own address, structured data, scripts and picture; `robots.txt`, `llms.txt` and its links; the samples; the headers in `vercel.json`; no cookies; 404 for an address that does not exist |
| Lighthouse (`lighthouse.yml`) | After every deployment of `main`, and on Wednesdays | Speed, accessibility, good practice, search and weight of four pages, held to `ops/lighthouse/budgets.ts`. The full reports are kept with the run for 14 days. |
| Nightly (`nightly.yml`) | Every night but Saturday's, unless the newest commit has already passed | Every unit test that can run away from the development server, and the browser tests in Chromium |
| Weekly (`weekly.yml`) | The night to Sunday | The same with Chromium, Firefox and WebKit, and as a phone and a tablet |
| Dependency audit (`audit.yml`) | On Sundays, and when `package-lock.json` changes on `main` | `npm audit`. Fails on high and critical. |
| Alert (`alert.yml`) | After each of the last five | Opens, updates and closes the issues described below |

None of this stands between a push and the site: Vercel deploys `main` whether CI passes or not. The
checks before a push are still run by hand, and these say when something got past them.

To start one by hand, use the Actions page on GitHub or its command line:

```sh
node ops/check-live.ts                          # the live site, from your own machine, in ten seconds
gh workflow run weekly.yml                      # or live.yml, lighthouse.yml, nightly.yml, audit.yml, ci.yml
gh run list --limit 5                           # then: gh run view <id> --log-failed
```

### What they cost

Nothing. The repository has been public since 2026-12-28, and on a public repository GitHub's standard
runners cost nothing and have no monthly allowance.

Were it made private again, the runs would count against an allowance. GitHub Free includes 12 US dollars of
running time a month for private repositories, which is 2,000 minutes on the usual Linux machine. The small
one, `ubuntu-slim`, counts for a third. Every job is rounded up to a whole minute. At five pushes to `main`
a day, every day:

| Runs | How many a month | Time each | Minutes |
|---|---|---|---|
| CI | 150 | 2 min 30 s | 450 |
| Secrets | 150 | 10 s on the small machine | 50 |
| Live site | 150 after a deployment, 120 on schedule | 15 s on the small machine | 90 |
| Lighthouse | 150 after a deployment, 4 on schedule | 1 min, 2 min | 159 |
| Nightly | 26 | 3 min 50 s and about 11 min 30 s, side by side | 416 |
| Weekly | 4 | 3 min 50 s and 30 min 50 s, side by side | 140 |
| Alert and Dependency audit | 465 | 15 s on the small machine | 155 |
| **All** | | | **1,460** |

A push to `staging` first adds 3 to 4 minutes, so 500 a month if every change goes that way, which would come
close to the allowance.

The allowance is for all private repositories of the account together. While the account has no payment
method, nothing here can cost money: when the allowance is used up, the checks stop until the next month,
and with them the alerts. GitHub sends an e-mail at 90 and at 100 percent. The first things to cut are
Lighthouse after each deployment and the nightly run.

### Running the checks by hand

The tests, the types, the build, the live site and its Lighthouse budgets can all be checked without GitHub,
from a checkout on a Linux machine with Node 22.18 or later: when Actions is out of order, or when the answer
is wanted before a push. The browsers and programs the tests need are installed once, as under
[Commands](#commands). Two checks are not in the block below, each being one other program that its workflow
file runs: the search for secrets (`secrets.yml`), which is gitleaks over the whole history, and the
dependency audit (`audit.yml`), which is `npm audit`. From the repository root:

```sh
node ops/check-live.ts                          # the live site, with nothing installed

# The Lighthouse budgets, on the live site too. CHROME_PATH is the Chrome to measure with.
npm ci --prefix ops/lighthouse
CHROME_PATH=… LIGHTHOUSE_CHROME_FLAGS=--no-sandbox node ops/lighthouse/run.ts

# Types, a build and the unit tests, and then which of the tests were skipped.
npm ci
npm run typecheck
npm run check -w site
npm run build -w site
npx vitest run --reporter=default --reporter=json --outputFile.json=.tmp/unit.json
node ops/skipped-tests.ts .tmp/unit.json --have=readers,chromium

# The whole browser suite, as .github/workflows/full-checks.yml runs it once a week: about half an hour on
# GitHub's machine, which runs two tests at once, and longer with E2E_WORKERS=1.
cd site
PLAYWRIGHT_JSON_OUTPUT_FILE=../.tmp/browsers.json npx playwright test --retries=1 --reporter=list,json
node ../ops/skipped-tests.ts ../.tmp/browsers.json
```

For `CHROME_PATH` the Chromium that Playwright has installed will do: in `site/`,
`node -p "require('@playwright/test').chromium.executablePath()"` says where it is.
`--no-sandbox` is for a server that does not let a program make the sandbox Chrome asks for, as Ubuntu 24.04
does not. It takes away a protection, so give it only to pages of your own, as here. `--retries=1` tries a
failed test once more: one that passes then is listed as flaky.

### When an alert comes

A failed check opens an issue with the label `alert`, one for each workflow, assigned to the owner of the
repository. GitHub sends an e-mail to whoever is assigned. The issue names what failed. While the check
goes on failing the issue is kept up to date, with a comment only when it fails in another way, and the
next green run closes it.

Besides that, GitHub sends an e-mail of its own when a run fails: for a push to whoever pushed, and for a
check on a schedule to whoever last changed that schedule in the file. It is switched on and off under
Settings, Notifications, Actions of that person's GitHub account. For a check after a deployment it may
reach nobody, because Vercel starts it. CI and Secrets open no issue, so for them this e-mail is the alarm.

| Alert | What to do first |
|---|---|
| Live site | Run `node ops/check-live.ts`. If the site is broken and the last deployment did it, roll it back as below. If it does not answer at all, look at [Vercel's status page](https://www.vercel-status.com/). |
| Lighthouse | Open the report of the page in the files kept with the run, and compare it with the one before. Speed is measured again before it counts as failed, and still varies from one machine to the next: run it once more before you look for a cause. |
| Nightly, Weekly | The issue names the tests. Run the same file: `npx vitest run <file>`, or `npx playwright test <file> --project=<browser>` in `site/`. |
| Dependency audit | `npm audit` says which package. Try `npm update <package>`. If the package that asks for it holds the old version, add it to `overrides` in `package.json`, and build and run the browser tests. |
| Secrets (e-mail) | Count the secret as known to others, in a private repository too. Make a new one where it came from and withdraw the old one first. Only then take it out of the code. If it is a false alarm, say so in `.gitleaks.toml`. |

A check every six hours is not uptime monitoring. The site could be down for most of that time before
anyone hears of it, and GitHub may start a scheduled run late. To know within minutes, open an account
with a service made for it and give it the address of the home page and an e-mail address.
[UptimeRobot](https://uptimerobot.com/), for one, looks every five minutes free of charge.

### Trying a change on staging

A push to any branch but `main` gives a preview on Vercel. The branch `staging` also runs CI.
A branch whose name starts with `ci-` is the exception: `site/vercel.json` tells Vercel to leave it alone.
Use such a name to run every check on GitHub without leaving a preview behind:
`git push origin HEAD:ci-try`, then `gh workflow run weekly.yml --ref ci-try`, then delete the branch.

```sh
git push --force origin HEAD:staging            # CI starts, and Vercel builds a preview
gh run list --branch staging --limit 1          # then: gh run watch <id>
git push origin HEAD:main                       # the same commit goes live, about half a minute later
```

`vercel ls hushclerk` lists the address of the preview. It opens only for whoever is signed in to the Vercel
account. On the command line, `vercel curl /pricing/ --deployment <address>` reads a page of it. A preview
differs from the live site in two ways: it tells search engines to stay away, and it is built with the
settings that Vercel holds for Preview, not Production.

### Rolling back a bad deployment

If one commit is to blame, take it back. That needs no special rights and leaves everything working as
before, and the site is right again in about a minute:

```sh
git revert <commit>
git push origin main
```

If you do not know which commit it was, or the site has to be right this second, have Vercel put the
deployment before it back:

```sh
npm install --global vercel && vercel login     # once
vercel ls hushclerk --environment production    # the newest first; note the address of the one before it
vercel rollback <address>
node ops/check-live.ts
```

On the Hobby plan only the last deployment before the current one can be put back this way. And from then
on **a push to `main` no longer goes live**: Vercel builds it, but leaves the site where it is. When the
fix is pushed and built, put it live and end that state:

```sh
vercel promote <address of the new deployment>
```

Both can be done on the project's page on Vercel as well: Instant Rollback, and then Manage.

### What is not here, and why

- **A database, accounts and an API.** Nothing a visitor does reaches a server of ours. So there is nothing
  to back up or restore, no password to reset, no account to delete, no endpoint to guard and nothing to
  limit the rate of. The host itself holds off floods of requests.
- **Backups.** The code is on GitHub and on every machine with a copy of it. The one thing that exists
  nowhere else is the private half of the licence key pair. Whoever sells keeps two copies of that file, off
  the servers and out of the repository.
- **A model.** No tool calls one, so there are no evaluations, prompts or token limits.
- **Reports of errors from visitors' browsers.** Such a report could carry the name of a file or a piece of
  what is in it, and the site promises that nothing of either leaves the computer. The price is that we
  learn of a fault in a tool from the tests or from whoever writes to us.
- **Spending limits.** On their free plans, and without a payment method, GitHub and Vercel stop at the end
  of an allowance and charge nothing; on a public repository GitHub's standard runners have none to reach.
  That changes on the day a payment method is added: set a limit first.

## The admin page

The owner's figures are at `/admin` on the site, which leads to
<https://hushclerk-admin-surendras-projects-33d37bc6.vercel.app/>. That page lives in `admin/` and is a Vercel
project of its own, `hushclerk-admin`: a static page and two functions, with no build and no dependencies.

### What it shows, and what it cannot

- Visitors and page views: the last 30 minutes, today, 7 days and 30 days, each against the stretch before it
  where there is one, and a chart by day, hour or minute. "Today" and the days are the reader's own.
- Which pages (tools, guides, others), which referring sites, which countries (India against everywhere else,
  since prices differ by that), and which devices, browsers and systems.
- The site's health: whether each public page answers, the last run of each GitHub workflow and the open
  alerts.

It cannot show names or email addresses. The site has no sign-up, so it has none: visitors are counted, not
identified. A visitor is a code that Vercel keeps for a day, so one who comes back on another day counts
again. The page shows only what the page views already hold, as `/privacy/` describes them, and nothing on
the public site sends or keeps anything new for it. Campaign tags stay empty, because what follows `?` in an
address is left out before a page view is counted. On the Hobby plan Vercel hands out the latest 31 days, so
30 days have nothing earlier to be compared with.

### How it is kept private

- Every address of the project asks for Vercel's sign-in (Vercel Authentication), which lets in the members of
  the owner's team and nobody else. He is its only member.
- The protection covers all deployments (`ssoProtection.deploymentType` is `"all"`), so that a domain of the
  project asks for the sign-in too.
- The project has exactly one domain, `hushclerk-admin.vercel.app`, kept only so that nobody else can take the
  name. It stands behind the sign-in because the protection is set to All Deployments. The functions answer 404
  under it on purpose, since the guard knows only the generated addresses, so the page there says "No figures
  are served at this address." and points to the long one, which is the address to use. **Never set the
  protection back to Standard while the domain is attached.**
- No Protection Bypass secret, Trusted Source, Deployment Protection Exception or OPTIONS allowlist is to be
  made for this project: each lets somebody or something in without signing in.
- **Never approve a request for access to this project.** Any signed-in Vercel user who follows `/admin` can
  ask; Vercel e-mails the owner, and the Hobby plan lets one outside user in. An approval is taken back in the
  project's Settings, under Deployment Protection.
- "Build Logs and Source Protection" stays on, because the snapshot is part of the uploaded source.
- Both functions answer 404 under any host but the project's own generated addresses (`admin/lib/guard.js`),
  so that no domain shows figures. The page's files hold none.
- `ops/check-live.ts` asks every six hours, without signing in. It raises an alert if the admin page, at its long
  address or at the short one, answers with anything but the way to Vercel's sign-in, or if `/admin` leads
  elsewhere. A 404 at the short address means that the name is no longer the project's.

**What would open it to others by mistake:** switching its Deployment Protection off, or back to Standard,
which leaves the domain open; approving a request for access; making a shareable link or any of the exceptions
above; or adding a member to the team.

### Publishing it

From the repository root, with the Vercel command-line tool signed in:

```sh
(cd admin && vercel link --project hushclerk-admin)                 # once
node admin/scripts/snapshot.mjs && cd admin && vercel deploy --prod
```

Keep the two commands of the second line chained: a snapshot that fails then publishes nothing, and not the
figures of an earlier day. **After every deployment**, the list under the project's Settings, Domains must hold
`hushclerk-admin.vercel.app` and nothing else, and <https://hushclerk-admin.vercel.app/> opened in a private
window must ask for the sign-in. Publishing needs no token beyond the signed-in tool, and snapshot mode needs
no token at all.

The snapshot is git-ignored, since the repository is public, and is uploaded with the deployment;
`admin/.vercelignore` says exactly what goes up. The project's settings: Framework Preset "Other", Root
Directory empty, Node.js 22.x, and no Git repository, since a build from Git would have no figures to show.
After `site/src/config/tools.ts` or `guides.ts` changes, run `node admin/scripts/pages.mjs` and publish again;
a test fails until the first is done.

### Switching on live figures

Without the variable `VERCEL_STATS_TOKEN` the page shows the figures as they were when it was last published,
and says so. With it, the functions ask Vercel as the page is read: "live now" and the last hour every minute,
the other figures every ten, and only while somebody is there, since each question costs a share of the team's
daily allowance. The page stops while its tab is hidden, after a minute without focus and after ten minutes
without a sign of the owner; while it can be seen and has stopped, it says so and calls nothing live. A sign is a
move or a press of the pointer, a key, the wheel, a touch, the window's focus or the tab coming back into view; a
scroll alone is none, since the browser scrolls by itself when the page grows or shrinks. It calls the figures
live only while the last question for them was answered, and lately: no more than a minute and ten seconds ago,
and not where they were already a minute old when it took up asking again after a stretch without. Otherwise it
shows them as the old ones, with "Not refreshed" and the reason where a question failed, and "Loading" while an
answer is late or after such a stretch. One question for the figures goes out as soon as the tab can be seen, with
the focus or without, once a page load: if it fails, the next goes a minute later, or, in a window without the
focus, once it has it. A refused token is asked about once in ten minutes. The numbers are in
`admin/public/timing.js`. If Vercel then refuses the token or does not answer, the page shows the
figures of the last publication and says why, and it turns live by itself when an answer comes. Only the owner
can make the token:

1. Open <https://vercel.com/account/tokens> and create a token named `hushclerk-admin`. Under Scope choose
   “Surendra’s projects” (not “Full Account”), and then “All Projects”.
2. On Vercel, in the project `hushclerk-admin`, under Settings, Environment Variables, add
   `VERCEL_STATS_TOKEN` for Production as a Sensitive value.
3. Redeploy the project: Deployments, the latest, Redeploy.

**What such a token can do.** No Vercel token is read-only, and the one this page needs (the team, all its
projects: a token made for one project is refused) can publish a new version of any project of the team, delete
it, change its domains and switch off this page's sign-in. So it is kept only in that Sensitive variable, is
given an expiry date, and is deleted on the Tokens page if the admin page is ever retired. When it runs out, the
page says that Vercel does not know it, and shows the figures of the last publication.

### Working on it

`node admin/scripts/dev-server.mjs --allow-local-host` serves the page on this machine with made-up figures
(`--scenario busy`, `snapshot`, `failing` and others). `npm test` covers the functions, and
`npm run e2e:admin` the page in three browser engines; `full-checks.yml` runs them too, each night in Chromium
and each week in all three.

## Before launch

These need the owner, or software this repository's tests do not have.

- Open changed files in real Word, Excel and PowerPoint. The tests check them with LibreOffice and
  three Python libraries, not with Microsoft Office.
- Open protected payslips in Adobe Acrobat, Apple Preview, and PDF apps on Android and iPhone, at
  both strengths.
- Try each tool in Safari on a Mac and on an iPhone. The browser tests run WebKit, Safari's engine,
  on Linux: that is not Safari itself, and it has no real drag from the desktop or file dialog. The same goes
  for a real Android phone. What only the device shows: the keyboard on the screen, the bars that come and
  go, the file dialog, where a download ends up, and how large a file it has the memory for.
- Go through each tool with a screen reader: NVDA or JAWS on Windows, VoiceOver on a Mac and an iPhone. The
  tests check what the pages offer it, not what it says.
- Make the production key pair, set up a payment provider and its checkout links, confirm the
  prices, and choose the domain.
- At the payment provider, set the amount of each plan in each currency to the one in
  `site/src/content/pricing.ts`, tax included. Nothing checks that the two agree.
- On the day the checkout addresses or the public key are set, give the tool pages and the pricing page
  that day's date in `site/src/content/updated.ts`, and run the unit tests for the new seals. Settings
  change what these pages say, and no test notices that. Checkout addresses change the terms too.
- Move the site to a paid Vercel plan, or to another host, before the first sale. Vercel's terms allow the
  Hobby plan for personal or non-commercial use only. The paid plan is also what gives a written
  data-processing agreement with the host.
- Have the rupee checkout accept Indian payment methods only. Any visitor can switch the page to
  rupees, which are the lower prices.
- Publish a refund and cancellation statement (14 days for everyone is the simplest fit): write it in `refunds`
  in `site/src/content/pricing.ts`, which the terms print. A build with a checkout address stops without it. The
  way to contact the seller is there, on `/about/`. Indian payment gateways and the e-commerce rules expect both.
- Publish the refund statement before selling a key by hand too: no build check sees that sale.
- Read the paragraph the terms add once plans are on sale, on the rights of consumers in the EU, the EEA and
  the UK (`onSale` in `site/src/content/terms.ts`).
- Keep each published version of the terms with its date: they promise that a change does not apply to a
  licence already paid for.
- Get the payment provider's written statement that it is the seller of record, and which taxes it collects.
- Put "By paying you agree to the Terms" beside the pay button.
- For buyers in India, publish a postal address, a phone number and the grievance officer's details, as the
  e-commerce rules ask, and have a chartered accountant look at GST.
- Have a lawyer read the terms, and say whether a time-limited licence is digital content or a digital
  service under EU rules.
- Check the pricing page's button words against California's rule on "buy" for licences.

`docs/rules-by-region-2026-12-27.md` is the research behind the terms and several of these: what the US, the
EU and the UK, India and China ask of the site. It is research and not legal advice.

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
