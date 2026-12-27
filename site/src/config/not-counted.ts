/**
 * Who is left out of the count of page views: a visitor whose browser asks that of every site, and one who
 * has switched counting off on the privacy page. scripts/page-views.ts goes by it, and so does the switch.
 * Nothing here reads a setting of the build, so that the browser tests can import it too.
 */

/** Where the browser keeps the visitor's choice not to be counted. It is there or it is not. */
export const NOT_COUNTED_KEY = 'odt.nocount';

/** The event on `window` that says the choice was made or removed on this page. */
export const NOT_COUNTED_CHANGED = 'odt:not-counted-changed';

/** Whether the browser tells every site that its visitor does not want to be followed or counted. */
export function asksNotToBeCounted(browser: object): boolean {
  const { doNotTrack, globalPrivacyControl } = browser as { doNotTrack?: string | null; globalPrivacyControl?: boolean };
  return globalPrivacyControl === true || doNotTrack === '1';
}

/** Whether the visitor has made the choice here: undefined where the browser keeps no site data. */
export function keptChoice(): boolean | undefined {
  try {
    return localStorage.getItem(NOT_COUNTED_KEY) !== null;
  } catch {
    return undefined;
  }
}

/** Makes the choice or takes it back. False where the browser would not keep it. */
export function keepChoice(notCounted: boolean): boolean {
  try {
    if (notCounted) localStorage.setItem(NOT_COUNTED_KEY, '1');
    else localStorage.removeItem(NOT_COUNTED_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Whether a page view may be counted, on a site that counts: not where the browser or the visitor says no. */
export function mayBeCounted(browser: object): boolean {
  return !asksNotToBeCounted(browser) && keptChoice() !== true;
}
