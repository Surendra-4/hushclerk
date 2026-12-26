/**
 * Turns the end of a check into one issue in the repository: opened when the check fails, brought up
 * to date while it goes on failing, and closed by the next run that is green.
 */

/** Calls GitHub's API: `path` starts after the address of the repository. */
export type Api = (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown) => Promise<unknown>;

/** The parts of a finished run of a workflow that are used here, named as GitHub names them. */
export interface Run {
  id: number;
  /** The name of the workflow. Each workflow has an issue of its own. */
  name: string;
  conclusion: string | null;
  html_url: string;
  head_sha: string;
}

interface Job {
  id: number;
  name: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
}
interface Annotation {
  annotation_level: string;
  message: string;
}
interface Issue {
  number: number;
  body: string | null;
}

const LABEL = 'alert';
/** Finds the issue again, whatever its title has been changed to. */
const markerOf = (run: Run): string => `<!-- alert: ${run.name} -->`;
/** What went wrong stands between these, so that the next failure can tell whether it is the same one. */
const [DETAILS_START, DETAILS_END] = ['<!-- details -->', '<!-- end of details -->'];

const GOOD = new Set(['success', 'neutral', 'skipped']);
const RAN_OUT_OF_TIME = /exceeded the maximum execution time/i;

/** What GitHub shows of a job that did not end well: the step it stopped at, and the errors it was left with. */
async function describe(job: Job, api: Api): Promise<{ text: string; ranOut: boolean }> {
  const annotations = (await api('GET', `/check-runs/${job.id}/annotations?per_page=50`)) as Annotation[];
  const errors = annotations.filter(({ annotation_level }) => annotation_level === 'failure').map(({ message }) => message.trim());
  // "Process completed with exit code 1." says nothing beside a real message.
  const telling = errors.filter((message) => !/^Process completed with exit code \d+\.$/.test(message));
  const step = job.steps?.find(({ conclusion }) => conclusion === 'failure')?.name;
  const heading = `**${job.name}**${step === undefined ? '' : `, at the step "${step}"`}`;
  const lines = (telling.length > 0 ? telling : errors).map((message) => `- ${message.split('\n')[0].slice(0, 300)}`);
  return { text: [heading, '', ...lines].join('\n').trim(), ranOut: errors.some((message) => RAN_OUT_OF_TIME.test(message)) };
}

/** What to say of a run that failed. Undefined for one that did not: it was stopped by hand, or had nothing to do. */
async function failureOf(run: Run, api: Api): Promise<string | undefined> {
  if (run.conclusion === null || GOOD.has(run.conclusion)) return undefined;
  const { jobs } = (await api('GET', `/actions/runs/${run.id}/jobs?per_page=100`)) as { jobs: Job[] };
  const bad = await Promise.all(jobs.filter(({ conclusion }) => !GOOD.has(conclusion ?? 'success')).map((job) => describe(job, api)));
  // GitHub calls a job that ran out of time cancelled, which is also what it calls one that somebody stopped.
  if (run.conclusion === 'cancelled' && !bad.some(({ ranOut }) => ranOut)) return undefined;
  return bad.map(({ text }) => text).join('\n\n') || `The run ended as "${run.conclusion}" before any job started.`;
}

function bodyOf(run: Run, details: string): string {
  return `${markerOf(run)}
The check **${run.name}** failed. The last run that did: ${run.html_url} (commit ${run.head_sha.slice(0, 7)}).

${DETAILS_START}
${details}
${DETAILS_END}

The README says under "Operating it" what this check looks at and what to do. This issue is kept up to date by \`.github/workflows/alert.yml\`, and the next green run closes it.`;
}

const detailsIn = (body: string): string => body.split(DETAILS_START)[1]?.split(DETAILS_END)[0]?.trim() ?? '';

/** Opens, updates or closes the issue of the workflow that `run` belongs to, and says which. */
export async function settle(run: Run, owner: string, api: Api): Promise<string> {
  const open = (await api('GET', `/issues?state=open&labels=${LABEL}&per_page=100`)) as Issue[];
  // GitHub takes a moment to list a new issue, so two failures close together can each have opened one.
  const [issue, ...doubles] = open.filter(({ body }) => body?.includes(markerOf(run))).toSorted((a, b) => a.number - b.number);
  const close = async (number: number, why: string): Promise<void> => {
    await api('POST', `/issues/${number}/comments`, { body: why });
    await api('PATCH', `/issues/${number}`, { state: 'closed' });
  };
  for (const { number } of doubles) await close(number, `The same as #${issue.number}.`);

  if (run.conclusion === 'success') {
    if (!issue) return `${run.name} is green, and there is no alert to close.`;
    await close(issue.number, `Green again: ${run.html_url}`);
    return `${run.name} is green again: closed #${issue.number}.`;
  }

  const details = await failureOf(run, api);
  if (details === undefined) return `${run.name} ended as "${run.conclusion}": neither a failure nor a pass, so nothing changes.`;
  const body = bodyOf(run, details);
  if (!issue) {
    // To be assigned to an issue is to be told of it by e-mail, watching the repository or not.
    const made = (await api('POST', '/issues', { title: `${run.name}: the check fails`, body, labels: [LABEL], assignees: [owner] })) as Issue;
    return `${run.name} failed: opened #${made.number}.`;
  }
  const asBefore = detailsIn(issue.body ?? '') === details;
  await api('PATCH', `/issues/${issue.number}`, { body });
  // A comment sends an e-mail and a new body does not, so only news gets a comment.
  if (asBefore) return `${run.name} failed as before: updated #${issue.number}.`;
  await api('POST', `/issues/${issue.number}/comments`, { body: `It fails in another way now: ${run.html_url}\n\n${details}` });
  return `${run.name} failed in another way: updated #${issue.number}.`;
}
