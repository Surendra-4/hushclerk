/** A file the visitor dropped or picked. */
export interface IntakeFile {
  file: File;
  /**
   * Where the file sat in what was dropped or picked, with forward slashes: "notes.docx" for a
   * file on its own, "Reports/2024/notes.docx" for one inside a folder named Reports.
   */
  path: string;
}

const CLUTTER_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

/**
 * Whether a file or folder name is something the operating system or Office left behind, not the
 * visitor's own work. Folders: hidden dot-folders (.git, .Trashes) and the __MACOSX folder of
 * zips made on a Mac. Files: Finder's .DS_Store and the "._" twin macOS writes next to each file
 * on USB sticks and network shares, Explorer's Thumbs.db and desktop.ini, and the "~$" lock file
 * Office keeps beside an open document.
 *
 * Other files that start with a dot are kept: Windows lets people name a document ".NET plan.docx".
 */
export function isClutter(name: string, isFolder: boolean): boolean {
  if (isFolder) return name.startsWith('.') || name === '__MACOSX';
  return name.startsWith('~$') || name.startsWith('._') || CLUTTER_FILES.has(name.toLowerCase());
}

/** Whether the file at `path`, or any folder above it, is clutter. */
export function isClutterPath(path: string): boolean {
  const names = path.split('/');
  return names.some((name, depth) => isClutter(name, depth < names.length - 1));
}

const collator = new Intl.Collator(undefined, { numeric: true });

function comparePaths(a: string, b: string): number {
  const left = a.split('/');
  const right = b.split('/');
  const shared = Math.min(left.length, right.length);
  for (let depth = 0; depth < shared; depth++) {
    const order = collator.compare(left[depth], right[depth]);
    if (order !== 0) return order;
  }
  // Names the collator calls equal ("01.docx" and "1.docx") still need a fixed order.
  return left.length - right.length || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * Sorts in place, the way a file manager lists names: "2.docx" before "10.docx", capitals mixed
 * in with small letters, and a folder's name compared before anything inside it.
 */
export function sortByPath(files: IntakeFile[]): IntakeFile[] {
  return files.sort((a, b) => comparePaths(a.path, b.path));
}
