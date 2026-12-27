import { readFileSync } from 'node:fs';
import { buildPayslips, readPayrollPdf } from '@odt/payslip';
import type { EmployeeList, PayslipAnalysis } from '@odt/payslip';
import { describe, expect, it } from 'vitest';
import { listAndLock, planSplit } from './plan';
import type { Locking, SplitSettings } from './plan';
import { reviewSplit } from './review';

const PAN = 2;
const BORN = 3;

const list: EmployeeList = {
  headers: ['ID', 'Name', 'PAN', 'Born'],
  rows: [
    ['EMP001', 'Ramesh Kumar', 'DXHLX6186J', '1990-05-14'],
    ['EMP002', 'Anil Sharma', '', '1988-01-02'],
    ['EMP003', 'Priya Nair'],
    ['EMP004', 'Jörg Müller', 'JM-1990', ''],
    ['EMP005', 'Nobody Paid', '', ''],
  ],
  idColumn: 0,
  nameColumn: 1,
};
const EMPLOYEES = [0, 1, 2, 3, 4];

/** The same list with a password that PDF readers do not all read alike. */
const accented: EmployeeList = {
  ...list,
  rows: list.rows.map((row, employee) => (employee === 3 ? ['EMP004', 'Jörg Müller', 'Mü-1990', ''] : row)),
};

const analysisOf = (pages: (number | null)[]): PayslipAnalysis => ({
  pages: pages.map((employee) => ({ employee, reason: employee === null ? null : 'id' })),
  problems: [],
  files: [{ name: 'payroll.pdf', pageCount: pages.length, firstPage: 0, digest: '' }],
  otherKindFiles: [],
});

/** Four payslips, one page each. The fifth employee has no page. */
const FOUND = analysisOf([0, 1, 2, 3]);

interface Changes {
  list?: EmployeeList;
  analysis?: PayslipAnalysis;
  choices?: [number, number | null][];
  pattern?: string;
  locking?: Locking;
}

function settings({ list: employees = list, analysis = FOUND, choices = [], pattern = '{name}_{period}.pdf', locking }: Changes = {}): SplitSettings {
  const review = reviewSplit(analysis, new Map(choices), EMPLOYEES, (employee) => employees.rows[employee][1]);
  return { list: employees, review, pattern, period: 'Nov2026', locking: locking ?? null };
}

const lockedWith = (changes: Partial<Locking> = {}): Locking => ({
  column: PAN,
  dateForm: 'DDMMYYYY',
  encryption: 'aes-256',
  leaveUnlocked: [],
  ...changes,
});

describe('the list and the lock as the engine gets them', () => {
  it('are the list as it is, with no lock, until a column holds the passwords', () => {
    expect(listAndLock(list, null)).toEqual({ list });
    expect(listAndLock(list, lockedWith({ column: undefined }))).toEqual({ list });
  });

  it('are the lock the visitor chose, and each date the way its employee will type it', () => {
    const asked = listAndLock(list, lockedWith({ column: BORN, dateForm: 'DD-MM-YYYY', encryption: 'aes-128' }));

    expect(asked.protection).toEqual({ passwordColumn: BORN, encryption: 'aes-128' });
    expect(asked.list.rows[0]).toEqual(['EMP001', 'Ramesh Kumar', 'DXHLX6186J', '14-05-1990']);
    expect(asked.list.rows[2]).toEqual(['EMP003', 'Priya Nair']);
  });
});

describe('a split without passwords', () => {
  it('is blocked by nothing once every page is settled', () => {
    const plan = planSplit(settings());

    expect(plan.blockers).toEqual([]);
    expect(plan.order).toMatchObject({ assignment: [0, 1, 2, 3], fileName: '{name}_{period}.pdf', period: 'Nov2026' });
    expect(plan.order?.protection).toBeUndefined();
    expect(plan.order?.list).toBe(list);
    expect(plan.naming.names).toEqual([
      { employee: 0, fileName: 'Ramesh_Kumar_Nov2026.pdf' },
      { employee: 1, fileName: 'Anil_Sharma_Nov2026.pdf' },
      { employee: 2, fileName: 'Priya_Nair_Nov2026.pdf' },
      { employee: 3, fileName: 'Jörg_Müller_Nov2026.pdf' },
    ]);
  });

  it('waits for the pages that belong to no one', () => {
    const waiting = settings({ analysis: analysisOf([null, 0, 1, null]) });
    expect(planSplit(waiting)).toMatchObject({ blockers: ['undecided-pages'], order: null });

    const decided = settings({ analysis: analysisOf([null, 0, 1, null]), choices: [[0, null], [3, 1]] });
    expect(planSplit(decided)).toMatchObject({ blockers: [], order: { assignment: [null, 0, 1, 1] } });
  });

  it('has nothing to write when no employee has a page', () => {
    const empty = settings({ analysis: analysisOf([null, null]), choices: [[0, null], [1, null]] });
    expect(planSplit(empty).blockers).toEqual(['no-payslips']);
  });

  it('is blocked by a pattern the engine refuses', () => {
    expect(planSplit(settings({ pattern: '{surname}.pdf' }))).toMatchObject({
      blockers: ['file-name'],
      naming: { fault: { kind: 'unknown-field', field: 'surname' }, names: [] },
      order: null,
    });
  });

  it('may use the PAN in the names', () => {
    expect(planSplit(settings({ pattern: '{name}_{PAN}' })).blockers).toEqual([]);
  });
});

describe('a split with a password on each payslip', () => {
  it('is blocked by the employees who have pages and no password', () => {
    const plan = planSplit(settings({ locking: lockedWith() }));

    expect(plan.blockers).toEqual(['missing-passwords']);
    expect(plan.withoutPassword).toEqual([1, 2]);
    expect(plan.order).toBeNull();
  });

  it('goes ahead once the visitor leaves their payslips unlocked on purpose', () => {
    const plan = planSplit(settings({ locking: lockedWith({ leaveUnlocked: [1, 2] }) }));

    expect(plan.blockers).toEqual([]);
    expect(plan.withoutPassword).toEqual([1, 2]);
    expect(plan.locked).toEqual([0, 3]);
    expect(plan.order?.protection).toEqual({ passwordColumn: PAN, encryption: 'aes-256', leaveUnlocked: [1, 2] });
  });

  it('holds the choice to the employees it was made for', () => {
    const plan = planSplit(settings({ locking: lockedWith({ leaveUnlocked: [1, 4] }) }));

    expect(plan.blockers).toEqual(['missing-passwords']);
    expect(plan.withoutPassword).toEqual([1, 2]);
    expect(plan.order).toBeNull();
  });

  it('leaves unlocked only those who cannot be locked, whoever else the choice once named', () => {
    const plan = planSplit(settings({ locking: lockedWith({ leaveUnlocked: [0, 1, 2, 4] }) }));

    expect(plan.locked).toEqual([0, 3]);
    expect(plan.order?.protection?.leaveUnlocked).toEqual([1, 2]);
  });

  it('is not blocked by an employee who has no page', () => {
    const plan = planSplit(settings({ analysis: analysisOf([0, 3]), locking: lockedWith() }));

    expect(plan.blockers).toEqual([]);
    expect(plan.locked).toEqual([0, 3]);
    expect(plan.order?.protection?.leaveUnlocked).toEqual([]);
  });

  it.each(['aes-256', 'aes-128'] as const)(
    'is blocked by a password that PDF readers do not all read alike, until that payslip too is left unlocked (%s)',
    (encryption) => {
      const analysis = analysisOf([0, 3]);
      const blocked = planSplit(settings({ list: accented, analysis, locking: lockedWith({ encryption }) }));
      expect(blocked).toMatchObject({ blockers: ['unusable-passwords'], unusablePassword: [3], order: null });

      const allowed = planSplit(settings({ list: accented, analysis, locking: lockedWith({ encryption, leaveUnlocked: [3] }) }));
      expect(allowed).toMatchObject({ blockers: [], locked: [0], order: { protection: { leaveUnlocked: [3] } } });
    },
  );

  it('waits for the visitor to say which column holds the passwords', () => {
    expect(planSplit(settings({ locking: lockedWith({ column: undefined }) })).blockers).toEqual(['password-column']);
  });

  it('refuses a name that would carry the password', () => {
    expect(planSplit(settings({ pattern: '{name}_{PAN}', locking: lockedWith({ leaveUnlocked: [1, 2] }) }))).toMatchObject({
      blockers: ['file-name'],
      naming: { fault: { kind: 'password-field', field: 'PAN' } },
    });
  });

  it('hands the engine each date of birth the way its employee will type it', () => {
    const plan = planSplit(settings({ locking: lockedWith({ column: BORN, dateForm: 'DD/MM/YYYY', leaveUnlocked: [2, 3] }) }));

    expect(plan.withoutPassword).toEqual([2, 3]);
    expect(plan.order?.list.rows.slice(0, 3)).toEqual([
      ['EMP001', 'Ramesh Kumar', 'DXHLX6186J', '14/05/1990'],
      ['EMP002', 'Anil Sharma', '', '02/01/1988'],
      ['EMP003', 'Priya Nair'],
    ]);
    expect(list.rows[0][BORN]).toBe('1990-05-14');
  });

  it('names every blocker at once', () => {
    const plan = planSplit(
      settings({ list: accented, analysis: analysisOf([null, 0, 1, 3]), pattern: '{name', locking: lockedWith() }),
    );

    expect(plan.blockers).toEqual(['undecided-pages', 'file-name', 'missing-passwords', 'unusable-passwords']);
  });
});

describe('what the screen shows and what is then built', () => {
  it('are the same files: the names, who is locked and who is left unlocked', async () => {
    // The payroll of the browser test: a cover page, then twelve payslips, the fourth of two pages.
    const fixtures = new URL('../../../e2e/fixtures/payslip/', import.meta.url);
    const truth: { headers: string[]; rows: string[][]; pages: (number | null)[] } = JSON.parse(
      readFileSync(new URL('payroll.json', fixtures), 'utf8'),
    );
    const pdf = new Blob([readFileSync(new URL('payroll.pdf', fixtures))]);
    // Two namesakes, one of them without a password, and one password that cannot be used.
    const rows = truth.rows.map((row) => [...row]);
    rows[7][1] = rows[6][1];
    rows[6][2] = '';
    rows[4][2] = 'पासवर्ड';
    const employees: EmployeeList = { headers: truth.headers, rows, idColumn: 0, nameColumn: 1 };
    const everyone = rows.map((_, employee) => employee);
    const coverLeftOut = new Map([[0, null]]);
    const review = reviewSplit(analysisOf(truth.pages), coverLeftOut, everyone, (employee) => rows[employee][1]);

    const plan = planSplit({
      list: employees,
      review,
      pattern: '{name}_{period}.pdf',
      period: 'Nov2026',
      locking: lockedWith({ leaveUnlocked: [4, 6] }),
    });
    expect(plan.blockers).toEqual([]);
    expect(plan.locked).toEqual(everyone.filter((employee) => employee !== 4 && employee !== 6));
    if (plan.order === null) throw new Error('Nothing blocks, so there is an order to build');

    const { digest } = await readPayrollPdf(pdf);
    const file = { name: 'payroll.pdf', pageCount: truth.pages.length, firstPage: 0, digest, pdf };
    const built = await buildPayslips({ files: [file], ...plan.order });

    expect(built.files.map(({ employee, fileName }) => ({ employee, fileName }))).toEqual(plan.naming.names);
    expect(plan.naming.names.slice(6, 8).map(({ fileName }) => fileName)).toEqual([
      'Arjun_Kulkarni_Nov2026.pdf',
      'Arjun_Kulkarni_Nov2026_2.pdf',
    ]);
    expect(built.files.filter((file) => file.protected).map((file) => file.employee)).toEqual(plan.locked);
    expect(built.missingPassword).toEqual([]);
    expect(built.unusablePassword).toEqual([]);
  });
});
