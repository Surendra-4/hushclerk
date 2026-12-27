import { protectPdf } from '@odt/pdf-protect';
import { createZip } from '@odt/zip';
import type { ZipInput } from '@odt/zip';
import type { BuildRequest, BuildResult, PayslipFile, RunOptions } from './api';
import { pagesByEmployee } from './assignment';
import { nameFiles, readPattern } from './file-names';
import { createCheckpoint } from './pace';
import { passwordFault, passwordOf } from './passwords';
import { PayslipError } from './payslip-error';
import { checkColumn, readRoster } from './roster';
import { createPageSource } from './page-source';
import { SUMMARY_NAME, writeSummary } from './summary';
import type { Outcome } from './summary';

/**
 * Step two: writes one PDF per employee from the pages assigned to them, named from the pattern
 * and, when asked, locked with the employee's own password, and returns them in a ZIP with a
 * summary sheet. Only one payslip is held in memory at a time, and of the PDFs only those whose pages
 * are still wanted.
 *
 * With protection, an employee named in `leaveUnlocked` gets an unlocked file. Any other whose
 * password is missing or cannot be used gets no file and is named in the result and in the
 * summary; everyone else is built all the same.
 *
 * Rejects with PayslipError, or with the signal's reason when aborted.
 */
export async function buildPayslips(request: BuildRequest, options: RunOptions = {}): Promise<BuildResult> {
  const { files: sources, list, assignment, protection } = request;
  const checkpoint = createCheckpoint(options.signal);
  await checkpoint();

  const roster = readRoster(list);
  if (protection !== undefined) checkColumn(protection.passwordColumn, 'password');
  const pattern = readPattern(request.fileName, list, protection?.passwordColumn);
  if (pattern.fault !== null) throw new PayslipError('invalid-template', pattern.fault.message);

  // The assignment goes by the place of a page in the job, so every file has to be where it was.
  let pageCount = 0;
  for (const file of sources) {
    if (file.firstPage !== pageCount) {
      throw new PayslipError(
        'assignment-mismatch',
        `${file.name} is not in the place it had among the files when they were analysed. Analyse them again.`,
      );
    }
    pageCount += file.pageCount;
  }
  if (assignment.length !== pageCount) {
    throw new PayslipError(
      'assignment-mismatch',
      `The assignment covers ${assignment.length} pages but the PDFs of this job have ${pageCount}. Analyse them again.`,
    );
  }
  const pagesOf = pagesByEmployee(assignment, list.rows.length);
  // Everyone who has pages is named, whether or not their file is then written, so that
  // nobody's file name depends on somebody else's password.
  const employees = [...pagesOf.keys()];
  const names = nameFiles(pattern.parts, list, request.period, employees);

  // Every password is judged before anything is written, so that one the lock would refuse
  // costs that employee their file and not everyone the build.
  const leftUnlocked = new Set(protection?.leaveUnlocked);
  const outcomes = new Map<number, Outcome>();
  const files: PayslipFile[] = [];
  const missingPassword: number[] = [];
  const unusablePassword: number[] = [];
  employees.forEach((employee, index) => {
    const pages = pagesOf.get(employee) ?? [];
    const fault =
      protection === undefined
        ? undefined
        : passwordFault(passwordOf(list, employee, protection), protection.encryption);
    const onPurpose = leftUnlocked.has(employee);
    if (fault !== undefined && !onPurpose) {
      outcomes.set(employee, { pages, fault, onPurpose });
      (fault === 'missing' ? missingPassword : unusablePassword).push(employee);
      return;
    }
    const file = { employee, fileName: names[index], pages, protected: protection !== undefined && !onPurpose };
    files.push(file);
    outcomes.set(employee, { pages, file, fault, onPurpose });
  });

  const source = createPageSource(sources, files.map((file) => file.pages), checkpoint);
  await source.checkFiles();
  async function* entries(): AsyncGenerator<ZipInput> {
    yield { name: SUMMARY_NAME, data: await writeSummary(list, roster, outcomes, sources) };
    for (const [index, file] of files.entries()) {
      await checkpoint();
      const plain = await source.extract(file.pages);
      yield {
        name: file.fileName,
        data:
          protection !== undefined && file.protected
            ? await protectPdf(plain, {
                userPassword: passwordOf(list, file.employee, protection),
                encryption: protection.encryption,
              })
            : plain,
      };
      options.onProgress?.(index + 1, files.length);
    }
  }

  return {
    zip: await createZip(entries()),
    files,
    missingPassword,
    unusablePassword,
    annotationsDropped: source.annotationsDropped(),
  };
}
