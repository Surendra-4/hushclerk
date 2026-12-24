import type { Currency, PlanOnSale } from '../content/types';

/**
 * Where a visitor buys a plan. Each address comes from PUBLIC_CHECKOUT_<PLAN>_<CURRENCY> at build
 * time (for example PUBLIC_CHECKOUT_WEEK_USD) and is absent until a payment provider is set up, in
 * which case the site says that the plan is not on sale yet.
 */
export function checkoutUrl(plan: PlanOnSale, currency: Currency): string | undefined {
  const value: unknown = import.meta.env[`PUBLIC_CHECKOUT_${plan.toUpperCase()}_${currency}`];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
