import { afterEach, beforeEach, vi } from 'vitest';
import { checkoutSetting } from '../../config/checkout';
import { currencies, offers } from '../pricing';

interface Settings {
  /** Whether every plan has an address to buy it at, in both currencies. */
  checkout: boolean;
  /** Whether the owner has confirmed the prices. */
  confirmed: boolean;
}

/**
 * What `load` imports, as a build of the site with other settings has it. Call it at the top of a test
 * file: it also sees to it that every test there starts from no settings.
 */
export function buildsOf<Module>(load: () => Promise<Module>): (settings: Settings) => Promise<Module> {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('SITE', 'https://hushclerk.example');
  });

  afterEach(() => {
    vi.doUnmock('../pricing');
    vi.unstubAllEnvs();
  });

  return ({ checkout, confirmed }) => {
    for (const { plan } of checkout ? offers : []) {
      for (const currency of currencies) {
        vi.stubEnv(checkoutSetting(plan, currency), `https://checkout.example/${plan}-${currency}`);
      }
    }
    vi.doMock('../pricing', async (original) => ({
      ...(await original<typeof import('../pricing')>()),
      offers: offers.map((offer) => ({
        ...offer,
        prices: {
          USD: { ...offer.prices.USD, provisional: !confirmed },
          INR: { ...offer.prices.INR, provisional: !confirmed },
        },
      })),
    }));
    return load();
  };
}
