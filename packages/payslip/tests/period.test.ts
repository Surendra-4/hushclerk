import { describe, expect, it } from 'vitest';
import { analysePayslips } from '../src/index';
import type { PayPeriod } from '../src/index';
import { listOf, loadPayroll, pdfOfPages } from './support';

const list = listOf([['EMP001', 'Ramesh Kumar']]);

async function periodOf(...pages: string[][]): Promise<PayPeriod | null> {
  const { period } = await analysePayslips({ pdf: await pdfOfPages(pages), list });
  return period;
}

describe('suggesting the pay period', () => {
  it.each([
    ['Payslip for the month of November 2026', 'Nov2026'],
    ['SALARY SLIP - NOV 2026', 'Nov2026'],
    ['Pay period: Nov-26', 'Nov2026'],
    ["Salary for Feb'27", 'Feb2027'],
    ['Wages for September, 2025', 'Sep2025'],
    ['Pay slip Sept. 2025', 'Sep2025'],
    ['Month: 11/2026', 'Nov2026'],
    ['Month: 3-2026', 'Mar2026'],
    ['Period 2026-11', 'Nov2026'],
  ])('reads "%s" as %s', async (heading, label) => {
    const period = await periodOf(['ID: EMP001', heading]);

    expect(period?.label).toBe(label);
  });

  it('gives the year and month as numbers too', async () => {
    expect(await periodOf(['Payslip for the month of November 2026'])).toEqual({
      year: 2026,
      month: 11,
      label: 'Nov2026',
    });
  });

  it('does not take a date for a period', async () => {
    const period = await periodOf([
      'ID: EMP001',
      'Date of joining: 17-Oct-2019',
      'Paid on 30 November 2026',
      'Credited 30/11/2026',
      'Printed 2026-12-01',
      'Financial year 2026-27',
      'Summary 2026 of marching orders',
    ]);

    expect(period).toBeNull();
  });

  it('prefers the month most of the first pages name over one named once', async () => {
    const slip = (month: string): string[] => ['ID: EMP001', `Payslip for ${month}`, 'Arrears of October 2026: nil'];
    const period = await periodOf(
      ['Payroll register', 'Printed in December 2026'],
      slip('November 2026'),
      slip('November 2026'),
      slip('November 2026'),
    );

    expect(period?.label).toBe('Nov2026');
  });

  it('prefers a month that is spelled out over one in figures', async () => {
    const period = await periodOf(['ID: EMP001', 'Voucher 3/2025', 'Salary for November 2026']);

    expect(period?.label).toBe('Nov2026');
  });

  it('finds the period of a generated payroll', async () => {
    const { pdf, list: employees, period } = loadPayroll('cover');
    const analysis = await analysePayslips({ pdf, list: employees });

    expect(analysis.period).toMatchObject(period);
  });
});
