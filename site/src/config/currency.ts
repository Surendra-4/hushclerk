import type { Currency } from '../content/types';

/** Where the browser keeps the currency a visitor chose. */
export const STORAGE_KEY = 'odt.currency';

/** Where the browser keeps the country the host last named, for the first paint of the next page. */
const COUNTRY_KEY = 'odt.country';

/** The event on `window` that says the page has its answer about the country, and has kept it if it could. */
export const COUNTRY_KEPT = 'odt:country-kept';

/** The choice made on this page and the country named to it, for when the browser does not keep them. */
let choiceHere: Currency | undefined;
let countryHere: string | undefined;

/**
 * Marks the page with the visitor's currency: the one they chose, or else rupees in India and US
 * dollars everywhere else. What the browser keeps comes before `choice` and `country`, since another
 * page may have changed it. Where no country is known, the device's time zone decides. India's has two
 * names, and browsers differ in which one they give.
 *
 * Every price is in the page in both currencies, and site.css shows the one the page is marked with.
 *
 * `currencyScript` puts this function into the page as text, so it can use nothing from outside itself.
 */
function markPage(storageKey: string, countryKey: string, choice?: string, country?: string): void {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let inIndia = timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta';
  try {
    choice = localStorage.getItem(storageKey) ?? choice;
    country = localStorage.getItem(countryKey) ?? country;
  } catch {
    // The browser keeps no site data.
  }
  if (country !== undefined && /^[A-Z]{2}$/.test(country)) inIndia = country === 'IN';
  if (choice !== 'INR' && choice !== 'USD') choice = inIndia ? 'INR' : 'USD';
  document.documentElement.dataset.currency = choice;
}

/** The script that marks the page before anything is painted. BaseHead.astro writes it into every page. */
export function currencyScript(): string {
  return `(${markPage.toString()})(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(COUNTRY_KEY)})`;
}

/** Marks the page again, for what has been chosen or learnt since it was opened, here or on another page. */
export function refreshCurrency(): void {
  markPage(STORAGE_KEY, COUNTRY_KEY, choiceHere, countryHere);
}

/**
 * Asks the host which country the visitor is in, keeps the answer, and marks the page by it. vercel.json
 * has Vercel answer in a header, by IP address. Any other host sends the file without one, and nothing
 * changes. The page itself cannot bring the answer: a browser that holds the page is told only that it
 * is still good, without the headers that depend on who asks.
 */
export async function learnCountry(): Promise<void> {
  let country: string;
  try {
    const { headers } = await fetch('/country.txt', { method: 'HEAD', cache: 'no-store' });
    country = headers.get('X-Country') ?? '';
  } catch {
    return; // The visitor is offline or has left the page.
  }
  if (!/^[A-Z]{2}$/.test(country)) return;
  countryHere = country;
  try {
    localStorage.setItem(COUNTRY_KEY, country);
  } catch {
    // Storage is blocked or full: the next page asks again anyway.
  }
  refreshCurrency();
}

/** Changes every price on the page to the other currency, and keeps the choice for the next visit. */
export function switchCurrency(): void {
  const { dataset } = document.documentElement;
  const currency: Currency = dataset.currency === 'INR' ? 'USD' : 'INR';
  dataset.currency = currency;
  choiceHere = currency;
  try {
    localStorage.setItem(STORAGE_KEY, currency);
  } catch {
    // Storage is blocked or full: the choice lasts until the visitor leaves the page.
  }
}
