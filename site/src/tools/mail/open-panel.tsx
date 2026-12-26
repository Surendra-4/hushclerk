import { Dropzone, OpeningPanel, PageDropTarget, ProblemNotice, ToolStart } from '../../ui';
import type { SkippedFile } from './engine/open-files';
import { KINDS } from './kinds';
import type { MailStore, Stage } from './store';
import { leftOutReason, openingStep, sampleFor } from './words';

interface LeftOutProps {
  files: readonly SkippedFile[];
}

/** The files that were added and could not be read, each with its reason. */
export function LeftOut({ files }: LeftOutProps) {
  return (
    <ul class="mail-left-out">
      {files.map((file) => (
        <li key={file.path}>
          <span class="mail-left-out-name">{file.path}</span>: {leftOutReason(file.code)}
        </li>
      ))}
    </ul>
  );
}

interface OpeningProps {
  store: MailStore;
  stage: Extract<Stage, { kind: 'opening' }>;
}

/** The panel while files are opened. How far along it is shows only while bytes are counted against a known total. */
function Opening({ store, stage }: OpeningProps) {
  const { source, step } = stage;
  const { label, count } = openingStep(step);
  const measured = step !== null && step.total !== null && step.unit === 'bytes';
  return (
    <OpeningPanel
      icon="mail"
      name={source.name}
      size={source.size}
      step={label}
      progress={measured ? { value: step.done, max: Math.max(step.total ?? 0, 1), count } : undefined}
      onCancel={store.giveUp}
    />
  );
}

export interface OpenPanelProps {
  store: MailStore;
  stage: Exclude<Stage, { kind: 'open' }>;
  /** Names what the page takes. From the page's copy. */
  prompt: string;
}

/**
 * The hero panel in its two states: waiting for files, with the reason when what was added last
 * did not open, and opening them.
 */
export function OpenPanel({ store, stage, prompt }: OpenPanelProps) {
  const kind = KINDS[store.kind];
  return (
    <ToolStart
      waiting={stage.kind === 'empty'}
      notice={
        stage.kind === 'empty' &&
        stage.problem !== undefined && (
          <ProblemNotice problem={stage.problem}>
            {stage.leftOut.length > 0 && <LeftOut files={stage.leftOut} />}
          </ProblemNotice>
        )
      }
    >
      {stage.kind === 'empty' && (
        <Dropzone
          layout="hero"
          accept={kind.accept}
          multiple={kind.multiple}
          folders={kind.folders}
          prompt={prompt}
          sample={sampleFor(kind.accept)}
          onFiles={store.takeFiles}
        />
      )}
      {stage.kind === 'opening' && <Opening store={store} stage={stage} />}
      {/* Files dropped anywhere while others are being opened take their place. */}
      {stage.kind === 'opening' && <PageDropTarget accept={kind.accept} label={kind.dropLabel} onFiles={store.takeFiles} />}
    </ToolStart>
  );
}
