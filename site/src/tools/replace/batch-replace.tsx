import { useEffect, useRef } from 'preact/hooks';
import { Dropzone } from '../../ui/dropzone';
import type { FilesHandler } from '../../ui/dropzone';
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
import { activity, addFiles, files, licensed, mountStore, preview, startOver, unreadPaths } from './store';
import { ThingsToCheck } from './things-to-check';
import './replace.css';

export interface BatchReplaceProps {
  /** What to add, said on the drop panel. */
  prompt: string;
  /** Said where the free part ends. */
  unlockPrompt: string;
}

/** From this width up the settings sit beside the files, where a cursor placed in them is in view. */
const SIDE_BY_SIDE = '(min-width: 62rem)';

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
      if (matchMedia(SIDE_BY_SIDE).matches) {
        workspace.current?.querySelector<HTMLElement>('[data-find-of]')?.focus({ preventScroll: true });
      }
    });
  };

  const reset = (): void => {
    returning.current = true;
    void setToolStage('empty', startOver);
  };

  if (!working) {
    return (
      <ToolStart waiting returning={returning.current}>
        {unreadPaths.value.length > 0 && <ProblemNotice problem={unreadable(unreadPaths.value)} />}
        <Dropzone layout="hero" accept={ACCEPT} multiple folders prompt={prompt} onFiles={take} />
      </ToolStart>
    );
  }

  const running = activity.value;
  const current = preview.value;
  const previewed = current !== null && (current.results.size > 0 || running?.name === 'checking');

  return (
    <div ref={workspace} class="workspace" data-narrow="side-first">
      <PageDropTarget accept={ACCEPT} label="Drop files to add them" onFiles={take} />
      <section class="workspace-main" aria-label="Files and matches">
        <FilesBar onStartOver={reset} />
        {previewed ? <PreviewPanel /> : <FileList />}
        <ThingsToCheck />
      </section>
      <aside class="workspace-side" aria-label="Changes and options">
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
    </div>
  );
}
