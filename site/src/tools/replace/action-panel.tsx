import { useEffect, useRef } from 'preact/hooks';
import { freeFileLimit } from '../../content/pricing';
import { firstControl } from '../../ui/first-control';
import { counted, formatCount } from '../../ui/format-count';
import { LiveArea } from '../../ui/live-area';
import { MainAction, RunningAction } from '../../ui/main-action';
import { UnlockPanel } from '../../ui/unlock-panel';
import { Waiting } from '../../ui/waiting';
import {
  activity,
  awaitingLicence,
  cancel,
  changing,
  hasUsableRule,
  officeFiles,
  preview,
  previewChanges,
  replaceAll,
  replaceFirstFiles,
  result,
  stale,
  totals,
} from './store';
import type { Activity, Finished } from './store';
import { willChangeSentence } from './words';

export interface ActionPanelProps {
  /** The page's sentence for where the free part ends. */
  unlockPrompt: string;
}

function Running({ running }: { running: Activity }) {
  // This is said in the place above, which is there to be listened to.
  if (running.name === 'packing') return null;
  return (
    <RunningAction
      label={running.name === 'checking' ? 'Checking' : 'Replacing'}
      value={running.done}
      max={running.total}
      count={`${formatCount(running.done)} of ${counted(running.total, 'file')}`}
      onCancel={cancel}
    />
  );
}

/** After a job that stopped at the free limit: the files that still wait. */
function Held({ done, unlockPrompt }: { done: Finished; unlockPrompt: string }) {
  return (
    <UnlockPanel
      product="replace"
      title={`${counted(done.held, 'more file')} ${done.held === 1 ? 'has' : 'have'} matches`}
      text={`This download changes the first ${counted(done.outputs.size, 'file')}. ${unlockPrompt}`}
    />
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
    <MainAction
      icon="download"
      label="Replace and download"
      note={
        count > 0
          ? `${willChangeSentence(count)}. Your original files stay as they are.`
          : totals.value.matches === 0
            ? 'There is nothing to replace: none of your changes were found.'
            : 'There is nothing to replace: every match is switched off.'
      }
      disabled={count === 0}
      onPress={replaceAll}
    />
  );
}

function ToPreview() {
  const reason = !hasUsableRule.value
    ? 'Type what to find under Changes first.'
    : officeFiles.value.length === 0
      ? 'None of these files is a Word, PowerPoint or Excel file.'
      : undefined;
  return (
    <MainAction
      icon="eye"
      label={preview.value === null ? 'Preview changes' : 'Preview again'}
      note={reason ?? 'The preview shows every match. Nothing is changed, and nothing is uploaded.'}
      disabled={reason !== undefined}
      onPress={() => void previewChanges()}
    />
  );
}

/**
 * The one action that is due, pinned under the settings: preview, then replace and download, with
 * the progress of whatever is running in between.
 */
export function ActionPanel({ unlockPrompt }: ActionPanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const running = activity.value;
  const done = result.value;
  const held = done !== null && done.held > 0;
  const ready = preview.value !== null && !stale.value;
  const due = held ? 'held' : ready ? (awaitingLicence.value ? 'unlock' : 'ready') : 'preview';
  // A finished ZIP that is built again, for a choice about what it holds, is no new step.
  const step = running === null || (running.name === 'packing' && done !== null) ? due : running.name;

  // A step takes the button that was pressed away with it. The focus then goes to the next
  // step's first action, unless the visitor has meanwhile put it somewhere else on the page.
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && panel.current?.contains(focused) !== true) return;
    firstControl(panel.current)?.focus({ preventScroll: true });
    // The licence prompt is too tall to ride along at the foot of a narrow window: there it ends
    // the workspace, so it is brought into view when it appears. Beside the files it already is.
    if (step === 'unlock') panel.current?.scrollIntoView({ block: 'nearest' });
  }, [step]);

  return (
    <div ref={panel} class="side-actions">
      <LiveArea>{running?.name === 'packing' && <Waiting quiet>Building the ZIP</Waiting>}</LiveArea>
      {running !== null ? (
        <Running running={running} />
      ) : held ? (
        <Held done={done} unlockPrompt={unlockPrompt} />
      ) : ready ? (
        <Ready unlockPrompt={unlockPrompt} />
      ) : (
        <ToPreview />
      )}
    </div>
  );
}
