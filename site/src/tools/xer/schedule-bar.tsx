import { pickFiles } from '@odt/app-kit';
import { Button } from '../../ui/button';
import { Select } from '../../ui/field';
import { formatCount } from '../../ui/format-count';
import { markAccepted } from '../../ui/intake';
import { formatDate } from './format';
import type { ProjectSummary } from './protocol';
import { chooseProject, openFiles, opened, project, replacing } from './store';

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
  if (current === null || shown === null) return null;
  const { projects } = current.schedule;

  const openAnother = async (): Promise<void> => {
    openFiles(markAccepted(await pickFiles({ mode: 'single', accept: ACCEPT.join(',') }), ACCEPT), []);
  };

  return (
    <div class="workspace-bar">
      {projects.length > 1 ? (
        <>
          <h2 class="sr-only">{shown.name}</h2>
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
        </>
      ) : (
        <div class="xer-project">
          <h2 title={shown.name}>{shown.name}</h2>
          {shown.name !== shown.projectId && <span class="xer-project-id">{shown.projectId}</span>}
        </div>
      )}
      <ul class="xer-facts" aria-label="About the project">
        {shown.dataDate !== null && (
          <li>
            Data date <strong>{formatDate(shown.dataDate)}</strong>
          </li>
        )}
        <li>
          <strong>{formatCount(shown.activityCount)}</strong> {shown.activityCount === 1 ? 'activity' : 'activities'}
        </li>
        {shown.start !== null && shown.finish !== null && (
          <li>
            <strong>{formatDate(shown.start)}</strong> to <strong>{formatDate(shown.finish)}</strong>
          </li>
        )}
      </ul>
      <div class="xer-bar-actions">
        <Button size="sm" icon="file" busy={replacing.value !== null} onClick={() => void openAnother()}>
          Open another file
        </Button>
      </div>
    </div>
  );
}
