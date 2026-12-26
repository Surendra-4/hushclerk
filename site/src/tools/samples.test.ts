/**
 * The sample files that the tool pages offer. Each is opened here by the engine of its tool, and what the
 * tool will show of it is checked, so that a sample cannot go bad unnoticed. scripts/samples.ts makes them.
 */
import { closeDatabase, openDatabase, readRows } from '@odt/access';
import { analysePayslips, readPayrollPdf } from '@odt/payslip';
import { checkPasswords } from '@odt/payslip/plan';
import { scan } from '@odt/replace';
import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toolPages, tools } from '../config/tools';
import type { ToolPage } from '../config/tools';
import { batchReplace, splitPhrase } from '../content/batch-replace';
import { freeFileLimit } from '../content/pricing';
import { hasEnding } from '../ui/file-type';
import type { Sample } from '../ui/sample';
import { FREE_ROWS_PER_TABLE } from './access/export-plan';
import { SAMPLE as DATABASE } from './access/words';
import { openFiles } from './mail/engine/open-files';
import type { MailKind } from './mail/engine/open-files';
import { KINDS } from './mail/kinds';
import { FREE_EXPORT_LIMIT } from './mail/limits';
import { sampleFor } from './mail/words';
import { guessColumns } from './payslip/columns';
import { SAMPLE as PAYROLL } from './payslip/words';
import { SAMPLE as OFFICE_FILES, SAMPLE_CHANGES } from './replace/words';
import { newRule, usableRules } from './replace/rules';
import { createSession } from './xer/session';
import { SAMPLE as SCHEDULE } from './xer/words';

const FOLDER = fileURLToPath(new URL('../../public/samples/', import.meta.url));
const pathOf = (name: string): string => `${FOLDER}${name}`;
const blobOf = (name: string): Blob => new Blob([readFileSync(pathOf(name))]);

/** What goes with the database because of its licence, and is no sample. */
const NOTICES = ['LICENSE-APACHE-2.0.txt', 'NOTICE.txt'];

const endingsOf = (page: ToolPage): string[] => page.formats.map(({ label }) => `.${label.toLowerCase()}`);

/** The sample each page offers. The mail pages share one tool, which goes by the files a page takes. */
const offered: Record<string, Sample | undefined> = Object.fromEntries(
  tools.flatMap((tool) => {
    const own = { replace: OFFICE_FILES, access: DATABASE, xer: SCHEDULE, payslip: PAYROLL };
    return [tool, ...tool.companions].map((page) => [page.path, tool.id === 'mail' ? sampleFor(endingsOf(page)) : own[tool.id]]);
  }),
);

describe('the samples', () => {
  it.each(toolPages.map((page) => [page.path, page] as const))('%s has one, of the files it takes', (path, page) => {
    const files = offered[path]?.files ?? [];
    expect(files.filter((name) => hasEnding(name, ...endingsOf(page)))).not.toEqual([]);
  });

  it('are all there, with nothing beside them that no page offers', () => {
    const wanted = new Set(Object.values(offered).flatMap((sample) => sample?.files ?? []));
    expect(readdirSync(FOLDER).toSorted()).toEqual([...wanted, ...NOTICES].toSorted());
  });

  it('are small', () => {
    const sizes = readdirSync(FOLDER).map((name) => statSync(pathOf(name)).size);
    expect(Math.max(...sizes)).toBeLessThan(200 * 1024);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThan(600 * 1024);
  });
});

describe('the sample files of Batch Replace', () => {
  const { rules } = usableRules(SAMPLE_CHANGES.map((change) => newRule(change)));

  it('are as many as a job without a licence changes, one of each kind', async () => {
    expect(OFFICE_FILES.files.length).toBeLessThanOrEqual(freeFileLimit);
    const reports = await Promise.all(OFFICE_FILES.files.map((name) => scan(blobOf(name), name, rules)));
    expect(reports.map(({ kind }) => kind)).toEqual(['word', 'powerpoint', 'excel']);
    expect(reports.flatMap(({ issues }) => issues)).toEqual([]);
  });

  it('come with the changes the page gives as its examples', () => {
    const [name, year] = SAMPLE_CHANGES;
    expect(name).toEqual({ find: splitPhrase.find, replace: splitPhrase.replace });
    const steps = batchReplace.steps.map(({ text }) => text).join(' ');
    expect(steps).toContain(`${name.find} to ${name.replace}`);
    expect(steps).toContain(`${year.find} to ${year.replace}`);
  });

  it('have both sample changes to make in each of them', async () => {
    const found: Record<string, number[]> = {};
    for (const name of OFFICE_FILES.files) {
      const { matches } = await scan(blobOf(name), name, rules);
      found[name] = rules.map((_, rule) => matches.filter((match) => match.rule === rule).length);
    }
    expect(found).toEqual({
      'Sample agreement.docx': [7, 3],
      'Sample presentation.pptx': [3, 3],
      'Sample price list.xlsx': [5, 2],
    });
  });
});

describe('the sample database', () => {
  it('holds three tables, each well inside what an export without a licence takes', async () => {
    const database = await openDatabase(blobOf(DATABASE.files[0]));
    expect(database.tables.map(({ name, rowCount, columns }) => [name, rowCount, columns.length])).toEqual([
      ['Customers', 10, 7],
      ['Orders', 64, 8],
      ['Products', 8, 5],
    ]);
    expect(Math.max(...database.tables.map(({ rowCount }) => rowCount))).toBeLessThan(FREE_ROWS_PER_TABLE);
    expect([...database.linkedTables, ...database.unreadableTables, ...database.incompleteTables]).toEqual([]);
    const [customer] = readRows(database.id, 'Customers', 0, 1);
    expect(customer.slice(0, 5)).toEqual([1, 'Nova Technologies', 'Ravi Dutta', 'ravi@nova.example', 'North']);
    closeDatabase(database.id);
  });
});

describe('the sample mail', () => {
  const open = async (kind: MailKind) => {
    const files = sampleFor(KINDS[kind].accept)?.files ?? [];
    const { mailbox, skipped } = await openFiles(kind, files.map((name) => ({ path: name, file: blobOf(name) })), () => {}, () => true);
    expect(skipped).toEqual([]);
    if (mailbox === null) throw new Error(`The sample for ${kind} did not open`);
    return mailbox;
  };

  it.each([
    ['olm', { Inbox: 7, Depot: 3, 'Sent Items': 3, Archive: 2 }],
    ['mbox', { Inbox: 7, Depot: 3, Sent: 3, Archived: 5 }],
  ] as const)('opens as an %s mailbox with its folders', async (kind, folders) => {
    const mailbox = await open(kind);
    const withMail = mailbox.folders.filter(({ messageCount }) => messageCount > 0);
    expect(Object.fromEntries(withMail.map(({ name, messageCount }) => [name, messageCount]))).toEqual(folders);
    // Every folder can be exported without a licence.
    expect(Math.max(...withMail.map(({ messageCount }) => messageCount))).toBeLessThan(FREE_EXPORT_LIMIT);
  });

  it('is mail and nothing else, with no address or date of the tests it is built with', async () => {
    const archive = await openZip(blobOf('Sample mailbox.olm'));
    expect(archive.entries.map(({ name }) => name).filter((name) => !/__Messages\/|^Accounts\/$/.test(name))).toEqual([]);
    const texts = [readFileSync(pathOf('Sample mailbox.mbox'), 'utf8')];
    for (const entry of archive.entries) {
      if (entry.name.endsWith('.xml')) texts.push(new TextDecoder().decode(await archive.read(entry)));
    }
    expect(texts.filter((text) => /contoso|northwind|synthetic|Ada Example|2024/i.test(text))).toEqual([]);
  });

  it('opens as loose messages, with the text and the attachment of the first', async () => {
    const mailbox = await open('messages');
    const [folder] = mailbox.folders;
    const list = await mailbox.list(folder.id, 0, 10);
    expect(list.map(({ subject }) => subject)).toEqual([
      'Order 1042',
      'New delivery',
      'Site visit',
    ]);
    const order = await mailbox.message(list[0].id);
    expect(order.from).toMatchObject({ name: 'Ravi Dutta', address: 'ravi@nova.example' });
    expect(order.html).toContain('We need the chairs by 4 December.');
    expect(order.attachments.map(({ fileName }) => fileName)).toEqual(['Order 1042.pdf']);
  });
});

describe('the sample schedule', () => {
  it('opens to one project with work done, under way and still to do', async () => {
    const session = createSession(() => Promise.reject(new Error('This test writes no PDF')));
    const { projects } = await session.open(blobOf(SCHEDULE.files[0]), {});
    expect(projects).toHaveLength(1);
    const [project] = projects;
    expect(project).toMatchObject({ name: 'Depot extension', projectId: 'DEPOT', activityCount: 31 });
    const { rows } = session.showProject(project.uid, { from: 0, to: 100 });
    const count = (status: string): number => rows.filter((row) => row.kind === 'activity' && row.status === status).length;
    expect({ done: count('completed'), underWay: count('inProgress'), toDo: count('notStarted') }).toEqual({ done: 14, underWay: 3, toDo: 14 });
  });
});

describe('the sample payroll', () => {
  it('gives each employee on the list a payslip, one of them of two pages', async () => {
    const [pdf, list] = PAYROLL.files;
    const [{ rows: sheet }] = await readSpreadsheet(blobOf(list), list);
    const [headers, ...rows] = sheet;
    const columns = guessColumns(headers);
    expect(columns).toEqual({ name: 0, id: 1, password: 3 });

    const people = { headers, rows, nameColumn: columns.name, idColumn: columns.id };
    const reading = await readPayrollPdf(blobOf(pdf));
    const { pages, problems } = await analysePayslips({ files: [{ name: pdf, reading }], list: people });
    expect(problems).toEqual([]);
    expect(pages.map(({ employee, reason }) => [employee === null ? null : rows[employee][0], reason])).toEqual([
      ['Asha Kurian', 'id-and-name'],
      ['Ravi Dutta', 'id-and-name'],
      ['Ravi Dutta', 'continuation'],
      ['Meera Bhat', 'id-and-name'],
      ['Tom Halvor', 'id-and-name'],
      ['Sofia Marsh', 'id-and-name'],
      ['Omar Keller', 'id-and-name'],
    ]);
    // With a plan, each can be locked too.
    expect(checkPasswords(people, { passwordColumn: 3, encryption: 'aes-256' })).toMatchObject({ missing: [], unusable: [] });
  });
});
