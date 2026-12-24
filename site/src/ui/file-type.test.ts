import { expect, it } from 'vitest';
import { fileType } from './file-type';

it.each([
  ['Offer letter.docx', 'DOCX', 'word'],
  ['Budget 2026.xlsx', 'XLSX', 'excel'],
  ['customers.csv', 'CSV', 'excel'],
  ['Pitch.pptx', 'PPTX', 'powerpoint'],
  ['payroll-december.pdf', 'PDF', 'pdf'],
  ['clinic.accdb', 'ACCDB', 'access'],
  ['stock.mdb', 'MDB', 'access'],
  ['Outlook for Mac Archive.olm', 'OLM', 'mail'],
  ['Re- invoice.msg', 'MSG', 'mail'],
  ['All mail Including Spam and Trash.mbox', 'MBOX', 'mail'],
  ['Tower B baseline.xer', 'XER', 'schedule'],
])('reads %s as %s in the %s family', (fileName, label, kind) => {
  expect(fileType(fileName)).toEqual({ label, kind });
});

it('puts the older Office formats in their families', () => {
  expect(fileType('memo.doc').kind).toBe('word');
  expect(fileType('ledger.xls').kind).toBe('excel');
  expect(fileType('slides.ppt').kind).toBe('powerpoint');
});

it('ignores the capitals of an extension', () => {
  expect(fileType('REPORT.DOCX')).toEqual({ label: 'DOCX', kind: 'word' });
});

it('goes by the last extension', () => {
  expect(fileType('export.docx.pdf')).toEqual({ label: 'PDF', kind: 'pdf' });
  expect(fileType('Reports/2026/q4.final.xlsx')).toEqual({ label: 'XLSX', kind: 'excel' });
});

it('labels a file of another type without giving it a family', () => {
  expect(fileType('updated-files.zip')).toEqual({ label: 'ZIP', kind: undefined });
});

it('calls a name without an extension a file', () => {
  expect(fileType('README')).toEqual({ label: 'FILE', kind: undefined });
  expect(fileType('Minutes of 3. December')).toEqual({ label: 'FILE', kind: undefined });
  expect(fileType('toString')).toEqual({ label: 'FILE', kind: undefined });
});
