import type { LicensePlan, ProductId } from '@odt/license';

/**
 * Where a visitor buys a licence. Each address comes from PUBLIC_CHECKOUT_<PRODUCT>_<PLAN> at build
 * time (for example PUBLIC_CHECKOUT_REPLACE_LIFETIME) and is absent until a payment provider is set
 * up, in which case the site says that licences are not on sale yet.
 */
export function checkoutUrl(product: ProductId, plan: LicensePlan): string | undefined {
  const value: unknown = import.meta.env[`PUBLIC_CHECKOUT_${product.toUpperCase()}_${plan.toUpperCase()}`];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
