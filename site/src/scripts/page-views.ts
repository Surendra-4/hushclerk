import { countsPageViews } from '../config/page-views';

/** Whether the browser tells every site that its visitor does not want to be followed or counted. */
function asksNotToBeCounted(): boolean {
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & { globalPrivacyControl?: boolean };
  return globalPrivacyControl === true || doNotTrack === '1';
}

/**
 * Loads Vercel's script, which sends one note as soon as it runs and no other on this site. The privacy page
 * says what is in it, so whoever changes this changes that too.
 */
function countPageView(): void {
  // The script goes through this queue before its first note. It would send the whole address of the page,
  // and what follows "?" or "#" can come from a link that names whoever it was sent to.
  const pageAlone = (note: { url: string }) => ({ ...note, url: location.origin + location.pathname });
  Object.assign(window, { vaq: [['beforeSend', pageAlone]] });

  const script = document.createElement('script');
  // Vercel puts it at the site's own address, and it sends its note to `view`, beside it.
  script.src = '/_vercel/insights/script.js';
  document.head.append(script);
}

if (countsPageViews && !asksNotToBeCounted()) countPageView();
