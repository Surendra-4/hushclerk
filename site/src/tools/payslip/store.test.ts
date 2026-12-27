import type { IntakeFile } from '@odt/app-kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addFiles, addList, expectSample, list, pdfs, startOver, unusedList } from './store';

// The store starts its worker only when the screen is mounted, which here it never is: nothing is read.
vi.mock('./payslip.worker?worker&url', () => ({ default: 'payslip.worker.js' }));

const made = (name: string): File => new File([name], name);
const intake = (file: File): IntakeFile => ({ file, path: file.name });

/** Every file that came as the sample's in the walk so far. */
const ofSample = new Set<File>();

/** What a visitor can do to the job, each with the files it brings. */
const ACTIONS: readonly (readonly [string, () => File[]])[] = [
  [
    'the sample',
    () => {
      // Fetched anew each time it is asked for.
      const files = [made('Sample payroll.pdf'), made('Sample employee list.xlsx')];
      for (const file of files) ofSample.add(file);
      expectSample(files);
      addFiles(files.map(intake));
      return files;
    },
  ],
  [
    'PDFs of their own',
    () => {
      const files = [made('October.pdf'), made('November.pdf')];
      addFiles(files.map(intake));
      return files;
    },
  ],
  [
    'a list of their own',
    () => {
      const files = [made('employees.csv')];
      addFiles(files.map(intake));
      return files;
    },
  ],
  [
    'a list of their own opened in step 2',
    () => {
      const files = [made('staff.csv')];
      addList(files.map(intake));
      return files;
    },
  ],
  [
    'PDFs and a list of their own together',
    () => {
      const files = [made('payroll.pdf'), made('people.csv')];
      addFiles(files.map(intake));
      return files;
    },
  ],
];

const orders = (length: number): (typeof ACTIONS)[] =>
  length === 0 ? [[]] : orders(length - 1).flatMap((order) => ACTIONS.map((action) => [...order, action]));

beforeEach(() => {
  startOver();
});

describe('the sample and the visitor’s own files', () => {
  it.each([1, 2, 3].flatMap(orders).map((order) => [order.map(([what]) => what).join(', then '), order] as const))(
    'never stand in one job: %s',
    (_what, order) => {
      for (const [what, act] of order) {
        const files = act();
        const held = [...pdfs.value.map(({ file }) => file), ...(list.value === null ? [] : [list.value.file])];
        const theSample = what === 'the sample';

        // The PDFs and the list that they would be matched against are both the visitor's or both the sample's.
        expect(new Set(held.map((file) => ofSample.has(file))).size).toBeLessThanOrEqual(1);
        // And they are of what was done last.
        expect(held.filter((file) => ofSample.has(file) !== theSample)).toEqual([]);
        // Its PDFs are in the job, and its list is, unless the visitor had one of their own that stays.
        for (const file of files.filter(({ name }) => name.endsWith('.pdf'))) expect(pdfs.value.map((entry) => entry.file)).toContain(file);
        expect(list.value !== null || files.every(({ name }) => name.endsWith('.pdf'))).toBe(true);
        // The sample brings no choice of lists with it, however often it is asked for.
        if (theSample) expect(unusedList.value).toBeNull();
      }
    },
  );
});
