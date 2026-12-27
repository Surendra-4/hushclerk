/**
 * What the pages say about themselves in the terms of schema.org, for search engines and assistants.
 * Their questions are not here: Faq.astro writes those beside the answers.
 *
 * Every word comes from what the page shows, and nothing is claimed that is not so: no rating, since
 * nobody has given one, and no price that cannot be paid.
 */
import { checkoutUrl } from '../config/checkout';
import { owner } from '../config/owner';
import { absoluteUrl, site } from '../config/site';
import type { ToolPage } from '../config/tools';
import { about } from './about';
import { home } from './home';
import { currencies, offers } from './pricing';
import { planFacts } from './shared';
import type { ToolPageCopy } from './types';
import { updatedOn } from './updated';

const website = () => ({ '@type': 'WebSite', '@id': absoluteUrl('/#website'), name: site.name, url: absoluteUrl('/') });
const publisher = () => ({ '@type': 'Organization', '@id': absoluteUrl('/#organization'), name: site.name, url: absoluteUrl('/') });

/** The plan in each length and currency it can be bought in: with an address to buy it at, and a price the owner has confirmed. */
function paidOffers(description: string) {
  return offers.flatMap(({ plan, name, prices }) =>
    currencies
      .filter((currency) => checkoutUrl(plan, currency) !== undefined && !prices[currency].provisional)
      .map((currency) => ({
        '@type': 'Offer',
        name,
        description,
        price: String(prices[currency].amount),
        priceCurrency: currency,
        availability: 'https://schema.org/InStock',
        url: absoluteUrl('/pricing/'),
      })),
  );
}

/** The site and who publishes it, for the home page. */
export function siteData() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { ...website(), description: home.meta.description, inLanguage: 'en', publisher: { '@id': absoluteUrl('/#organization') } },
      { ...publisher(), logo: absoluteUrl('/apple-touch-icon.png') },
    ],
  };
}

/**
 * The page about the site, and the person who runs it: the name and the profiles that the page shows. The
 * address for e-mail is on the page for people, and is left out of what a machine gathers.
 */
export function aboutData() {
  return {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    '@id': absoluteUrl('/about/#page'),
    url: absoluteUrl('/about/'),
    name: about.headline,
    description: about.meta.description,
    inLanguage: 'en',
    dateModified: updatedOn('/about/'),
    isPartOf: website(),
    mainEntity: { '@type': 'Person', name: owner.name, sameAs: owner.profiles.map(({ url }) => url) },
  };
}

/** The tool on a page. What is free is an offer at no charge, whose description says where the free part ends. */
export function toolData(page: ToolPage, copy: ToolPageCopy) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': absoluteUrl(`${page.path}#app`),
    name: page.name,
    url: absoluteUrl(page.path),
    description: copy.support,
    applicationCategory: 'BusinessApplication',
    browserRequirements: 'Requires JavaScript',
    inLanguage: 'en',
    dateModified: updatedOn(page.path),
    featureList: copy.handles,
    isPartOf: website(),
    publisher: publisher(),
    offers: [
      { '@type': 'Offer', name: 'Free part', description: copy.free.text, price: '0', priceCurrency: 'USD' },
      ...paidOffers(copy.paid.text),
    ],
  };
}

/** The paid plan, for the pricing page. Undefined while no length of it can be bought. */
export function planData() {
  const plans = paidOffers(planFacts);
  if (plans.length === 0) return undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': absoluteUrl('/pricing/#plan'),
    name: `${site.name} paid plan`,
    description: planFacts,
    brand: { '@type': 'Brand', name: site.name },
    offers: plans,
  };
}
