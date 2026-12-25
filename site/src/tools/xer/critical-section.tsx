import { Button } from '../../ui/button';
import { Switch } from '../../ui/check';
import { useLicence } from '../../ui/licence-store';
import { LockBadge } from '../../ui/lock-badge';
import { DatedText } from './dated-text';
import { formatSpan } from './format';
import {
  askToUnlock,
  chain,
  criticalOnly,
  hideChain,
  markCritical,
  project,
  reveal,
  selectedActivity,
  setCriticalOnly,
  setMarkCritical,
  showChain,
} from './store';
import type { Chain } from './store';
import { UnlockSlot } from './unlock-slot';
import { criticalCountSentence, criticalRuleSentence } from './words';

function ChainList({ listed }: { listed: Chain }) {
  const { target, links } = listed;
  const drivers = links.filter((link) => !link.isTarget);
  return (
    <>
      <p class="side-note" role="status">
        {drivers.length === 0
          ? `Nothing in this file drives ${target.activityId} ${target.name}: it starts at the data date, is held by a constraint, or is already under way.`
          : `What drives ${target.activityId} ${target.name}, earliest first:`}
      </p>
      {drivers.length > 0 && (
        <ol class="xer-chain scroll">
          {links.map((link) => (
            <li key={link.uid}>
              <button
                type="button"
                class="xer-link"
                aria-current={link.isTarget ? 'true' : undefined}
                disabled={link.outlineIndex === null}
                onClick={() => link.outlineIndex !== null && void reveal(link.outlineIndex, true)}
              >
                <span>
                  {link.activityId} {link.name}
                </span>
                <span class="xer-link-dates">
                  <DatedText text={formatSpan(link.start, link.finish)} />
                  {link.outlineIndex === null && ', in another project of this file'}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <Button size="sm" onClick={hideChain}>
        Hide this list
      </Button>
    </>
  );
}

export interface CriticalSectionProps {
  /** Said in the unlock panel: what is free and what a plan covers. */
  unlockPrompt: string;
}

/**
 * The critical path: how many activities are critical and by which rule, a switch that marks
 * them in the table and the chart, a filter for them, and the chain that drives the selected
 * activity. The count is free to see; the rest needs a licence.
 */
export function CriticalSection({ unlockPrompt }: CriticalSectionProps) {
  const shown = project.value;
  const { unlocked } = useLicence('xer');
  if (shown === null) return null;
  const target = selectedActivity.value;
  const listed = chain.value;

  return (
    <section class="side-section">
      <div class="side-head">
        <h3>Critical path</h3>
        {!unlocked && <LockBadge />}
      </div>
      <p class="side-note">
        {criticalCountSentence(shown)} {shown.activityCount > 0 && criticalRuleSentence(shown.criticalRule)}
      </p>
      <Switch
        checked={markCritical.value}
        onChange={(event) => {
          if (unlocked) {
            setMarkCritical(event.currentTarget.checked);
          } else {
            event.currentTarget.checked = false;
            askToUnlock('mark-critical');
          }
        }}
      >
        Mark critical activities
      </Switch>
      <UnlockSlot control="mark-critical" text={unlockPrompt} />
      <Switch
        checked={criticalOnly.value}
        onChange={(event) => {
          if (unlocked) {
            setCriticalOnly(event.currentTarget.checked);
          } else {
            event.currentTarget.checked = false;
            askToUnlock('critical-only');
          }
        }}
      >
        Show critical activities only
      </Switch>
      <UnlockSlot control="critical-only" text={unlockPrompt} />
      <Button
        size="sm"
        disabled={target === undefined}
        onClick={() => (unlocked ? void showChain() : askToUnlock('driving-chain'))}
      >
        Show what drives this
      </Button>
      <UnlockSlot control="driving-chain" text={unlockPrompt} />
      {listed === null ? (
        <p class="side-note">
          {target === undefined
            ? 'Select an activity to see the chain of activities that decides when it can start.'
            : `Selected: ${target.activityId} ${target.name}`}
        </p>
      ) : (
        <ChainList listed={listed} />
      )}
    </section>
  );
}
