import { describe, expect, it } from 'vitest';
import { guides } from '../config/guides';
import { toolPages } from '../config/tools';
import { plansNotOnSale } from '../ui/licence-words';
import { pageCopy } from './page-copy';
import { currencies, formatPrice, offers, provisionalNote } from './pricing';
import { buildsOf } from './testing/build';

const build = buildsOf(() => import('./machine-files'));

const prices = offers.length * currencies.length;

describe('llms.txt and pricing.md', () => {
  it('say that nothing is on sale, and that prices are provisional, for as long as it is so', async () => {
    const { llmsText, pricingText } = await build({ checkout: false, confirmed: false });
    for (const text of [llmsText(), pricingText()]) expect(text).toContain(`${plansNotOnSale} ${provisionalNote}`);
    expect(pricingText().match(/\(provisional, not on sale yet\)/g)).toHaveLength(prices);
  });

  it('keep calling a price provisional where the plan already has a checkout', async () => {
    const { llmsText, pricingText } = await build({ checkout: true, confirmed: false });
    for (const text of [llmsText(), pricingText()]) {
      expect(text).toContain(provisionalNote);
      expect(text).not.toMatch(/not on sale/i);
    }
    expect(pricingText().match(/\(provisional\)/g)).toHaveLength(prices);
  });

  it('say neither once the plans are on sale at confirmed prices', async () => {
    const { llmsText, pricingText } = await build({ checkout: true, confirmed: true });
    for (const text of [llmsText(), pricingText()]) expect(text).not.toMatch(/not on sale|provisional/i);
    for (const { prices: each } of offers) {
      expect(pricingText()).toContain(`| ${currencies.map((currency) => formatPrice(each[currency])).join(' | ')} |`);
    }
  });

  it('name every page that runs a tool', async () => {
    const { llmsText } = await build({ checkout: false, confirmed: false });
    for (const { path, name } of toolPages) expect(llmsText()).toContain(`- [${name}](https://hushclerk.example${path}): `);
  });

  it('list every guide under a heading of their own', async () => {
    const { llmsText } = await build({ checkout: false, confirmed: false });
    const [, listed] = /\n## Guides\n\n([^#]*)\n\n## /.exec(llmsText()) ?? [];
    expect(listed?.split('\n').map((line) => /^- \[.+?\]\(\S+\): /.exec(line)?.[0])).toEqual(
      guides.map(({ path }) => `- [${pageCopy[path]?.headline}](https://hushclerk.example${path}): `),
    );
  });
});
