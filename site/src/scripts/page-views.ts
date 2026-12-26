import { countsPageViews } from '../config/page-views';

/** Whether the browser tells every site that its visitor does not want to be followed or counted. */
function asksNotToBeCounted(): boolean {
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & { globalPrivacyControl?: boolean };
  return globalPrivacyControl === true || doNotTrack === '1';
}

/**
 * The address of the page as the site wrote it, and not as it was asked for: a link can carry a name after
 * "?" or "#", and an address that does not exist can be anything. The page for those names no address of its own.
 */
function ownAddress(): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  return location.origin + (canonical === null ? '/404/' : new URL(canonical.href).pathname);
}

/** Vercel's script on the page: `va` takes calls for it, and until it has arrived they wait in `vaq`. */
type Counted = Window & { va?: (...call: unknown[]) => void; vaq?: unknown[][] };

/**
 * Loads Vercel's script, and lets it send one note. By itself it would send another whenever the address of
 * the page changes, and the whole address each time. The privacy page says what is in the note and when it
 * is sent, so whoever changes this changes that too.
 */
function countPageView(): void {
  let sent = false;
  // Vercel's script asks this before every note, and sends none where the answer is null:
  // vercel.com/docs/analytics/redacting-sensitive-data.
  const once = (note: object): object | null => {
    if (sent) return null;
    sent = true;
    return { ...note, url: ownAddress() };
  };
  const page: Counted = window;
  page.va ??= (...call) => {
    (page.vaq ??= []).push(call);
  };
  page.va('beforeSend', once);

  const script = document.createElement('script');
  // Vercel puts it at the site's own address, and it sends its note to `view`, beside it.
  script.src = '/_vercel/insights/script.js';
  document.head.append(script);
}

if (countsPageViews && !asksNotToBeCounted()) countPageView();
