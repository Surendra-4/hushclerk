/**
 * Opens, updates or closes the issue that says a check is failing, for one finished run of a workflow.
 *
 *   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/name RUN_ID=123 node ops/alert.ts
 *
 * GitHub runs it after every check that nobody watches: see .github/workflows/alert.yml.
 */
import { settle } from './src/alert.ts';
import type { Api, Run } from './src/alert.ts';

const { GITHUB_API_URL = 'https://api.github.com', GITHUB_REPOSITORY = '', GITHUB_TOKEN = '', RUN_ID = '' } = process.env;
if (!GITHUB_REPOSITORY || !GITHUB_TOKEN || !RUN_ID) throw new Error('Set GITHUB_REPOSITORY, GITHUB_TOKEN and RUN_ID.');

const api: Api = async (method, path, body) => {
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
    method,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GITHUB_TOKEN}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return response.json();
};

const run = (await api('GET', `/actions/runs/${RUN_ID}`)) as Run;
console.log(await settle(run, GITHUB_REPOSITORY.split('/')[0], api));
