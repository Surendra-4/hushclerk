import { formatBytes, pickFiles } from '@odt/app-kit';
import { Fragment } from 'preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/button';
import { firstControl } from '../../ui/first-control';
import { focusNext } from '../../ui/focus-next';
import { counted, formatCount } from '../../ui/format-count';
import { Icon } from '../../ui/icon';
import { LiveArea } from '../../ui/live-area';
import { MenuButton } from '../../ui/menu-button';
import { Notice } from '../../ui/notice';
import { ProblemNotice } from '../../ui/problem-notice';
import type { AddedPdf, UsedPdf } from './pdfs';
import { StepFile } from './step-file';
import { Step } from './step';
import {
  acceptPeriods,
  activity,
  addFiles,
  job,
  keepPeriod,
  otherPeriods,
  pdfReady,
  PDF_TYPES,
  pdfs,
  periodsOpen,
  readingPdfs,
  takeOut,
} from './store';
import {
  copiesProblem,
  copySentence,
  faultyPdfs,
  otherPeriodsGone,
  pagesByFile,
  periodGroup,
  periodName,
  periodsProblem,
  progressCount,
  readingLabel,
  readSentence,
  scannedPages,
} from './words';
import type { PdfFault } from './words';

/** The first step in the page, for who sends the keys there. */
export const PDF_STEP = 'payslip-pdfs';

/** Every way a PDF can be of no use, in the order their notices stand: each has a place of its own. */
const FAULTS = Object.keys({
  'changed-file': null,
  'not-pdf': null,
  damaged: null,
  'password-protected': null,
  unsupported: null,
  scan: null,
  empty: null,
  'no-pages': null,
  'not-started': null,
  unreadable: null,
} satisfies Record<PdfFault, null>) as PdfFault[];

/** A job of up to this many PDFs shows their names at once. A longer list is folded away under its count. */
const FEW = 6;
/** Of so many different months a button is offered for the first few, which are those of most files. The others have theirs in the fold. */
const PERIODS_OFFERED = 3;
/** A sentence names this many at the most. */
const NAMED_AT_MOST = 3;

const sizeOf = (files: readonly AddedPdf[]): number => files.reduce((sum, { file }) => sum + file.size, 0);

/** The PDFs of a job of several by name, each with its pages and the way to take it out. */
function FileList({ files }: { files: readonly UsedPdf[] }) {
  const list = useRef<HTMLUListElement>(null);

  const remove = (id: number, index: number): void => {
    const step = list.current?.closest('section');
    takeOut([id]);
    // The button that was pressed is gone with its file. The next file's is where to go on, or the one that adds more.
    focusNext(() => {
      const buttons = list.current?.querySelectorAll<HTMLElement>('button') ?? [];
      return buttons[Math.min(index, buttons.length - 1)] ?? firstControl(step?.querySelector('.workspace-actions') ?? null);
    });
  };

  return (
    <details class="fold payslip-files" open={files.length <= FEW}>
      <summary>
        Files in this job
        <Icon name="chevron-down" />
      </summary>
      <ul ref={list} class="scroll" aria-label="The PDFs of this job">
        {files.map(({ id, name, path, reading }, index) => (
          <li key={id}>
            <span class="file-name" title={path}>
              {name}
            </span>
            <span class="payslip-files-pages">{counted(reading.texts.length, 'page')}</span>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              icon="x"
              aria-label={`Take ${name} out`}
              title="Take out"
              onClick={() => remove(id, index)}
            />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** All of what a notice is about, folded away, where there is more of it than its title names. */
function AllOfThem({ summary, items }: { summary: string; items: readonly ComponentChildren[] }) {
  if (items.length <= NAMED_AT_MOST) return null;
  return (
    <details class="fold payslip-all">
      <summary>
        {summary}
        <Icon name="chevron-down" />
      </summary>
      <ul class="scroll" tabIndex={0} aria-label={summary}>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

/** For a button in a notice that goes with the notice: the next notice's button is where to go on, or the one that adds more. */
function goOnInStep({ currentTarget }: { currentTarget: Element }): void {
  const step = currentTarget.closest('section');
  focusNext(
    () =>
      step?.querySelector<HTMLElement>('.notice-actions button') ??
      firstControl(step?.querySelector('.workspace-actions') ?? null),
  );
}

/** One of the answers to that: keeps the files of the period at `index`. */
function KeepPeriod({ index }: { index: number }) {
  return (
    <Button
      size="sm"
      onClick={(event) => {
        goOnInStep(event);
        keepPeriod(index);
      }}
    >
      Keep only {periodName(job.value.periods[index].period)}
    </Button>
  );
}

/** Asks which pay period to go on with, where the PDFs are for several. */
function Periods() {
  const { periods } = job.value;
  const { message, advice } = periodsProblem(periods);
  return (
    <Notice tone="warning" title={message}>
      <p>{advice}</p>
      <AllOfThem
        summary={`All ${periods.length} pay periods`}
        items={periods.map((group, index) => (
          <>
            <span>{periodGroup(group)}</span>
            {index >= PERIODS_OFFERED && <KeepPeriod index={index} />}
          </>
        ))}
      />
      <div class="notice-actions">
        {periods.slice(0, PERIODS_OFFERED).map(({ period }, index) => (
          <KeepPeriod key={period.label} index={index} />
        ))}
        <Button
          size="sm"
          onClick={(event) => {
            goOnInStep(event);
            acceptPeriods();
          }}
        >
          They are all for one period
        </Button>
      </div>
    </Notice>
  );
}

/**
 * Has it read out that PDFs are being read, and what was read. The place comes with the workspace while that is under
 * way already, so it is drawn empty first: a screen reader may pass over one that arrives with its words. An effect
 * can come before the first frame where the page is busy, so the words wait until a frame has been drawn.
 */
function Spoken({ words }: { words: string }) {
  const [said, say] = useState('');
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    const drawn = requestAnimationFrame(() => {
      later = setTimeout(() => say(words));
    });
    return () => {
      cancelAnimationFrame(drawn);
      clearTimeout(later);
    };
  }, [words]);
  return <LiveArea class="sr-only">{said}</LiveArea>;
}

/** Step one: the payroll PDFs, what was found in them, and the ways to add more and to take one out. */
export function PdfStep() {
  const added = pdfs.value;
  const { files, pageCount, textless, copies, faults } = job.value;
  if (added.length === 0) return null;
  const reading = activity.value?.name === 'reading' ? activity.value : null;
  const waiting = readingPdfs.value;
  // What is used, once that is known; until then, and where none can be, what was added.
  const shown = waiting || files.length === 0 ? added : files;
  const size = formatBytes(sizeOf(shown));
  // Of files that none can be used, some may be no PDF at all.
  const title = shown.length === 1 ? shown[0].file.name : counted(shown.length, waiting || files.length > 0 ? 'PDF' : 'file');
  const jobFiles = files.map(({ name, reading: { texts } }) => ({ name, pageCount: texts.length }));
  // Such a file held up a split, and waits here to be added again or left out.
  const isChanged = faults.some(({ fault }) => fault === 'changed-file');
  const unused = copies.length + faults.reduce((sum, { files: same }) => sum + same.length, 0);

  const addMore = async (mode: 'multiple' | 'folder'): Promise<void> => {
    const picked = await pickFiles({ mode, accept: PDF_TYPES.join(',') });
    if (picked.length > 0) addFiles(picked);
  };

  /** What is said of the PDFs that have this fault. That a file changed is said where the split was asked for. */
  const unusable = (fault: PdfFault) => {
    const same = faults.find((group) => group.fault === fault)?.files;
    if (same === undefined) return null;
    return (
      <div data-fault={fault}>
        <ProblemNotice
          tone={files.length > 0 ? 'warning' : 'danger'}
          quiet={fault === 'changed-file'}
          problem={faultyPdfs(fault, same.map(({ name }) => name), files.length)}
        >
          <AllOfThem summary={`All ${same.length} files`} items={same.map(({ name }) => name)} />
          {same.length < added.length && (
            <div class="notice-actions">
              <Button
                size="sm"
                onClick={(event) => {
                  goOnInStep(event);
                  takeOut(same.map(({ id }) => id));
                }}
              >
                {same.length === 1 ? 'Leave it out' : 'Leave them out'}
              </Button>
            </div>
          )}
        </ProblemNotice>
      </div>
    );
  };

  return (
    <Step
      number={1}
      title="Payroll PDFs"
      anchor={PDF_STEP}
      state={pdfReady.value && !waiting && !periodsOpen.value && !isChanged ? 'done' : 'open'}
    >
      <StepFile
        title={title}
        fileName={shown[0].file.name}
        facts={shown === files ? `${size}, ${counted(pageCount, 'page')}` : size}
        moreFacts={shown === files && unused > 0 ? `${counted(unused, 'added file')} not used` : undefined}
        reading={
          waiting
            ? {
                label: readingLabel(added.length),
                value: reading?.done ?? 0,
                max: Math.max(reading?.total ?? 0, 1),
                count:
                  reading === null || reading.total === 0
                    ? undefined
                    : progressCount(reading.done, reading.total, reading.unit),
              }
            : null
        }
      >
        <MenuButton
          label="Add more"
          icon="plus"
          size="sm"
          items={[
            { label: 'Files', icon: 'files', onSelect: () => void addMore('multiple') },
            { label: 'A folder', icon: 'folder', onSelect: () => void addMore('folder') },
          ]}
        />
      </StepFile>
      {files.length > 1 && <FileList files={files} />}
      {/* With no PDF to go on with, each of these is an alert of its own. */}
      {files.length === 0 && FAULTS.map((fault) => <Fragment key={fault}>{unusable(fault)}</Fragment>)}
      {/* Each message has a place of its own that is read out: in one place for all, those that stand would be read with each new one. */}
      <LiveArea>{periodsOpen.value && <Periods />}</LiveArea>
      <LiveArea>
        {otherPeriods.value !== null && <p class="payslip-count">{otherPeriodsGone(otherPeriods.value)}</p>}
      </LiveArea>
      {FAULTS.map((fault) =>
        fault === 'changed-file' ? (
          <Fragment key={fault}>{files.length > 0 && unusable(fault)}</Fragment>
        ) : (
          <LiveArea key={fault}>{files.length > 0 && unusable(fault)}</LiveArea>
        ),
      )}
      <LiveArea>
        {copies.length > 0 && (
          <Notice title={copiesProblem(copies).message}>
            <p>{copiesProblem(copies).advice}</p>
            <AllOfThem summary={`All ${copies.length} copies`} items={copies.map(copySentence)} />
          </Notice>
        )}
      </LiveArea>
      <LiveArea>
        {textless.length > 0 && (
          <ProblemNotice tone="warning" problem={scannedPages(textless, jobFiles)}>
            <AllOfThem summary={`All ${formatCount(textless.length)} pages`} items={pagesByFile(textless, jobFiles)} />
          </ProblemNotice>
        )}
      </LiveArea>
      <Spoken
        words={waiting ? readingLabel(added.length) : files.length === 0 ? '' : readSentence(title, files.length, pageCount)}
      />
    </Step>
  );
}
