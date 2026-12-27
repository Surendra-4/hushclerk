import { pickFiles } from '@odt/app-kit';
import { useEffect, useRef, useState } from 'preact/hooks';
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

/** How long the place for announcements stays empty between two of them, in milliseconds. */
const SILENCE = 100;

/** A project as the picker lists it: by its Project ID, and its name where that says more. */
function pickerLabel({ projectId, name }: ProjectSummary): string {
  return name === projectId ? projectId : `${projectId}: ${name}`;
}

/** The top of the workspace: which project is on show, its dates, and the way to another file. */
export function ScheduleBar() {
  const current = opened.value;
  const shown = project.value;
  const file = current?.file;
  /** The file that was said to be open last. The one the workspace opened with is heard as the focus comes to its table. */
  const known = useRef(file);
  const [said, setSaid] = useState('');
  // Taken back first, for long enough to be a change: two files of one name are two announcements.
  useEffect(() => {
    if (file === undefined || file === known.current) return;
    known.current = file;
    setSaid('');
    const saying = setTimeout(() => setSaid(`${file.name} is open.`), SILENCE);
    return () => clearTimeout(saying);
  }, [file]);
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
      <LiveArea class="sr-only">{said}</LiveArea>
    </WorkspaceBar>
  );
}
