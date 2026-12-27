import { checkoutUrl, refundStatement } from '../config/checkout';
import { owner } from '../config/owner';
import { site } from '../config/site';
import { tools } from '../config/tools';
import { plansNotOnSale } from '../ui/licence-words';
import { plansOnSale } from '../ui/plans-on-sale';
import { currencies, offers, planLengths, refunds } from './pricing';
import { pricingPage } from './pricing-page';
import { planFacts } from './shared';
import type { Paragraph, ReadingCopy } from './types';

/** Each tool's free part and what a plan adds to it, in the pricing page's own words. */
const toolParts: readonly Paragraph[] = tools.map(({ id, name }) => {
  const { free, paid } = pricingPage.tools[id];
  const { partLabels } = pricingPage;
  return [{ strong: `${name}.` }, ` ${partLabels.free}: ${free.summary}. ${partLabels.paid}: ${paid.summary}.`];
});

/**
 * Copy for /terms/. `onSale` is whether any plan can be bought, and what is said of buying goes by it: where
 * one can, `statement`, the word on refunds, is printed under its own heading.
 * One person runs the site and says so as “I”. A statement of what is so, and no more: a clause for
 * something the site does not have is left out. What the four markets the owner wants ask of such terms is in
 * docs/rules-by-region-2026-12-27.md, which is research and not a lawyer’s word.
 */
export const termsCopy = (onSale: boolean, statement: readonly string[] = refunds): ReadingCopy => {
  const mail = { text: owner.email, href: `mailto:${owner.email}` };
  return {
    meta: {
      title: `${site.name} terms of use`,
      description:
        `The terms for using ${site.name}: what the tools do, your part, free use and paid plans, warranty and liability, and who runs the site.`,
    },
    navLabel: 'Terms',
    headline: 'Terms of use',
    support: `These terms apply when you use ${site.name} and its tools.`,
    sections: [
      {
        heading: 'Who runs the site',
        items: [
          [`This site is run by ${owner.name}, an individual based in ${owner.country}. You can reach me at `, mail, '.'],
        ],
      },
      {
        heading: 'What the service is',
        items: [
          `${site.name} is a set of office file tools. The tools run in your browser. Your files stay on your device and are not sent to me. There is no upload and no account.`,
        ],
      },
      // Said here and nowhere checked: the site asks nobody for their age.
      {
        heading: 'Who the site is for',
        items: ['The site is for people aged 18 or over. By using it you confirm that you are at least 18.'],
      },
      {
        heading: 'Your part',
        items: [
          'Use the site lawfully, and use its tools only on files that you have the right to work on.',
          // The one way a tool can write over a file: “Save to a folder” in Batch Replace.
          'The tools do not change the files you add: what they make comes to you as new files. One case needs care: some browsers can also save the copies from Batch Replace to a folder you pick, where a file of the same name is replaced, so pick an empty folder if your originals are to stay.',
          'Keep your own copies of your files, and check the results before you rely on them. Checking matters most in two places.',
          'In Batch Replace, check the preview of matches before you replace, and switch off any match you want to keep as it is.',
          'In PayslipSplit, check the table of who gets which pages before you send the payslips out. The tool cannot be sure of every page, and a payslip can still be matched to the wrong employee.',
          'Each tool page lists what its tool does not do.',
        ],
      },
      {
        heading: 'Free use and paid plans',
        items: [
          pricingPage.free.text,
          ...toolParts,
          planFacts,
          onSale
            ? 'The price and how long the plan lasts are shown before you pay.'
            : `${plansNotOnSale} Before they are, this page will state the refund terms. The price and how long a plan lasts are shown before you pay.`,
          ['The ', { text: 'pricing page', href: '/pricing/' }, ' shows the plans and their prices.'],
        ],
      },
      {
        heading: 'Your licence key',
        items: [
          `A plan comes as a licence key: a line of text that you paste into the site. When you pay for a plan, you get a licence to use the paid part of all five tools for ${planLengths}.`,
          'The key is kept in your browser. Keep a copy of it: if the browser’s data is cleared, you paste it in again.',
          'A plan’s time runs from when its key is made, not from when you first paste the key in. Paying again while a plan is running does not add to it: the new key takes the place of the old one.',
          'When a plan ends, the tools go back to their free part.',
        ],
      },
      // Under a heading of its own, so that it can be found. A build that sells has one (config/checkout-check.ts).
      ...(onSale && statement.length > 0 ? [{ heading: 'Refunds', items: statement }] : []),
      // In this order: the last paragraph is “subject to” the two above it.
      {
        heading: 'Warranty and liability',
        items: [
          'Nothing in these terms excludes or limits liability for death or personal injury caused by negligence, for fraud, or for anything else that cannot be excluded or limited under the law that applies to you.',
          // In bold, and with the two words merchantability and fitness: law in the United States asks for both.
          [
            {
              strong:
                'To the extent the law that applies to you allows, the site and the tools are provided ‘as is’, without warranties of any kind, including the implied warranties of merchantability and fitness for a particular purpose.',
            },
            ' Some countries and states do not allow these exclusions. Where that is so, they do not apply to you.',
          ],
          'Subject to the two paragraphs above, I am not liable for loss of data, loss of profit, or indirect loss arising from your use of the site.',
          // Once something can be paid for: what a consumer there has by law whatever these terms say.
          ...(onSale
            ? [
                'If you are a consumer in the EU, the EEA or the UK and you pay for a licence, you have legal rights if what you paid for is faulty or not as described. Nothing in these terms affects those rights.',
              ]
            : []),
        ],
      },
      {
        heading: 'Who owns what',
        items: [
          'The site and its software belong to me. Parts of it were made by others, such as the typefaces and some of the software, and those remain theirs.',
          'Your files stay yours, and so do the files that the tools make from them. Neither is sent anywhere.',
        ],
      },
      {
        heading: 'Privacy',
        items: [
          [
            'Your files are not uploaded, and the ',
            { text: 'privacy page', href: '/privacy/' },
            ' says what the site does receive and what it keeps in your browser.',
          ],
        ],
      },
      {
        heading: 'Which law applies',
        items: [
          `These terms are governed by the laws of ${owner.country}. If you are a consumer, this does not take away any protection that the mandatory laws of the country where you live give you, and you can bring a claim in the courts of that country where its law gives you that right.`,
          'If part of these terms cannot be enforced, the rest still applies.',
        ],
      },
      {
        heading: 'Changes to these terms',
        items: [
          'I may change these terms. The date at the foot of this page shows when they last changed. A change does not apply to a licence you have already paid for.',
        ],
      },
    ],
  };
};

export const terms = termsCopy(
  currencies.some((currency) => plansOnSale(offers, checkoutUrl)[currency]),
  refundStatement(refunds),
);
