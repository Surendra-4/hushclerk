import type { PayPeriod, PdfReading } from './api';

/** A PDF that was added to a job, and read. */
export interface AddedFile {
  /** Its name, with the folders it sat in in front where they are known: "October/Ramesh Kumar.pdf". */
  path: string;
  /** Its size in bytes. */
  size: number;
  reading: PdfReading;
}

export interface ArrangedFiles<File extends AddedFile> {
  /**
   * The files of the job in the order their pages are taken, each with a name that no other has: its
   * own, or with its folder in front, or numbered, where two files are called the same.
   */
  files: { name: string; file: File }[];
  /** Files left out of the job because they say the same as one of `files`. */
  copies: { file: File; of: File }[];
}

const byName = new Intl.Collator('en', { numeric: true });

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** A file name without its extension. */
export const stemOf = (path: string): string => baseName(path).replace(/\.pdf$/i, '');

/** How many numbers the text of a payslip has at the least: what was earned, what was deducted, what is paid. */
const PAYSLIP_NUMBERS = 5;

/**
 * What two copies of a file have in common and no other two files do: the text of every page. The
 * bytes do not have to agree, since a program that exports a payslip a second time writes the time
 * into it, as Tally does. Where the text does not say what is on a page, because it is a picture, or
 * a picture with the stamp of the scanner's program on it, the size has to be the same as well.
 */
function contentOf({ reading: { texts }, size }: AddedFile): string {
  const numbers = texts.flatMap((text) => text.match(/\d+(?:[.,]\d+)*/g) ?? []).length;
  const saysAll = numbers >= PAYSLIP_NUMBERS && texts.every((text) => text.trim() !== '');
  return JSON.stringify([texts, saysAll ? null : size]);
}

/**
 * Puts the files of a job in order, by name as a file manager lists them ("2.pdf" before "10.pdf"),
 * and takes a file that was added twice once.
 */
export function arrangeFiles<File extends AddedFile>(added: readonly File[]): ArrangedFiles<File> {
  const ordered = [...added].sort(
    (a, b) => byName.compare(stemOf(a.path), stemOf(b.path)) || byName.compare(a.path, b.path),
  );
  const taken = new Map<string, File>();
  const copies: { file: File; of: File }[] = [];
  for (const file of ordered) {
    const content = contentOf(file);
    const same = taken.get(content);
    if (same === undefined) taken.set(content, file);
    else copies.push({ file, of: same });
  }

  const files = [...taken.values()];
  const names = uniqueNames(files.map(({ path }) => path));
  return { files: files.map((file, index) => ({ name: names[index], file })), copies };
}

/**
 * A name for each file that no other has, and none of `given` is: its own, or with its folder in front,
 * or numbered, where two files are called the same. `paths` are as in `AddedFile`.
 */
export function uniqueNames(paths: readonly string[], given: readonly string[] = []): string[] {
  const names = new Set(given);
  const called = new Map<string, number>(given.map((name) => [name, 1]));
  for (const path of paths) called.set(baseName(path), (called.get(baseName(path)) ?? 0) + 1);
  const wanted = paths.map((path) => (called.get(baseName(path)) === 1 ? baseName(path) : path));
  const taken = new Set(wanted);
  return wanted.map((own) => {
    let name = own;
    for (let count = 2; names.has(name) || (count > 2 && taken.has(name)); count++) {
      name = own.replace(/(\.pdf)?$/i, ` (${count})$1`);
    }
    names.add(name);
    return name;
  });
}

/** A period named by fewer files than this share of what the most widely named one has is some detail of theirs. */
const WIDELY = 1 / 4;

const monthsOf = ({ year, month }: PayPeriod): number => year * 12 + month;

/**
 * The pay periods of a job's files, each with the files it belongs to as positions in `readings`: the
 * period of most files first. More than one means that the files are payslips of different months. A
 * file that names no period is in none.
 *
 * A file by itself says which period is likeliest, but one payslip may name another month ahead of its
 * own, such as the one somebody joined in. That one is earlier than the period and not on the payslips
 * of others, so an earlier period that few files name gives way to one that many do.
 */
export function payPeriods(readings: readonly PdfReading[]): { period: PayPeriod; files: number[] }[] {
  const named = new Map<string, { period: PayPeriod; count: number }>();
  for (const { periods } of readings) {
    for (const period of periods) {
      const seen = named.get(period.label);
      if (seen === undefined) named.set(period.label, { period, count: 1 });
      else seen.count++;
    }
  }
  const [widest] = [...named.values()].sort((a, b) => b.count - a.count);
  const fits = (period: PayPeriod): boolean => {
    const count = named.get(period.label)?.count ?? 0;
    return count >= Math.max(Math.min(2, widest.count), WIDELY * widest.count) || monthsOf(period) > monthsOf(widest.period);
  };

  const groups = new Map<string, { period: PayPeriod; files: number[] }>();
  for (const [file, { periods }] of readings.entries()) {
    const period = periods.find(fits) ?? periods.at(0);
    if (period === undefined) continue;
    const group = groups.get(period.label);
    if (group === undefined) groups.set(period.label, { period, files: [file] });
    else group.files.push(file);
  }
  return [...groups.values()].sort((a, b) => b.files.length - a.files.length);
}
