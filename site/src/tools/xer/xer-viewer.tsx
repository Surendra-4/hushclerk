import { useEffect } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Dropzone } from '../../ui/dropzone';
import { OpeningPanel } from '../../ui/opening-panel';
import { PageDropTarget } from '../../ui/page-drop-target';
import { ProblemNotice } from '../../ui/problem-notice';
import { ToolStart } from '../../ui/tool-start';
import { FileNotes } from './file-notes';
import { Legend } from './legend';
import { ACCEPT, ScheduleBar } from './schedule-bar';
import { ScheduleView } from './schedule-view';
import { SidePanel } from './side-panel';
import { giveUp, openFiles, openPartOf, preloadExports, stage, startEngine } from './store';
import { ViewTools } from './view-tools';
import { SAMPLE } from './words';
import './xer.css';

export interface XerViewerProps {
  /** What the drop panel asks for, in the page's words. */
  prompt: string;
  /** Said where the free part ends: what is free and what a plan covers. */
  unlockPrompt: string;
}

/** Said over the page while a file is held above it. */
const DROP_LABEL = 'Drop an .xer file to open it';

/**
 * The Schedule Viewer. It opens on the drop panel; once an .xer file has been read it gives way to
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
        <PageDropTarget accept={ACCEPT} label={DROP_LABEL} onFiles={openFiles} />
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

  if (current.kind === 'opening') {
    return (
      <ToolStart waiting={false}>
        <OpeningPanel
          icon="gantt"
          name={current.fileName}
          size={current.size}
          step="Reading the schedule"
          onCancel={giveUp}
        />
        {/* A file dropped anywhere while one is being read takes its place. */}
        <PageDropTarget accept={ACCEPT} label={DROP_LABEL} onFiles={openFiles} />
      </ToolStart>
    );
  }

  const { failure } = current;
  return (
    <ToolStart
      waiting
      notice={
        failure !== undefined && (
          <ProblemNotice problem={failure.problem}>
            {failure.problem.partReadable === true && failure.attempt !== null && (
              <div class="notice-actions">
                <Button size="sm" onClick={() => failure.attempt !== null && openPartOf(failure.attempt)}>
                  Open the part that is here
                </Button>
              </div>
            )}
          </ProblemNotice>
        )
      }
    >
      <Dropzone layout="hero" accept={ACCEPT} prompt={prompt} sample={SAMPLE} onFiles={openFiles} />
    </ToolStart>
  );
}
