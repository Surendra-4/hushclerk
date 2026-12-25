import type { Currency } from '../content/types';

/** Where the browser keeps the currency a visitor chose. */
export const STORAGE_KEY = 'odt.currency';

/**
 * Marks the page with the visitor's currency: the one they chose, or else rupees where the device is
 * set to Indian time and US dollars everywhere else. Nothing is looked up, since the browser knows
 * its own time zone. India's has two names, and browsers differ in which one they give.
 *
 * Every price is in the page in both currencies, and site.css shows the one the page is marked with.
 *
 * `currencyScript` puts this function into the page as text, so it can use nothing from outside itself.
 */
function markPage(storageKey: string): void {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let currency = timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta' ? 'INR' : 'USD';
  try {
    const chosen = localStorage.getItem(storageKey);
    if (chosen === 'INR' || chosen === 'USD') currency = chosen;
  } catch {
    // The browser keeps no site data, so nothing was chosen before.
  }
  document.documentElement.dataset.currency = currency;
}

/** The script that marks the page before anything is painted. BaseHead.astro writes it into every page. */
export function currencyScript(): string {
  return `(${markPage.toString()})(${JSON.stringify(STORAGE_KEY)})`;
}

/** Marks the page again, for a choice made on another page since this one was opened. */
export function refreshCurrency(): void {
  markPage(STORAGE_KEY);
}

/** Changes every price on the page to the other currency, and keeps the choice for the next visit. */
export function switchCurrency(): void {
  const { dataset } = document.documentElement;
  const currency: Currency = dataset.currency === 'INR' ? 'USD' : 'INR';
  dataset.currency = currency;
  try {
    localStorage.setItem(STORAGE_KEY, currency);
  } catch {
    // Storage is blocked or full: the choice lasts until the visitor leaves the page.
  }
}
