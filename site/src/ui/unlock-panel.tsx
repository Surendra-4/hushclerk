import { entitles } from '@odt/license';
import type { ProductId } from '@odt/license';
import { pricesAreProvisional, provisionalNote } from '../content/pricing';
import { seePlans } from '../content/shared';
import { Button } from './button';
import { openLicenceDialog } from './licence-dialog';
import { useStoredLicence } from './licence-store';
import type { StoredLicence } from './licence-store';
import { licenceSentence, licencesUnavailable, otherToolSentence } from './licence-words';
import { StartingPrice } from './starting-price';
import './kit.css';

export interface UnlockPanelProps {
  product: ProductId;
  /** What a plan adds at this point, in a few words: "Replace in all 97 files". */
  title: string;
  /** A sentence or two: what was done free, and what a plan covers. */
  text: string;
  /** What the visitor can do without a plan: "Download the first 3 files". */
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

  const closing = [pricesAreProvisional ? provisionalNote : '', available ? '' : licencesUnavailable]
    .filter((sentence) => sentence !== '')
    .join(' ');

  return (
    <div class="unlock">
      <h3>{title}</h3>
      <p>{text}</p>
      <p class="unlock-price">
        <StartingPrice />. One plan covers all five tools.
      </p>
      {license !== null && <p>{expired ? licenceSentence(license, new Date()) : otherToolSentence(license)}</p>}
      <div class="unlock-actions">
        {/* In a new tab: the visitor's files and settings live in this one and must still be here afterwards. */}
        <Button variant="primary" block icon="external" href="/pricing/" target="_blank" rel="noopener">
          {seePlans}
        </Button>
        {available && (
          <Button block icon="key" onClick={openLicenceDialog}>
            Enter a licence key
          </Button>
        )}
        {action !== undefined && (
          <Button block onClick={action.onSelect}>
            {action.label}
          </Button>
        )}
      </div>
      {closing !== '' && <p class="side-note">{closing}</p>}
    </div>
  );
}

/**
 * What a visitor sees where the free part of a tool ends: what a plan adds, what it costs at the
 * least, the way to the pricing page and where to enter a key. It draws nothing once the visitor's
 * key unlocks the tool.
 */
export function UnlockPanel(props: UnlockPanelProps) {
  return <UnlockPanelView {...props} stored={useStoredLicence()} />;
}
