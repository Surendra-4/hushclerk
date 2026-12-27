import { owner } from '../config/owner';
import { countsPageViews } from '../config/page-views';
import { site } from '../config/site';
import { headings } from './shared';
import type { CountingChoiceWords, PrivacyCopy, Section } from './types';

/**
 * What Vercel Web Analytics does, for a site that is built to use it. What is said to be Vercel's own word
 * is in its documentation (vercel.com/docs/analytics/privacy-policy, and limits-and-pricing for the month).
 * What the note holds was read in its script on 2026-12-26. That it is sent once, and without what a visitor
 * may have in the address, is the work of scripts/page-views.ts.
 */
const counting: Section<string> & { choice: CountingChoiceWords } = {
  heading: 'How page views are counted',
  items: [
    'The site counts how often its pages are opened, to learn which of them people use. Vercel does the counting, with its Web Analytics.',
    'When a page opens, it loads a small script from Vercel, which comes from this site’s own address. The script sends one short note back to that address: which page was opened, which page led you to it, if your browser says, and the version of the script. Whatever follows a question mark or a hash sign in the page’s address is left out, and so is an address that this site does not have.',
    'Vercel adds the time and what the request itself tells it: your country, region and city, worked out from your IP address, and your browser, your system and the kind of device. Vercel says that what it records is not tied to a person or an IP address.',
    'The counting sets no cookie. It keeps nothing in your browser unless you switch counting off below, and then it keeps that choice. To tell two visitors from one who opens two pages, Vercel makes a code out of the request, which it says it discards after 24 hours. On the plan this site uses, the site can look back over one month of counts, and Vercel may keep them for longer.',
    'Nothing about your files is in the note, nor anything you do in a tool. It is sent once, as the page opens: nothing follows while you work, or when you leave.',
    'If you do not want to be counted, switch on “Do not count this browser” below: the pages you open after that load no script and send no note. You can also switch on Global Privacy Control or Do Not Track in your browser, or use a content blocker that stops the script. The tools work without it.',
  ],
  choice: {
    label: 'Do not count this browser',
    reach:
      'It holds for this browser only, and works from the next page you open. This page was counted as it opened, unless counting was already off for you.',
    browserAsks: 'Your browser already sends Global Privacy Control or Do Not Track, so nothing is counted.',
    notKept:
      'This browser keeps no site data, so it cannot keep this choice. Global Privacy Control, Do Not Track or a content blocker still keep it out of the count.',
    noScripts: 'Scripts are switched off in your browser, so no page view is counted and there is nothing to switch off.',
  },
};

/** Copy for /privacy/: how the tools work without an upload, and how a visitor can check it. */
export const privacyCopy = (counted: boolean): PrivacyCopy => ({
  meta: {
    title: `How ${site.name} works without uploading your files`,
    description:
      'Every tool reads and changes your files inside your browser, on your own computer. Nothing is uploaded, and there are two ways to check that for yourself.',
  },
  navLabel: 'Privacy',
  headline: 'Your files never leave your computer',
  support:
    'Every tool on this site does its work inside your browser, on your own machine, and none of them sends a file anywhere.',
  explanation: {
    heading: 'What happens to a file you add',
    items: [
      'A web page can carry a program. When you open one of the tool pages, the program for that tool arrives with the page and then runs inside your browser, on your computer.',
      'When you add a file, your browser hands it straight to that program. The program reads the file, does the job and gives you the result as a download. At no point does the file travel over the internet.',
      counted
        ? 'The site itself is a set of fixed pages: it has no upload address, no database and no accounts. One address takes a short note when a page opens, to count page views, as described below. No address takes a file.'
        : 'The site itself is a set of fixed pages: it has no upload address, no database and no accounts. There is nowhere for a file to be sent.',
    ],
  },
  offlineTest: {
    heading: 'Check it yourself',
    items: [
      {
        title: 'Open a tool page',
        text: 'Wait until the page has finished loading. If you have no file at hand, press the sample button now: the sample files come from this site.',
      },
      { title: 'Go offline', text: 'Switch off Wi-Fi or pull out the network cable.' },
      {
        title: 'Run the job',
        text: 'Add your files, or go on with the sample, and use the tool as usual: the job still finishes, because nothing has to be sent.',
      },
    ],
  },
  technical: {
    heading: 'For technical readers',
    items: [
      'Each tool is a library that runs in a Web Worker inside your browser. Its code makes no network calls: no fetch, no XMLHttpRequest, no WebSocket and no beacon.',
      'The sample button on a tool page fetches made-up files to try the tool on. They come from this site’s own address, when you press the button and not before. The request names those files and nothing else, and the tool then gets them as it gets a file you choose.',
      'Every page carries a Content-Security-Policy that lets it connect only to this site’s own address. You can read the policy in the page source, and your browser enforces it.',
      counted
        ? 'The site is static files with no backend of its own. One address on it takes something a page sends: view, which Vercel runs to count page views. What goes there is the short note described below, and no address takes a file. In the Network tab of your browser’s developer tools you will see the page’s own files arrive, a request for country.txt, a script and a request named view if you are counted, the sample files if you ask for them, and nothing leave while a job runs.'
        : 'The site is static files with no backend, so no address accepts an upload. In the Network tab of your browser’s developer tools you will see the page’s own files arrive, a request for country.txt, the sample files if you ask for them, and nothing leave while a job runs.',
      'A licence key is verified in the browser against a public key that ships with the site (ECDSA on P-256 with SHA-256). There is no licence server.',
      'Prices are shown in rupees in India and in US dollars everywhere else. Once a page has opened, it asks the site’s host which country the request came from. A host that can tell answers with two letters, such as IN for India. They say nothing else about you or your files, and the page sends them nowhere.',
      'Where the host does not say, the page goes by the time zone your device is set to, which it reads in your browser and sends nowhere. If you choose the other currency, your choice comes first.',
    ],
  },
  boundary: {
    heading: 'What the site does receive',
    items: [
      'Opening a page is a request to a web server, as it is on any website. The server that answers for this site belongs to Vercel Inc., a company in the United States that hosts it. It can see which page was asked for, your IP address and what your browser says about itself. Your files are no part of that request. They are opened only after the page has arrived, and they stay on your computer.',
      // vercel.com/docs/logs/runtime for the hour and what is in it, and the notice itself, both read on 2026-12-27.
      'Vercel keeps records of requests. On the plan this site uses, the site can look back over one hour of them, and sees which page was asked for, when, and by what kind of browser. Vercel’s privacy notice, at vercel.com/legal/privacy-notice, says that it collects the IP address of whoever visits a site it hosts and the place worked out from it. It names no number of days for keeping them.',
      'Pressing the sample button is a request of the same kind: the server can see that the sample files were asked for. Nothing about your own files is in it.',
    ],
  },
  consequences: {
    heading: 'What this means in practice',
    items: [
      'There is no copy of your file on a server, so there is nothing to delete afterwards.',
      'A big job takes as long as your computer needs, and your internet speed makes no difference.',
      'Nobody else can send you a result again, because nobody else ever had it: keep the files you download.',
    ],
  },
  counting: counted ? counting : undefined,
  use: {
    heading: 'What the information is for',
    items: [
      `${
        counted
          ? 'The person who runs the site uses what the host receives, and what is counted, to deliver the pages, to show prices in a suitable currency and to know how many people use the site and which pages.'
          : 'The person who runs the site uses what the host receives to deliver the pages and to show prices in a suitable currency.'
      } For visitors in the European Economic Area and the United Kingdom, the legal ground for this is the legitimate interest of the person who runs the site in doing those things.`,
      'The site does not sell personal information, does not share it for advertising and does not use it for targeted advertising.',
      'Vercel’s privacy notice says what Vercel itself does with what it receives.',
    ],
  },
  // vercel.com/legal/privacy-notice, read on 2026-12-27 and last updated 1 June 2026:
  // "Vercel complies with the EU-U.S. Data Privacy Framework (EU-U.S. DPF), the UK Extension to the
  // EU-U.S. DPF, and the Swiss-U.S. Data Privacy Framework (Swiss-U.S. DPF) [...] Vercel has certified to the U.S.
  // Department of Commerce that it adheres to the EU-U.S. Data Privacy Framework Principles". Say no more than that.
  transfers: {
    heading: 'Where it is handled',
    items: [
      'Vercel handles this information in the United States and in other countries where it operates. Vercel states that it complies with the EU-U.S. Data Privacy Framework and its UK Extension, and that it has certified this to the U.S. Department of Commerce.',
    ],
  },
  rights: {
    heading: 'Your rights',
    items: [
      'If you are in the European Economic Area or the United Kingdom, you can ask the person who runs the site, at the address below, for a copy of personal data about you, ask for it to be corrected or deleted, and object to its use. The site itself has no accounts and holds no name or email address for visitors, so one visitor can usually not be picked out in the host’s records. You can also complain to the data protection authority where you live.',
    ],
  },
  responsible: {
    heading: 'Who is responsible for this site',
    items: [
      [
        `${owner.name}, an individual based in ${owner.country}, runs this site and decides how it handles information. Write to `,
        { text: owner.email, href: `mailto:${owner.email}` },
        ', or see the ',
        { text: 'about page', href: '/about/' },
        '.',
      ],
      'If you write to that address, your message and your email address go to the mailbox of the person who runs the site, a Gmail mailbox that Google provides. They are used to answer you.',
      'The site is for adults and is not directed to children.',
      // The officer and the month come from India’s IT Rules of 2011 (rule 5(9); section 3.2 of
      // docs/rules-by-region-2026-12-27.md) and not from the owner, who has yet to confirm the month.
      [
        `Grievance Officer: ${owner.name}, `,
        { text: owner.email, href: `mailto:${owner.email}` },
        '. A complaint about how the site handles information is answered within one month.',
      ],
    ],
  },
  kept: {
    heading: 'What this site keeps in your browser',
    items: [
      'This site sets no cookies. What it remembers for you, it keeps in your browser’s local storage, which is on your own computer. The list below is all of it, and the site sends none of it anywhere.',
      'It stays until you remove it, here or in your browser’s settings, or until your browser clears it. Anyone who uses the same browser after you can see it: on a shared computer, remove it before you leave.',
    ],
  },
  questions: {
    heading: headings.questions,
    items: [
      {
        question: 'Do I have to stay online while a job runs?',
        answer:
          'No. You need a connection to open the page, and for the sample files if you want them. After that your computer does the work, and you can disconnect.',
      },
      {
        question: `Can the person who runs ${site.name} see my files?`,
        answer: 'No. The files are never sent, so there is nothing for anyone else to see.',
      },
      {
        question: 'Does entering a licence key send anything?',
        answer: 'No. Your browser checks the key by itself and remembers it, so you paste it once.',
      },
    ],
  },
});

export const privacy = privacyCopy(countsPageViews);
