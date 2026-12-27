import type { Currency, CurrencyWords, Offer, PlanOnSale, Price } from './types';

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

/**
 * The refund and cancellation statement, a paragraph to a string, which the terms print wherever plans are on
 * sale. Empty until the owner writes it: a build with a checkout address stops while it is
 * (config/checkout-check.ts).
 */
export const refunds: readonly string[] = [];

/** The lengths in a sentence: "7 days, one month or one year". */
export const planLengths = new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(
  offers.map(({ length }) => length),
);

/** The offer behind every "from" price. */
export const startingOffer = week;

/** For each currency, whether the "from" price still waits for the owner to confirm it. */
export const startingPriceIsProvisional: Readonly<Record<Currency, boolean>> = {
  USD: startingOffer.prices.USD.provisional,
  INR: startingOffer.prices.INR.provisional,
};

/** The lengths as the headings of the three plans, where they stand side by side. */
export const planTitles: Record<PlanOnSale, string> = { week: '7 days', month: '1 month', year: '1 year' };

/** Who each length suits, said under its amount. The card of the year adds what it comes to a month. */
export const suitedTo: Record<PlanOnSale, string> = {
  week: 'For a single job',
  month: 'For a project of a few weeks',
  year: 'For regular work',
};

/**
 * Said above the buy button of every plan. The spaces inside the length and after "A" do not break, so
 * that in a narrow card no line ends in "7" or in "A".
 */
export function singlePayment({ length }: Offer): string {
  return `A\u00a0single payment for ${length.replaceAll(' ', '\u00a0')}.`;
}

/** The last thing said before the buy button of every plan. */
export const noRenewal = 'It does not renew.';

export function buyLabel({ name }: Offer): string {
  return `Buy the ${name.toLowerCase()}`;
}

/** Stands in for the buy button of a plan that has no checkout address. */
export const notOnSale = 'Not on sale yet';

/** Caption for a price whose `provisional` flag is set. */
export const provisionalLabel = 'Provisional price';

/** The same, said once where there is no room for a caption on each price. */
export const provisionalNote = 'Prices are provisional.';

/**
 * The line that names the currency, and the one place where the pricing page calls prices provisional.
 * It is short enough to stand on one line of a phone together with the button beside it.
 */
function pricesIn(currency: Currency, name: string): string {
  const provisional = offers.filter(({ prices }) => prices[currency].provisional).length;
  if (provisional === 0) return `Prices in ${name}.`;
  return provisional === offers.length ? `Provisional prices in ${name}.` : `Prices in ${name}, some of them provisional.`;
}

export const currencyWords: Record<Currency, CurrencyWords> = {
  USD: { shown: pricesIn('USD', 'US dollars'), change: 'Show rupees', changeShort: 'Show ₹' },
  INR: { shown: pricesIn('INR', 'rupees'), change: 'Show US dollars', changeShort: 'Show US$' },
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

// A share of a price is rounded to what people pay in: cents, but no paise.
const shares: Record<Currency, Intl.NumberFormat> = {
  USD: formats.USD,
  INR: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }),
};

/** What the year comes to a month: "about $6.58 a month". */
export function yearPerMonth(currency: Currency): string {
  return `about ${shares[currency].format(year.prices[currency].amount / 12)} a month`;
}
