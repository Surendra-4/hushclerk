import { decodeWords } from 'postal-mime';
import type { MailFolder } from '../model';

/** Gmail's own labels, in the order its sidebar shows them. */
const SYSTEM_LABELS = ['Inbox', 'Starred', 'Important', 'Sent', 'Drafts', 'Archived', 'Chat', 'Spam', 'Trash'];

/** Labels that record whether a message was read. They are listed last: nobody looks for mail there. */
const READ_STATE_LABELS = ['Opened', 'Unread'];

export const UNLABELLED_FOLDER_ID = 'unlabelled';

/**
 * The labels in an `X-Gmail-Labels` header, which Google Takeout adds to every exported message:
 * comma-separated, in encoded words when a name is not ASCII, with "/" between a label and the
 * label nested in it. Each label comes back as its path, duplicates removed.
 */
export function parseGmailLabels(header: string): string[] {
  const labels = new Set<string>();
  for (const item of decodeWords(header).split(',')) {
    const path = item
      .split('/')
      .map((segment) => segment.trim())
      .filter((segment) => segment !== '')
      .join('/');
    if (path !== '') labels.add(path);
  }
  return [...labels];
}

export function labelFolderId(path: string): string {
  return `label:${path}`;
}

/**
 * The folder tree for a mailbox's labels: one folder per label, parents before children, Gmail's
 * own labels first. `countOf` gives the number of messages that carry a label. A label that only
 * exists as the parent of others becomes an empty folder.
 */
export function labelFolders(countOf: ReadonlyMap<string, number>): MailFolder[] {
  const paths = new Set<string>();
  for (const label of countOf.keys()) {
    const segments = label.split('/');
    for (let depth = 1; depth <= segments.length; depth++) paths.add(segments.slice(0, depth).join('/'));
  }

  return [...paths].sort(compareLabelPaths).map((path) => {
    const slash = path.lastIndexOf('/');
    return {
      id: labelFolderId(path),
      name: path.slice(slash + 1),
      parentId: slash < 0 ? null : labelFolderId(path.slice(0, slash)),
      messageCount: countOf.get(path) ?? 0,
    };
  });
}

function rank(label: string): number {
  const system = SYSTEM_LABELS.indexOf(label);
  if (system >= 0) return system;
  return READ_STATE_LABELS.includes(label) ? SYSTEM_LABELS.length + 1 : SYSTEM_LABELS.length;
}

/** Segment by segment, so that a label sorts directly before the labels nested in it. */
function compareLabelPaths(left: string, right: string): number {
  const a = left.split('/');
  const b = right.split('/');
  const byRank = rank(a[0]) - rank(b[0]);
  if (byRank !== 0) return byRank;
  for (let depth = 0; depth < Math.min(a.length, b.length); depth++) {
    const x = a[depth];
    const y = b[depth];
    if (x === y) continue;
    const foldedX = x.toLowerCase();
    const foldedY = y.toLowerCase();
    if (foldedX !== foldedY) return foldedX < foldedY ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return a.length - b.length;
}
