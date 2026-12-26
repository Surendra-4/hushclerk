/**
 * The sample for PayslipSplit: one PDF with the payslips of six made-up people, one of them two pages
 * long, and the employee list that goes with it. No tax number, bank account or address is in either.
 */
import { writeXlsx } from '@odt/sheets';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { dated, WRITTEN } from './dated';

interface Employee {
  id: string;
  name: string;
  department: string;
  basic: number;
  allowance: number;
  overtime: number;
  /** The hours behind the overtime, which go on a page of their own where there are any. */
  hours?: readonly (readonly [day: string, hours: string])[];
}

const EMPLOYEES: readonly Employee[] = [
  { id: 'EMP001', name: 'Asha Kurian', department: 'Operations', basic: 3200, allowance: 400, overtime: 0 },
  {
    id: 'EMP002',
    name: 'Ravi Dutta',
    department: 'Depot',
    basic: 2400,
    allowance: 250,
    overtime: 180,
    hours: [
      ['Tuesday 3', '2'],
      ['Thursday 12', '3'],
      ['Wednesday 18', '1.5'],
      ['Friday 27', '2.5'],
    ],
  },
  { id: 'EMP003', name: 'Meera Bhat', department: 'Accounts', basic: 2900, allowance: 300, overtime: 0 },
  { id: 'EMP004', name: 'Tom Halvor', department: 'Depot', basic: 2400, allowance: 250, overtime: 60 },
  { id: 'EMP005', name: 'Sofia Marsh', department: 'Sales', basic: 2700, allowance: 500, overtime: 0 },
  { id: 'EMP006', name: 'Omar Keller', department: 'Sales', basic: 2600, allowance: 500, overtime: 0 },
];

const MONTH = 'November 2026';
const [WIDTH, HEIGHT] = [595, 842];
const MARGIN = 56;
const INK = rgb(0.07, 0.09, 0.15);
const QUIET = rgb(0.27, 0.31, 0.4);
const LINE = rgb(0.8, 0.83, 0.87);

const amount = (value: number): string => value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The page's writing tools, which keep to one left and one right edge. */
function pen(page: PDFPage, regular: PDFFont, bold: PDFFont) {
  const at = (text: string, x: number, y: number, { size = 10, strong = false, quiet = false } = {}): void =>
    page.drawText(text, { x, y, size, font: strong ? bold : regular, color: quiet ? QUIET : INK });
  return {
    at,
    endingAt: (text: string, right: number, y: number, look: { size?: number; strong?: boolean } = {}): void =>
      at(text, right - (look.strong ? bold : regular).widthOfTextAtSize(text, look.size ?? 10), y, look),
    rule: (y: number): void =>
      page.drawLine({ start: { x: MARGIN, y }, end: { x: WIDTH - MARGIN, y }, thickness: 0.75, color: LINE }),
  };
}

/** The payroll PDF: a payslip for each employee, one after the other. */
export async function payrollPdf(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const day = new Date(WRITTEN);
  document.setTitle(`Payroll, ${MONTH}`);
  document.setAuthor('Acme Pvt Ltd');
  document.setCreationDate(day);
  document.setModificationDate(day);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const middle = WIDTH / 2;
  const right = WIDTH - MARGIN;

  const startPage = (heading: string): ReturnType<typeof pen> => {
    const tools = pen(document.addPage([WIDTH, HEIGHT]), regular, bold);
    tools.at('Acme Pvt Ltd', MARGIN, HEIGHT - 72, { size: 16, strong: true });
    tools.endingAt(heading, right, HEIGHT - 72, { size: 12 });
    tools.rule(HEIGHT - 88);
    tools.at('Sample data: the company, the people and the figures are made up.', MARGIN, 48, { size: 8, quiet: true });
    return tools;
  };

  for (const { id, name, department, basic, allowance, overtime, hours } of EMPLOYEES) {
    const { at, endingAt, rule } = startPage(`Payslip for ${MONTH}`);
    const facts = [
      ['Employee name', name],
      ['Employee ID', id],
      ['Department', department],
      ['Days paid', '30'],
    ];
    facts.forEach(([label, value], index) => {
      at(label, MARGIN, HEIGHT - 116 - index * 18, { quiet: true });
      at(value, MARGIN + 110, HEIGHT - 116 - index * 18, { strong: index < 2 });
    });

    const earned = basic + allowance + overtime;
    const tax = Math.round(earned * 0.1);
    const pension = Math.round(basic * 0.05);
    const top = HEIGHT - 216;
    rule(top + 18);
    at('Earnings', MARGIN, top, { strong: true });
    endingAt('Amount', middle - 20, top, { strong: true });
    at('Deductions', middle + 20, top, { strong: true });
    endingAt('Amount', right, top, { strong: true });
    rule(top - 10);
    const earnings: [string, number][] = [
      ['Basic pay', basic],
      ['Travel allowance', allowance],
      ['Overtime', overtime],
    ];
    const deductions: [string, number][] = [
      ['Income tax', tax],
      ['Pension', pension],
    ];
    for (const [rows, from, to] of [
      [earnings, MARGIN, middle - 20],
      [deductions, middle + 20, right],
    ] as const) {
      rows.forEach(([label, value], index) => {
        at(label, from, top - 28 - index * 18);
        endingAt(amount(value), to, top - 28 - index * 18);
      });
    }
    rule(top - 76);
    at('Total earned', MARGIN, top - 94, { strong: true });
    endingAt(amount(earned), middle - 20, top - 94, { strong: true });
    at('Total deducted', middle + 20, top - 94, { strong: true });
    endingAt(amount(tax + pension), right, top - 94, { strong: true });
    rule(top - 104);
    at('Net pay', MARGIN, top - 132, { size: 13, strong: true });
    endingAt(amount(earned - tax - pension), right, top - 132, { size: 13, strong: true });

    if (hours === undefined) continue;
    at('The overtime is set out on the next page.', MARGIN, top - 160, { quiet: true });
    // As payroll programs print it: nothing on the second page says whose it is.
    const second = startPage('Overtime, page 2 of 2');
    second.at('Day', MARGIN, HEIGHT - 116, { strong: true });
    second.endingAt('Hours', middle - 20, HEIGHT - 116, { strong: true });
    second.rule(HEIGHT - 126);
    hours.forEach(([label, count], index) => {
      second.at(label, MARGIN, HEIGHT - 144 - index * 18);
      second.endingAt(count, middle - 20, HEIGHT - 144 - index * 18);
    });
  }
  return document.save();
}

/** The employee list, laid out as the page's own example. The passwords say themselves that they are none. */
export async function employeeList(): Promise<Blob> {
  const workbook = await writeXlsx([
    {
      name: 'Employees',
      columns: [{ header: 'Name' }, { header: 'Employee ID' }, { header: 'Department' }, { header: 'Password' }],
      rows: EMPLOYEES.map(({ id, name, department }) => [name, id, department, `dummy-${id.slice(-3)}`]),
    },
  ]);
  return dated(workbook);
}
