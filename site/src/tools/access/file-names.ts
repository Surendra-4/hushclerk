/** Characters no file name may hold on Windows, where most of these files end up. */
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g;
/** Names Windows keeps for devices, whatever extension follows. */
const DEVICE_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/** Windows drops dots and spaces from the end of a name. */
const TRAILING = /[. ]+$/;
/** Leaves room for an extension and a note such as " (first 1,000 rows per table)" under the 255 a file system allows. */
const MAX_LENGTH = 120;

/** `wanted` as the main part of a file name that every system accepts. A table may be called anything. */
export function safeFileName(wanted: string): string {
  const name = wanted.replace(FORBIDDEN, '_').slice(0, MAX_LENGTH).replace(TRAILING, '').trim();
  return name === '' || DEVICE_NAME.test(name) ? `_${name}` : name;
}

/** A file name without its extension: "records.mdb" gives "records". A name that is all extension stays whole. */
export function withoutExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot <= 0 ? fileName : fileName.slice(0, dot);
}
