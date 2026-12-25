import { describe, expect, it } from 'vitest';
import { offers } from '../content/pricing';
import { plansOnSale } from './plans-on-sale';

describe('plansOnSale', () => {
  it('sells nothing while no plan has an address to buy it at', () => {
    expect(plansOnSale(offers, () => undefined)).toEqual({ USD: false, INR: false });
  });

  it('sells in a currency as soon as one plan does, and says nothing of the other', () => {
    const onlyTheYearInRupees = plansOnSale(offers, (plan, currency) =>
      plan === 'year' && currency === 'INR' ? 'https://checkout.example/year' : undefined,
    );
    expect(onlyTheYearInRupees).toEqual({ USD: false, INR: true });
  });

  it('sells in both when every plan has its addresses', () => {
    expect(plansOnSale(offers, (plan, currency) => `https://checkout.example/${plan}-${currency}`)).toEqual({
      USD: true,
      INR: true,
    });
  });
});
