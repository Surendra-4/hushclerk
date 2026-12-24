const OLM_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z?$/;

/**
 * Outlook writes times as `2022-05-26T17:55:40`: UTC, with nothing in the text to say so.
 * Reading them as local time shifts every date in the mailbox by the reader's offset.
 *
 * That they are UTC shows in real archives. An appointment at 09:00 Europe/Warsaw (UTC+2 that
 * day) is stored as `07:00:00`, and messages imported moments before an export carry modification
 * times ahead of the archive's zip timestamps, which are local, by the exporter's UTC offset.
 */
export function parseOlmTime(value: string): Date | null {
  const match = OLM_TIME.exec(value.trim());
  if (match === null) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const time = new Date(0);
  time.setUTCFullYear(year, month - 1, day);
  time.setUTCHours(hour, minute, second);
  // A field out of range rolls over into the next one; a time that does not exist is no time.
  const exists =
    time.getUTCMonth() === month - 1 &&
    time.getUTCDate() === day &&
    time.getUTCHours() === hour &&
    time.getUTCMinutes() === minute &&
    time.getUTCSeconds() === second;
  return exists ? time : null;
}

/** Outlook writes a flag as a number in scientific notation: `1E0` for yes, `0E0` for no. */
export function parseOlmFlag(value: string): boolean | null {
  const text = value.trim();
  const number = Number(text);
  return text === '' || Number.isNaN(number) ? null : number !== 0;
}
