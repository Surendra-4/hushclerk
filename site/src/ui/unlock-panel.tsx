import { entitles } from '@odt/license';
import type { ProductId } from '@odt/license';
import { Fragment } from 'preact';
import { checkoutUrl } from '../config/checkout';
import { formatPrice, offers, planWords, provisionalNote, regionLabels } from '../content/pricing';
import { Button } from './button';
import { openLicenceDialog } from './licence-dialog';
import { useStoredLicence } from './licence-store';
import type { StoredLicence } from './licence-store';
import { licenceSentence, licencesUnavailable, otherToolSentence } from './licence-words';
import './kit.css';

export interface UnlockPanelProps {
  product: ProductId;
  /** What a licence adds at this point, in a few words: "Replace in all 97 files". */
  title: string;
  /** A sentence or two: what was done free, and what the licence covers. */
  text: string;
  /** What the visitor can do without a licence: "Download the first 3 files". */
  action?: { label: string; onSelect: () => void };
}

/** The unlock panel as a picture of the stored licence. UnlockPanel supplies the licence. */
export function UnlockPanelView({
  product,
  title,
  text,
  action,
  stored: { license, expired, available },
}: UnlockPanelProps & { stored: StoredLicence }) {
  if (!expired && entitles(license, product)) return null;

  const onSale = offers[product].flatMap(({ plan }) => {
    const address = checkoutUrl(product, plan);
    return address === undefined ? [] : [{ plan, address }];
  });
  // The step that leads the panel: buying, where a licence can be bought, and the free part until then.
  const free = action !== undefined && (
    <Button variant={onSale.length === 0 ? 'primary' : 'secondary'} block onClick={action.onSelect}>
      {action.label}
    </Button>
  );
  const closing = [
    offers[product].some(({ price }) => price.provisional) ? provisionalNote : '',
    onSale.length === 0 ? 'Licences are not on sale yet.' : available ? '' : licencesUnavailable,
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');

  return (
    <div class="unlock">
      <h3>{title}</h3>
      <p>{text}</p>
      <div class="unlock-prices">
        {offers[product].map(({ plan, price, indiaPrice }) => (
          <Fragment key={plan}>
            <p>
              <strong>
                {indiaPrice === undefined ? (
                  formatPrice(price)
                ) : (
                  <>
                    <span data-price="usd">{formatPrice(price)}</span>
                    <span data-price="inr">{formatPrice(indiaPrice)}</span>
                  </>
                )}
              </strong>
              {planWords[plan].name}, {planWords[plan].term}
            </p>
            {indiaPrice !== undefined && (
              <p>
                {regionLabels.india}: {formatPrice(indiaPrice)}. {regionLabels.elsewhere}: {formatPrice(price)}.
              </p>
            )}
          </Fragment>
        ))}
      </div>
      {license !== null && <p>{expired ? licenceSentence(license, new Date()) : otherToolSentence(license)}</p>}
      <div class="unlock-actions">
        {onSale.length === 0 && free}
        {onSale.map(({ plan, address }) => (
          // In a new tab: the visitor's files and settings live in this one and must still be here afterwards.
          <Button key={plan} variant="primary" block icon="external" href={address} target="_blank" rel="noopener">
            Buy the {planWords[plan].name.toLowerCase()}
          </Button>
        ))}
        {available && (
          <Button block icon="key" onClick={openLicenceDialog}>
            Enter a licence key
          </Button>
        )}
        {onSale.length > 0 && free}
      </div>
      {closing !== '' && <p class="side-note">{closing}</p>}
    </div>
  );
}

/**
 * What a visitor sees where the free part of a tool ends: what a licence adds, what it costs,
 * where to buy one and where to enter the key. It draws nothing once the visitor's key unlocks
 * the tool.
 */
export function UnlockPanel(props: UnlockPanelProps) {
  return <UnlockPanelView {...props} stored={useStoredLicence()} />;
}
