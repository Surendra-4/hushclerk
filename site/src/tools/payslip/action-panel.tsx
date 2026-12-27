import { useEffect, useRef } from 'preact/hooks';
import { firstControl } from '../../ui/first-control';
import { focusPending } from '../../ui/focus-next';
import { counted, formatCount } from '../../ui/format-count';
import { MainAction, RunningAction } from '../../ui/main-action';
import { DownloadedNotice, Outcome } from '../../ui/outcome';
import { ProblemNotice } from '../../ui/problem-notice';
import { PDF_STEP } from './pdf-step';
import type { Blocker, SplitPlan } from './plan';
import {
  activity,
  cancel,
  download,
  employeeList,
  employees,
  findPayslips,
  label,
  licensed,
  list,
  pdfReady,
  pdfs,
  periodsOpen,
  plan,
  problem,
  readingPdfs,
  result,
  review,
  split,
  wantsPasswords,
} from './store';
import type { Activity } from './store';
import { leftOutSentence, progressCount, writtenSentence } from './words';

/** Why "Find payslips" cannot be pressed yet, or undefined when it can. */
function notReadyToFind(): string | undefined {
  if (readingPdfs.value) return `The ${pdfs.value.length === 1 ? 'PDF is' : 'PDFs are'} still being read.`;
  if (!pdfReady.value) return 'Add a payroll PDF that can be read first.';
  if (periodsOpen.value) return 'The PDFs are for different pay periods. Choose one in step 1 first.';
  const added = list.value;
  if (added === null) return 'Add the employee list first.';
  if (added.sheets === null) {
    return added.failure === null ? 'The list is still being read.' : 'Add an employee list that can be read first.';
  }
  if (employeeList.value === null) return 'Say which column of the list holds the name or the employee ID first.';
  return employees.value.length === 0 ? 'The list has no employees in it.' : undefined;
}

/** What stands in the way of the split, as a sentence that says where to put it right. */
function blockerSentence(blocker: Blocker, current: SplitPlan): string {
  const waiting = review.value?.undecided.length ?? 0;
  switch (blocker) {
    case 'undecided-pages':
      return `${counted(waiting, 'page still belongs', 'pages still belong')} to no one. Decide who gets ${waiting === 1 ? 'it' : 'them'} in step 3.`;
    case 'no-payslips':
      return 'No payslip was found, so there is nothing to split.';
    case 'file-name':
      // The field says what is wrong, and says it anew with each letter. This line is read out when it changes, so it does not.
      return 'Correct the file name pattern under File names.';
    case 'password-column':
      return 'Choose the column that holds the passwords.';
    case 'missing-passwords':
      return `${counted(current.withoutPassword.length, 'employee has', 'employees have')} no password. See Passwords.`;
    case 'unusable-passwords':
      return `${counted(current.unusablePassword.length, 'password')} cannot be used. See Passwords.`;
  }
}

/** What pressing "Split and download" will write. */
function readySentence(current: SplitPlan): string {
  const count = current.naming.names.length;
  const payslips = `${counted(count, 'payslip')} will be written`;
  const locked = current.locked.length;
  if (locked === count) return `${payslips}, each locked with its employee’s password.`;
  if (locked > 0) {
    return `${payslips}: ${formatCount(locked)} locked, ${formatCount(count - locked)} unlocked on purpose.`;
  }
  return wantsPasswords.value && !licensed.value
    ? `${payslips} without passwords: locking them needs a paid plan.`
    : `${payslips}, one PDF for each employee.`;
}

function Running({ running }: { running: Activity }) {
  const label = running.name === 'writing' ? 'Writing' : running.again === true ? 'Checking what was found' : 'Finding payslips';
  return (
    <RunningAction
      label={label}
      value={running.done}
      max={running.total}
      count={progressCount(running.done, running.total, running.unit)}
      onCancel={cancel}
    />
  );
}

/**
 * What went wrong with the last piece of work, at the end of the settings. It is an alert, and stands by itself:
 * in a place that is read out as well it would be said twice.
 */
export function SplitFailure() {
  const failure = problem.value;
  if (failure === null) return null;
  return (
    <Outcome key="failure">
      <ProblemNotice problem={failure} />
    </Outcome>
  );
}

/** How the last split ended, at the end of the settings: the ZIP and what it holds. */
export function SplitOutcome() {
  const done = result.value;
  if (problem.value !== null || done === null) return null;
  const { files, missingPassword, unusablePassword, annotationsDropped } = done.built;
  const leftOut = [...missingPassword, ...unusablePassword].sort((a, b) => a - b);
  const sentences = [
    writtenSentence(files, done.lockingAsked),
    leftOut.length > 0 ? leftOutSentence(leftOut.map(label)) : '',
    annotationsDropped
      ? 'Links and form fields on the pages are not carried over: each payslip keeps what is printed on its pages.'
      : '',
  ];
  return (
    <Outcome key="done">
      <DownloadedNotice
        fileName={done.zipName}
        whole={leftOut.length === 0}
        text={sentences.filter((sentence) => sentence !== '').join(' ')}
        onAgain={download}
      />
    </Outcome>
  );
}

function ToSplit({ current }: { current: SplitPlan }) {
  const blocker = current.blockers.at(0);
  return (
    <MainAction
      icon="download"
      label="Split and download"
      note={blocker === undefined ? readySentence(current) : blockerSentence(blocker, current)}
      disabled={blocker !== undefined}
      onPress={() => void split()}
    />
  );
}

function ToFind() {
  const reason = notReadyToFind();
  return (
    <MainAction
      icon="search"
      label="Find payslips"
      note={reason ?? 'This shows who gets which pages. Nothing is written yet.'}
      disabled={reason !== undefined}
      onPress={() => void findPayslips()}
    />
  );
}

/**
 * After a split that left no PDF to go on with, the button here cannot be pressed: the keys go to what the first
 * step says of the file, or where that says nothing, to what adds one.
 */
function goToRefused(): void {
  const step = document.getElementById(PDF_STEP);
  const notice = step?.querySelector<HTMLElement>('[data-fault] .notice');
  if (notice === null || notice === undefined) {
    firstControl(step?.querySelector('.workspace-actions') ?? null)?.focus();
    return;
  }
  notice.tabIndex = -1;
  notice.focus();
}

/**
 * The one action that is due, pinned under the settings: find the payslips, then split and
 * download, with the progress of whatever is running in between.
 */
export function ActionPanel() {
  const panel = useRef<HTMLDivElement>(null);
  const active = activity.value;
  // Reading the PDFs shows its progress in the first step, where the files are.
  const running = active !== null && active.name !== 'reading' ? active : null;
  const current = plan.value;
  const step = running?.name ?? (current !== null ? 'split' : 'find');

  // A step takes the button that was pressed away with it. The keys then go on with the next step's first button,
  // if it was a button here that they were on. A cross in the first step takes a step back as well, and whoever
  // pressed that goes on there.
  const drawn = useRef(step);
  const hadKeys = useRef(false);
  if (drawn.current !== step) {
    drawn.current = step;
    // Asked here, while the buttons of the step before still stand.
    hadKeys.current ||= panel.current?.contains(document.activeElement) === true;
  }
  const pressedHere = useRef(false);
  useEffect(() => {
    const note = ({ target }: Event): void => {
      pressedHere.current = target instanceof Node && panel.current?.contains(target) === true;
    };
    document.addEventListener('click', note, true);
    return () => document.removeEventListener('click', note, true);
  }, []);
  const lastStep = useRef(step);
  useEffect(() => {
    const had = hadKeys.current;
    hadKeys.current = false;
    if (lastStep.current === step) return;
    lastStep.current = step;
    const focused = document.activeElement;
    const nowhere = focused === null || focused === document.body;
    // Safari gives a button no focus for a click, so what was pressed last counts as well.
    const ours = had || (nowhere && pressedHere.current);
    // Unless the visitor has meanwhile put the focus somewhere else on the page.
    if (!ours || focusPending() || (!nowhere && panel.current?.contains(focused) !== true)) return;
    const next = firstControl(panel.current);
    if (next !== undefined) next.focus({ preventScroll: true });
    else if (problem.value !== null && !pdfReady.value) goToRefused();
  }, [step]);

  return (
    <div ref={panel} class="side-actions">
      {running !== null ? <Running running={running} /> : current !== null ? <ToSplit current={current} /> : <ToFind />}
    </div>
  );
}
