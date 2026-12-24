// Writes a two-page file with pdf-lib in both of its layouts:
//   node make-pdf-lib-fixture.mjs <with-object-streams.pdf> <plain.pdf>
// The first is how pdf-lib saves by default (object streams and a cross-reference stream), the
// second is how the payslip tool saves the files it then hands to protectPdf.
import { writeFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const employees = [
  ['EMP0004', 'Meera Iyer'],
  ['EMP0005', 'Vikram Singh'],
];

const document = await PDFDocument.create();
document.setTitle('Payslips EMP0004 and EMP0005');
document.setAuthor('Acme Payroll');
const font = await document.embedFont(StandardFonts.Helvetica);
for (const [id, name] of employees) {
  const page = document.addPage([595, 842]);
  page.drawText('Payslip for November 2026', { x: 56, y: 760, size: 16, font });
  page.drawText(`Employee: ${name}`, { x: 56, y: 730, size: 11, font });
  page.drawText(`Employee ID: ${id}`, { x: 56, y: 712, size: 11, font });
  page.drawText('Net pay: 46,050.00', { x: 56, y: 694, size: 11, font });
}
await writeFile(process.argv[2], await document.save());
await writeFile(process.argv[3], await document.save({ useObjectStreams: false }));
