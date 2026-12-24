import { canSaveToFolder } from '@odt/app-kit';
import { useEffect, useRef } from 'preact/hooks';
import { freeFileLimit } from '../../content/pricing';
import { Button } from '../../ui/button';
import { Check } from '../../ui/check';
import { counted, formatCount } from '../../ui/format-count';
import { Notice } from '../../ui/notice';
import { Progress, Spinner } from '../../ui/progress';
import { UnlockPanel } from '../../ui/unlock-panel';
import {
  activity,
  awaitingLicence,
  cancel,
  changing,
  downloadZip,
  hasUsableRule,
  includeUnchanged,
  officeFiles,
  preview,
  previewChanges,
  problem,
  replaceAll,
  replaceFirstFiles,
  result,
  savedTo,
  saveInFolder,
  setIncludeUnchanged,
  stale,
  totals,
} from './store';
import type { Activity, Finished } from './store';
import { replacedSentence, willChangeSentence } from './words';

export interface ActionPanelProps {
  /** The page's sentence for where the free part ends. */
  unlockPrompt: string;
}

/** The choice that goes with the download: only what changed, or a whole copy of what was added. */
function IncludeUnchanged() {
  return (
    <Check
      checked={includeUnchanged.value}
      disabled={activity.value !== null}
      onChange={(event) => void setIncludeUnchanged(event.currentTarget.checked)}
    >
      <span class="replace-option">
        Include the unchanged files too
        <small>The ZIP then holds every file you added, so it can replace the whole folder.</small>
      </span>
    </Check>
  );
}

function Running({ running }: { running: Activity }) {
  if (running.name === 'packing') {
    return (
      <p class="replace-status" role="status">
        <Spinner />
        Building the ZIP
      </p>
    );
  }
  return (
    <>
      <div aria-live="polite">
        <Progress
          label={running.name === 'checking' ? 'Checking' : 'Replacing'}
          value={running.done}
          max={running.total}
          count={`${formatCount(running.done)} of ${counted(running.total, 'file')}`}
        />
      </div>
      <Button block onClick={cancel}>
        Cancel
      </Button>
    </>
  );
}

function Done({ done, unlockPrompt }: { done: Finished; unlockPrompt: string }) {
  const changed = done.outputs.size;
  const saved = savedTo.value;
  return (
    <>
      <p class="replace-done" role="status">
        {replacedSentence(done.replacements, changed)}
      </p>
      <IncludeUnchanged />
      <div class="replace-action-buttons">
        <Button variant="primary" size="lg" block icon="download" onClick={downloadZip}>
          Download ZIP
        </Button>
        {canSaveToFolder() && (
          <Button block icon="folder" onClick={() => void saveInFolder()}>
            Save to a folder
          </Button>
        )}
      </div>
      {saved !== null && (
        <p class="side-note" role="status">
          Saved {counted(saved.count, 'file')} to the folder “{saved.folder}”.
        </p>
      )}
      {done.held > 0 && (
        <UnlockPanel
          product="replace"
          title={`${counted(done.held, 'more file')} ${done.held === 1 ? 'has' : 'have'} matches`}
          text={`This download changes the first ${counted(changed, 'file')}. ${unlockPrompt}`}
        />
      )}
    </>
  );
}

function Ready({ unlockPrompt }: { unlockPrompt: string }) {
  const count = changing.value.length;
  if (awaitingLicence.value) {
    return (
      <UnlockPanel
        product="replace"
        title={`This job changes ${counted(count, 'file')}`}
        text={unlockPrompt}
        action={{ label: `Download the first ${counted(freeFileLimit, 'file')}`, onSelect: replaceFirstFiles }}
      />
    );
  }
  return (
    <>
      <IncludeUnchanged />
      <Button variant="primary" size="lg" block icon="download" disabled={count === 0} onClick={replaceAll}>
        Replace and download
      </Button>
      <p class="side-note" role="status">
        {count > 0
          ? `${willChangeSentence(count)}. Your original files stay as they are.`
          : totals.value.matches === 0
            ? 'There is nothing to replace: none of your changes were found.'
            : 'There is nothing to replace: every match is switched off.'}
      </p>
    </>
  );
}

function ToPreview() {
  const reason = !hasUsableRule.value
    ? 'Type what to find under Changes first.'
    : officeFiles.value.length === 0
      ? 'None of these files is a Word, PowerPoint or Excel file.'
      : undefined;
  return (
    <>
      <Button
        variant="primary"
        size="lg"
        block
        icon="eye"
        disabled={reason !== undefined}
        aria-describedby="replace-preview-note"
        onClick={() => void previewChanges()}
      >
        {preview.value === null ? 'Preview changes' : 'Preview again'}
      </Button>
      <p class="side-note" id="replace-preview-note">
        {reason ?? 'The preview shows every match. Nothing is changed, and nothing is uploaded.'}
      </p>
    </>
  );
}

/**
 * The one action that is due, pinned under the settings: preview, then replace and download, then
 * the download itself, with the progress of whatever is running in between.
 */
export function ActionPanel({ unlockPrompt }: ActionPanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const running = activity.value;
  const done = result.value;
  const ready = preview.value !== null && !stale.value;
  const step = running?.name ?? (done !== null ? 'done' : ready ? (awaitingLicence.value ? 'unlock' : 'ready') : 'preview');

  // A step takes the button that was pressed away with it. The focus then goes to the next
  // step's first action, unless the visitor has meanwhile put it somewhere else on the page.
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && panel.current?.contains(focused) !== true) return;
    panel.current?.querySelector<HTMLElement>('a[href], button:not(:disabled)')?.focus({ preventScroll: true });
    // The licence prompt is too tall to ride along at the foot of a narrow window: there it ends
    // the workspace, so it is brought into view when it appears. Beside the files it already is.
    if (panel.current?.querySelector('.unlock') != null) {
      panel.current.closest('.side-actions')?.scrollIntoView({ block: 'nearest' });
    }
  }, [step]);

  return (
    <div ref={panel} class="replace-action">
      {problem.value !== null && <Notice tone="danger">{problem.value}</Notice>}
      {running !== null ? (
        <Running running={running} />
      ) : done !== null ? (
        <Done done={done} unlockPrompt={unlockPrompt} />
      ) : ready ? (
        <Ready unlockPrompt={unlockPrompt} />
      ) : (
        <ToPreview />
      )}
    </div>
  );
}
