const wholeNumbers = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/** A count as a British reader expects it: a whole number with its thousands grouped, "1,204". */
export function formatCount(count: number): string {
  return wholeNumbers.format(count);
}

/** A count with what it counts, in the singular for one: "1 file", "1,204 files", "2 tables have". */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}
