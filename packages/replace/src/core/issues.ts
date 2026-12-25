/**
 * The wording of every issue the core reports. Each message is one plain sentence for a reader
 * who has never heard of a zip entry.
 */
import type { FileIssue, OfficeKind } from '../types';

const APPS: Readonly<Record<OfficeKind, string>> = {
  word: 'Word',
  powerpoint: 'PowerPoint',
  excel: 'Excel',
};

/** The application to send the reader to; all three when the kind of file is not known. */
function appFor(kind: OfficeKind | null): string {
  return kind === null ? 'Word, PowerPoint or Excel' : APPS[kind];
}

/** For a file that is no Word, PowerPoint or Excel document at all. */
export function notOfficeFile(): FileIssue {
  return {
    code: 'not-office-file',
    severity: 'error',
    message: 'This is not a Word, PowerPoint or Excel file (.docx, .pptx or .xlsx), so it was left out.',
  };
}

/** For a file in a binary format (.doc, .xls, .ppt, .xlsb); `successor` is the extension to save it under. */
export function legacyFormat(extension: string, successor: string, kind: OfficeKind | null): FileIssue {
  return {
    code: 'legacy-format',
    severity: 'error',
    message: `This file is in the .${extension} format, which cannot be changed here; open it in ${appFor(kind)}, save it as .${successor} and add that file instead.`,
  };
}

/** For a file that only opens with a password. */
export function passwordProtected(kind: OfficeKind | null): FileIssue {
  return {
    code: 'password-protected',
    severity: 'error',
    message: `This file is protected with a password; open it in ${appFor(kind)}, remove the password, save it and add it again.`,
  };
}

/** For a file whose container or structure cannot be read, so that nothing in it is processed. */
export function damaged(kind: OfficeKind | null): FileIssue {
  return {
    code: 'damaged',
    severity: 'error',
    message: `This file is damaged and could not be read; try opening it in ${appFor(kind)} and saving a fresh copy.`,
  };
}

/**
 * The most matches one file may have. Every match is held until its part is finished, so a rule
 * that matches millions of cells would exhaust memory; past this point it is a runaway rule, not
 * a rename.
 */
export const MOST_MATCHES = 200_000;

/** For a file in which the rules match so often that the matches cannot be listed. */
export function tooManyMatches(): FileIssue {
  return {
    code: 'too-many-matches',
    severity: 'error',
    message: `The changes match more than ${MOST_MATCHES.toLocaleString('en-GB')} times in this file, too many to list, so it was left unchanged; make the phrases longer or limit them to whole words.`,
  };
}

/** For a file with a digital signature, which any change invalidates. */
export function signed(): FileIssue {
  return {
    code: 'signed',
    severity: 'warning',
    message: 'This file is digitally signed, and its signature will no longer be valid once the file is changed.',
  };
}

/** For one part that could not be processed, while the rest of the file was. */
export function partUnreadable(part: string, kind: OfficeKind): FileIssue {
  return {
    code: 'part-unreadable',
    severity: 'warning',
    message: `One part of this file (${part}) could not be read and was left unchanged; opening the file in ${appFor(kind)} and saving a fresh copy may repair it.`,
    part,
  };
}

/** For a part that begins with a DOCTYPE, which is left as it is while the rest of the file is processed. */
export function partWithDoctype(part: string, kind: OfficeKind): FileIssue {
  return {
    code: 'part-unreadable',
    severity: 'warning',
    message: `One part of this file (${part}) is not in the form ${appFor(kind)} writes it in (it starts with a DOCTYPE), so it was left unchanged.`,
    part,
  };
}

/**
 * For text a rule matches but the tool does not change. `found` is the matched text, `place` where
 * it is, and `reason` a clause that completes "… was left unchanged:".
 */
export function leftUnchanged(part: string, place: string, found: string, reason: string): FileIssue {
  const message = `“${found}” in ${place} was left unchanged: ${reason}`;
  return {
    code: 'left-unchanged',
    severity: 'warning',
    message: /[.!?]$/.test(message) ? message : `${message}.`,
    part,
  };
}
