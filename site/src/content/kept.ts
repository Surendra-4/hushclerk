import { NOT_COUNTED_KEY } from '../config/not-counted';

/** One thing the site keeps in the visitor's browser. */
export interface Kept {
  /** What it is kept under in local storage. */
  key: string;
  /** What the visitor knows it as. Reads inside a sentence. */
  name: string;
  /** Why it is kept, and until when. */
  why: string;
}

/**
 * Everything the site keeps in the visitor's browser, all of it in local storage. The privacy page shows
 * this list and offers to remove what is on it, and every browser test fails that ends with anything else kept.
 */
export const kept: readonly Kept[] = [
  {
    key: 'odt.license',
    name: 'your licence key',
    why: 'Kept once you have entered it, so that you paste it only once. It stays when the plan has ended, until you remove it or enter another. Without it, the paid part of the tools is closed in this browser.',
  },
  {
    key: 'odt.replace.settings',
    name: 'your Batch Replace list and options',
    why: 'Kept from when you open the tool, so that your changes are ready on your next visit. The Clear all button in the tool empties the list and leaves the options.',
  },
  {
    key: 'odt.currency',
    name: 'the currency you chose',
    why: 'Kept once you have pressed the button that changes the currency, so that prices stay in the one you chose.',
  },
  {
    key: 'odt.country',
    name: 'the country you are in',
    why: 'Two letters, such as IN, which the site’s host sends. Kept so that the next page starts with the right prices. Each page you open asks again and keeps the new answer.',
  },
  // Listed where the site counts its page views, and elsewhere only while a browser still has it.
  {
    key: NOT_COUNTED_KEY,
    name: 'your choice not to be counted',
    why: 'Kept while “Do not count this browser” is switched on, so that no page you open is counted. Once it is removed, this browser is counted again, unless it sends Global Privacy Control or Do Not Track.',
  },
];
