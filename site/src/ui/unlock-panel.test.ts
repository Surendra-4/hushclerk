import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { seePlans } from '../content/shared';
import { plansNotOnSale } from './licence-words';
import type { OnSale } from './plans-on-sale';
import { UnlockPanelView } from './unlock-panel';

const FREE = 'Download the first 3 files';

/** The panel as it is drawn for a visitor with no key: its HTML, without the drawings of its icons. */
function drawn(onSale: OnSale, action = true): string {
  const panel = h(UnlockPanelView, {
    product: 'replace',
    title: 'Replace in all 97 files',
    text: 'The first 3 files are free.',
    action: action ? { label: FREE, onSelect: () => {} } : undefined,
    onSale,
    stored: { license: null, expired: false, available: true },
  });
  return renderToString(panel).replace(/<svg.*?<\/svg>/gs, '');
}

/** The part of the panel that visitors who pay in a currency see, or the one that all of them see. */
function partFor(html: string, currency?: string): string {
  const [part] = html
    .split('<div class="unlock-part"')
    .slice(1)
    .filter((piece) => (currency === undefined ? !piece.startsWith(' data-currency') : piece.startsWith(` data-currency="${currency}"`)));
  if (part === undefined) throw new Error(`The panel has no part for ${currency ?? 'everybody'}`);
  return part;
}

/** The words of the buttons and links of a part in their order, the filled one with a star. */
const controls = (part: string): string[] =>
  [...part.matchAll(/<(a|button)\b([^>]*)>(.*?)<\/\1>/gs)].map(([, , attributes, inside]) => {
    const words = inside.replace(/<span class="sr-only">.*?<\/span>/gs, '').replace(/<[^>]*>/g, '').trim();
    return attributes.includes('data-variant="primary"') ? `${words} *` : words;
  });

describe('the unlock panel', () => {
  it('leads with the way to the plans while they are sold', () => {
    const html = drawn({ USD: true, INR: true });
    expect(html).not.toContain(plansNotOnSale);
    expect(html.match(/class="unlock-part"/g)).toHaveLength(1);
    expect(controls(partFor(html))).toEqual([`${seePlans} *`, 'Enter a licence key', FREE]);
  });

  it('says that nothing is on sale yet, and leads with what is free', () => {
    const html = drawn({ USD: false, INR: false });
    expect(html.match(/class="unlock-part"/g)).toHaveLength(1);
    expect(partFor(html)).toContain(plansNotOnSale);
    expect(controls(partFor(html))).toEqual([`${FREE} *`, seePlans, 'Enter a licence key']);
  });

  it('has no filled button where nothing is on sale and nothing is free', () => {
    expect(controls(partFor(drawn({ USD: false, INR: false }, false)))).toEqual([seePlans, 'Enter a licence key']);
  });

  it('tells each visitor what holds for their currency when plans are sold in one only', () => {
    const html = drawn({ USD: true, INR: false });
    expect(html.match(/class="unlock-part"/g)).toHaveLength(2);
    expect(partFor(html, 'USD')).not.toContain(plansNotOnSale);
    expect(controls(partFor(html, 'USD'))).toEqual([`${seePlans} *`, 'Enter a licence key', FREE]);
    expect(partFor(html, 'INR')).toContain(plansNotOnSale);
    expect(controls(partFor(html, 'INR'))).toEqual([`${FREE} *`, seePlans, 'Enter a licence key']);
  });
});
