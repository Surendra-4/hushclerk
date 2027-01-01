import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Dropzone } from '../../ui/dropzone';
import type { FilesHandler } from '../../ui/dropzone';
import { hasAcceptedType } from '../../ui/intake';
import { useLicence } from '../../ui/licence-store';
import { LiveArea } from '../../ui/live-area';
import { Notice } from '../../ui/notice';
import { OutcomeArea } from '../../ui/outcome';
import { PageDropTarget } from '../../ui/page-drop-target';
import { ProblemNotice } from '../../ui/problem-notice';
import { lateFocus } from '../../ui/late-focus';
import { setToolStage } from '../../ui/tool-stage';
import { ToolStart } from '../../ui/tool-start';
import { WorkspaceBar } from '../../ui/workspace-bar';
import { ActionPanel, SplitFailure, SplitOutcome } from './action-panel';
import { FileNamesPanel } from './file-names-panel';
import { ListStep, UnusedList } from './list-step';
import { PasswordsPanel } from './passwords-panel';
import { PdfStep, PdfWords } from './pdf-step';
import { ReviewStep } from './review-step';
import {
  activity,
  addFiles,
  employeeList,
  expectSample,
  findPayslips,
  intakeNotes,
  licensed,
  list,
  LIST_TYPES,
  mountStore,
  PDF_TYPES,
  pdfReady,
  pdfs,
  periodsOpen,
  readingPdfs,
  startOver,
} from './store';
import { listFailureFirst, listFirst, SAMPLE } from './words';
import './payslip.css';

export interface PayslipSplitProps {
  /** What to add, said on the drop panel. */
  prompt: string;
  /** Said where the free part ends. */
  unlockPrompt: string;
}

const BOTH_TYPES = [...PDF_TYPES, ...LIST_TYPES];

/** Over the opening panel, an employee list that came before the PDFs: that it is kept, or why it cannot be used. */
function ListFirst() {
  const added = list.value;
  const kept = added !== null && added.sheets !== null ? listFirst(added.file.name) : null;
  return (
    <>
      <LiveArea class="payslip-told">
        {kept !== null && (
          <Notice title={kept.message}>
            <p>{kept.advice}</p>
          </Notice>
        )}
      </LiveArea>
      {added !== null && added.failure !== null && <ProblemNotice problem={listFailureFirst(added.failure)} />}
      <UnusedList />
    </>
  );
}

/**
 * The PayslipSplit screen. It opens as a drop panel for the payroll PDFs; with one in, it is a
 * workspace: three steps one under the other on one side (the PDFs, the employee list, the split to
 * check), and on the other the file names, the passwords and the one action that is due.
 */
export function PayslipSplit({ prompt, unlockPrompt }: PayslipSplitProps) {
  const workspace = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  /** The two files of the sample, from their arrival until the payslips in them are looked for. */
  const sample = useRef<readonly File[]>([]);
  const { unlocked } = useLicence('payslip');
  const working = pdfs.value.length > 0;

  // As the panel is drawn and not after: it takes files from then on, and there has to be an engine to read them.
  useLayoutEffect(() => mountStore(), []);
  // The sample can give way to nothing but a list of the visitor's own: the tool is then back at its opening panel,
  // as after "Start over", which changes the stage itself.
  const wasWorking = useRef(false);
  if (working) wasWorking.current = true;
  else if (wasWorking.current) returning.current = true;
  useEffect(() => {
    if (!working && document.querySelector('[data-tool-hero]')?.getAttribute('data-state') === 'working') {
      void setToolStage('empty', () => {});
    }
  }, [working]);
  useEffect(() => {
    licensed.value = unlocked;
  }, [unlocked]);

  // The sample is there to show who gets which pages, so its payslips are found as if "Find payslips"
  // had been pressed. A payroll of the visitor's own waits for them to look over the list first, and so
  // does one of the two files with something else in place of the other.
  const payroll = pdfs.value;
  const roster = list.value?.file;
  const readyToFind = pdfReady.value && !readingPdfs.value && !periodsOpen.value && employeeList.value !== null;
  useEffect(() => {
    const ofSample = [...payroll.map(({ file }) => file), roster].every((file) => file !== undefined && sample.current.includes(file));
    if (!readyToFind || !ofSample) return;
    sample.current = [];
    void findPayslips();
  }, [readyToFind, payroll, roster]);

  const take: FilesHandler = (offered, unread) => {
    if (working || !offered.some(({ file }) => hasAcceptedType(file.name, PDF_TYPES))) {
      addFiles(offered, unread);
      return;
    }
    const mayFocus = lateFocus();
    void setToolStage('working', () => addFiles(offered, unread)).then(() => {
      if (mayFocus()) workspace.current?.querySelector<HTMLElement>('.workspace-bar h2')?.focus({ preventScroll: true });
    });
  };

  const reset = (): void => {
    returning.current = true;
    void setToolStage('empty', startOver);
  };

  // What is said of the PDFs stands before the opening panel and the workspace alike: one place, drawn long
  // before there are PDFs, that stays as the one gives way to the other.
  if (!working) {
    return (
      <>
        <PdfWords />
        <ToolStart
          waiting
          returning={returning.current}
          notice={
            <>
              {intakeNotes.value.map((problem) => (
                <ProblemNotice key={problem.message} problem={problem} />
              ))}
              <ListFirst />
            </>
          }
        >
          <Dropzone
            layout="hero"
            accept={PDF_TYPES}
            multiple
            folders
            prompt={prompt}
            sample={{
              ...SAMPLE,
              onArrive: (files) => {
                sample.current = files;
                expectSample(files);
              },
            }}
            onFiles={take}
          />
        </ToolStart>
      </>
    );
  }

  // While payslips are being found or written, what they are made from stays as it is.
  const busy = activity.value !== null && activity.value.name !== 'reading';

  return (
    <>
      <PdfWords />
      <div ref={workspace} class="workspace">
        <PageDropTarget accept={BOTH_TYPES} label="Drop payroll PDFs or the employee list" onFiles={take} />
        <section class="workspace-main" aria-label="The steps of the split">
          <WorkspaceBar title="Split by employee">
            <Button variant="ghost" size="sm" icon="refresh" onClick={reset}>
              Start over
            </Button>
          </WorkspaceBar>
          <LiveArea class={intakeNotes.value.length > 0 ? 'workspace-note' : undefined}>
            {intakeNotes.value.map((problem) => (
              <ProblemNotice key={problem.message} tone="warning" problem={problem} />
            ))}
          </LiveArea>
          <fieldset class="payslip-steps" disabled={busy}>
            <PdfStep />
            <ListStep />
            <ReviewStep />
          </fieldset>
        </section>
        <aside class="workspace-side" aria-label="File names, passwords and the download">
          <div class="side-scroll">
            <fieldset class="side-settings" disabled={busy}>
              <FileNamesPanel />
              <PasswordsPanel unlockPrompt={unlockPrompt} />
            </fieldset>
            <SplitFailure />
            <OutcomeArea>
              <SplitOutcome />
            </OutcomeArea>
          </div>
          <ActionPanel />
        </aside>
      </div>
    </>
  );
}
