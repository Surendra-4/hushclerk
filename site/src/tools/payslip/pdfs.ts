/**
 * The PDFs the visitor added, and the job they make: which are used and in what order, which are not and
 * why, and for which months they are.
 */
import { arrangeFiles, payPeriods } from '@odt/payslip/plan';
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
  /** Why it could not be read. */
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
  /** How many of the pages have no text, as a scanned page has none. */
  textless: number;
  /** PDFs that say the same as one of `files`, which is there once. */
  copies: { name: string; of: string }[];
  /** PDFs that cannot be used, by what is wrong with them. */
  faults: { fault: PdfFault; files: AddedPdf[] }[];
  /** The months the files are for, the one with most files first, each with the ids of its files. */
  periods: { period: PayPeriod; ids: number[] }[];
}

const isBlank = (text: string): boolean => text.trim() === '';
const isRead = (added: AddedPdf): added is AddedPdf & { reading: PdfReading } => added.reading !== null;

/** Whether every page of a PDF is a picture, so that no payslip can be found in it. */
const isScan = ({ texts }: PdfReading): boolean => texts.every(isBlank);

/** Sorts out what was added, as far as it has been read. */
export function pdfJob(added: readonly AddedPdf[]): PdfJob {
  const read = added.filter(isRead);
  const { files: arranged, copies } = arrangeFiles(
    read.filter(({ reading }) => !isScan(reading)).map((entry) => ({ ...entry, size: entry.file.size })),
  );
  const files = arranged.map(({ name, file: { size: _, ...entry } }) => ({ ...entry, name }));
  const nameOf = new Map(files.map(({ id, name }) => [id, name]));

  const faults = new Map<PdfFault, AddedPdf[]>();
  for (const entry of added) {
    const fault = isRead(entry) && isScan(entry.reading) ? 'scan' : entry.fault;
    if (fault === null) continue;
    const same = faults.get(fault);
    if (same === undefined) faults.set(fault, [entry]);
    else same.push(entry);
  }

  const texts = files.flatMap(({ reading }) => reading.texts);
  return {
    files,
    pageCount: texts.length,
    textless: texts.filter(isBlank).length,
    copies: copies.map(({ file, of }) => ({ name: file.path, of: nameOf.get(of.id) ?? of.path })),
    faults: [...faults].map(([fault, same]) => ({ fault, files: same })),
    periods: payPeriods(files.map(({ reading }) => reading)).map(({ period, files: own }) => ({
      period,
      ids: own.map((index) => files[index].id),
    })),
  };
}
