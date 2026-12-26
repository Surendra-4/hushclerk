import { appendFileSync } from 'node:fs';

/** GitHub keeps ten errors for each step of a run and drops the rest without a word. */
const KEPT = 10;

const oneLine = (text: string): string => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

/** The lines that make GitHub show each problem on the page of the run. `alert.ts` reads them from there. */
export function annotations(title: string, problems: readonly string[]): string[] {
  const shown = problems.length > KEPT ? [...problems.slice(0, KEPT - 1), `and ${problems.length - KEPT + 1} more, in the log`] : problems;
  return shown.map((problem) => `::error title=${title}::${oneLine(problem)}`);
}

/** Prints what is wrong, on the page of the run too when GitHub runs this, and makes the program fail if anything is. */
export function report(title: string, problems: readonly string[]): void {
  for (const problem of problems) console.error(`- ${problem}`);
  if (process.env.GITHUB_ACTIONS) for (const line of annotations(title, problems)) console.log(line);
  if (problems.length > 0) process.exitCode = 1;
}

/** Adds Markdown to the summary on the page of the run. Does nothing where GitHub does not run this. */
export function summarize(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${markdown}\n`);
}
