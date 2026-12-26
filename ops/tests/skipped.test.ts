import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { annotations } from '../src/actions.ts';
import { account, maySkip, readResults } from '../src/skipped.ts';

const zip = 'packages/zip/tests/office.test.ts';

describe('the account of skipped tests', () => {
  it('reads the report of Vitest', () => {
    const report = {
      testResults: [
        { name: `/repo/${zip}`, assertionResults: [{ status: 'passed' }, { status: 'skipped' }] },
        { name: '/repo/site/src/a.test.ts', assertionResults: [{ status: 'passed' }] },
      ],
    };
    expect(readResults(report, '/repo')).toEqual({ total: 3, skipped: [zip] });
  });

  it('reads the report of Playwright, whose groups of tests lie inside each other', () => {
    const test = (status: string) => ({ tests: [{ status }] });
    const file = 'mail.spec.ts';
    const report = {
      config: { rootDir: '/repo/site/e2e' },
      suites: [{ file, specs: [test('expected')], suites: [{ file, specs: [test('skipped'), test('flaky')] }] }],
    };
    expect(readResults(report, '/repo')).toEqual({ total: 3, skipped: ['site/e2e/mail.spec.ts'] });
  });

  it('accepts what the machine cannot run, and says what it lacks', () => {
    const { summary, problems } = account({ total: 10, skipped: [zip, zip] }, new Set());
    expect(problems).toEqual([]);
    expect(summary).toContain('**2 of 10 tests were skipped.**');
    expect(summary).toContain(`| ${zip} | 2 | readers |`);
  });

  it('refuses a test that skips itself where it could run', () => {
    expect(account({ total: 10, skipped: [zip] }, new Set(['readers'])).problems).toEqual([
      `${zip} skipped 1 of its tests, though this machine has what they need (readers)`,
    ]);
  });

  it('refuses a test that nothing here accounts for', () => {
    expect(account({ total: 10, skipped: ['site/src/new.test.ts'] }, new Set()).problems).toEqual([
      'site/src/new.test.ts skipped 1 of its tests, and ops/src/skipped.ts does not say why',
    ]);
  });

  it('names only files that are there', () => {
    const missing = Object.keys(maySkip).filter((file) => !existsSync(new URL(`../../${file}`, import.meta.url)));
    expect(missing).toEqual([]);
  });
});

describe('the errors on the page of a run', () => {
  it('are one line each, and no more than GitHub keeps', () => {
    expect(annotations('Live site', ['two\nlines, 100%'])).toEqual(['::error title=Live site::two%0Alines, 100%25']);
    const many = annotations('Live site', Array.from({ length: 12 }, (_, index) => `problem ${index + 1}`));
    expect(many).toHaveLength(10);
    expect(many.at(-1)).toBe('::error title=Live site::and 3 more, in the log');
  });
});
