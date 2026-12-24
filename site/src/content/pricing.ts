import type { LicensePlan, ProductId } from '@odt/license';
import type { Currency, Offer, PlanWords, Price } from './types';

/** Batch Replace handles this many files without a licence. */
export const freeFileLimit = 3;

/**
 * Every licence on sale, and the only place an amount is written. PRODUCT.md gives the amounts as
 * intentions, so each one stays provisional until the owner confirms it.
 */
export const offers: Record<ProductId, readonly Offer[]> = {
  replace: [
    // The owner's range is $19 to $29. The lower figure stands in until a price is set.
    { plan: 'lifetime', price: { amount: 19, currency: 'USD', provisional: true } },
    { plan: 'week', price: { amount: 5, currency: 'USD', provisional: true } },
  ],
  access: [{ plan: 'lifetime', price: { amount: 19, currency: 'USD', provisional: true } }],
  mail: [{ plan: 'lifetime', price: { amount: 29, currency: 'USD', provisional: true } }],
  xer: [{ plan: 'lifetime', price: { amount: 49, currency: 'USD', provisional: true } }],
  payslip: [
    {
      plan: 'year',
      // PRODUCT.md says "Rs 999 a year in India or $29 abroad"; the $29 is read as a year too.
      price: { amount: 29, currency: 'USD', provisional: true },
      indiaPrice: { amount: 999, currency: 'INR', provisional: true },
    },
  ],
};

/** What each plan is called beside its price: "Pass, for one week". */
export const planWords: Record<LicensePlan, PlanWords> = {
  lifetime: { name: 'Licence', term: 'paid once' },
  year: { name: 'Licence', term: 'for one year' },
  week: { name: 'Pass', term: 'for one week' },
};

/** Captions for the two prices of a tool that has an `indiaPrice`. */
export const regionLabels = { india: 'In India', elsewhere: 'Outside India' } as const;

/** Caption for a price whose `provisional` flag is set. */
export const provisionalLabel = 'Provisional price';

/** The same, said once where there is no room for a caption on each price. */
export const provisionalNote = 'Prices are provisional.';

// Each currency is written the way its own country writes it, which is why INR takes en-IN.
const formats: Record<Currency, Intl.NumberFormat> = {
  USD: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' }),
  INR: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', trailingZeroDisplay: 'stripIfInteger' }),
};

/** The amount with its currency sign: "$19", "₹999". */
export function formatPrice(price: Price): string {
  return formats[price.currency].format(price.amount);
}
