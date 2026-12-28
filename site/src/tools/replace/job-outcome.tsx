import { canSaveToFolder } from '@odt/app-kit';
import { Button } from '../../ui/button';
import { counted } from '../../ui/format-count';
import { DownloadedNotice, Outcome, OutcomeArea } from '../../ui/outcome';
import { ProblemNotice } from '../../ui/problem-notice';
import { CHANGES_NAME, NOT_CHANGED_NAME } from './report';
import { activity, downloadZip, problem, result, savedTo, saveInFolder, ZIP_NAME } from './store';
import type { Finished } from './store';
import { doneSentence } from './words';

/** The ZIP and what it holds, with the way to have the same files in a folder where the browser can write to one. */
function Done({ done }: { done: Finished }) {
  const saved = savedTo.value;
  // A finished job is packed again when the visitor changes what its ZIP holds.
  const rebuilding = activity.value !== null;
  const { replacements, outputs, failed, reports } = done;
  const notChanged = reports.some((report) => report.name === NOT_CHANGED_NAME) ? NOT_CHANGED_NAME : null;
  const text = doneSentence({ replacements, files: outputs.size, failed }, { changes: CHANGES_NAME, notChanged });
  return (
    <DownloadedNotice
      fileName={ZIP_NAME}
      whole={failed.length === 0}
      text={saved === null ? text : `${text} Saved ${counted(saved.count, 'file')} to the folder “${saved.folder}”.`}
      onAgain={downloadZip}
      rebuilding={rebuilding}
    >
      {canSaveToFolder() && (
        <Button size="sm" icon="folder" disabled={rebuilding} onClick={() => void saveInFolder()}>
          Save to a folder
        </Button>
      )}
    </DownloadedNotice>
  );
}

/** How the last job ended, at the end of the settings: the download, what went wrong, or both when a folder could not be written. */
export function JobOutcome() {
  const done = result.value;
  const failure = problem.value;
  return (
    <>
      <OutcomeArea>
        {done !== null && (
          <Outcome key="done">
            <Done done={done} />
          </Outcome>
        )}
      </OutcomeArea>
      {failure !== null && (
        <Outcome key="failure">
          <ProblemNotice problem={failure} />
        </Outcome>
      )}
    </>
  );
}
