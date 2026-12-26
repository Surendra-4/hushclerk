import type { VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Dropzone } from '../../ui/dropzone';
import type { FilesHandler } from '../../ui/dropzone';
import { SIDE_BY_SIDE, useSideBySide } from '../../ui/into-view';
import { useLicence } from '../../ui/licence-store';
import { PageDropTarget } from '../../ui/page-drop-target';
import { unreadable } from '../../ui/problem';
import { ProblemNotice } from '../../ui/problem-notice';
import { setToolStage } from '../../ui/tool-stage';
import { ToolStart } from '../../ui/tool-start';
import { ActionPanel } from './action-panel';
import { DownloadPanel } from './download-panel';
import { FileList } from './file-list';
import { ACCEPT } from './files';
import { FilesBar } from './files-bar';
import { JobOutcome } from './job-outcome';
import { OptionsPanel } from './options-panel';
import { PreviewPanel } from './preview-panel';
import { RulesPanel } from './rules-panel';
import { activity, addFiles, files, licensed, mountStore, preview, startOver, takeSample, unreadPaths } from './store';
import { ThingsToCheck } from './things-to-check';
import { SAMPLE } from './words';
import './replace.css';

interface ArrangedProps {
  work: VNode;
  settings: VNode;
}

/**
 * The files and matches with the settings beside them. On a narrow screen the settings stand over the
 * files, and so they do for the Tab key and for a screen reader.
 */
function Arranged({ work, settings }: ArrangedProps) {
  const beside = useSideBySide();
  return <>{beside ? [work, settings] : [settings, work]}</>;
}

export interface BatchReplaceProps {
  /** What to add, said on the drop panel. */
  prompt: string;
  /** Said where the free part ends. */
  unlockPrompt: string;
}

/**
 * The Batch Replace screen. It opens as a drop panel; once files are in, it is a workspace: the
 * files and every match on one side, the list of changes and the one action that is due on the other.
 */
export function BatchReplace({ prompt, unlockPrompt }: BatchReplaceProps) {
  const workspace = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  const { unlocked } = useLicence('replace');
  const working = files.value.length > 0;

  useEffect(() => mountStore(), []);
  useEffect(() => {
    licensed.value = unlocked;
  }, [unlocked]);

  const take: FilesHandler = (offered, unread) => {
    if (working || offered.length === 0) {
      addFiles(offered, unread);
      return;
    }
    void setToolStage('working', () => addFiles(offered, unread)).then(() => {
      // The list of changes is where the visitor goes on. In a wide window the cursor is put in its first field.
      // On a phone that would open the keyboard over what has just come: there the list's heading has the focus.
      const start = matchMedia(SIDE_BY_SIDE).matches ? '[data-find-of]' : '#replace-changes';
      workspace.current?.querySelector<HTMLElement>(start)?.focus({ preventScroll: true });
    });
  };

  const reset = (): void => {
    returning.current = true;
    void setToolStage('empty', startOver);
  };

  if (!working) {
    return (
      <ToolStart
        waiting
        returning={returning.current}
        notice={unreadPaths.value.length > 0 && <ProblemNotice problem={unreadable(unreadPaths.value)} />}
      >
        <Dropzone
          layout="hero"
          accept={ACCEPT}
          multiple
          folders
          prompt={prompt}
          sample={{ ...SAMPLE, onArrive: takeSample }}
          onFiles={take}
        />
      </ToolStart>
    );
  }

  const running = activity.value;
  const current = preview.value;
  const previewed = current !== null && (current.results.size > 0 || running?.name === 'checking');

  const work = (
    <section key="work" class="workspace-main" aria-label="Files and matches">
      <FilesBar onStartOver={reset} />
      {previewed ? <PreviewPanel /> : <FileList />}
      <ThingsToCheck />
    </section>
  );
  const settings = (
    <aside key="settings" class="workspace-side" aria-label="Changes and options">
      <div class="side-scroll">
        <fieldset class="side-settings" disabled={running !== null}>
          <RulesPanel />
          <OptionsPanel />
          <DownloadPanel />
        </fieldset>
        <JobOutcome />
      </div>
      <ActionPanel unlockPrompt={unlockPrompt} />
    </aside>
  );

  return (
    <div ref={workspace} class="workspace" data-narrow="side-first">
      <PageDropTarget accept={ACCEPT} label="Drop files to add them" onFiles={take} />
      <Arranged work={work} settings={settings} />
    </div>
  );
}
