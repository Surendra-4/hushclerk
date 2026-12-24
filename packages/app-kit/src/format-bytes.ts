const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

const rounded = (value: number): number => (value < 100 ? Math.round(value * 10) / 10 : Math.round(value));

/** A file size as people read it, in steps of 1024 as Windows counts: "0 B", "1.5 KB", "12.6 MB", "340 MB". */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  // Rounded before comparing, so that 1,048,570 bytes reads "1 MB" and not "1024 KB".
  while (rounded(value) >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${rounded(value)} ${UNITS[unit]}`;
}
