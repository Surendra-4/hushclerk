/** Windows refuses these as a file's base name, with or without an extension. */
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i;

/** Invisible and text-reordering characters: no use in a file name, and a known way to disguise an extension. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** Separators of folders, what Windows forbids in a name, and control characters. */
const UNSAFE = /[/\\:*?"<>|\u0000-\u001f\u007f-\u009f]+/g;

/** Long enough for any real name, and well inside what file systems allow. */
const MAX_LENGTH = 120;

/** Extensions for attachments that arrive without a name. */
const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'message/rfc822': '.eml',
  'text/calendar': '.ics',
  'text/plain': '.txt',
};

/**
 * A name to save an attachment under. The name in the message was written by its sender and is
 * not trusted: folder separators, characters Windows forbids, control characters and invisible
 * ones go, a name Windows reserves gets an underscore in front, and an attachment without a
 * usable name is called "attachment", with an extension when its type is a familiar one.
 */
export function downloadName(fileName: string, contentType: string): string {
  const cleaned = fileName
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(UNSAFE, ' ')
    .replace(/\s+/g, ' ')
    // Windows drops trailing dots and spaces; a leading dot hides the file on macOS and Linux.
    .replace(/^[. ]+|[. ]+$/g, '');
  if (cleaned === '') return `attachment${EXTENSIONS[contentType.split(';')[0].trim().toLowerCase()] ?? ''}`;

  const named = RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
  if (named.length <= MAX_LENGTH) return named;
  // A name cut short keeps its extension, which is what says how to open it.
  const extension = /\.[^.\s]{1,8}$/.exec(named)?.[0] ?? '';
  return `${named.slice(0, MAX_LENGTH - extension.length).trimEnd()}${extension}`;
}
