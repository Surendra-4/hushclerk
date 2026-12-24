import { useEffect, useRef } from 'preact/hooks';
import { Button } from '../../ui/button';
import { counted, formatCount } from '../../ui/format-count';
import { Notice } from '../../ui/notice';
import { Progress } from '../../ui/progress';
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
  pdf,
  pdfReady,
  plan,
  problem,
  result,
  review,
  split,
  wantsPasswords,
} from './store';
import type { Activity, Finished } from './store';
import { listed, progressCount, writtenSentence } from './words';

/** Why "Find payslips" cannot be pressed yet, or undefined when it can. */
function notReadyToFind(): string | undefined {
  const file = pdf.value;
  if (!pdfReady.value) {
    return file !== null && file.facts === null && file.failure === null
      ? 'The PDF is still being read.'
      : 'Add a payroll PDF that can be read first.';
  }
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
      return `${counted(waiting, 'page still belongs', 'pages still belong')} to no one. Decide ${waiting === 1 ? 'it' : 'them'} in step 3.`;
    case 'no-payslips':
      return 'No payslip was found, so there is nothing to split.';
    case 'file-name':
      return 'The pattern for the file names needs putting right.';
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
  const finding = running.name === 'finding';
  return (
    <>
      <div aria-live="polite">
        <Progress
          label={finding ? 'Finding payslips' : 'Writing'}
          value={running.done}
          max={Math.max(running.total, 1)}
          count={progressCount(running.done, running.total, finding ? 'page' : 'payslip')}
        />
      </div>
      <Button block onClick={cancel}>
        Cancel
      </Button>
    </>
  );
}

function Done({ done }: { done: Finished }) {
  const { files, missingPassword, unusablePassword, annotationsDropped } = done.built;
  const heldBack = [...missingPassword, ...unusablePassword].sort((a, b) => a - b);
  return (
    <>
      <p class="payslip-done" role="status">
        {writtenSentence(files, done.lockingAsked)}
      </p>
      <Button variant="primary" size="lg" block icon="download" onClick={download}>
        Download ZIP
      </Button>
      <p class="side-note">
        The download starts by itself. The ZIP holds one PDF for each employee and a summary sheet that lists them.
      </p>
      {heldBack.length > 0 && (
        <Notice tone="warning" title={`${counted(heldBack.length, 'payslip was', 'payslips were')} held back`}>
          <p>
            The list has no password that can be used for {listed(heldBack.map(label))}, so no file was written for{' '}
            {heldBack.length === 1 ? 'this employee' : 'them'}.
          </p>
        </Notice>
      )}
      {annotationsDropped && (
        <p class="side-note">
          Links and form fields on the pages are not carried into the payslips. Each one keeps what is printed on its
          pages.
        </p>
      )}
    </>
  );
}

function ToSplit({ current }: { current: SplitPlan }) {
  const blocker = current.blockers.at(0);
  return (
    <>
      <Button
        variant="primary"
        size="lg"
        block
        icon="download"
        disabled={blocker !== undefined}
        aria-describedby="payslip-split-note"
        onClick={() => void split()}
      >
        Split and download
      </Button>
      <p class="side-note" id="payslip-split-note" role="status">
        {blocker === undefined ? readySentence(current) : blockerSentence(blocker, current)}
      </p>
    </>
  );
}

function ToFind() {
  const reason = notReadyToFind();
  return (
    <>
      <Button
        variant="primary"
        size="lg"
        block
        icon="search"
        disabled={reason !== undefined}
        aria-describedby="payslip-find-note"
        onClick={() => void findPayslips()}
      >
        Find payslips
      </Button>
      <p class="side-note" id="payslip-find-note">
        {reason ?? 'This shows who gets which pages. Nothing is written yet.'}
      </p>
    </>
  );
}

/**
 * The one action that is due, pinned under the settings: find the payslips, then split and
 * download, then the download itself, with the progress of whatever is running in between.
 */
export function ActionPanel() {
  const panel = useRef<HTMLDivElement>(null);
  const active = activity.value;
  // Reading the PDF shows its progress in the first step, where the file is.
  const running = active !== null && active.name !== 'reading' ? active : null;
  const done = result.value;
  const current = plan.value;
  const step = running?.name ?? (done !== null ? 'done' : current !== null ? 'split' : 'find');

  // A step takes the button that was pressed away with it. The focus then goes to the next
  // step's first button, unless the visitor has meanwhile put it somewhere else on the page.
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && panel.current?.contains(focused) !== true) return;
    panel.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [step]);

  return (
    <div ref={panel} class="payslip-action">
      {problem.value !== null && <Notice tone="danger">{problem.value}</Notice>}
      {running !== null ? (
        <Running running={running} />
      ) : done !== null ? (
        <Done done={done} />
      ) : current !== null ? (
        <ToSplit current={current} />
      ) : (
        <ToFind />
      )}
    </div>
  );
}
