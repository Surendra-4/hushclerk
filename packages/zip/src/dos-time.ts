/**
 * MS-DOS date and time words, as ZIP headers hold them: local time, two-second resolution,
 * years 1980 to 2107.
 */

export function fromDos(date: number, time: number): Date {
  return new Date(
    1980 + (date >>> 9),
    // Writers that do not track time leave the words zero. Month 0 and day 0 would land in 1979.
    Math.max(1, (date >>> 5) & 0x0f) - 1,
    Math.max(1, date & 0x1f),
    time >>> 11,
    (time >>> 5) & 0x3f,
    (time & 0x1f) * 2,
  );
}

/** Dates the format cannot hold are clamped to its range; an invalid Date becomes its first day. */
export function toDos(when: Date): { date: number; time: number } {
  const year = when.getFullYear();
  if (!(year >= 1980)) return { date: 0x0021, time: 0 };
  if (year > 2107) return { date: 0xff9f, time: 0xbf7d };
  return {
    date: ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
    time: (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1),
  };
}
