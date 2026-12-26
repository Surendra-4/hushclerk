import type { MailKind } from './engine/open-files';

/** What differs between the mail pages by the files they take. Two that take the same share a kind. */
export interface KindProfile {
  /** How the names of the files the page takes end. */
  accept: readonly string[];
  /** Whether the file dialog lets several files be picked. */
  multiple: boolean;
  /** Whether a whole folder of files can be picked. */
  folders: boolean;
  /** Said over the page while files are held above it. */
  dropLabel: string;
  /** The button that replaces what is open with something else. */
  openAnother: string;
}

export const KINDS: Record<MailKind, KindProfile> = {
  olm: {
    accept: ['.olm'],
    multiple: false,
    folders: false,
    dropLabel: 'Drop an .olm file to open it',
    openAnother: 'Open another file',
  },
  mbox: {
    accept: ['.mbox'],
    multiple: true,
    folders: false,
    dropLabel: 'Drop .mbox files to open them',
    openAnother: 'Open other files',
  },
  messages: {
    accept: ['.msg', '.eml'],
    multiple: true,
    folders: true,
    dropLabel: 'Drop message files to open them',
    openAnother: 'Open other files',
  },
};
