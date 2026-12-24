/** Characters no file name may hold on Windows, where most of these files end up. */
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g;
/** Names Windows keeps for devices, whatever extension follows. */
const DEVICE_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/** Windows drops dots and spaces from the end of a name. */
const TRAILING = /[. ]+$/;
const MAX_LENGTH = 120;

/** Hands out file names made from table names: legal everywhere, and different without regard to case. */
export class FileNames {
  private readonly taken = new Set<string>();

  /** A file name for `wanted` with the extension given. A name asked for twice gets " (2)". */
  claim(wanted: string, extension: string): string {
    let base = wanted.replace(FORBIDDEN, '_').slice(0, MAX_LENGTH).replace(TRAILING, '').trim();
    if (base === '' || DEVICE_NAME.test(base)) base = `_${base}`;
    let name = `${base}.${extension}`;
    for (let copy = 2; this.taken.has(name.toLowerCase()); copy++) name = `${base} (${copy}).${extension}`;
    this.taken.add(name.toLowerCase());
    return name;
  }
}
