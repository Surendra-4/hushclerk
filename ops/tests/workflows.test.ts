import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const folder = new URL('../../.github/workflows/', import.meta.url);
const workflows = readdirSync(folder).map((file) => ({ file, text: readFileSync(new URL(file, folder), 'utf8') }));
const nameOf = (text: string): string => /^name: (.+)$/m.exec(text)?.[1] ?? '';

describe.each(workflows)('$file', ({ text }) => {
  it('uses the actions of others at one commit only, with the version beside it', () => {
    const uses = [...text.matchAll(/uses: (?!\.\/)(.+)/g)].map(([, action]) => action);
    for (const action of uses) expect(action).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });

  it('starts out with leave to read the code and no more', () => {
    expect(text).toMatch(/^permissions:\n  contents: read\n(?=\n)/m);
  });

  it('puts an end to every job that hangs, before GitHub does after six hours', () => {
    const jobs = text.match(/^    runs-on: /gm) ?? [];
    expect(text.match(/^    timeout-minutes: \d+$/gm) ?? []).toHaveLength(jobs.length);
  });
});

it('a check that runs on a schedule raises an alert when it fails', () => {
  const alert = workflows.find(({ file }) => file === 'alert.yml')?.text ?? '';
  const watched = /workflows: \[(.+)\]/.exec(alert)?.[1].split(', ').toSorted();
  const scheduled = workflows.filter(({ text }) => /^  schedule:/m.test(text)).map(({ text }) => nameOf(text));
  expect(watched).toEqual(scheduled.toSorted());
});
