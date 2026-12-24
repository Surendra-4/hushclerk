import { readFileSync } from 'node:fs';
import path from 'node:path';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import type { EmployeeList } from '../src/index';
import { FIXTURES, listOf, loadPayroll } from './support';

/**
 * The same five payslips as other programs write them:
 * - from-libreoffice.pdf: an HTML page converted by LibreOffice 24.2 (soffice --convert-to pdf),
 *   with embedded font subsets and a link on every page;
 * - from-chrome.pdf: the same page printed to PDF by Chromium 161;
 * - embedded-font.pdf: reportlab with an embedded TrueType font, names in capitals.
 * linearized.pdf is fixtures/plain.pdf rewritten by qpdf 11 with object streams and
 * linearization (qpdf --object-streams=generate --linearize).
 */
const FIVE = listOf([
  ['EMP001', 'Ramesh Kumar'],
  ['EMP002', 'José García'],
  ['EMP003', 'Zoë Müller-Schmidt'],
  ['EMP004', 'S. K. Sharma'],
  ['EMP005', 'Priya Nair'],
]);

describe('payrolls written by other programs', () => {
  it.each<[string, EmployeeList, boolean]>([
    ['from-libreoffice', FIVE, true],
    ['from-chrome', FIVE, true],
    ['embedded-font', FIVE, false],
    ['linearized', loadPayroll('plain').list, false],
  ])('%s: is read, split and comes out page for page', async (name, list, hasLinks) => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, `${name}.pdf`))]);

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis.pages).toEqual(list.rows.map((_, employee) => ({ employee, reason: 'id-and-name' })));
    expect(analysis.problems).toEqual([]);
    expect(analysis.period?.label).toBe('Nov2026');

    const built = await buildPayslips({
      pdf,
      list,
      assignment: analysis.pages.map((page) => page.employee),
      fileName: '{id}.pdf',
      period: '',
    });

    expect(built.annotationsDropped).toBe(hasLinks);
    const archive = await openZip(built.zip);
    for (const file of built.files) {
      const again = await analysePayslips({ pdf: await archive.blob(file.fileName, 'application/pdf'), list });
      expect(again.pages).toEqual([{ employee: file.employee, reason: 'id-and-name' }]);
    }
  });
});
