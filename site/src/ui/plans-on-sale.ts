import type { Currency, Offer, PlanOnSale } from '../content/types';

/** Whether anything can be bought, for each currency a visitor may see. */
export type OnSale = Readonly<Record<Currency, boolean>>;

/**
 * What `offers` come to for each currency: something is on sale in it once at least one plan has an
 * address to buy it at. `addressOf` gives that address, or undefined while a plan has none.
 */
export function plansOnSale(
  offers: readonly Pick<Offer, 'plan'>[],
  addressOf: (plan: PlanOnSale, currency: Currency) => string | undefined,
): OnSale {
  const sells = (currency: Currency): boolean => offers.some(({ plan }) => addressOf(plan, currency) !== undefined);
  return { USD: sells('USD'), INR: sells('INR') };
}
