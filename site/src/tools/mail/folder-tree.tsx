import type { MailFolder } from '@odt/mail/model';
import { Field, Select, formatCount } from '../../ui';

/** A folder with how deep it stands, for drawing a tree from a list that names parents before children. */
interface Placed {
  folder: MailFolder;
  depth: number;
}

function placed(folders: readonly MailFolder[]): Placed[] {
  const depths = new Map<string, number>();
  return folders.map((folder) => {
    const depth = folder.parentId === null ? 0 : (depths.get(folder.parentId) ?? -1) + 1;
    depths.set(folder.id, depth);
    return { folder, depth };
  });
}

export interface FolderTreeProps {
  folders: readonly MailFolder[];
  /** The folder whose messages are listed. */
  current: string | null;
  onChoose: (folderId: string) => void;
}

/**
 * The folders of the mailbox as a tree with message counts, the current one marked. Every folder
 * is always shown: a mailbox someone was handed is read more easily whole than unfolded.
 */
export function FolderTree({ folders, current, onChoose }: FolderTreeProps) {
  return (
    <nav class="mail-folders scroll" aria-label="Folders">
      <ul>
        {placed(folders).map(({ folder, depth }) => (
          <li key={folder.id}>
            <button
              type="button"
              class="pick-item"
              aria-current={folder.id === current ? 'true' : undefined}
              data-empty={folder.messageCount === 0 ? '' : undefined}
              // How far in a folder stands is computed from its place in the tree.
              style={{ paddingInlineStart: `${0.5 + depth * 0.875}rem` }}
              title={folder.name}
              onClick={() => onChoose(folder.id)}
            >
              <span class="pick-name">{folder.name}</span>
              {folder.messageCount > 0 && (
                <span class="pick-count">
                  {formatCount(folder.messageCount)}
                  <span class="sr-only"> messages</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * How far each level steps in, in a drop-down list, which takes no layout: an en space. Chrome and
 * Safari leave it out of the closed box, where a non-breaking space would set the name in from the edge.
 */
const STEP = '\u2002';

/** The same folders as a drop-down list, for a screen too narrow to keep the tree beside the messages. */
export function FolderPick({ folders, current, onChoose }: FolderTreeProps) {
  return (
    <div class="workspace-pick mail-folder-pick">
      <Field label="Folder">
        <Select value={current ?? undefined} onChange={(event) => onChoose(event.currentTarget.value)}>
          {placed(folders).map(({ folder, depth }) => (
            <option key={folder.id} value={folder.id}>
              {STEP.repeat(depth)}
              {folder.name} ({formatCount(folder.messageCount)})
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
