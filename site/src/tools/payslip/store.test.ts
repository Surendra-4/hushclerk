import type { IntakeFile } from '@odt/app-kit';
import type { SheetData } from '@odt/sheets';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addFiles,
  addList,
  dismissUnusedList,
  expectSample,
  list,
  mountStore,
  pdfs,
  readingUnused,
  startOver,
  takeUnusedList,
  unusedList,
} from './store';

// The store starts its worker only when the screen is mounted. Where a test mounts it, the engine is this one,
// which reads a list only when the test hands over what is in it.
const reads = vi.hoisted(() => [] as { give: (sheets: SheetData[]) => void; refuse: (error: Error) => void }[]);
vi.mock('./payslip.worker?worker&url', () => ({ default: 'payslip.worker.js' }));
vi.mock('../../ui/start-worker', () => ({ startWorker: () => ({}) }));
vi.mock('@odt/app-kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@odt/app-kit')>()),
  wrap: () => ({
    readList: () => new Promise<SheetData[]>((give, refuse) => reads.push({ give, refuse })),
    cancel: () => Promise.resolve(),
    closePdf: () => Promise.resolve(),
    terminate: () => {},
  }),
}));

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

describe('taking the list that was not used', () => {
  const sheetOf = (...names: string[]): SheetData[] => [{ name: 'Staff', rows: [['Name'], ...names.map((name) => [name])] }];
  /** Once what the engine gave has arrived. */
  const arrived = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));
  const held = (): string | undefined => list.value?.file.name;
  let unmount: () => void;

  beforeEach(() => {
    reads.length = 0;
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('removeEventListener', () => {});
    unmount = mountStore();
  });
  afterEach(() => {
    unmount();
    vi.unstubAllGlobals();
  });

  /** A job with the list employees.csv, and two.csv on offer beside it. */
  async function offer(): Promise<void> {
    addList([intake(made('employees.csv'))]);
    reads[0].give(sheetOf('Asha', 'Ravi'));
    await arrived();
    addFiles([intake(made('two.csv'))]);
  }

  it('leaves the job’s list in place until the offered one is read, and then puts it there', async () => {
    await offer();
    const taken = takeUnusedList();
    expect(held()).toBe('employees.csv');
    reads[1].give(sheetOf('Meena'));
    await taken;

    expect(held()).toBe('two.csv');
    expect(unusedList.value).toBeNull();
  });

  it('says at once that the offered list is being read, and reads it once however often it is asked for', async () => {
    await offer();
    expect(readingUnused.value).toBe(false);
    const taken = takeUnusedList();
    expect(readingUnused.value).toBe(true);
    const again = takeUnusedList();
    // The job's own list, and the offered one once.
    expect(reads).toHaveLength(2);
    reads[1].give(sheetOf('Meena'));
    await Promise.all([taken, again]);

    expect(held()).toBe('two.csv');
    expect(readingUnused.value).toBe(false);
  });

  it('keeps the job’s list where the offered one cannot be read, and says why in the note', async () => {
    await offer();
    const before = list.value;
    const taken = takeUnusedList();
    reads[1].refuse(new Error('changed'));
    await taken;

    expect(list.value).toBe(before);
    expect(unusedList.value?.failure?.message).toBe('two.csv could not be read from your computer.');
    expect(readingUnused.value).toBe(false);
  });

  it.each([
    ['“Dismiss” was pressed', () => dismissUnusedList(), 'employees.csv'],
    ['another list was opened', () => addList([intake(made('staff.csv'))]), 'staff.csv'],
    ['the job was started over', () => startOver(), undefined],
  ] as const)('drops what is read after %s', async (_when, answer, left) => {
    await offer();
    const taken = takeUnusedList();
    answer();
    expect(readingUnused.value).toBe(false);
    reads[1].give(sheetOf('Meena'));
    await taken;

    expect(held()).toBe(left);
    expect(unusedList.value).toBeNull();
  });

  it('is not undone by a list of the job that is read after it', async () => {
    addList([intake(made('employees.csv'))]);
    addFiles([intake(made('two.csv'))]);
    const taken = takeUnusedList();
    reads[1].give(sheetOf('Meena'));
    await taken;
    reads[0].give(sheetOf('Asha', 'Ravi'));
    await arrived();

    expect(held()).toBe('two.csv');
    expect(list.value?.sheets).toEqual(sheetOf('Meena'));
  });
});
