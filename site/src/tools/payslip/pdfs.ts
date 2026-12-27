/**
 * The PDFs the visitor added, and the job they make: which are used and in what order, which are not and
 * why, and for which months they are.
 */
import { arrangeFiles, payPeriods, uniqueNames } from '@odt/payslip/plan';
import type { PayPeriod, PdfReading } from '@odt/payslip/plan';
import type { PdfFault } from './words';

/** A PDF the visitor added. */
export interface AddedPdf {
  /** Stays with the file for as long as it is in the job. */
  id: number;
  file: File;
  /** Where the file sat in what was added: "October/Ramesh Kumar.pdf". */
  path: string;
  /** What was read in it. Null until it has been read, and for a file that cannot be. */
  reading: PdfReading | null;
  /** Why it cannot be used, where reading it or splitting it ended with that. */
  fault: PdfFault | null;
}

/** A PDF whose pages are part of the job, under the name it has there. */
export interface UsedPdf extends AddedPdf {
  name: string;
  reading: PdfReading;
}

export interface PdfJob {
  /** The PDFs that are used, in the order their pages are taken. */
  files: UsedPdf[];
  pageCount: number;
  /** The pages of the job that have no text, as a scanned page has none, counted from 0. */
  textless: number[];
  /** PDFs that say the same as one of `files`, which is there once. A file that was added twice has the name of the other. */
  copies: { name: string; of: string }[];
  /** PDFs that cannot be used, by what is wrong with them, each under a name that no other file here has. */
  faults: { fault: PdfFault; files: { id: number; name: string }[] }[];
  /** The months the files are for, the one with most files first, each with its files. */
  periods: { period: PayPeriod; files: { id: number; name: string }[] }[];
}

const isBlank = (text: string): boolean => text.trim() === '';
const isRead = (added: AddedPdf): added is AddedPdf & { reading: PdfReading } => added.reading !== null;

/** Whether every page of a PDF is a picture, so that no payslip can be found in it. */
const isScan = ({ texts }: PdfReading): boolean => texts.length > 0 && texts.every(isBlank);

/** What keeps a PDF out of the job, if anything does. */
function faultOf({ reading, fault }: AddedPdf): PdfFault | null {
  if (reading === null) return fault;
  if (reading.texts.length === 0) return 'no-pages';
  return isScan(reading) ? 'scan' : null;
}

/** Sorts out what was added, as far as it has been read. */
export function pdfJob(added: readonly AddedPdf[]): PdfJob {
  const usable = added.filter(isRead).filter((entry) => faultOf(entry) === null);
  const { files: arranged, copies } = arrangeFiles(usable.map((entry) => ({ ...entry, size: entry.file.size })));
  const files = arranged.map(({ name, file: { size: _, ...entry } }) => ({ ...entry, name }));

  const nameOf = new Map(files.map(({ id, name }) => [id, name]));
  const others = added.filter(({ id }) => !nameOf.has(id));
  const otherNames = uniqueNames(others.map(({ path }) => path), files.map(({ name }) => name));
  others.forEach(({ id }, index) => nameOf.set(id, otherNames[index]));
  const named = ({ id, path }: AddedPdf): { id: number; name: string } => ({ id, name: nameOf.get(id) ?? path });

  const faults = new Map<PdfFault, { id: number; name: string }[]>();
  for (const entry of added) {
    const fault = faultOf(entry);
    if (fault === null) continue;
    const same = faults.get(fault);
    if (same === undefined) faults.set(fault, [named(entry)]);
    else same.push(named(entry));
  }

  const texts = files.flatMap(({ reading }) => reading.texts);
  return {
    files,
    pageCount: texts.length,
    textless: texts.flatMap((text, page) => (isBlank(text) ? [page] : [])),
    copies: copies.map(({ file, of }) => ({ name: named(file.path === of.path ? of : file).name, of: named(of).name })),
    faults: [...faults].map(([fault, same]) => ({ fault, files: same })),
    periods: payPeriods(files.map(({ reading }) => reading)).map(({ period, files: own }) => ({
      period,
      files: own.map((index) => named(files[index])),
    })),
  };
}
