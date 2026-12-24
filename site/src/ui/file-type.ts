import type { FileKind } from '../config/tools';

/** The extensions of each family, including the older formats a tool has to name when it turns one away. */
const FAMILIES: readonly (readonly [FileKind, string])[] = [
  ['word', 'doc docx docm dot dotx dotm'],
  ['excel', 'xls xlsx xlsm xlsb xlt xltx xltm csv'],
  ['powerpoint', 'ppt pptx pptm pps ppsx ppsm pot potx potm'],
  ['pdf', 'pdf'],
  ['access', 'accdb accde mdb mde'],
  ['mail', 'olm msg mbox eml pst'],
  ['schedule', 'xer'],
];

const kinds = new Map<string, FileKind>(
  FAMILIES.flatMap(([kind, extensions]) => extensions.split(' ').map((extension) => [extension, kind] as const)),
);

/** What follows the last dot, when it looks like an extension and not like the end of a sentence. */
const EXTENSION = /\.([a-z0-9]{1,8})$/i;

export interface FileType {
  /** The extension in capitals, or FILE for a name without one. */
  label: string;
  /** The family the file belongs to, which gives its tag a colour. Undefined for any other file. */
  kind: FileKind | undefined;
}

/** The label and family of a file, read from the extension of its name. */
export function fileType(fileName: string): FileType {
  const extension = EXTENSION.exec(fileName)?.[1];
  if (extension === undefined) return { label: 'FILE', kind: undefined };
  return { label: extension.toUpperCase(), kind: kinds.get(extension.toLowerCase()) };
}

/** Whether a file's name ends in one of the endings, whatever the capitals of either: hasEnding('Mail.ZIP', '.zip'). */
export function hasEnding(fileName: string, ...endings: readonly string[]): boolean {
  const name = fileName.toLowerCase();
  return endings.some((ending) => name.endsWith(ending.toLowerCase()));
}
