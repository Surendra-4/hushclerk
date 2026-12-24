import type { Currency, CurrencyWords, Offer, Price } from './types';

/** Batch Replace handles this many files without a plan. */
export const freeFileLimit = 3;

/** The two currencies the site sells in. A visitor sees one of them: config/currency.ts says which. */
export const currencies: readonly Currency[] = ['USD', 'INR'];

const week: Offer = {
  plan: 'week',
  name: '7-day pass',
  length: '7 days',
  prices: {
    USD: { amount: 7, currency: 'USD', provisional: true },
    INR: { amount: 349, currency: 'INR', provisional: true },
  },
};

const month: Offer = {
  plan: 'month',
  name: 'One-month plan',
  length: 'one month',
  prices: {
    USD: { amount: 12, currency: 'USD', provisional: true },
    INR: { amount: 599, currency: 'INR', provisional: true },
  },
};

const year: Offer = {
  plan: 'year',
  name: 'One-year plan',
  length: 'one year',
  prices: {
    USD: { amount: 79, currency: 'USD', provisional: true },
    INR: { amount: 3499, currency: 'INR', provisional: true },
  },
};

/**
 * Everything on sale, shortest first, and the only place an amount is written: one plan for all the
 * tools, in three lengths. Each price stays provisional until the owner confirms it.
 */
export const offers: readonly Offer[] = [week, month, year];

/** The offer behind every "from" price. */
export const startingOffer = week;

/** True until the owner has confirmed every price. */
export const pricesAreProvisional = offers.some(({ prices }) =>
  currencies.some((currency) => prices[currency].provisional),
);

/** What a buyer must know before paying, said beside every buy button. */
export function paymentTerms({ length }: Offer): string {
  return `A single payment for ${length}. It does not renew.`;
}

export function buyLabel({ name }: Offer): string {
  return `Buy the ${name.toLowerCase()}`;
}

/** Stands in for the buy button of a plan that has no checkout address. */
export const notOnSale = 'Not on sale yet.';

/** Caption for a price whose `provisional` flag is set. */
export const provisionalLabel = 'Provisional price';

/** The same, said once where there is no room for a caption on each price. */
export const provisionalNote = 'Prices are provisional.';

export const currencyWords: Record<Currency, CurrencyWords> = {
  USD: { shown: 'Prices are in US dollars ($).', change: 'Show prices in rupees (₹)' },
  INR: { shown: 'Prices are in Indian rupees (₹).', change: 'Show prices in US dollars ($)' },
};

// Each currency is written the way its own country writes it, which is why INR takes en-IN.
const formats: Record<Currency, Intl.NumberFormat> = {
  USD: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' }),
  INR: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger' }),
};

/** The amount with its currency sign: "$79", "₹3,499". */
export function formatPrice(price: Price): string {
  return formats[price.currency].format(price.amount);
}
