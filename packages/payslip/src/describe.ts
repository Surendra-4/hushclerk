import type { JobFile } from './api';

const LISTED_AT_MOST = 5;

/** Where a page of a job is: which of its files, and which page of that file. Both count from 0. */
export interface PagePlace {
  file: number;
  page: number;
}

/** Finds the file and the place in it of a page of a job. Throws RangeError for a page the job does not have. */
export function placeOf(page: number, files: readonly JobFile[]): PagePlace {
  let first = 0;
  for (const [file, { pageCount }] of files.entries()) {
    if (page >= first && page < first + pageCount) return { file, page: page - first };
    first += pageCount;
  }
  throw new RangeError(`The job has ${first} pages, and no page ${page + 1}`);
}

/** The pages that each file has among `pages`, counted in that file. `pages` are pages of the job, ascending. */
function byFile(pages: readonly number[], files: readonly JobFile[]): { file: JobFile; pages: number[] }[] {
  const groups: { file: JobFile; pages: number[] }[] = [];
  let first = 0;
  let next = 0;
  for (const file of files) {
    const own: number[] = [];
    for (; next < pages.length && pages[next] < first + file.pageCount; next++) own.push(pages[next] - first);
    if (own.length > 0) groups.push({ file, pages: own });
    first += file.pageCount;
  }
  return groups;
}

/**
 * Page numbers of one file as a person counts them, with runs folded: "3", "3–5", "1, 4–6, 9".
 * `pages` are zero-based and ascending.
 */
function pageNumbers(pages: readonly number[]): string {
  const runs: string[] = [];
  for (let index = 0; index < pages.length; index++) {
    const first = pages[index];
    let last = first;
    while (pages[index + 1] === last + 1) last = pages[++index];
    runs.push(first === last ? String(first + 1) : `${first + 1}–${last + 1}`);
  }
  return runs.join(', ');
}

const numbered = (pages: readonly number[], word = 'page'): string =>
  `${word}${pages.length === 1 ? '' : 's'} ${pageNumbers(pages)}`;

/**
 * Pages as a table lists them. In a job of one file their numbers: "3–5, 9". In a job of several the
 * file they are in, and their numbers where it has more than one page: "Ramesh Kumar.pdf",
 * "payroll.pdf, pages 3–5". `pages` are ascending.
 */
export function listPages(pages: readonly number[], files: readonly JobFile[]): string {
  if (files.length === 1) return pageNumbers(pages);
  return byFile(pages, files)
    .map(({ file, pages: own }) => (file.pageCount === 1 ? file.name : `${file.name}, ${numbered(own)}`))
    .join('; ');
}

/**
 * Pages as a sentence names them: "page 3" or "pages 3–5, 9" in a job of one file, and in a job of
 * several "Ramesh Kumar.pdf" or "pages 3–5 of payroll.pdf". `atStart` begins the sentence with them.
 */
export function namePages(pages: readonly number[], files: readonly JobFile[], atStart = false): string {
  const word = atStart ? 'Page' : 'page';
  if (files.length === 1) return numbered(pages, word);
  return nameList(
    byFile(pages, files).map(({ file, pages: own }, index) =>
      file.pageCount === 1 ? file.name : `${numbered(own, index === 0 ? word : 'page')} of ${file.name}`,
    ),
  );
}

/** "A", "A and B", "A, B and C"; a long list is cut short: "A, B, C, D, E and 7 more". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  const shown = names.length > LISTED_AT_MOST ? names.slice(0, LISTED_AT_MOST) : names.slice(0, -1);
  const rest = names.length > LISTED_AT_MOST ? `${names.length - LISTED_AT_MOST} more` : names[names.length - 1];
  return `${shown.join(', ')} and ${rest}`;
}
