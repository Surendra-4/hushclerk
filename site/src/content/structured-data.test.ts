import { describe, expect, it, vi } from 'vitest';
import { checkoutSetting } from '../config/checkout';
import { owner } from '../config/owner';
import { toolPageAt } from '../config/tools';
import { olmConverter } from './olm-converter';
import { currencies, offers } from './pricing';
import { buildsOf } from './testing/build';

const build = buildsOf(() => import('./structured-data'));

const page = toolPageAt('/olm-converter/');
const free = { '@type': 'Offer', name: 'Free part', description: olmConverter.free.text, price: '0', priceCurrency: 'USD' };
/** Every length of the plan in every currency, as [name, amount, currency]. */
const everyPrice = offers.flatMap(({ name, prices }) =>
  currencies.map((currency) => [name, String(prices[currency].amount), currency]),
);

describe('what the pages say of the plan', () => {
  it.each([
    ['nothing can be bought', { checkout: false, confirmed: false }],
    ['the prices are confirmed but nothing can be bought', { checkout: false, confirmed: true }],
    ['a plan has a checkout but its price is provisional', { checkout: true, confirmed: false }],
  ])('is nothing while %s: the free part is the only offer', async (_state, settings) => {
    const { planData, toolData } = await build(settings);
    expect(toolData(page, olmConverter).offers).toEqual([free]);
    expect(planData()).toBeUndefined();
  });

  it('is every price that can be paid, once they are confirmed and on sale', async () => {
    const { planData, toolData } = await build({ checkout: true, confirmed: true });
    const [first, ...paid] = toolData(page, olmConverter).offers;
    expect(first).toEqual(free);
    for (const plans of [paid, planData()?.offers ?? []]) {
      expect(plans.map((offer) => [offer.name, offer.price, offer.priceCurrency])).toEqual(everyPrice);
    }
  });

  it('leaves out a currency that has no checkout', async () => {
    vi.stubEnv(checkoutSetting('week', 'USD'), 'https://checkout.example/week');
    const { planData } = await build({ checkout: false, confirmed: true });
    expect(planData()?.offers.map((offer) => [offer.name, offer.priceCurrency])).toEqual([[offers[0]?.name, 'USD']]);
  });
});

it('claims no rating, and names nobody behind the site where the page does not', async () => {
  const { planData, siteData, toolData } = await build({ checkout: true, confirmed: true });
  const said = JSON.stringify([siteData(), toolData(page, olmConverter), planData()]);
  expect(said).not.toMatch(/"(?:aggregateRating|review|legalName|founder|email|sameAs)"/);
});

it('names who runs the site on the page about it, with the profiles it shows and no address for e-mail', async () => {
  const { aboutData } = await build({ checkout: false, confirmed: false });
  expect(aboutData().mainEntity).toEqual({
    '@type': 'Person',
    name: owner.name,
    sameAs: owner.profiles.map(({ url }) => url),
  });
  const said = JSON.stringify(aboutData());
  expect(said).not.toContain(owner.email);
  expect(said).not.toMatch(/"(?:aggregateRating|review|legalName|founder|email)"/);
});
