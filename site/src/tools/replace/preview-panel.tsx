import { freeFileLimit } from '../../content/pricing';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/chip';
import { EmptyState } from '../../ui/empty-state';
import { counted, formatCount } from '../../ui/format-count';
import { Notice } from '../../ui/notice';
import { NOT_CHANGED_NAME } from './report';
import { PreviewList } from './preview-list';
import {
  activity,
  checks,
  collapsed,
  files,
  onlyWithMatches,
  preview,
  result,
  rows,
  ruleFilter,
  rulesChanged,
  setAllCollapsed,
  switchedOffCount,
  toggleRuleFilter,
  totals,
  unchecked,
} from './store';
import type { Finished } from './store';
import { THINGS_TO_CHECK_ID } from './things-to-check';
import { foundSentence, foundSoFarSentence, replacedSentence } from './words';

function goToThingsToCheck(): void {
  const heading = document.getElementById(THINGS_TO_CHECK_ID);
  heading?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  heading?.focus({ preventScroll: true });
}

/** What a finished job did, and what the download holds, said where the matches were shown. */
function DoneNotice({ done }: { done: Finished }) {
  const hasNotChanged = done.reports.some((report) => report.name === NOT_CHANGED_NAME);
  return (
    <>
      <Notice tone="success" title={replacedSentence(done.replacements, done.outputs.size)}>
        <p>
          The download holds the changed files in their folders and changes.csv, which lists every change
          {hasNotChanged && `, with ${NOT_CHANGED_NAME} for what was left as it was`}. Your original files are
          untouched.
        </p>
        {done.held > 0 && (
          <p>
            {counted(done.held, 'more file')} with matches {done.held === 1 ? 'was' : 'were'} not changed: without a
            paid plan a job changes up to {counted(freeFileLimit, 'file')}.
          </p>
        )}
      </Notice>
      {done.failed.length > 0 && (
        <Notice tone="warning" title={`${counted(done.failed.length, 'file')} could not be changed`}>
          <p>
            {done.failed.join(', ')}. {NOT_CHANGED_NAME} in the download says why.
          </p>
        </Notice>
      )}
    </>
  );
}

/** Why the preview on screen is not the last word, when it is not. */
function OutOfDate() {
  if (rulesChanged.value) {
    return (
      <Notice tone="warning">
        These matches are from before you edited your changes or options. Preview again to bring them up to date.
      </Notice>
    );
  }
  const left = unchecked.value;
  if (left === 0) return null;
  return (
    <Notice tone="warning">
      {counted(left, 'file')} {left === 1 ? 'has' : 'have'} not been checked. Preview again to check{' '}
      {left === 1 ? 'it' : 'them'}.
    </Notice>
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
              <Chip key={index} pressed={ruleFilter.value.has(index)} onClick={() => toggleRuleFilter(index)}>
                <span title={rule.find}>{rule.find}</span>{' '}
                <span class="replace-chip-count">{formatCount(count)}</span>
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
  const done = result.value;
  const toCheck = checks.value.length;
  const off = switchedOffCount.value;

  return (
    <>
      <div class="replace-summary">
        {done !== null && <DoneNotice done={done} />}
        {!checking && <OutOfDate />}
        <div class="replace-found">
          <p aria-live="polite">
            {complete
              ? foundSentence(matches, filesWithMatches, files.value.length)
              : foundSoFarSentence(matches, filesWithMatches, current.results.size)}
          </p>
          {off > 0 && <p>{counted(off, 'match', 'matches')} switched off</p>}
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
