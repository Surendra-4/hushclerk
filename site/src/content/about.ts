import { owner } from '../config/owner';
import { site } from '../config/site';
import { home } from './home';
import { privacy } from './privacy';
import type { ReadingCopy } from './types';

const promise = `${site.name} is a set of office file tools that run in your browser and upload nothing.`;

/** Copy for /about/: what the site is, who runs it and how to reach them. What it promises is said as elsewhere. */
export const about: ReadingCopy = {
  meta: {
    title: `About ${site.name}: who runs it and how to get in touch`,
    description: `${promise} Who runs it, and how to get in touch.`,
  },
  navLabel: 'About',
  headline: `About ${site.name}`,
  support: promise,
  sections: [
    { heading: 'The tools', items: [home.support, privacy.support] },
    {
      heading: 'Who runs it',
      items: [
        `${owner.name}, an individual developer based in ${owner.country}.`,
        'I build and run this site on my own. It is not a company.',
      ],
    },
    {
      heading: 'Contact',
      items: [
        ['Write to me at ', { text: owner.email, href: `mailto:${owner.email}` }, '.'],
        'If you are writing to me about a fault in a tool, do not attach a file that holds private data.',
      ],
    },
    // "profile" after the name: a link that is the one letter X would be hard to hit, and to make out.
    { heading: 'Profiles', items: owner.profiles.map(({ name, url }) => [{ text: `${name} profile`, href: url }]) },
    {
      heading: 'Privacy and terms',
      items: [
        [
          'The ',
          { text: 'privacy page', href: '/privacy/' },
          ' says how your files are handled, and the ',
          { text: 'terms of use', href: '/terms/' },
          ' set out what applies when you use the site.',
        ],
      ],
    },
  ],
};
