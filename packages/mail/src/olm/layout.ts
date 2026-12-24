import type { ZipEntry } from '@odt/zip';
import type { MailFolder, OpenProgress } from '../model';

/*
 * Microsoft does not document the .olm layout. What follows was read off archives written by
 * Outlook 2016 and by Outlook 16.112 (2026, "Legacy" mode). None of those holds an account: the
 * `Accounts` line is how PeterWarrington/olm-convert and rjrivero/olmreader, both written against
 * exports that did, take paths apart.
 *
 *   Categories.xml
 *   Local/<Address Book>/Contacts.xml               contacts, calendar, tasks and notes: one XML
 *   Local/<Calendar>/Calendar.xml                   file each, in folders named in Outlook's language
 *   Local/com.microsoft.__Messages/<folder>/…/message_00000.xml
 *   Local/com.microsoft.__Messages/<folder>/…/com.microsoft.__Attachments/<Message-ID>_0000
 *   Accounts/<account>/com.microsoft.__Messages/…   the same tree for each account
 *
 * `Local` is the store Outlook shows as "On My Computer". Every mail folder has a directory entry,
 * empty ones included, and each message is a file of its own, numbered from zero in its folder.
 * So the folder tree and the message counts come from entry names alone.
 */
const MESSAGES_DIR = 'com.microsoft.__Messages';

/** The directory, inside a mail folder, that holds the attachments of the folder's messages. */
export const ATTACHMENTS_DIR = 'com.microsoft.__Attachments';

/** Finder adds this tree of resource forks when someone unpacks an archive and zips it again. */
const RESOURCE_FORKS_DIR = '__MACOSX';

const LOCAL_STORE = 'Local';
const LOCAL_STORE_NAME = 'On My Computer';

const PROGRESS_INTERVAL = 8192;

export interface OlmLayout {
  /**
   * Parents before children. A store (an account, or "On My Computer") is a top-level folder.
   * A folder's id is its position in this list.
   */
  folders: MailFolder[];
  /**
   * For each folder, in the order of `folders`, its message files in stored order, each as its
   * position among the archive's entries. That position is the message's id.
   */
  messages: number[][];
  /** Each folder's id by its directory path in the archive. */
  folderIds: Map<string, string>;
}

interface FolderNode {
  path: string;
  name: string;
  children: FolderNode[];
  messages: number[];
  isLocalStore: boolean;
}

/** Offset of `segment` as a whole path segment of `path`, at or after `from`; -1 when absent. */
function segmentOffset(path: string, segment: string, from = 0): number {
  for (let at = path.indexOf(segment, from); at >= 0; at = path.indexOf(segment, at + 1)) {
    const end = at + segment.length;
    const startsSegment = at === 0 || path.charCodeAt(at - 1) === 47;
    const endsSegment = end === path.length || path.charCodeAt(end) === 47;
    if (startsSegment && endsSegment) return at;
  }
  return -1;
}

/** Length of the part of a mail folder's path that names its store: up to the messages directory. */
function storePathLength(folderPath: string): number {
  const at = segmentOffset(folderPath, MESSAGES_DIR);
  return at < 0 ? -1 : at + MESSAGES_DIR.length;
}

function isMailFolder(path: string): boolean {
  const storeEnd = storePathLength(path);
  return (
    storeEnd >= 0 && segmentOffset(path, ATTACHMENTS_DIR, storeEnd) < 0 && segmentOffset(path, RESOURCE_FORKS_DIR) < 0
  );
}

/** The directory path of the folder a message file is in; null when `path` names no message file. */
export function folderOfMessage(path: string): string | null {
  const slash = path.lastIndexOf('/');
  if (slash < 0 || !/\.xml$/i.test(path)) return null;
  // "._name" files are AppleDouble resource forks, not messages.
  if (path.startsWith('._', slash + 1)) return null;
  const folder = path.slice(0, slash);
  return isMailFolder(folder) ? folder : null;
}

/** Whether any entry sits where Outlook for Mac puts its data, mail or not. */
export function looksLikeOlm(entries: readonly ZipEntry[]): boolean {
  return entries.some(
    ({ name }) => name === 'Categories.xml' || name.startsWith('Local/') || name.startsWith('Accounts/'),
  );
}

/** The directory a store's messages directory is in: `Local`, or the name of an account. */
function storeOwner(storePath: string): string {
  const parent = storePath.slice(0, Math.max(0, storePath.length - MESSAGES_DIR.length - 1));
  return parent.slice(parent.lastIndexOf('/') + 1);
}

/** Builds the folder tree and the per-folder message lists from entry names; reads no entry. */
export function readLayout(entries: readonly ZipEntry[], onProgress?: (progress: OpenProgress) => void): OlmLayout {
  const nodes = new Map<string, FolderNode>();
  const stores: FolderNode[] = [];

  const nodeFor = (path: string): FolderNode => {
    const known = nodes.get(path);
    if (known !== undefined) return known;
    const isStore = path.length === storePathLength(path);
    const slash = path.lastIndexOf('/');
    const owner = isStore ? storeOwner(path) : '';
    const isLocalStore = isStore && (owner === '' || owner === LOCAL_STORE);
    const name = isLocalStore ? LOCAL_STORE_NAME : isStore ? owner : path.slice(slash + 1);
    // Zip names written on a Mac can be decomposed (NFD); what people read should be composed.
    const node: FolderNode = { path, name: name.normalize('NFC'), children: [], messages: [], isLocalStore };
    (isStore ? stores : nodeFor(path.slice(0, slash)).children).push(node);
    nodes.set(path, node);
    return node;
  };

  // Consecutive messages nearly always share a folder, so remember the last one looked up.
  let lastFolder = '';
  let lastNode: FolderNode | undefined;
  for (let index = 0; index < entries.length; index++) {
    if (onProgress !== undefined && index % PROGRESS_INTERVAL === 0) {
      onProgress({ done: index, total: entries.length });
    }
    const entry = entries[index];
    if (entry.isDirectory) {
      const path = entry.name.replace(/\/+$/, '');
      if (isMailFolder(path)) nodeFor(path);
      continue;
    }
    const folder = folderOfMessage(entry.name);
    if (folder === null) continue;
    if (lastNode === undefined || folder !== lastFolder) {
      lastFolder = folder;
      lastNode = nodeFor(folder);
    }
    lastNode.messages.push(index);
  }
  onProgress?.({ done: entries.length, total: entries.length });

  // Outlook writes siblings in descending byte order of their names, which means nothing to a
  // reader. They are listed by name instead, accounts before "On My Computer" as in its sidebar.
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const byName = (a: FolderNode, b: FolderNode): number =>
    Number(a.isLocalStore) - Number(b.isLocalStore) || collator.compare(a.name, b.name);

  const layout: OlmLayout = { folders: [], messages: [], folderIds: new Map() };
  const collect = (siblings: FolderNode[], parentId: string | null): void => {
    for (const node of siblings.sort(byName)) {
      const id = String(layout.folders.length);
      layout.folders.push({ id, name: node.name, parentId, messageCount: node.messages.length });
      layout.messages.push(node.messages);
      layout.folderIds.set(node.path, id);
      collect(node.children, id);
    }
  };
  // A messages directory with nothing in it is not a store anyone would look for.
  collect(
    stores.filter((store) => store.children.length > 0 || store.messages.length > 0),
    null,
  );
  return layout;
}
