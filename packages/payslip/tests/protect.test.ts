import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { PdfEncryption } from '@odt/pdf-protect';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import type { BuildResult } from '../src/index';
import type { Payroll } from './support';
import { hasTool, loadPayroll, run, unpack } from './support';

async function buildProtected(payroll: Payroll, encryption: PdfEncryption): Promise<BuildResult> {
  const { pdf, list, passwordColumn, pages } = payroll;
  return buildPayslips({
    pdf,
    list,
    assignment: pages,
    fileName: '{id}.pdf',
    period: '',
    protection: { passwordColumn, encryption },
  });
}

describe('protected payslips', () => {
  it.each<PdfEncryption>(['aes-256', 'aes-128'])('cannot be read without a password (%s)', async (encryption) => {
    const payroll = loadPayroll('plain');

    const built = await buildProtected(payroll, encryption);

    const archive = await openZip(built.zip);
    expect(built.files).toHaveLength(12);
    for (const file of built.files) {
      expect(file.protected).toBe(true);
      const locked = await archive.blob(file.fileName, 'application/pdf');
      await expect(analysePayslips({ pdf: locked, list: payroll.list })).rejects.toMatchObject({
        code: 'password-protected',
      });
    }
  });

  it('still builds everyone else when one password cannot be used', async () => {
    const payroll = loadPayroll('plain');
    payroll.list.rows[2][payroll.passwordColumn] = 'José1990';
    payroll.list.rows[5][payroll.passwordColumn] = '';

    const built = await buildProtected(payroll, 'aes-256');

    expect(built.unusablePassword).toEqual([2]);
    expect(built.missingPassword).toEqual([5]);
    expect(built.files.map((file) => file.employee)).toEqual([0, 1, 3, 4, 6, 7, 8, 9, 10, 11]);
    const archive = await openZip(built.zip);
    for (const file of built.files) {
      const locked = await archive.blob(file.fileName, 'application/pdf');
      await expect(analysePayslips({ pdf: locked, list: payroll.list })).rejects.toMatchObject({
        code: 'password-protected',
      });
    }
  });

  it('leaves open the payslips it is told to, among locked ones', async () => {
    const payroll = loadPayroll('plain');
    const { pdf, list, passwordColumn, pages } = payroll;
    list.rows[2][passwordColumn] = '';
    list.rows[5][passwordColumn] = 'Müller-1990';

    const built = await buildPayslips({
      pdf,
      list,
      assignment: pages,
      fileName: '{id}.pdf',
      period: '',
      protection: { passwordColumn, encryption: 'aes-256', leaveUnlocked: [2, 5] },
    });

    expect(built.files).toHaveLength(12);
    expect(built.files.filter((file) => !file.protected).map((file) => file.employee)).toEqual([2, 5]);
    expect([built.missingPassword, built.unusablePassword]).toEqual([[], []]);
    const archive = await openZip(built.zip);
    for (const file of built.files) {
      const payslip = await archive.blob(file.fileName, 'application/pdf');
      if (file.protected) {
        await expect(analysePayslips({ pdf: payslip, list })).rejects.toMatchObject({ code: 'password-protected' });
      } else {
        const read = await analysePayslips({ pdf: payslip, list });
        expect(read.pages.map((page) => page.employee)).toEqual([file.employee]);
      }
    }
  });

  describe.skipIf(!hasTool('qpdf') || !hasTool('pdftotext'))('checked with qpdf and pdftotext', () => {
    it.each<PdfEncryption>(['aes-256', 'aes-128'])(
      'open with the password of the cell, not with the spaces around it (%s)',
      async (encryption) => {
        const payroll = loadPayroll('plain');
        payroll.list.rows[0][payroll.passwordColumn] = '  Open Sesame \t';

        const built = await buildProtected(payroll, encryption);
        const { dir } = await unpack(built.zip, `protected-trimmed-${encryption}`);

        const locked = path.join(dir, built.files[0].fileName);
        expect(spawnSync('qpdf', ['--password=Open Sesame', '--check', locked]).status).toBe(0);
        expect(spawnSync('qpdf', ['--password=  Open Sesame \t', '--check', locked]).status).toBe(2);
        expect(spawnSync('qpdf', ['--password=OpenSesame', '--check', locked]).status).toBe(2);
      },
    );

    it.each<[PdfEncryption, string, string]>([
      ['aes-256', 'two-page', 'R = 6'],
      ['aes-128', 'two-page', 'R = 4'],
      ['aes-256', 'shared-resources', 'R = 6'],
    ])('open with their own employee’s password and no other (%s, %s)', async (encryption, name, revision) => {
      const payroll = loadPayroll(name);
      const { rows } = payroll.list;

      const built = await buildProtected(payroll, encryption);
      const { dir } = await unpack(built.zip, `protected-${name}-${encryption}`);

      for (const file of built.files) {
        const locked = path.join(dir, file.fileName);
        const [id, , password] = rows[file.employee];
        const stranger = rows[(file.employee + 1) % rows.length][payroll.passwordColumn];

        // Exit status 0: a password is needed to open the file.
        expect(spawnSync('qpdf', ['--requires-password', locked]).status).toBe(0);
        expect(spawnSync('qpdf', [`--password=${stranger}`, '--check', locked]).status).toBe(2);
        const check = run('qpdf', [`--password=${password}`, '--check', locked]);
        expect(check).toContain(revision);
        expect(check).toContain('No syntax or stream encoding errors found');
        expect(run('pdfinfo', ['-upw', password, locked])).toMatch(new RegExp(`Pages:\\s+${file.pages.length}\\b`));
        const text = run('pdftotext', ['-upw', password, '-layout', locked, '-']);
        expect(text).toContain(`Employee ID:               ${id}`);
      }
    });
  });
});
