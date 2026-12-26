import { pickFiles } from '@odt/app-kit';
import { useRef } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Select } from '../../ui/field';
import { markAccepted } from '../../ui/intake';
import { LiveArea } from '../../ui/live-area';
import { WorkspaceBar } from '../../ui/workspace-bar';
import { DatedText } from './dated-text';
import type { ProjectSummary } from './protocol';
import { chooseProject, openFiles, opened, project, replacing } from './store';
import { projectFacts } from './words';

/** The one kind of file the tool takes, as the file dialog and the drop targets name it. */
export const ACCEPT: readonly string[] = ['.xer'];

/** A project as the picker lists it: by its Project ID, and its name where that says more. */
function pickerLabel({ projectId, name }: ProjectSummary): string {
  return name === projectId ? projectId : `${projectId}: ${name}`;
}

/** The top of the workspace: which project is on show, its dates, and the way to another file. */
export function ScheduleBar() {
  const current = opened.value;
  const shown = project.value;
  /** The file the workspace opened with, which has the focus and is heard for that. */
  const first = useRef(current?.file);
  if (current === null || shown === null) return null;
  const { projects } = current.schedule;

  const openAnother = async (): Promise<void> => {
    openFiles(markAccepted(await pickFiles({ mode: 'single', accept: ACCEPT.join(',') }), ACCEPT), []);
  };

  const several = projects.length > 1;
  const { facts, dates } = projectFacts(shown, !several && shown.name !== shown.projectId);
  return (
    <WorkspaceBar
      fileName={current.file.name}
      title={shown.name}
      picker={
        several ? (
          <Select
            class="xer-project-picker"
            size="sm"
            aria-label="Project"
            value={String(shown.uid)}
            onChange={(event) => void chooseProject(Number(event.currentTarget.value))}
          >
            {projects.map((candidate) => (
              <option key={candidate.uid} value={String(candidate.uid)}>
                {pickerLabel(candidate)}
              </option>
            ))}
          </Select>
        ) : undefined
      }
      facts={<DatedText text={facts} />}
      moreFacts={dates === undefined ? undefined : <DatedText text={dates} />}
    >
      <Button size="sm" icon="folder" busy={replacing.value !== null} onClick={() => void openAnother()}>
        Open another file
      </Button>
      <LiveArea class="sr-only">{current.file !== first.current && `${current.file.name} is open.`}</LiveArea>
    </WorkspaceBar>
  );
}
