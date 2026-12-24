import { describe, expect, it } from 'vitest';
import { analysePayslips } from '../src/index';
import { flagged, loadPayroll } from './support';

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
  'scanned',
  'problems',
];

describe('analysing the payrolls kept as fixtures', () => {
  it.each(PAYROLLS)('%s: every page goes to its employee and exactly the planted problems are flagged', async (name) => {
    const payroll = loadPayroll(name);
    const analysis = await analysePayslips({ pdf: payroll.pdf, list: payroll.list });

    expect(analysis.pages.map((page) => page.employee)).toEqual(payroll.pages);
    expect(flagged(analysis)).toEqual(payroll.problems);
    expect(analysis.pages.every((page) => (page.employee === null) === (page.reason === null))).toBe(true);
  });

  // The list keeps a number without the zeros the payslips print in front of it, or the other
  // way round; in the third payroll two rows are the same number and differ only in padding.
  it.each(['padded-on-page', 'padded-on-list', 'same-number-twice'])(
    '%s: an ID that is a number is matched whatever its padding, by the ID alone',
    async (name) => {
      const payroll = loadPayroll(name);
      const { headers, rows, idColumn } = payroll.list;
      expect(rows.map((row) => row[0])).not.toEqual(payroll.printedIds);

      const analysis = await analysePayslips({ pdf: payroll.pdf, list: { headers, rows, idColumn } });

      expect(analysis.pages).toEqual(
        payroll.pages.map((employee) => ({ employee, reason: employee === null ? null : 'id' })),
      );
      expect(flagged(analysis)).toEqual(payroll.problems);
    },
  );
});
