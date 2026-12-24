import { formatBytes } from '@odt/app-kit';
import { useEffect } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Dropzone } from '../../ui/dropzone';
import { Notice } from '../../ui/notice';
import { PageDropTarget } from '../../ui/page-drop-target';
import { FileNotes } from './file-notes';
import { Legend } from './legend';
import { ACCEPT, ScheduleBar } from './schedule-bar';
import { ScheduleView } from './schedule-view';
import { SidePanel } from './side-panel';
import { openFiles, openPartOf, preloadExports, stage, startEngine } from './store';
import { ViewTools } from './view-tools';
import './xer.css';

export interface XerViewerProps {
  /** What the drop panel asks for, in the page's words. */
  prompt: string;
  /** Said where the free part ends: what is free and what a licence covers. */
  unlockPrompt: string;
}

/**
 * The Schedule Viewer. It opens on the drop panel; once a .xer file has been read it gives way to
 * the workspace: the activity table and Gantt chart, with the side panel beside them.
 */
export function XerViewer({ prompt, unlockPrompt }: XerViewerProps) {
  // The engine is fetched now and the fonts of a PDF soon after, not with the first file or the
  // first export: the tool has to go on working for a visitor who loads the page and then goes
  // offline to see that nothing is uploaded.
  useEffect(() => {
    startEngine();
    return preloadExports();
  }, []);

  const current = stage.value;
  if (current.kind === 'open') {
    return (
      <div class="workspace">
        <PageDropTarget accept={ACCEPT} label="Drop a .xer file to open it" onFiles={openFiles} />
        <section class="workspace-main xer-main" aria-label="Schedule">
          <ScheduleBar />
          <FileNotes />
          <ViewTools />
          <ScheduleView />
          <Legend />
        </section>
        <SidePanel unlockPrompt={unlockPrompt} />
      </div>
    );
  }

  const failure = current.kind === 'empty' ? current.failure : undefined;
  return (
    <>
      <Dropzone layout="hero" accept={ACCEPT} prompt={prompt} busy={current.kind === 'opening'} onFiles={openFiles} />
      <p class="xer-opening" role="status">
        {current.kind === 'opening' ? `Reading ${current.fileName} (${formatBytes(current.size)})` : ''}
      </p>
      {failure !== undefined && (
        <div class="xer-hero-notice">
          <Notice tone="danger" title={failure.problem.message}>
            <p>{failure.problem.advice}</p>
            {failure.problem.partReadable === true && failure.attempt !== null && (
              <div class="xer-notice-actions">
                <Button size="sm" onClick={() => failure.attempt !== null && openPartOf(failure.attempt)}>
                  Open the part that is here
                </Button>
              </div>
            )}
          </Notice>
        </div>
      )}
    </>
  );
}
