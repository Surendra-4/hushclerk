import { fileStamp, type WallTime } from './wall-clock';

const utf8 = new TextEncoder();

/** Windows refuses these as a file's base name, with or without an extension. */
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/** Invisible and text-reordering characters: no use in a file name, and a known way to disguise an extension. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** Windows forbids these in a name; "/" also separates directories everywhere. */
const FORBIDDEN_PUNCTUATION = /[:?*"<>]/g;
const SEPARATORS = /[/\\|]/g;
const CONTROLS_AND_SPACES = /[\s\u0000-\u001f\u007f-\u009f]+/g;

/** A file-name component stays far below the 255 bytes most file systems allow, to leave the whole path room. */
const SUBJECT_BYTES = 90;
const ATTACHMENT_BYTES = 90;
const FOLDER_BYTES = 90;
/** A file extension: a final dot and a few letters or digits. Anything else after a dot is part of the name. */
const EXTENSION = /\.[\p{L}\p{N}]{1,12}$/u;

/** File extensions for attachments that arrive without a name. */
const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'message/rfc822': '.eml',
  'text/calendar': '.ics',
  'text/html': '.html',
  'text/plain': '.txt',
};

function trimmed(name: string): string {
  // Windows drops trailing dots and spaces. A leading dot hides the file on macOS and Linux, and
  // a leading hyphen reads as an option on a command line. Together with the hyphens that
  // replace slashes, this also takes "../../" off the front of a name that was a path.
  return name.replace(/^[-. ]+|[. ]+$/g, '');
}

function truncated(text: string, maxBytes: number): string {
  if (utf8.encode(text).length <= maxBytes) return text;
  let out = '';
  let bytes = 0;
  for (const char of text) {
    bytes += utf8.encode(char).length;
    if (bytes > maxBytes) break;
    out += char;
  }
  return out;
}

function cleaned(text: string): string {
  return trimmed(
    text
      .normalize('NFC')
      .replace(INVISIBLE, '')
      .replace(FORBIDDEN_PUNCTUATION, ' ')
      .replace(SEPARATORS, '-')
      .replace(CONTROLS_AND_SPACES, ' '),
  );
}

function unreserved(name: string): string {
  return RESERVED.test(name) ? `_${name}` : name;
}

/** `text` as one path component that Windows and macOS both accept, at most `maxBytes` of UTF-8. */
function safeName(text: string, maxBytes: number, fallback: string): string {
  const name = trimmed(truncated(cleaned(text), maxBytes));
  return unreserved(name === '' ? fallback : name);
}

export function folderName(name: string): string {
  return safeName(name, FOLDER_BYTES, 'Folder');
}

/** "2024-03-21 1405 - Subject": the name a message's files share, without an extension. */
export function messageStem(time: WallTime | null, subject: string): string {
  const title = safeName(subject, SUBJECT_BYTES, 'No subject');
  return time === null ? title : `${fileStamp(time)} - ${title}`;
}

/**
 * A safe name for an attachment, split so that a number can go in front of the extension and the
 * extension survives when the name has to be shortened. It is not checked against Windows'
 * reserved names, because it is only ever used after a message's own name.
 */
export function attachmentName(fileName: string, contentType: string): { stem: string; extension: string } {
  const name = cleaned(fileName);
  if (name === '') {
    return { stem: 'attachment', extension: EXTENSIONS[contentType.split(';', 1)[0].trim().toLowerCase()] ?? '' };
  }
  const found = EXTENSION.exec(name);
  const extension = found !== null && found.index > 0 ? found[0] : '';
  const stem = trimmed(truncated(name.slice(0, name.length - extension.length), ATTACHMENT_BYTES));
  return { stem: stem === '' ? 'attachment' : stem, extension };
}

/**
 * Hands out names that are unique within a directory on file systems that ignore case, which
 * covers Windows and macOS. A taken name gets " (2)", " (3)" and so on.
 */
export class NameRegistry {
  /** For each name taken, the highest number tried after it. */
  private readonly taken = new Map<string, number>();

  /** The first of `stem`, "stem (2)", "stem (3)"… whose `stem + extension` is still free in `directory`. */
  claim(directory: string, stem: string, extension: string): string {
    const key = (candidate: string): string => `${directory}/${candidate}${extension}`.toLowerCase();
    const first = key(stem);
    let tried = this.taken.get(first);
    if (tried === undefined) {
      this.taken.set(first, 1);
      return stem;
    }
    for (;;) {
      tried++;
      const candidate = `${stem} (${tried})`;
      if (!this.taken.has(key(candidate))) {
        this.taken.set(first, tried);
        this.taken.set(key(candidate), 1);
        return candidate;
      }
    }
  }
}
