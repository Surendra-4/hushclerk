/**
 * Times what the payslip tool does once per employee: protecting a one-page file that was cut out
 * of a payroll PDF with pdf-lib, each with its own password.
 *
 *   .venv/bin/python packages/pdf-protect/scripts/make-fixtures.py payslips 300 packages/pdf-protect/.tmp/payslips-300.pdf
 *   npx tsx packages/pdf-protect/scripts/bench.ts packages/pdf-protect/.tmp/payslips-300.pdf [--check]
 *
 * With --check, qpdf then opens every protected file with its password and is refused without.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { protectPdf } from '../src/index';

const [source, flag] = process.argv.slice(2);
if (source === undefined) throw new Error('usage: bench.ts <payroll.pdf> [--check]');

const payroll = await PDFDocument.load(readFileSync(source));
const payslips: Uint8Array[] = [];
for (const index of payroll.getPageIndices()) {
  const payslip = await PDFDocument.create();
  const [page] = await payslip.copyPages(payroll, [index]);
  payslip.addPage(page);
  // The payslip tool saves without object streams.
  payslips.push(await payslip.save({ useObjectStreams: false }));
}
// Shaped like the PAN that Indian payroll commonly uses as the password.
const passwords = payslips.map((_, index) => `ABCDE${String(index).padStart(4, '0')}F`);
const megabytes = (bytes: Uint8Array[]): string => (bytes.reduce((total, file) => total + file.length, 0) / 1e6).toFixed(2);
console.log(`${payslips.length} payslips, ${megabytes(payslips)} MB before protection`);

const work = mkdtempSync(join(tmpdir(), 'pdf-protect-bench-'));
for (const encryption of ['aes-256', 'aes-128'] as const) {
  const started = performance.now();
  const cpuBefore = process.cpuUsage();
  const outputs: Uint8Array[] = [];
  for (const [index, payslip] of payslips.entries()) {
    outputs.push(await protectPdf(payslip, { userPassword: passwords[index], encryption }));
  }
  const wall = performance.now() - started;
  const cpu = process.cpuUsage(cpuBefore);
  console.log(
    `${encryption}: ${(wall / 1000).toFixed(2)} s in all, ${(wall / outputs.length).toFixed(1)} ms a file ` +
      `(${((cpu.user + cpu.system) / 1e6).toFixed(2)} s of processor time), ${megabytes(outputs)} MB after`,
  );

  if (flag === '--check') {
    let opened = 0;
    let refused = 0;
    for (const [index, output] of outputs.entries()) {
      const file = join(work, `${encryption}-${index}.pdf`);
      writeFileSync(file, output);
      if (spawnSync('qpdf', [`--password=${passwords[index]}`, '--check', file]).status === 0) opened++;
      if (spawnSync('qpdf', ['--check', file]).status === 2) refused++;
    }
    console.log(`${encryption}: of ${outputs.length} files qpdf opens ${opened} with the password and refuses ${refused} without`);
  }
}
rmSync(work, { recursive: true, force: true });
