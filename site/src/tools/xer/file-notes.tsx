import { useState } from 'preact/hooks';
import { Button } from '../../ui/button';
import { focusNext } from '../../ui/focus-next';
import { counted } from '../../ui/format-count';
import { Icon } from '../../ui/icon';
import { Notice } from '../../ui/notice';
import { ProblemNotice } from '../../ui/problem-notice';
import { EncodingSelect } from './encoding-select';
import { dismissReplaceFailure, lost, openPartOf, opened, replaceFailure } from './store';

/**
 * What the visitor should know about the file before reading the schedule: that the tool has
 * stopped, that another file did not open, that names are probably in the wrong letters, and what
 * the engine could not read as written.
 */
export function FileNotes() {
  // On a phone a list of them would come between the visitor and the schedule: there its first line has to do.
  const [roomy] = useState(() => matchMedia('(min-width: 40rem)').matches);
  const current = opened.value;
  if (current === null) return null;
  const stopped = lost.value;
  const failure = replaceFailure.value;
  const { warnings, suspectEncoding } = current.schedule;
  // The choice of encoding stays once the visitor has used it, so that a wrong guess can be put right.
  const choosingEncoding = suspectEncoding || current.options.encoding !== undefined;
  if (stopped === null && failure === null && !choosingEncoding && warnings.length === 0) return null;

  return (
    <div class="workspace-note">
      {stopped !== null && <ProblemNotice problem={stopped} />}
      {failure !== null && (
        <Notice tone="danger" title={failure.problem.message}>
          <p>
            {failure.problem.advice} The schedule on show is still {current.file.name}.
          </p>
          <div class="notice-actions">
            {failure.problem.partReadable === true && failure.attempt !== null && (
              <Button size="sm" onClick={() => failure.attempt !== null && openPartOf(failure.attempt)}>
                Open the part that is here
              </Button>
            )}
            <Button
              size="sm"
              onClick={({ currentTarget }) => {
                const workspace = currentTarget.closest('.workspace');
                dismissReplaceFailure();
                focusNext(() => workspace?.querySelector<HTMLElement>('.xer-table'));
              }}
            >
              Dismiss
            </Button>
          </div>
        </Notice>
      )}
      {choosingEncoding && (
        <Notice
          tone={suspectEncoding ? 'warning' : 'neutral'}
          title={suspectEncoding ? 'Names are probably in the wrong letters' : 'The file was read with the encoding you chose'}
        >
          <p>
            {suspectEncoding
              ? 'A P6 file does not say which alphabet it was written in, and these names do not read like Western European text. Choose the encoding the file was written in.'
              : 'If names still show the wrong letters, try another.'}
          </p>
          <div class="xer-encoding">
            <EncodingSelect label="Text encoding" />
          </div>
        </Notice>
      )}
      {warnings.length > 0 && (
        <Notice tone="warning">
          {/* A file that was opened in part must say so without being asked. */}
          <details class="fold xer-warnings" open={warnings.length === 1 || (roomy && current.options.allowTruncated === true)}>
            <summary>
              {counted(warnings.length, 'thing')} in this file could not be read as written
              <Icon name="chevron-down" />
            </summary>
            <ul>
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </details>
        </Notice>
      )}
    </div>
  );
}
