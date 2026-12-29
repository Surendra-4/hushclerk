import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isAnswer } from '../public/answer.js';
import { latestRuns, resultOf } from '../public/checks.js';
import { change, clock, country, device, percent, plural, short, stampTime, ticks, zoneName } from '../public/format.js';
import { reasonOf, SCOPE_REFUSED, SCOPE_STEP, UNKNOWN_TOKEN } from '../public/token.js';

describe('the words the page puts together', () => {
  it.each([
    [2, 2, 'As many as yesterday by this time'],
    [3, 1, '2 more than yesterday by this time'],
    [0, 1, '1 fewer than yesterday by this time'],
    [30, 20, '10 more than yesterday by this time (+50%)'],
    [1500, 3000, '1,500 fewer than yesterday by this time (−50%)'],
    [12, 9, '3 more than yesterday by this time'],
  ])('%i against %i', (now, before, words) => {
    expect(change(now, before, 'yesterday by this time')).toBe(words);
  });

  it('gives a time of day its date once that day is not today', () => {
    const at = '2026-12-28T12:00:00.000Z';
    expect(stampTime(at, clock, Date.parse(at) + 60_000)).toBe(clock(at));
    expect(stampTime(at, clock, Date.parse(at) + 86_400_000)).toBe(`28 Dec, ${clock(at)}`);
  });

  it('counts in the singular and the plural', () => {
    expect([plural(0, 'visitor'), plural(1, 'visitor'), plural(1234, 'page view')]).toEqual(['0 visitors', '1 visitor', '1,234 page views']);
  });

  it('gives shares of a whole, also very small ones and of nothing', () => {
    expect([percent(1, 3), percent(0, 0), percent(1, 1000), percent(5, 5)]).toEqual(['33%', '0%', 'under 1%', '100%']);
  });

  it('says 100% of the whole alone, and 0% of nothing alone', () => {
    expect([percent(199, 200), percent(999, 1000), percent(994, 1000), percent(1, 200), percent(0, 5)]).toEqual(['over 99%', 'over 99%', '99%', '1%', '0%']);
    for (let part = 0; part <= 400; part++) {
      expect(percent(part, 400) === '100%').toBe(part === 400);
      expect(percent(part, 400) === '0%').toBe(part === 0);
    }
  });

  it('names countries, kinds of device and zones, and leaves what it does not know as text', () => {
    expect([country('IN'), country('US'), country(null), country('<u>'), country('not a code')]).toEqual(['India', 'United States', 'Not known', '<u>', 'not a code']);
    expect([device('mobile'), device(null)]).toEqual(['Mobile', 'Not known']);
    expect([zoneName('Asia/Calcutta'), zoneName('Europe/Paris')]).toEqual(['Asia/Kolkata', 'Europe/Paris']);
  });

  it.each([
    [0, [0, 1]],
    [1, [0, 1]],
    [3, [0, 1, 2, 3]],
    [9, [0, 5, 10]],
    [17, [0, 5, 10, 15, 20]],
    [4200, [0, 2000, 4000, 6000]],
  ])('draws the scale of a chart up to %i with whole numbers', (highest, lines) => {
    expect(ticks(highest)).toEqual(lines);
  });

  it('never has more than six lines on a scale, at whole, rising steps', () => {
    for (let highest = 0; highest < 5000; highest += 7) {
      const lines = ticks(highest);
      expect(lines.length).toBeLessThanOrEqual(6);
      expect(lines.at(-1)).toBeGreaterThanOrEqual(highest);
      expect(lines.every((line) => Number.isInteger(line))).toBe(true);
    }
  });

  it('writes large labels of a scale short', () => {
    expect([short(9999), short(20000), short(1_500_000)]).toEqual(['9,999', '20K', '1.5M']);
  });
});

describe('which scope the token is to be made with', () => {
  it('is said in README.md as the page says it', () => {
    const plain = (text: string) => text.replace(/\s+/g, ' ');
    expect(plain(readFileSync(new URL('../../README.md', import.meta.url), 'utf8'))).toContain(plain(SCOPE_STEP));
  });
});

describe('why live figures did not come', () => {
  const message = 'Vercel refused the access token.';

  it('tells a token that Vercel does not know from one that was made for something else', () => {
    expect(reasonOf({ code: 'token_refused', message, upstream: { invalidToken: true } })).toBe(`${message} ${UNKNOWN_TOKEN}`);
    expect(reasonOf({ code: 'token_refused', message, upstream: { invalidToken: false } })).toBe(`${message} ${SCOPE_REFUSED}`);
    expect(UNKNOWN_TOKEN).toBe('Vercel does not know this token (it was mistyped, deleted or has expired).');
    expect(SCOPE_REFUSED).toBe(
      'The token is valid but Vercel does not let it read these figures. A token made for one project is refused: it has to be made with the scope “Surendra’s projects” and then “All Projects”.',
    );
  });

  it('is the function’s own sentence for every other failure', () => {
    expect(reasonOf({ code: 'timeout', message: 'Vercel took too long to answer.' })).toBe('Vercel took too long to answer.');
    expect(reasonOf({ code: 'token_refused', message })).toBe(message);
  });
});

describe('an answer the page can show', () => {
  const figures = { visitors: 1, views: 2 };
  const column = { at: '2026-12-28T00:00:00.000Z', ...figures };
  const list = { rows: [{ value: 'IN', ...figures }], more: false };
  const whole = {
    mode: 'live',
    generatedAt: '2026-12-28T22:30:00.000Z',
    timeZone: 'Asia/Kolkata',
    totals: { live: figures, today: figures, week: figures, month: figures },
    series: { days: [column], hours: [column], minutes: [column] },
    ...Object.fromEntries(['pages', 'sources', 'campaigns', 'countries', 'devices', 'browsers', 'systems'].map((name) => [name, list])),
  };

  it('is a whole one', () => {
    expect(isAnswer(whole, 'all')).toBe(true);
    expect(isAnswer({ ...whole, mode: 'snapshot', notLive: { code: 'timeout', message: 'Slow.' } }, 'all')).toBe(true);
    expect(isAnswer({ ...whole, totals: { live: figures }, series: { minutes: [] } }, 'live')).toBe(true);
  });

  it.each<[string, unknown]>([
    ['nothing', null],
    ['a text', 'text'],
    ['an empty object', {}],
    ['a mode that is none', { ...whole, mode: '<b>' }],
    ['a zone that is none', { ...whole, timeZone: '<img src=x>' }],
    ['a time that is none', { ...whole, generatedAt: 'soon' }],
    ['a total that is text', { ...whole, totals: { ...whole.totals, week: { visitors: '7', views: 1 } } }],
    ['a column without a time', { ...whole, series: { ...whole.series, days: [{ ...figures }] } }],
    ['a list that is none', { ...whole, pages: { rows: 'all of them' } }],
    ['a part that is missing', { ...whole, countries: undefined }],
    ['a reason without words', { ...whole, notLive: {} }],
  ])('is not %s', (_what, body) => {
    expect(isAnswer(body, 'all')).toBe(false);
  });
});

describe('the checks as GitHub lists them', () => {
  const run = (workflow: number, name: string, more: Record<string, unknown> = {}) => ({
    workflow_id: workflow,
    name,
    status: 'completed',
    conclusion: 'success',
    head_branch: 'main',
    head_repository: { full_name: 'Surendra-4/hushclerk' },
    updated_at: '2026-12-28T10:00:00Z',
    html_url: `https://github.com/Surendra-4/hushclerk/actions/runs/${workflow}`,
    ...more,
  });

  it('are the last run of each workflow on main that did something, of this repository alone', () => {
    const latest = latestRuns([
      run(1, 'Live site', { conclusion: 'skipped' }),
      run(2, 'CI', { head_branch: 'main', head_repository: { full_name: 'somebody/hushclerk' }, conclusion: 'failure' }),
      run(2, 'CI', { head_branch: 'work', conclusion: 'failure' }),
      run(2, 'CI', { updated_at: '2026-12-27T10:00:00Z' }),
      run(1, 'Live site', { conclusion: 'failure', updated_at: '2026-12-28T07:00:00Z' }),
      run(3, 'Weekly', { conclusion: 'skipped', head_branch: 'work' }),
      run(4, 'Secrets', { head_branch: 'work', status: 'in_progress', conclusion: null }),
    ]);
    expect(latest.map(({ name, result, branch, at }) => [name, result, branch, at])).toEqual([
      ['Live site', 'Failed', 'main', '2026-12-28T07:00:00Z'],
      ['CI', 'Passed', 'main', '2026-12-27T10:00:00Z'],
      ['Secrets', 'Running', 'work', '2026-12-28T10:00:00Z'],
      ['Weekly', 'Skipped', 'work', '2026-12-28T10:00:00Z'],
    ]);
  });

  it('show a run of a ci- branch with the branch’s name only where the workflow has none on main', () => {
    const latest = latestRuns([
      run(1, 'Weekly', { head_branch: 'ci-try', updated_at: '2026-12-28T12:00:00Z' }),
      run(2, 'Full checks', { head_branch: 'ci-try', updated_at: '2026-12-28T12:00:00Z', conclusion: 'failure' }),
      run(2, 'Full checks', { updated_at: '2026-12-20T10:00:00Z' }),
    ]);
    expect(latest.map(({ name, result, branch }) => [name, result, branch])).toEqual([
      ['Full checks', 'Passed', 'main'],
      ['Weekly', 'Passed', 'ci-try'],
    ]);
  });

  it.each([
    ['completed', 'success', 'Passed'],
    ['completed', 'failure', 'Failed'],
    ['completed', 'timed_out', 'Timed out'],
    ['completed', 'cancelled', 'Cancelled'],
    ['completed', 'action_required', 'Needs a look'],
    ['queued', null, 'Waiting'],
    ['in_progress', null, 'Running'],
  ])('call a run that is %s as %s: %s', (status, conclusion, word) => {
    expect(resultOf({ status, conclusion })).toBe(word);
  });
});
