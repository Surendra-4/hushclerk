import { formatBytes } from '@odt/app-kit';
import { useEffect, useRef } from 'preact/hooks';
import { Dropzone, Icon, Notice, PageDropTarget, Progress, Spinner } from '../../ui';
import type { SkippedFile } from './engine/open-files';
import { KINDS } from './kinds';
import type { MailStore, Stage } from './store';
import { leftOutReason, openingStep } from './words';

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

/** The panel while files are opened: which, how large, how far along, and a way out. */
function Opening({ store, stage }: OpeningProps) {
  const { source, step } = stage;
  const { label, count } = openingStep(step);
  return (
    <div class="dropzone" data-layout="hero" aria-busy="true">
      <Icon name="mail" size={32} />
      <h2 class="dropzone-title">{source.name}</h2>
      <p class="dropzone-size">{formatBytes(source.size)}</p>
      <p class="sr-only" role="status">
        Opening {source.name}
      </p>
      {step !== null && step.total !== null && step.unit === 'bytes' ? (
        <Progress label={label} value={step.done} max={Math.max(step.total, 1)} count={count} />
      ) : (
        <p class="mail-panel-step">
          <Spinner />
          {label}
        </p>
      )}
      <button type="button" class="on-accent-link" onClick={store.giveUp}>
        Cancel
      </button>
    </div>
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
  const panel = useRef<HTMLDivElement>(null);
  const before = useRef(stage.kind);

  // Back at the start after an opening was given up or failed: the button that adds files is where to go on.
  useEffect(() => {
    if (stage.kind === 'empty' && before.current !== 'empty') panel.current?.querySelector('button')?.focus();
    before.current = stage.kind;
  }, [stage.kind]);

  return (
    <div ref={panel} class="tool-start">
      {stage.kind === 'empty' && stage.problem !== undefined && (
        <Notice tone="danger" title={stage.problem.message}>
          <p>{stage.problem.advice}</p>
          {stage.leftOut.length > 0 && <LeftOut files={stage.leftOut} />}
        </Notice>
      )}
      {stage.kind === 'empty' && (
        <Dropzone
          layout="hero"
          accept={kind.accept}
          multiple={kind.multiple}
          folders={kind.folders}
          prompt={prompt}
          onFiles={store.takeFiles}
        />
      )}
      {stage.kind === 'opening' && <Opening store={store} stage={stage} />}
      {/* Files dropped anywhere while others are being opened take their place. */}
      {stage.kind === 'opening' && <PageDropTarget accept={kind.accept} label={kind.dropLabel} onFiles={store.takeFiles} />}
    </div>
  );
}
