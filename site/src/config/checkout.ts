import type { Currency, PlanOnSale } from '../content/types';

/** The setting that holds the address a plan is bought at in a currency, such as PUBLIC_CHECKOUT_WEEK_USD. */
export function checkoutSetting(plan: PlanOnSale, currency: Currency): string {
  return `PUBLIC_CHECKOUT_${plan.toUpperCase()}_${currency}`;
}

/**
 * Where a visitor buys a plan. The address is read at build time and is absent until a payment
 * provider is set up, in which case the site says that the plan is not on sale yet. That it is a
 * proper address is checked by checkout-check.ts, which stops the build otherwise.
 */
export function checkoutUrl(plan: PlanOnSale, currency: Currency): string | undefined {
  const value: unknown = import.meta.env[checkoutSetting(plan, currency)];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * For the browser tests only: a stand-in for the refund statement, which e2e/helpers/build-for-tests.ts sets
 * with its made-up checkout addresses. checkout-check.ts refuses it beside any other address.
 */
export const testRefundsSetting = 'PUBLIC_TEST_ONLY_REFUND_STATEMENT';

/** The statement the terms print: the one that is written, or else, in a build for the tests, their stand-in. */
export function refundStatement(written: readonly string[]): readonly string[] {
  const standIn: unknown = import.meta.env[testRefundsSetting];
  return written.length === 0 && typeof standIn === 'string' && standIn !== '' ? [standIn] : written;
}
