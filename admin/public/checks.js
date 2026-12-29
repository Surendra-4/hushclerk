/**
 * The health of the public site: what /api/health found, and the project's checks as GitHub's public API has
 * them. GitHub lets an address that is not signed in ask sixty times an hour, so what it said is kept in the
 * browser and it is asked again only after ten minutes: two requests at a time, at most twelve an hour.
 */
import { byId, el, say, svg } from './dom.js';
import { clock, dayAndClock, number, plural } from './format.js';

const REPO = 'Surendra-4/hushclerk';
const RUNS = `https://api.github.com/repos/${REPO}/actions/runs?per_page=40`;
/** "alert" is the label that ops/src/alert.ts gives the issue of a failing check. */
const ALERTS = `https://api.github.com/repos/${REPO}/issues?state=open&labels=alert&per_page=20`;
export const GITHUB_EVERY = 10 * 60_000;
const KEPT = 'hushclerk-admin.github';

/** A small drawing beside a word, so that good and bad are not told by colour alone. */
/** @param {'good' | 'bad' | 'open'} kind */
function sign(kind) {
  const paths = { good: 'M3 8.5l3.2 3.2L13 4.8', bad: 'M4 4l8 8M12 4l-8 8', open: 'M8 4v4.5l3 1.5' };
  const icon = svg('svg', { class: `sign ${kind}`, viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true' });
  icon.append(svg('path', { d: paths[kind] }));
  return icon;
}

/** @param {string[]} headings */
const head = (headings) =>
  el('thead', {}, el('tr', {}, ...headings.map((text, i) => el('th', i === 0 ? { scope: 'col' } : { scope: 'col', class: 'figure' }, text))));

/** What came back, in few words on the screen: a screen reader also hears that a good answer is the right one. */
/** @param {any} result one of /api/health */
function answerOf({ ok, status, expected, problem }) {
  // Short words: a longer one squeezes the addresses on a phone.
  if (problem === 'timeout') return ['Timed out'];
  if (problem) return ['Unreachable'];
  return ok ? [String(status), el('span', { class: 'unseen' }, ', as it should')] : [`${status}, not ${expected}`];
}

/** @param {{ results: any[] }} health */
export function showHealth({ results }) {
  const wrong = results.filter(({ ok }) => !ok).length;
  const summary = byId('health-summary');
  say(
    summary,
    wrong === 0
      ? `All ${number(results.length)} addresses answer as they should.`
      : `${number(wrong)} of ${plural(results.length, 'address', 'addresses')} ${wrong === 1 ? 'does not answer as it' : 'do not answer as they'} should.`,
  );
  summary.className = wrong === 0 ? 'good' : 'bad';
  byId('addresses').replaceChildren(
    head(['Address', 'Answer', 'Time']),
    el(
      'tbody',
      {},
      ...results.map((result) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row' }, el('span', { class: 'name' }, result.name), el('span', { class: 'path' }, result.path)),
          el('td', { class: 'figure' }, sign(result.ok ? 'good' : 'bad'), ...answerOf(result)),
          el('td', { class: 'figure' }, result.ms === null ? '–' : `${number(result.ms)} ms`),
        ),
      ),
    ),
  );
}

/** What GitHub's two words for the state of a run come to. */
/** @param {{ status: string, conclusion: string | null }} run */
export function resultOf({ status, conclusion }) {
  if (status !== 'completed') return status === 'in_progress' ? 'Running' : 'Waiting';
  const words = { success: 'Passed', neutral: 'Passed', failure: 'Failed', startup_failure: 'Failed', timed_out: 'Timed out', cancelled: 'Cancelled', skipped: 'Skipped' };
  return words[/** @type {keyof typeof words} */ (conclusion)] ?? 'Needs a look';
}

/**
 * The last run of each workflow of this repository: one of the main branch where there is one, and not one that
 * had nothing to do where another did something. Runs of other people's copies of the repository are left out.
 * @param {any[]} runs newest first, as GitHub lists them
 */
export function latestRuns(runs) {
  // Not Map.groupBy, which a phone of a few years ago does not have.
  /** @type {Map<number, any[]>} */
  const byWorkflow = new Map();
  for (const run of runs.filter((r) => r.head_repository?.full_name === REPO)) {
    byWorkflow.set(run.workflow_id, [...(byWorkflow.get(run.workflow_id) ?? []), run]);
  }
  return [...byWorkflow.values()]
    .map((all) => {
      const run =
        all.find((r) => r.head_branch === 'main' && r.conclusion !== 'skipped') ??
        all.find((r) => r.conclusion !== 'skipped') ??
        all[0];
      return { name: String(run.name), result: resultOf(run), at: String(run.updated_at), url: String(run.html_url), branch: String(run.head_branch) };
    })
    .sort((a, b) => Number(b.result === 'Failed') - Number(a.result === 'Failed') || a.name.localeCompare(b.name));
}

/** The address as a browser reads it, or nothing for what is none. Not URL.parse, which a phone of last year lacks. */
/** @param {string} url */
const read = (url) => (URL.canParse(url) ? new URL(url).href : '');

/**
 * A link into the repository, and plain text for anything that leads elsewhere. It is judged by the address as a
 * browser reads it, so that "/../.." in one that starts rightly does not lead out.
 */
/** @param {string} url @param {string} text */
const link = (url, text) => {
  const address = read(url);
  return address.startsWith(`https://github.com/${REPO}/`)
    ? el('a', { href: address, rel: 'noreferrer', target: '_blank' }, text)
    : el('span', {}, text);
};

/** A moment as the list shows it, and a dash for one that cannot be read. */
/** @param {string} iso */
const moment = (iso) => (Number.isNaN(Date.parse(iso)) ? '–' : dayAndClock(iso));

/** @param {{ runs: ReturnType<typeof latestRuns>, alerts: { number: number, title: string, url: string }[] }} said */
function showGitHub({ runs, alerts }) {
  const signs = /** @type {const} */ ({ Passed: 'good', Failed: 'bad', 'Timed out': 'bad' });
  byId('checks').replaceChildren(
    head(['Check', 'Result', 'When']),
    el(
      'tbody',
      {},
      ...runs.map((run) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row' }, link(run.url, run.name), ...(run.branch === 'main' ? [] : [el('span', { class: 'path' }, run.branch)])),
          el('td', { class: 'figure' }, sign(signs[/** @type {keyof typeof signs} */ (run.result)] ?? 'open'), run.result),
          el('td', { class: 'figure' }, moment(run.at)),
        ),
      ),
      ...(runs.length === 0 ? [el('tr', {}, el('td', { colspan: '3', class: 'none' }, 'No runs to show.'))] : []),
    ),
  );
  byId('alerts').replaceChildren(
    ...alerts.map((alert) => el('li', {}, sign('bad'), link(alert.url, `#${alert.number} ${alert.title}`))),
    ...(alerts.length === 0 ? [el('li', {}, sign('good'), 'No open alerts.')] : []),
  );
}

/**
 * What is kept between asks and reloads: until when GitHub is not to be asked, its last answer, and what was
 * wrong with the ask after it.
 * @typedef {{ until: number, answer?: { at: number, runs: ReturnType<typeof latestRuns>, alerts: { number: number, title: string, url: string }[] }, problem?: string }} Kept
 */

/** @returns {Kept} */
function load() {
  try {
    const value = JSON.parse(localStorage.getItem(KEPT) ?? 'null');
    if (!Number.isFinite(value?.until)) return { until: 0 };
    const whole = Array.isArray(value.answer?.runs) && Array.isArray(value.answer.alerts) && Number.isFinite(value.answer.at);
    return { until: value.until, ...(whole && { answer: value.answer }), ...(typeof value.problem === 'string' && { problem: value.problem }) };
  } catch {
    return { until: 0 };
  }
}

/** @param {Kept} value */
function keep(value) {
  try {
    localStorage.setItem(KEPT, JSON.stringify(value));
  } catch {
    // A browser that keeps nothing asks again after a reload, which GitHub allows a few times.
  }
}

/** @param {Kept} state */
function show({ answer, problem, until }) {
  const note = byId('github-note');
  const stamp = /** @type {HTMLElement} */ (document.querySelector('[data-stamp="github"]'));
  const at = (/** @type {number} */ ms) => clock(new Date(ms).toISOString());
  say(note, problem ? `${problem} It is asked again after ${at(until)}.` : 'The latest run of each workflow among the last 40.');
  note.className = problem ? 'note bad' : 'note';
  if (answer) {
    showGitHub(answer);
    say(stamp, `As of ${at(answer.at)}`);
  } else if (problem) {
    say(stamp, 'Not answered');
    byId('alerts').replaceChildren(el('li', {}, 'Not known.'));
  }
}

/** @returns {Promise<Kept>} */
async function ask(/** @type {Kept} */ before) {
  const failed = (/** @type {string} */ problem, until = Date.now() + GITHUB_EVERY) => ({ until, answer: before.answer, problem });
  let answers;
  try {
    answers = await Promise.all([RUNS, ALERTS].map((url) => fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })));
  } catch {
    return failed('GitHub could not be reached.');
  }
  const refused = answers.find((answer) => !answer.ok);
  if (refused) {
    const limited = (refused.status === 403 || refused.status === 429) && refused.headers.get('x-ratelimit-remaining') === '0';
    if (!limited) return failed(`GitHub answered ${refused.status}.`);
    const reset = Number(refused.headers.get('x-ratelimit-reset')) * 1000;
    return failed('GitHub is not answering more requests from this address this hour.', Math.max(reset, Date.now() + GITHUB_EVERY));
  }
  try {
    const [{ workflow_runs: runs }, issues] = await Promise.all(answers.map((answer) => answer.json()));
    const at = Date.now();
    const alerts = issues
      .filter((/** @type {any} */ issue) => !issue.pull_request)
      .map((/** @type {any} */ issue) => ({ number: Number(issue.number), title: String(issue.title), url: String(issue.html_url) }));
    return { until: at + GITHUB_EVERY, answer: { at, runs: latestRuns(runs), alerts } };
  } catch {
    return failed('GitHub sent an answer that could not be read.');
  }
}

/**
 * Shows GitHub's answer, asks for a new one only when ten minutes have passed since the last ask, and says when
 * to come back. That holds across reloads and tabs of the same browser.
 * @returns {Promise<number>} the moment of the next ask
 */
export async function github() {
  const before = load();
  show(before);
  if (Date.now() < before.until) return before.until;
  // Noted before the answer is in, so that a reload in between asks nothing.
  keep({ ...before, until: Date.now() + GITHUB_EVERY });
  const after = await ask(before);
  keep(after);
  show(after);
  return after.until;
}
