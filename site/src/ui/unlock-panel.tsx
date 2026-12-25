import { entitles } from '@odt/license';
import type { ProductId } from '@odt/license';
import { useEffect, useId, useRef } from 'preact/hooks';
import { checkoutUrl } from '../config/checkout';
import { currencies, offers, provisionalNote, startingPriceIsProvisional } from '../content/pricing';
import { inNewTab, seePlans } from '../content/shared';
import type { Currency } from '../content/types';
import { Button } from './button';
import { bringIntoView } from './into-view';
import { openLicenceDialog } from './licence-dialog';
import { useStoredLicence } from './licence-store';
import type { StoredLicence } from './licence-store';
import { licenceSentence, licencesUnavailable, otherToolSentence, plansNotOnSale } from './licence-words';
import { plansOnSale } from './plans-on-sale';
import type { OnSale } from './plans-on-sale';
import { StartingPrice } from './starting-price';
import './kit.css';

/** What can be bought from this build of the site. */
const onSaleHere = plansOnSale(offers, checkoutUrl);

interface FreeAction {
  label: string;
  onSelect: () => void;
}

export interface UnlockPanelProps {
  product: ProductId;
  /** What a plan adds at this point, in a few words: "Replace in all 97 files". */
  title: string;
  /** A sentence or two: what was done free, and what a plan covers. */
  text: string;
  /** What the visitor can do without a plan: "Download the first 3 files". */
  action?: FreeAction;
  /**
   * For a panel that appears under the control that was pressed: it is brought into view, and with
   * 'focus' it takes the focus too, so that whoever pressed a key hears what it brought up.
   */
  arrival?: 'view' | 'focus';
}

interface ActionsProps {
  /** Whether the visitor can buy a plan. */
  buying: boolean;
  /** False on a page that cannot check a key. */
  keys: boolean;
  free: FreeAction | undefined;
}

/** What can be done here. The first is the one that gets the visitor on: buying where that is possible, the free part where it is not. */
function Actions({ buying, keys, free }: ActionsProps) {
  const freePart = free !== undefined && (
    <Button variant={buying ? 'secondary' : 'primary'} block onClick={free.onSelect}>
      {free.label}
    </Button>
  );
  return (
    <div class="unlock-actions">
      {!buying && freePart}
      {/* In a new tab: the visitor's files and settings live in this one and must still be here afterwards. */}
      <Button
        variant={buying ? 'primary' : 'secondary'}
        block
        icon="external"
        href="/pricing/"
        target="_blank"
        rel="noopener"
      >
        {seePlans}
        <span class="sr-only"> {inNewTab}</span>
      </Button>
      {keys && (
        <Button block icon="key" onClick={openLicenceDialog}>
          Enter a licence key
        </Button>
      )}
      {buying && freePart}
    </div>
  );
}

/**
 * Something that is said for each currency: once where the two agree, and where they differ a part
 * for each, of which the page shows the visitor's.
 */
function perCurrency(of: OnSale): { currency: Currency | undefined; value: boolean }[] {
  return of.USD === of.INR
    ? [{ currency: undefined, value: of.USD }]
    : currencies.map((currency) => ({ currency, value: of[currency] }));
}

/** The unlock panel as a picture of the stored licence and of what is on sale. UnlockPanel supplies both. */
export function UnlockPanelView({
  product,
  title,
  text,
  action,
  arrival,
  onSale,
  stored: { license, expired, available },
}: UnlockPanelProps & { onSale: OnSale; stored: StoredLicence }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const unlocked = !expired && entitles(license, product);

  useEffect(() => {
    if (unlocked || arrival === undefined || panel.current === null) return;
    bringIntoView(panel.current);
    if (arrival === 'focus') panel.current.focus({ preventScroll: true });
  }, [unlocked, arrival]);

  if (unlocked) return null;

  const closing = (provisional: boolean): string =>
    [provisional ? provisionalNote : '', available ? '' : licencesUnavailable]
      .filter((sentence) => sentence !== '')
      .join(' ');

  return (
    // A group with its reason for a name: whoever lands on a button in it hears why the button is there.
    <div
      ref={panel}
      class="unlock"
      role="group"
      tabIndex={arrival === 'focus' ? -1 : undefined}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
    >
      <h3 id={`${id}-title`}>{title}</h3>
      <p id={`${id}-text`}>{text}</p>
      <p class="unlock-price">
        <StartingPrice />. One plan covers all five tools.
      </p>
      {license !== null && <p>{expired ? licenceSentence(license, new Date()) : otherToolSentence(license)}</p>}
      {perCurrency(onSale).map(({ currency, value: buying }) => (
        <div key={currency ?? 'both'} class="unlock-part" data-currency={currency}>
          {!buying && <p>{plansNotOnSale}</p>}
          <Actions buying={buying} keys={available} free={action} />
        </div>
      ))}
      {perCurrency(startingPriceIsProvisional).map(
        ({ currency, value: provisional }) =>
          closing(provisional) !== '' && (
            <p key={currency ?? 'both'} class="side-note" data-currency={currency}>
              {closing(provisional)}
            </p>
          ),
      )}
    </div>
  );
}

/**
 * What a visitor sees where the free part of a tool ends: what a plan adds, what it costs at the
 * least, the way to the pricing page and where to enter a key. While nothing is on sale it says so
 * and leads with what can be had free. It draws nothing once the visitor's key unlocks the tool.
 */
export function UnlockPanel(props: UnlockPanelProps) {
  return <UnlockPanelView {...props} onSale={onSaleHere} stored={useStoredLicence()} />;
}
