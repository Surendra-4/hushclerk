import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import { loadPayroll } from './support';

const PAYROLLS = [
  'plain',
  'two-page',
  'table',
  'caps-surname-first',
  'numeric-ids',
  'padded-on-page',
  'padded-on-list',
  'same-number-twice',
  'cover',
  'landscape',
  'rotated',
  'initials',
  'shared-resources',
  'problems',
];

describe('building the payrolls kept as fixtures', () => {
  it.each(PAYROLLS)('%s: each file holds its employee’s pages and nobody else’s', async (name) => {
    const payroll = loadPayroll(name);
    const { pdf, list } = payroll;
    const analysis = await analysePayslips({ pdf, list });
    const assignment = analysis.pages.map((page) => page.employee);

    const built = await buildPayslips({ pdf, list, assignment, fileName: '{name}_{period}.pdf', period: 'Nov2026' });

    const employees = [...new Set(assignment.filter((employee) => employee !== null))].sort((a, b) => a - b);
    expect(built.files.map((file) => file.employee)).toEqual(employees);
    expect(built.missingPassword).toEqual([]);
    expect(built.unusablePassword).toEqual([]);
    expect(built.annotationsDropped).toBe(false);

    const archive = await openZip(built.zip);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      '_summary.xlsx',
      ...built.files.map((file) => file.fileName),
    ]);

    for (const file of built.files) {
      const expectedPages = assignment.flatMap((employee, page) => (employee === file.employee ? [page] : []));
      expect(file.pages).toEqual(expectedPages);
      expect(file.protected).toBe(false);
      expect(file.fileName).toBe(`${list.rows[file.employee][1].replaceAll(' ', '_')}_Nov2026.pdf`);

      // Read back, the file is that employee's and no one else's: page for page what the
      // analysis said of the same pages in the payroll.
      const again = await analysePayslips({ pdf: await archive.blob(file.fileName, 'application/pdf'), list });
      expect(again.pages).toEqual(expectedPages.map((page) => analysis.pages[page]));
    }

    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.rows[0]).toEqual(['Employee', 'ID', 'File', 'Pages', 'Protected', 'Note']);
    expect(summary.rows).toHaveLength(list.rows.length + 1);
    for (const file of built.files) {
      const row = summary.rows[file.employee + 1];
      expect(row.slice(0, 3)).toEqual([list.rows[file.employee][1], list.rows[file.employee][0], file.fileName]);
      expect(row[4]).toBe('No');
    }
  });
});
