import { describe, expect, it } from 'vitest';
import { settle } from '../src/alert.ts';
import type { Api, Run } from '../src/alert.ts';

const run = (conclusion: string, id = 7): Run => ({
  id,
  name: 'Live site',
  conclusion,
  html_url: `https://github.example/runs/${id}`,
  head_sha: '0123456789abcdef',
});

interface Issue {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: string[];
  assignees: string[];
  comments: string[];
}

/** GitHub, as far as an alert goes: issues that are kept, and one job that ended as `conclusion` with these errors. */
function github(errors: string[] = [], conclusion = 'failure') {
  const issues: Issue[] = [];
  const api: Api = async (method, path, body) => {
    const [, number, comments] = /^\/issues\/(\d+)(\/comments)?/.exec(path) ?? [];
    const issue = issues[Number(number) - 1];
    if (path.startsWith('/actions/runs/')) {
      return { jobs: [{ id: 1, name: 'Check the live site', conclusion, steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Run it', conclusion }] }] };
    }
    if (path.startsWith('/check-runs/1/annotations')) return errors.map((message) => ({ annotation_level: 'failure', message }));
    if (method === 'GET' && path.startsWith('/issues?state=open&labels=alert')) {
      return issues.filter(({ state, labels }) => state === 'open' && labels.includes('alert'));
    }
    if (method === 'POST' && comments) return issue.comments.push((body as { body: string }).body);
    if (method === 'PATCH' && issue) return Object.assign(issue, body);
    if (method === 'POST' && path === '/issues') {
      const made = { number: issues.length + 1, state: 'open', comments: [], ...(body as Pick<Issue, 'title' | 'body' | 'labels' | 'assignees'>) };
      issues.push(made);
      return made;
    }
    throw new Error(`Not expected: ${method} ${path}`);
  };
  return { issues, api, errors };
}

describe('an alert', () => {
  it('is opened by the first failure, says what is wrong, and is assigned to the owner', async () => {
    const { issues, api } = github(['/pricing/ answers 404', 'Process completed with exit code 1.']);
    expect(await settle(run('failure'), 'owner', api)).toBe('Live site failed: opened #1.');

    expect(issues).toMatchObject([{ title: 'Live site: the check fails', labels: ['alert'], assignees: ['owner'], comments: [] }]);
    expect(issues[0].body).toContain('https://github.example/runs/7');
    expect(issues[0].body).toContain('**Check the live site**, at the step "Run it"\n\n- /pricing/ answers 404');
    expect(issues[0].body).not.toContain('exit code');
  });

  it('is brought up to date by the next failure, without another issue and without another e-mail', async () => {
    const { issues, api } = github(['/pricing/ answers 404']);
    await settle(run('failure', 7), 'owner', api);
    expect(await settle(run('failure', 8), 'owner', api)).toBe('Live site failed as before: updated #1.');

    expect(issues).toHaveLength(1);
    expect(issues[0].body).toContain('/runs/8');
    expect(issues[0].comments).toEqual([]);
  });

  it('gets a comment when the check fails in another way', async () => {
    const { issues, api, errors } = github(['/pricing/ answers 404']);
    await settle(run('failure', 7), 'owner', api);
    errors.splice(0, 1, '/ sets a cookie');
    await settle(run('failure', 8), 'owner', api);

    expect(issues).toHaveLength(1);
    expect(issues[0].comments).toEqual([expect.stringContaining('/ sets a cookie')]);
  });

  it('is closed by the next green run, and a later failure opens a new one', async () => {
    const { issues, api } = github(['/pricing/ answers 404']);
    await settle(run('failure', 7), 'owner', api);
    expect(await settle(run('success', 8), 'owner', api)).toBe('Live site is green again: closed #1.');
    expect(issues[0]).toMatchObject({ state: 'closed', comments: ['Green again: https://github.example/runs/8'] });

    await settle(run('failure', 9), 'owner', api);
    expect(issues).toHaveLength(2);
  });

  it('that was opened twice is made one again', async () => {
    const { issues, api } = github(['/pricing/ answers 404']);
    await settle(run('failure', 7), 'owner', api);
    issues.push({ ...issues[0], number: 2, comments: [] });
    expect(await settle(run('failure', 8), 'owner', api)).toBe('Live site failed as before: updated #1.');
    expect(issues.map(({ state }) => state)).toEqual(['open', 'closed']);
    expect(issues[1].comments).toEqual(['The same as #1.']);
  });

  it('is kept apart from the alert of another check', async () => {
    const { issues, api } = github(['it broke']);
    await settle(run('failure'), 'owner', api);
    await settle({ ...run('failure'), name: 'Nightly' }, 'owner', api);
    await settle({ ...run('success'), name: 'Nightly' }, 'owner', api);
    expect(issues.map(({ title, state }) => [title, state])).toEqual([
      ['Live site: the check fails', 'open'],
      ['Nightly: the check fails', 'closed'],
    ]);
  });

  it('comes of a run that ran out of time, and not of one that somebody stopped', async () => {
    const stopped = github(['The run was canceled by @someone.'], 'cancelled');
    await settle(run('cancelled'), 'owner', stopped.api);
    expect(stopped.issues).toEqual([]);

    const late = github(['The job has exceeded the maximum execution time of 10m0s'], 'cancelled');
    await settle(run('cancelled'), 'owner', late.api);
    expect(late.issues).toHaveLength(1);
  });

  it('does nothing for a green run while no alert is open', async () => {
    const { issues, api } = github();
    expect(await settle(run('success'), 'owner', api)).toBe('Live site is green, and there is no alert to close.');
    expect(issues).toEqual([]);
  });
});
