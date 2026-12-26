import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/chip';
import { EmptyState } from '../../ui/empty-state';
import { counted } from '../../ui/format-count';
import { Notice } from '../../ui/notice';
import { PreviewList } from './preview-list';
import {
  activity,
  checks,
  collapsed,
  files,
  onlyWithMatches,
  preview,
  rows,
  ruleFilter,
  rulesChanged,
  setAllCollapsed,
  switchedOffCount,
  toggleRuleFilter,
  totals,
  unchecked,
} from './store';
import { THINGS_TO_CHECK_ID } from './things-to-check';
import { foundSentence, foundSoFarSentence } from './words';

function goToThingsToCheck(): void {
  const heading = document.getElementById(THINGS_TO_CHECK_ID);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  heading?.scrollIntoView({ block: 'start', behavior: still ? 'instant' : 'smooth' });
  heading?.focus({ preventScroll: true });
}

/** Why the preview on screen is not the last word, when it is not. */
function OutOfDate() {
  const left = unchecked.value;
  if (!rulesChanged.value && left === 0) return null;
  return (
    <div class="workspace-note">
      {rulesChanged.value ? (
        <Notice tone="warning" title="These matches are from before you edited your changes or options">
          <p>Preview again to bring them up to date.</p>
        </Notice>
      ) : (
        <Notice tone="warning" title={`${counted(left, 'file has', 'files have')} not been checked`}>
          <p>Preview again to check {left === 1 ? 'it' : 'them'}.</p>
        </Notice>
      )}
    </div>
  );
}

function Filters({ complete }: { complete: boolean }) {
  const current = preview.value;
  if (current === null) return null;
  const { perRule } = totals.value;
  const anyFolded = collapsed.value.size > 0;

  return (
    <div class="replace-filters">
      <div class="replace-rule-chips scroll" role="group" aria-label="Show only the matches of">
        {current.rules.map((rule, index) => {
          const count = perRule[index];
          if (count > 0) {
            return (
              <Chip
                key={index}
                pressed={ruleFilter.value.has(index)}
                count={count}
                onClick={() => toggleRuleFilter(index)}
              >
                <span title={rule.find}>{rule.find}</span>
              </Chip>
            );
          }
          // While files are still being read, a rule with no match yet may still find one.
          return complete ? (
            <Badge key={index} tone="warning">
              <span title={rule.find}>No matches: {rule.find}</span>
            </Badge>
          ) : null;
        })}
      </div>
      <div class="replace-view">
        <Chip
          pressed={onlyWithMatches.value}
          onClick={() => {
            onlyWithMatches.value = !onlyWithMatches.value;
          }}
        >
          Only files with matches
        </Chip>
        <Button variant="ghost" size="sm" onClick={() => setAllCollapsed(!anyFolded)}>
          {anyFolded ? 'Expand all' : 'Collapse all'}
        </Button>
      </div>
    </div>
  );
}

/** The main area once there is a preview: what was found in one sentence, the filters, and every match. */
export function PreviewPanel() {
  const current = preview.value;
  if (current === null) return null;
  const checking = activity.value?.name === 'checking';
  const complete = unchecked.value === 0;
  const { matches, filesWithMatches } = totals.value;
  const toCheck = checks.value.length;
  const off = switchedOffCount.value;

  return (
    <>
      {!checking && <OutOfDate />}
      <div class="replace-summary">
        <div class="replace-found">
          {/* The count goes up file by file while they are checked. Only the last of it is read out. */}
          <p class="workspace-found" aria-live={checking ? 'off' : 'polite'}>
            {complete
              ? foundSentence(matches, filesWithMatches, files.value.length)
              : foundSoFarSentence(matches, filesWithMatches, current.results.size)}
          </p>
          {off > 0 && <p class="side-note">{counted(off, 'match', 'matches')} switched off</p>}
          {toCheck > 0 && (
            <Button variant="ghost" size="sm" icon="alert" onClick={goToThingsToCheck}>
              {counted(toCheck, 'thing')} to check
            </Button>
          )}
        </div>
        <Filters complete={complete && !checking} />
      </div>
      {rows.value.length > 0 || checking ? (
        <PreviewList />
      ) : (
        <EmptyState
          icon="search"
          title="No matches"
          text="None of your changes were found in these files. Check the spelling of what you typed under Find."
        />
      )}
    </>
  );
}
