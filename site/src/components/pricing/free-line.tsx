import { currencies } from '../../content/pricing';
import { Button } from '../../ui/button';
import { Icon } from '../../ui/icon';
import { useStoredLicence } from '../../ui/licence-store';
import { licenceSentence } from '../../ui/licence-words';
import type { OnSale } from '../../ui/plans-on-sale';

export interface FreeLineProps {
  /** What every tool does free. */
  text: string;
  /** Names the link to the tools. */
  link: string;
  onSale: OnSale;
}

/**
 * The line under the plans: what is free, and the way to the tools. Where no plan can be bought yet,
 * that way is the visitor's next step and is a button. A visitor whose browser holds a key reads what
 * they already have and until when, before they pay for it twice.
 */
export function FreeLine({ text, link, onSale }: FreeLineProps) {
  const { license, expired } = useStoredLicence();
  const active = license !== null && !expired;
  // Where the two currencies differ in what is on sale, each has its own part and the page shows one of them.
  const parts =
    onSale.USD === onSale.INR
      ? [{ currency: undefined, buying: onSale.USD }]
      : currencies.map((currency) => ({ currency, buying: onSale[currency] }));

  return (
    <>
      {parts.map(({ currency, buying }) => (
        <div key={currency ?? 'both'} class="free-part" data-currency={currency}>
          <p class="free-line">
            {active && <Icon name="circle-check" />}
            {license !== null && `${licenceSentence(license, new Date())} `}
            {!active && `${text} `}
            {buying && <a href="/">{link}</a>}
          </p>
          {!buying && (
            <Button variant="primary" size="lg" href="/">
              {link}
            </Button>
          )}
        </div>
      ))}
    </>
  );
}
