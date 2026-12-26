import { useEffect, useId, useRef } from 'preact/hooks';
import { Button } from '../../ui/button';
import { DataGrid } from '../../ui/data-grid';
import type { GridColumn } from '../../ui/data-grid';
import { Dropzone } from '../../ui/dropzone';
import { focusNext } from '../../ui/focus-next';
import { useLicence } from '../../ui/licence-store';
import { LockBadge } from '../../ui/lock-badge';
import { ProblemNotice } from '../../ui/problem-notice';
import { DatedText } from './dated-text';
import type { ChangeRow } from './protocol';
import { ACCEPT } from './schedule-bar';
import { askToUnlock, changeAt, changesArrived, clearComparison, compareFiles, comparison, reveal, showChanges } from './store';
import type { ComparisonState } from './store';
import { UnlockSlot } from './unlock-slot';
import {
  addedDeletedSentence,
  finishChange,
  finishSentence,
  orderSentence,
  slippedSentence,
  unrelatedSentence,
  versionSentence,
} from './words';

/**
 * A cell of two lines. The space between them is for whatever reads the cell as text, and is not
 * seen: each line is a block of its own.
 */
function TwoLines({ first, second, title }: { first: string; second: string; title?: string }) {
  return (
    <span class="xer-change" title={title}>
      <span class="xer-change-first">{first}</span> <span class="xer-change-second">{second}</span>
    </span>
  );
}

/**
 * The side panel is some 20 rem wide, which four columns of a line each cannot share without
 * cutting an Activity ID short. So a change takes two lines: the activity over its name, beside
 * how far its finish moved over the two dates, for which 11.5 rem is enough.
 */
const CHANGE_COLUMNS: readonly GridColumn<ChangeRow>[] = [
  {
    key: 'activity',
    header: 'Activity',
    width: { min: 6 },
    cell: (row) => <TwoLines first={row.activityId} second={row.name} title={`${row.activityId} ${row.name}`} />,
  },
  {
    key: 'finish',
    header: 'Finish',
    width: 11.5,
    cell: (row) => {
      const { moved, dates } = finishChange(row);
      return <TwoLines first={moved} second={dates} />;
    },
  },
];

/** The most changes shown at a time; the rest are a scroll away. */
const CHANGES_IN_VIEW = 5;

interface ResultProps {
  state: Extract<ComparisonState, { kind: 'done' }>;
  onRemove: () => void;
}

function Result({ state, onRemove }: ResultProps) {
  const { summary } = state;
  const id = useId();
  const said = useRef<HTMLDivElement>(null);

  // The button that asked for the file is gone. What came of it has the focus, and is read out for that.
  useEffect(() => {
    if (document.activeElement === document.body) said.current?.focus({ preventScroll: true });
  }, []);
  // Read for its own sake: the rows of the table are not a signal, and this says that more have arrived.
  void changesArrived.value;

  /** Choosing a change shows the activity in the schedule; one that was deleted is not there to show. */
  const show = (index: number): void => {
    const outlineIndex = changeAt(index)?.outlineIndex ?? null;
    if (outlineIndex !== null) void reveal(outlineIndex, true);
  };

  const order = orderSentence(summary);
  const unrelated = unrelatedSentence(summary);

  return (
    <>
      <div class="xer-versions">
        <p class="side-note">
          <DatedText text={versionSentence('Earlier', state.earlierName, summary.earlier)} />
        </p>
        <p class="side-note">
          <DatedText text={versionSentence('Later', state.laterName, summary.later)} />
        </p>
      </div>
      <div ref={said} class="xer-summary" id={id} role="group" tabIndex={-1} aria-label="What has changed" aria-describedby={id}>
        {state.swapped && <p>The file you added is the later version, so it is now the schedule on show.</p>}
        {order !== null && <p>{order}</p>}
        {unrelated !== null && <p>{unrelated}</p>}
        <p>
          <DatedText text={finishSentence(summary)} />
        </p>
        <p>{slippedSentence(summary)}</p>
        <p>{addedDeletedSentence(summary)}</p>
      </div>
      {summary.changeCount > 0 && (
        <>
          <div class="fitted-table xer-changes">
            <DataGrid
              label="Activities whose finish moved, the largest slip first"
              columns={CHANGE_COLUMNS}
              rowCount={summary.changeCount}
              rowsInView={CHANGES_IN_VIEW}
              row={changeAt}
              onRange={showChanges}
              onSelect={show}
            />
          </div>
          <p class="side-note">
            The largest slip comes first, counted in calendar days. Choose a row to see the activity. In the chart, the
            earlier version is the pale bar under each bar.
          </p>
        </>
      )}
      <Button size="sm" onClick={onRemove}>
        Remove the comparison
      </Button>
    </>
  );
}

export interface CompareSectionProps {
  /** Said in the unlock panel: what is free and what a plan covers. */
  unlockPrompt: string;
}

/**
 * Compares the open schedule with another version of it. With a licence the visitor adds the
 * other file; the section then says in sentences how far the finish moved, and lists the
 * activities whose finish moved.
 */
export function CompareSection({ unlockPrompt }: CompareSectionProps) {
  const state = comparison.value;
  const { unlocked } = useLicence('xer');
  const section = useRef<HTMLElement>(null);

  return (
    <section ref={section} class="side-section">
      <div class="side-head">
        <h3>Compare</h3>
        {!unlocked && <LockBadge />}
      </div>
      {state.kind === 'done' ? (
        <Result
          state={state}
          onRemove={() => {
            clearComparison();
            focusNext(() => section.current?.querySelector<HTMLElement>('.dropzone button'));
          }}
        />
      ) : (
        <>
          <p class="side-note">
            Add the other version of this schedule, such as last month’s update, to see how far the finish moved and
            which activities slipped.
          </p>
          {unlocked ? (
            <Dropzone
              layout="compact"
              accept={ACCEPT}
              prompt="The other version, as an .xer file"
              buttonLabel="Add the other version"
              busy={state.kind === 'reading'}
              onFiles={(files, unreadable) => void compareFiles(files, unreadable)}
            />
          ) : (
            <Button size="sm" icon="plus" onClick={() => askToUnlock('compare')}>
              Add the other version
            </Button>
          )}
          <UnlockSlot control="compare" text={unlockPrompt} />
          <p class="side-note" role="status">
            {state.kind === 'reading' ? `Reading ${state.fileName}` : ''}
          </p>
          {state.kind === 'none' && state.failure !== undefined && (
            <ProblemNotice problem={state.failure} />
          )}
        </>
      )}
    </section>
  );
}
