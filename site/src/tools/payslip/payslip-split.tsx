import { useEffect, useRef } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Dropzone } from '../../ui/dropzone';
import type { FilesHandler } from '../../ui/dropzone';
import { hasAcceptedType } from '../../ui/intake';
import { useLicence } from '../../ui/licence-store';
import { Notice } from '../../ui/notice';
import { PageDropTarget } from '../../ui/page-drop-target';
import { setToolStage } from '../../ui/tool-stage';
import { ActionPanel } from './action-panel';
import { FileNamesPanel } from './file-names-panel';
import { ListStep } from './list-step';
import { PasswordsPanel } from './passwords-panel';
import { PdfStep } from './pdf-step';
import { ReviewStep } from './review-step';
import { activity, addFiles, intakeNote, licensed, LIST_TYPES, mountStore, pdf, PDF_TYPES, startOver } from './store';
import './payslip.css';

export interface PayslipSplitProps {
  /** What to add, said on the drop panel. */
  prompt: string;
  /** Said where the free part ends. */
  unlockPrompt: string;
}

const BOTH_TYPES = [...PDF_TYPES, ...LIST_TYPES];

/**
 * The PayslipSplit screen. It opens as a drop panel for the payroll PDF; with the PDF in, it is a
 * workspace: three steps one under the other on one side (the PDF, the employee list, the split to
 * check), and on the other the file names, the passwords and the one action that is due.
 */
export function PayslipSplit({ prompt, unlockPrompt }: PayslipSplitProps) {
  const root = useRef<HTMLDivElement>(null);
  const { unlocked } = useLicence('payslip');
  const working = pdf.value !== null;

  useEffect(() => mountStore(), []);
  useEffect(() => {
    licensed.value = unlocked;
  }, [unlocked]);

  const take: FilesHandler = (offered, unread) => {
    if (working || !offered.some(({ file }) => hasAcceptedType(file.name, PDF_TYPES))) {
      addFiles(offered, unread);
      return;
    }
    void setToolStage('working', () => addFiles(offered, unread)).then(() => {
      root.current?.querySelector<HTMLElement>('.workspace-bar h2')?.focus({ preventScroll: true });
    });
  };

  const reset = (): void => {
    void setToolStage('empty', startOver).then(() => {
      root.current?.querySelector<HTMLElement>('.dropzone button')?.focus();
    });
  };

  if (!working) {
    return (
      <div ref={root} class="tool-start">
        <Dropzone layout="hero" accept={PDF_TYPES} prompt={prompt} onFiles={take} />
        {intakeNote.value !== null && <Notice tone="warning">{intakeNote.value}</Notice>}
      </div>
    );
  }

  // While payslips are being found or written, what they are made from stays as it is.
  const busy = activity.value !== null && activity.value.name !== 'reading';

  return (
    <div ref={root} class="workspace">
      <PageDropTarget accept={BOTH_TYPES} label="Drop the payroll PDF or the employee list" onFiles={take} />
      <section class="workspace-main" aria-label="The steps of the split">
        <div class="workspace-bar">
          <h2 tabIndex={-1}>Split by employee</h2>
          <Button class="payslip-start-over" variant="ghost" size="sm" icon="refresh" onClick={reset}>
            Start over
          </Button>
        </div>
        {intakeNote.value !== null && (
          <div class="payslip-intake">
            <Notice tone="warning">{intakeNote.value}</Notice>
          </div>
        )}
        <fieldset class="payslip-steps" disabled={busy}>
          <PdfStep />
          <ListStep />
          <ReviewStep />
        </fieldset>
      </section>
      <aside class="workspace-side" aria-label="File names, passwords and the download">
        <div class="side-scroll">
          <fieldset class="payslip-settings" disabled={busy}>
            <FileNamesPanel />
            <PasswordsPanel unlockPrompt={unlockPrompt} />
          </fieldset>
        </div>
        <div class="side-actions">
          <ActionPanel />
        </div>
      </aside>
    </div>
  );
}
