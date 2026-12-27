import type { PayPeriod } from '@odt/payslip/plan';
import { describe, expect, it } from 'vitest';
import { pdfJob } from './pdfs';
import type { AddedPdf } from './pdfs';
import type { PdfFault } from './words';

const OCTOBER: PayPeriod = { year: 2026, month: 10, label: 'Oct2026' };
const NOVEMBER: PayPeriod = { year: 2026, month: 11, label: 'Nov2026' };

let lastId = 0;
const added = (path: string, changes: Partial<AddedPdf>): AddedPdf => ({
  id: ++lastId,
  file: new File(['%PDF'], path.slice(path.lastIndexOf('/') + 1)),
  path,
  reading: null,
  fault: null,
  ...changes,
});
const read = (path: string, texts: string[] = [path], ...periods: PayPeriod[]): AddedPdf => added(path, { reading: { digest: path, texts, periods } });
const failed = (path: string, fault: PdfFault): AddedPdf => added(path, { fault });

describe('the job that the added PDFs make', () => {
  it('has the files that were read, in the order of their names, and counts their pages', () => {
    const job = pdfJob([read('b.pdf', ['1', '2', ' ']), added('later.pdf', {}), read('a.pdf')]);

    expect(job.files.map(({ name }) => name)).toEqual(['a.pdf', 'b.pdf']);
    expect(job).toMatchObject({ pageCount: 4, textless: [3], copies: [], faults: [], periods: [] });
  });

  it('is empty until something has been read', () => {
    expect(pdfJob([])).toEqual({ files: [], pageCount: 0, textless: [], copies: [], faults: [], periods: [] });
    expect(pdfJob([added('a.pdf', {})]).files).toEqual([]);
  });

  it('goes on without the files that cannot be used, and groups them by what is wrong', () => {
    const scan = read('scan.pdf', ['', ' \n']);
    const locked = [failed('b.pdf', 'password-protected'), failed('c.pdf', 'password-protected')];
    const damaged = failed('d.pdf', 'damaged');
    const job = pdfJob([scan, locked[0], damaged, read('a.pdf'), locked[1]]);

    expect(job.files.map(({ name }) => name)).toEqual(['a.pdf']);
    expect(job.pageCount).toBe(1);
    expect(job.textless).toEqual([]);
    expect(job.faults).toEqual([
      { fault: 'scan', files: [{ id: scan.id, name: 'scan.pdf' }] },
      { fault: 'password-protected', files: [{ id: locked[0].id, name: 'b.pdf' }, { id: locked[1].id, name: 'c.pdf' }] },
      { fault: 'damaged', files: [{ id: damaged.id, name: 'd.pdf' }] },
    ]);
  });

  it('tells a PDF with no pages from a scan', () => {
    const { files, faults } = pdfJob([read('none.pdf', []), read('scan.pdf', [''])]);

    expect(files).toEqual([]);
    expect(faults.map(({ fault, files: same }) => [fault, same.map(({ name }) => name)])).toEqual([['no-pages', ['none.pdf']], ['scan', ['scan.pdf']]]);
  });

  it('names a file that cannot be used by its folder too, where another is called the same', () => {
    const { files, faults } = pdfJob([
      read('Oct/Ramesh.pdf'),
      failed('Nov/Ramesh.pdf', 'damaged'),
      failed('Nov/Anil.pdf', 'damaged'),
      failed('Priya.pdf', 'damaged'),
      failed('Priya.pdf', 'damaged'),
    ]);

    expect(files.map(({ name }) => name)).toEqual(['Ramesh.pdf']);
    expect(faults[0].files.map(({ name }) => name)).toEqual(['Nov/Ramesh.pdf', 'Anil.pdf', 'Priya.pdf', 'Priya (2).pdf']);
  });

  it('uses a copy once, and the copy takes over when the first is taken out', () => {
    const [first, second] = [read('Oct/Ramesh.pdf', ['same']), read('Ramesh (1).pdf', ['same'])];

    const both = pdfJob([second, first]);
    expect(both.files.map(({ id }) => id)).toEqual([first.id]);
    expect(both.copies).toEqual([{ name: 'Ramesh (1).pdf', of: 'Ramesh.pdf' }]);
    expect(pdfJob([second]).files.map(({ id }) => id)).toEqual([second.id]);
    // A folder dropped a second time brings the same paths. The two are one name to the visitor.
    expect(pdfJob([first, read(first.path, ['same'])]).copies).toEqual([{ name: 'Ramesh.pdf', of: 'Ramesh.pdf' }]);
  });

  it('sorts the files by pay period', () => {
    const files = [read('a.pdf', ['a'], OCTOBER), read('b.pdf', ['b'], NOVEMBER), read('c.pdf', ['c'], NOVEMBER), read('d.pdf', ['d'])];

    expect(pdfJob(files).periods).toEqual([
      { period: NOVEMBER, files: [{ id: files[1].id, name: 'b.pdf' }, { id: files[2].id, name: 'c.pdf' }] },
      { period: OCTOBER, files: [{ id: files[0].id, name: 'a.pdf' }] },
    ]);
  });
});
