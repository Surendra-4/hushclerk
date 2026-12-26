import { site } from '../config/site';
import { headings } from './shared';
import type { PrivacyCopy } from './types';

/** Copy for /privacy/: how the tools work without an upload, and how a visitor can check it. */
export const privacy: PrivacyCopy = {
  meta: {
    title: `How ${site.name} works without uploading your files`,
    description:
      'Every tool reads and changes your files inside your browser, on your own computer. Nothing is uploaded, and there are two ways to check that for yourself.',
  },
  navLabel: 'Privacy',
  headline: 'Your files never leave your computer',
  support:
    'Every tool on this site does its work inside your browser, on your own machine, and the site has no server that could receive a file.',
  explanation: {
    heading: 'What happens to a file you add',
    items: [
      'A web page can carry a program. When you open one of the tool pages, the program for that tool arrives with the page and then runs inside your browser, on your computer.',
      'When you add a file, your browser hands it straight to that program. The program reads the file, does the job and gives you the result as a download. At no point does the file travel over the internet.',
      'The site itself is a set of fixed pages with nothing behind them: no upload address, no database, no accounts. There is nowhere for a file to be sent.',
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
      'The site is static files with no backend, so no address accepts an upload. In the Network tab of your browser’s developer tools you will see the page’s own files arrive, the sample files if you ask for them, and nothing leave while a job runs.',
      'A licence key is verified in the browser against a public key that ships with the site (ECDSA on P-256 with SHA-256), and it is kept in the browser’s local storage. There is no licence server.',
      'Prices are shown in rupees in India and in US dollars everywhere else. Once a page has opened, it asks the site’s host which country the request came from. A host that can tell answers with two letters, such as IN for India. The page keeps them in the browser’s local storage, so that the next page starts with the right prices. They say nothing else about you or your files, and the page sends them nowhere.',
      'Where the host does not say, the page goes by the time zone your device is set to, which it reads in your browser and sends nowhere. If you choose the other currency, your choice comes first, and it is kept in the browser’s local storage too.',
      'Batch Replace keeps your list of changes and its options there as well, so that they are ready on your next visit. Anyone who uses the same browser after you can see them: on a shared computer, press Clear all in the list before you leave.',
    ],
  },
  boundary: {
    heading: 'What the site does receive',
    items: [
      'Opening a page is a request to a web server, as it is on any website, and that server can see that the page was asked for. Your files are no part of that request. They are opened only after the page has arrived, and they stay on your computer.',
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
  questions: {
    heading: headings.questions,
    items: [
      {
        question: 'Do I have to stay online while a job runs?',
        answer:
          'No. You need a connection to open the page, and for the sample files if you want them. After that your computer does the work, and you can disconnect.',
      },
      {
        question: `Can anyone at ${site.name} see my files?`,
        answer: 'No. The files are never sent, so there is nothing for anyone else to see.',
      },
      {
        question: 'Does entering a licence key send anything?',
        answer: 'No. Your browser checks the key by itself and remembers it, so you paste it once.',
      },
    ],
  },
};
