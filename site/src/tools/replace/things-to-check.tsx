import { useState } from 'preact/hooks';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { FileTypeTag } from '../../ui/file-type-tag';
import { focusNext } from '../../ui/focus-next';
import { formatCount } from '../../ui/format-count';
import { FilePath } from './file-path';
import type { CheckItem } from './preview';
import { checks } from './store';

/** The id of the heading, so that the summary above the list can send the visitor here. */
export const THINGS_TO_CHECK_ID = 'replace-things-to-check';

/** A long list opens with this many entries; the rest are one press away. */
const SHOWN_AT_FIRST = 100;

interface FileNotes {
  path: string;
  /** True when the whole file was left out. */
  leftOut: boolean;
  messages: string[];
}

/** The items file by file. They arrive in the order of the files, so one file's items are neighbours. */
function byFile(items: readonly CheckItem[]): FileNotes[] {
  const groups: FileNotes[] = [];
  for (const { path, note } of items) {
    let group = groups.at(-1);
    if (group?.path !== path) {
      group = { path, leftOut: false, messages: [] };
      groups.push(group);
    }
    group.leftOut ||= note.severity === 'error';
    group.messages.push(note.message);
  }
  return groups;
}

/**
 * What the tool leaves out, could not read, or leaves unchanged on purpose, each with its reason. It
 * is part of the result and always in view: a visitor who sends the files on has to know.
 */
export function ThingsToCheck() {
  const items = checks.value;
  const [showAll, setShowAll] = useState(false);
  if (items.length === 0) return null;
  const shown = showAll ? items : items.slice(0, SHOWN_AT_FIRST);

  return (
    <section class="replace-checks" aria-labelledby={THINGS_TO_CHECK_ID}>
      <h3 id={THINGS_TO_CHECK_ID} tabIndex={-1}>
        Things to check
        <Badge tone="warning">{formatCount(items.length)}</Badge>
      </h3>
      <p>What is left out or left unchanged, and why. The download lists the same in not-changed.csv.</p>
      <ul class="replace-check-list">
        {byFile(shown).map(({ path, leftOut, messages }, group) => (
          <li key={group}>
            <div class="replace-check-file">
              <FileTypeTag fileName={path} />
              <FilePath path={path} />
              {leftOut && <Badge tone="warning">Left out</Badge>}
            </div>
            <ul>
              {messages.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {shown.length < items.length && (
        <div>
          <Button
            size="sm"
            onClick={() => {
              setShowAll(true);
              focusNext(() => document.getElementById(THINGS_TO_CHECK_ID));
            }}
          >
            Show all {formatCount(items.length)}
          </Button>
        </div>
      )}
    </section>
  );
}
